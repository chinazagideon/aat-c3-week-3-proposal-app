"""Managers read the whole audit log. Admins read only what happened to accounts and settings."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.lifecycle import record
from app.main import app
from app.models import AuditEntry
from app.services.audit import PAGE
from tests.conftest import INTAKE
from tests.test_manager import ask  # noqa: F401
from tests.test_transfers import move  # noqa: F401

LOG = "/api/audit-log"


def read(client, **query):
    r = client.get(LOG, params=query)
    assert r.status_code == 200, r.text
    return r.json()


def events(client, **query):
    return [e["event"] for e in read(client, **query)["items"]]


@pytest.fixture
def busy(db, users, sign_in, ask, move):  # noqa: F811
    """One of each sort of entry. Returns the proposal."""
    p = sign_in("sales").post("/api/proposals", json={"intake": INTAKE}).json()
    move(p, "sales2")
    ask("sales", "SALESPERSON", "ADMIN")
    models = {"before": {"model": "old"}, "after": {"model": "new"}}
    record(db, "settings.model_changed", actor_id=users["admin"].id, details={"task": "generation"} | models)
    record(db, "file.added", actor_id=users["admin"].id, details={"file_id": "library"})
    record(db, "file.added", actor_id=users["sales"].id, proposal_id=p["id"], details={"file_id": "private"})
    record(db, "surprise.happened", details={"secret": "x"})
    db.commit()
    return p


def test_only_managers_and_admins_open_it(users, sign_in):
    assert TestClient(app).get(LOG).status_code == 401
    for who in ("sales", "approver"):
        assert sign_in(who).get(LOG).status_code == 403


def test_managers_see_everything(busy, sign_in, db):
    manager = sign_in("manager")
    page = read(manager)
    assert len(page["items"]) == len(db.scalars(select(AuditEntry.id)).all())
    assert [e["id"] for e in page["items"]] == sorted((e["id"] for e in page["items"]), reverse=True)
    moved = next(e for e in page["items"] if e["event"] == "proposal.transferred")
    assert (moved["moved_from"], moved["moved_to"], moved["actor_name"]) == ("sales", "sales2", "manager")
    assert moved["proposal"] == {"id": busy["id"], "company_name": INTAKE["company_name"]}
    changed = next(e for e in page["items"] if e["event"] == "people.changed")
    assert (changed["about_name"], changed["actor_name"]) == ("sales", "admin")
    assert changed["details"] == {
        "changed": ["roles"],
        "roles": ["SALESPERSON", "ADMIN"],
        "state": "ACTIVE",
    }
    # IDs, codes and anything unexpected stay out.
    assert next(e for e in page["items"] if e["event"] == "surprise.happened")["details"] == {}


def test_admins_see_nothing_about_proposals(busy, sign_in):
    admin = sign_in("admin")
    page = read(admin)
    seen = {e["event"] for e in page["items"]}
    assert seen == {"auth.login", "people.changed", "settings.model_changed", "file.added"}
    assert sum(e["event"] == "file.added" for e in page["items"]) == 1  # The library's, not the client's.
    assert all(e["proposal"] is None for e in page["items"])
    assert INTAKE["company_name"] not in str(page) and busy["id"] not in str(page)
    assert events(admin, kind="proposals") == []
    # Nor by asking for a salesperson's entries.
    person = next(p["id"] for p in page["people"] if p["name"] == "sales2")
    assert not {e for e in events(admin, person=person) if e.startswith("proposal.")}


def test_someone_who_is_both_sees_everything(busy, sign_in, db, users):
    users["admin"].roles = ["ADMIN", "MANAGER"]
    db.commit()
    assert "proposal.transferred" in events(sign_in("admin"))


def test_filters(busy, sign_in, users):
    manager = sign_in("manager")
    assert set(events(manager, kind="sign_in")) == {"auth.login"}
    assert events(manager, kind="accounts") == ["people.changed"]
    assert events(manager, kind="settings") == ["file.added", "settings.model_changed"]
    assert events(manager, kind="proposals") == ["file.added", "proposal.transferred", "proposal.created"]
    # What someone did, and what was done to them.
    assert "people.changed" in events(manager, person=str(users["sales"].id))
    assert events(manager, person=str(users["sales2"].id)) == ["proposal.transferred"]
    assert manager.get(LOG, params={"kind": "secrets"}).status_code == 422


def test_a_failed_sign_in_names_the_account_not_the_culprit(sign_in, users):
    visitor = TestClient(app, headers={"X-Requested-With": "test"})
    for email in ("sales@test.example", "nobody@test.example"):
        visitor.post("/api/auth/login", json={"email": email, "password": "wrong"})
    page = read(sign_in("admin"))
    failed = [(e["about_name"], e["actor_name"]) for e in page["items"] if e["event"] == "auth.login_failed"]
    assert failed == [(None, None), ("sales", None)]
    assert "nobody@" not in str(page)


def test_older_pages_neither_repeat_nor_skip(sign_in, db, users):
    manager = sign_in("manager")
    for _ in range(PAGE * 2):
        record(db, "auth.logout", actor_id=users["sales"].id)
    db.commit()
    first = read(manager)
    record(db, "auth.logout", actor_id=users["sales"].id)  # Arrives while they are reading.
    db.commit()
    second = read(manager, before=first["next_before"])
    third = read(manager, before=second["next_before"])
    ids = [e["id"] for page in (first, second, third) for e in page["items"]]
    assert len(ids) == len(set(ids)) == PAGE * 2 + 1 and ids == sorted(ids, reverse=True)
    assert third["next_before"] is None
