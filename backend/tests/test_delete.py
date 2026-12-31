"""Owners delete proposals they never submitted. Everything else stays."""

import pytest
from sqlalchemy import func, select

from app import reading
from app.models import (
    AiUsage,
    AuditEntry,
    FilePassage,
    Job,
    Proposal,
    ProposalContent,
    ProposalMask,
    ProposalTransfer,
    SourceFile,
)
from app.worker import run_once
from tests.conftest import GOOD_DRAFT, INTAKE
from tests.test_approval import act, decide, draft, submitted, url  # noqa: F401
from tests.test_delivery import approved, resend, send, work  # noqa: F401
from tests.test_files import upload
from tests.test_transfers import move  # noqa: F401


def create(client):
    return client.post("/api/proposals", json={"intake": INTAKE}).json()


def remove(client, p, version=None):
    return client.delete(url(p), params={"version": version or p["version"]})


def refused(response, code):
    assert response.json()["error"]["code"] == code
    return response.status_code


def count(db, model):
    return db.scalar(select(func.count()).select_from(model))


def test_everything_goes_but_the_log_and_the_spending(draft, db):  # noqa: F811
    sales, p = draft()
    assert upload(sales, url(p, "files")).status_code == 202
    work()
    p = sales.get(url(p)).json()
    assert p["never_submitted"] is True and "delete" in p["actions"]
    spent = count(db, AiUsage)
    assert spent and count(db, FilePassage)

    r = remove(sales, p)
    assert r.status_code == 204 and r.content == b""
    assert sales.get(url(p)).status_code == 404
    assert sales.get("/api/proposals").json()["items"] == []
    for model in (Proposal, ProposalContent, ProposalMask, SourceFile, FilePassage, Job):
        assert count(db, model) == 0, model
    assert count(db, AiUsage) == spent
    assert refused(remove(sales, p), "PROPOSAL_NOT_FOUND") == 404


def test_the_log_says_who_and_what_but_not_which_client(sign_in, users, db):
    sales = sign_in("sales")
    p = create(sales)
    remove(sales, p)
    entry = db.scalar(select(AuditEntry).where(AuditEntry.event == "proposal.deleted"))
    assert str(entry.proposal_id) == p["id"] and entry.actor_id == users["sales"].id
    assert (entry.from_status, entry.to_status, entry.details) == ("DRAFT", None, {"revision": 1})

    items = sign_in("manager").get("/api/audit-log").json()["items"]
    about_it = [e for e in items if e["event"].startswith("proposal.")]
    assert {e["event"] for e in about_it} == {"proposal.created", "proposal.deleted"}
    assert all(e["proposal"] is None and e["proposal_deleted"] for e in about_it)
    assert not any(e["proposal_deleted"] for e in items if e["event"].startswith("auth."))


@pytest.mark.parametrize("who", ["sales2", "approver", "manager", "admin"])
def test_only_the_owner_can(sign_in, db, who):
    p = create(sign_in("sales"))
    assert refused(remove(sign_in(who), p), "PROPOSAL_NOT_FOUND") == 404
    assert count(db, Proposal) == 1


def test_the_right_follows_the_owner(sign_in, move, db):  # noqa: F811
    p = create(sign_in("sales"))
    move(p, "sales2")
    assert remove(sign_in("sales"), p).status_code == 404
    new_owner = sign_in("sales2")
    assert remove(new_owner, new_owner.get(url(p)).json()).status_code == 204
    assert count(db, ProposalTransfer) == 0


def test_never_after_submitting(draft, sign_in):  # noqa: F811
    sales, p = submitted(draft)
    assert refused(remove(sales, p), "PROPOSAL_LOCKED") == 409
    taken_back = act(sales, p, "withdraw").json()
    # Its last request no longer shows, but it still counts.
    assert taken_back["submission"] is None and taken_back["never_submitted"] is False
    assert "delete" not in taken_back["actions"]
    assert refused(remove(sales, taken_back), "PROPOSAL_LOCKED") == 409


def test_never_after_changes_were_requested(draft, sign_in):  # noqa: F811
    sales, p = submitted(draft)
    decide(sign_in("approver"), p, "reject", comment="Shorter, please.")
    p = sales.get(url(p)).json()
    assert p["status"] == "IN_REVIEW" and "delete" not in p["actions"]
    assert refused(remove(sales, p), "PROPOSAL_LOCKED") == 409


def test_waits_for_the_ai(sign_in, provider):
    sales = sign_in("sales")
    provider(GOOD_DRAFT, GOOD_DRAFT)
    p = act(sales, create(sales), "generate").json()
    assert p["never_submitted"] is True and "delete" not in p["actions"]
    assert refused(remove(sales, p), "PROPOSAL_LOCKED") == 409
    run_once()
    assert remove(sales, sales.get(url(p)).json()).status_code == 204

    p = act(sales, create(sales), "extract", notes="Dana wants invoices automated by March.").json()
    assert p["status"] == "EXTRACTING" and "delete" not in p["actions"]
    assert refused(remove(sales, p), "PROPOSAL_LOCKED") == 409


def test_not_if_it_changed_meanwhile(sign_in):
    sales = sign_in("sales")
    p = create(sales)
    sales.put(url(p, "intake"), json={"version": p["version"], "intake": INTAKE | {"company_name": "Acme"}})
    assert refused(remove(sales, p), "STALE_VERSION") == 409
    assert sales.delete(url(p)).status_code == 422


def test_unsent_revision_goes_and_the_sent_one_stays(approved, resend, db):  # noqa: F811
    sales, p = approved
    p = send(sales, p)
    assert refused(remove(sales, p), "PROPOSAL_LOCKED") == 409
    revision = act(sales, p, "revise").json()
    assert remove(sales, revision).status_code == 204
    after = sales.get(url(p)).json()
    assert after["status"] == "SENT" and after["deliveries"][0]["link_active"] is True
    again = act(sales, after, "revise").json()
    assert again["id"] != revision["id"] and again["revision"] == 2


def test_while_a_file_is_being_read(sign_in, db, monkeypatch):
    sales = sign_in("sales")
    p = create(sales)
    assert upload(sales, url(p, "files")).status_code == 202
    read = reading.read

    def slow(kind, data):
        assert remove(sales, sales.get(url(p)).json()).status_code == 204
        return read(kind, data)

    monkeypatch.setattr(reading, "read", slow)
    assert run_once()
    assert count(db, Proposal) == count(db, SourceFile) == count(db, FilePassage) == count(db, Job) == 0
    assert not run_once()
