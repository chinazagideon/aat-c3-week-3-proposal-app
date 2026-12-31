"""Only the person themselves ever knows their password. They choose it through a link sent to their email."""

import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select, text, update

from app import links, reset_link
from app.config import get_settings
from app.main import app
from app.models import AuditEntry, Job, PasswordLink, ResetRequest, User
from app.services.housekeeping import tidy
from tests.conftest import PASSWORD
from tests.test_delivery import resend, work  # noqa: F401
from tests.test_manager import ask  # noqa: F401

NEW = "four quiet green lamps"


@pytest.fixture
def visitor(users):
    return TestClient(app, headers={"X-Requested-With": "test"})


@pytest.fixture
def inbox(resend, monkeypatch):  # noqa: F811
    """Everyone's email since last looked: who to, subject, text."""
    names = ("sales", "sales2", "approver", "manager", "admin", "new")
    monkeypatch.setattr(get_settings(), "email_allowlist", ", ".join(f"{n}@test.example" for n in names))

    def read():
        work()
        sent = [json.loads(r.content) for r in resend.requests]
        resend.requests.clear()
        return [(m["to"][0].split("@")[0], m["subject"], m["text"]) for m in sent]

    return read


def token(words):
    return words.split("/set-password#")[1].split()[0]


def forgot(client, email="sales@test.example"):
    return client.post("/api/auth/forgot", json={"email": email})


def choose(client, link, password=NEW):
    return client.post("/api/auth/password", json={"token": link, "password": password})


def login(client, password, email="sales@test.example"):
    return client.post("/api/auth/login", json={"email": email, "password": password}).status_code


def code(r):
    return r.json()["error"]["code"]


def test_a_forgotten_password_is_replaced_once(visitor, inbox, sign_in, db, users):
    elsewhere = sign_in("sales")
    assert forgot(visitor, " Sales@test.example").status_code == 204
    [(to, subject, words)] = inbox()
    assert (to, subject) == ("sales", "Choose a new password")
    link = token(words)
    opened = visitor.post("/api/auth/password-link", json={"token": link})
    assert opened.json() == {"email": "sales@test.example"}
    # Asking, and opening the link, change nothing yet.
    assert elsewhere.get("/api/auth/me").status_code == 200

    assert choose(visitor, link).status_code == 204
    assert elsewhere.get("/api/auth/me").status_code == 401
    assert login(visitor, PASSWORD) == 401 and login(visitor, NEW) == 200
    assert code(choose(visitor, link, "another long password")) == "LINK_NOT_ACTIVE"
    assert code(visitor.post("/api/auth/password-link", json={"token": link})) == "LINK_NOT_ACTIVE"
    assert login(visitor, NEW) == 200

    entries = {e.event: e for e in db.scalars(select(AuditEntry))}
    assert entries["auth.link_requested"].actor_id is None
    assert entries["auth.password_chosen"].actor_id == users["sales"].id


def test_nothing_that_is_stored_opens_an_account(visitor, inbox, db):
    forgot(visitor)
    [(_, _, words)] = inbox()
    link = token(words)
    choose(visitor, link)
    stored = " ".join(
        str(row)
        for table in ("jobs", "audit_log", "users")
        for row in db.execute(text(f"SELECT * FROM {table}"))
    )
    assert link not in stored and link[32:] not in stored and NEW not in stored


def test_unknown_and_suspended_accounts_look_the_same(visitor, inbox, ask):  # noqa: F811
    ask("sales2", "SALESPERSON", state="SUSPENDED")
    answers = [forgot(visitor, f"{who}@test.example") for who in ("sales", "sales2", "nobody")]
    assert {(r.status_code, r.content) for r in answers} == {(204, b"")}
    assert [to for to, _, _ in inbox()] == ["sales"]


def test_links_run_out_after_an_hour(visitor, inbox, db):
    forgot(visitor)
    [(_, _, words)] = inbox()
    expires = db.scalar(select(PasswordLink.expires_at))
    assert timedelta(minutes=59) < expires - datetime.now(UTC) <= timedelta(hours=1)
    db.execute(update(PasswordLink).values(expires_at=func.now()))
    db.commit()
    assert code(choose(visitor, token(words))) == "LINK_NOT_ACTIVE"
    assert login(visitor, PASSWORD) == 200
    # One that ran out before it could be sent isn't sent at all.
    forgot(visitor)
    db.execute(update(PasswordLink).values(expires_at=func.now()))
    db.commit()
    assert inbox() == []
    tidy(db)
    assert db.scalar(select(func.count()).select_from(PasswordLink)) == 0


def test_made_up_links_and_links_of_another_kind_are_refused(visitor, db, users):
    db.add(
        row := PasswordLink(
            user_id=users["sales"].id,
            forgotten=True,
            expires_at=datetime.now(UTC) + reset_link.passwords.LASTS,
        )
    )
    db.commit()
    real = links.password_url(row.id).split("#")[1]
    for wrong in ("", "x", real[:-1] + ("0" if real[-1] != "0" else "1"), links.token(row.id), "é" * 96):
        assert code(choose(visitor, wrong)) == "LINK_NOT_ACTIVE"
    assert links.read(real) is None  # Nor does it open a proposal.
    assert choose(visitor, real).status_code == 204


def test_using_one_link_cancels_the_others(visitor, inbox):
    forgot(visitor)
    forgot(visitor)
    first, second = (token(words) for _, _, words in inbox())
    assert first != second
    with ThreadPoolExecutor(2) as pool:
        used = list(pool.map(lambda link: choose(visitor, link).status_code, (first, second)))
    assert sorted(used) == [204, 404]


def test_short_passwords_are_refused_and_the_link_still_works(visitor, inbox):
    forgot(visitor)
    [(_, _, words)] = inbox()
    r = choose(visitor, token(words), "elevenchars")
    assert r.status_code == 422 and r.json()["error"]["fields"][0]["field"] == "password"
    assert "elevenchars" not in r.text
    assert choose(visitor, token(words), "twelve chars").status_code == 204


def test_asking_again_and_again_sends_three_at_most(visitor, inbox, sign_in, users, db):
    for _ in range(5):
        assert forgot(visitor).status_code == 204
    assert len(inbox()) == 3
    # Someone else asking for their address doesn't stop an admin from helping.
    path = f"/api/admin/people/{users['sales'].id}/password-link"
    assert sign_in("admin").post(path).status_code == 204
    assert len(inbox()) == 1
    for n in range(15):
        assert forgot(visitor, f"nobody{n}@test.example").status_code == 204
    assert forgot(visitor, "nobody@test.example").status_code == 429
    db.execute(update(ResetRequest).values(at=func.now() - timedelta(minutes=16)))
    db.commit()
    assert forgot(visitor, "nobody@test.example").status_code == 204


def test_choosing_a_password_lets_a_locked_out_person_in(visitor, inbox):
    for _ in range(5):
        login(visitor, "wrong")
    assert login(visitor, PASSWORD) == 429
    forgot(visitor)
    [(_, _, words)] = inbox()
    choose(visitor, token(words))
    assert login(visitor, NEW) == 200


def test_a_new_person_chooses_their_own_password(sign_in, visitor, inbox):
    admin = sign_in("admin")
    body = {"email": "New@test.example", "name": "New Person", "roles": ["SALESPERSON"]}
    made = admin.post("/api/admin/people", json=body).json()
    assert made["not_sent"] is None and made["person"]["has_password"] is False
    assert "set-password" not in str(made)
    [(to, subject, words)] = inbox()
    assert (to, subject) == ("new", "Your account is ready. Choose a password")
    for guess in ("", "x"):
        assert login(visitor, guess, "new@test.example") == 401
    assert choose(visitor, token(words)).status_code == 204
    assert login(visitor, NEW, "new@test.example") == 200
    people = {p["email"]: p["has_password"] for p in admin.get("/api/admin/people").json()}
    assert people["new@test.example"] is True


def test_an_admin_sends_a_link_and_never_sees_it(sign_in, visitor, inbox, users, db):
    path = f"/api/admin/people/{users['manager'].id}/password-link"
    r = sign_in("admin").post(path)
    assert (r.status_code, r.content) == (204, b"")
    [(to, _, words)] = inbox()
    assert to == "manager" and "If you didn't ask" not in words
    entry = db.scalar(select(AuditEntry).where(AuditEntry.event == "people.link_sent"))
    assert (entry.actor_id, entry.details) == (users["admin"].id, {"user_id": str(users["manager"].id)})
    assert login(visitor, PASSWORD, "manager@test.example") == 200


def test_suspending_someone_cancels_their_links(sign_in, visitor, inbox, ask, users):  # noqa: F811
    forgot(visitor)
    [(_, _, words)] = inbox()
    ask("sales", "SALESPERSON", state="SUSPENDED")
    assert code(choose(visitor, token(words))) == "LINK_NOT_ACTIVE"
    path = f"/api/admin/people/{users['sales'].id}/password-link"
    assert code(sign_in("admin").post(path)) == "ACCOUNT_OFF"
    ask("sales", "SALESPERSON")
    assert code(choose(visitor, token(words))) == "LINK_NOT_ACTIVE"


@pytest.mark.parametrize(("mode", "why"), [("disabled", "email_off"), ("resend", "address_refused")])
def test_admins_are_told_when_no_link_can_be_sent(sign_in, inbox, monkeypatch, users, db, mode, why):
    monkeypatch.setattr(get_settings(), "email_mode", mode)
    monkeypatch.setattr(get_settings(), "email_allowlist", "")  # Then only made-up addresses are refused.
    admin = sign_in("admin")
    body = {"email": "new@test.example", "name": "New Person", "roles": ["SALESPERSON"]}
    made = admin.post("/api/admin/people", json=body)
    assert made.status_code == 201 and made.json()["not_sent"] == why
    assert code(admin.post(f"/api/admin/people/{users['sales'].id}/password-link")) == "LINK_NOT_SENT"
    assert db.scalar(select(func.count()).select_from(Job)) == 0


def test_with_email_off_nobody_is_told_to_wait_for_one(visitor, monkeypatch):
    monkeypatch.setattr(get_settings(), "email_mode", "disabled")
    answers = [forgot(visitor, f"{who}@test.example") for who in ("sales", "nobody")]
    assert [(r.status_code, code(r)) for r in answers] == [(503, "EMAIL_DISABLED")] * 2


def test_the_server_makes_a_link_when_email_is_down(visitor, users, db):
    url = reset_link.make(db, " Sales@test.example", "Ola", "Email is down")
    entry = db.scalar(select(AuditEntry).where(AuditEntry.event == "auth.link_made_on_server"))
    assert entry.details == {"user_id": str(users["sales"].id), "by": "Ola", "reason": "Email is down"}
    assert url.startswith(get_settings().public_url)
    assert choose(visitor, token(url)).status_code == 204
    assert login(visitor, NEW) == 200
    db.execute(update(User).where(User.email == "sales2@test.example").values(is_active=False))
    db.commit()
    assert reset_link.make(db, "sales2@test.example", "Ola", "x") is None
    assert reset_link.make(db, "nobody@test.example", "Ola", "x") is None
