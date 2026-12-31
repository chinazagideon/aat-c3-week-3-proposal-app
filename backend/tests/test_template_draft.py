"""Starting without AI: when it is allowed, what it holds, and what comes before anyone else reads it."""

import json

import pytest
from sqlalchemy import select, text, update

from app import content
from app.llm import gateway
from app.llm.providers import ProviderError
from app.models import AiUsage, AuditEntry, Job, ModelSetting, Proposal, ProposalContent, ProviderHealth
from app.schemas import ReadyIntake
from app.worker import run_once
from tests.conftest import GOOD_DRAFT, INTAKE, spend
from tests.test_approval import act, body_of, check, check_all, decide, url
from tests.test_checks import edit
from tests.test_proposals import create, drafted, reload

BAD_KEY = ProviderError("LLM_AUTH_FAILED", "Bad key.", retryable=False)


@pytest.fixture(autouse=True)
def has_a_key(monkeypatch):
    """As in production: the main provider is set up, so only what a test breaks is broken."""
    monkeypatch.setattr(gateway, "configured", lambda name: name == "anthropic")


@pytest.fixture
def template(sign_in, provider):
    """A draft that started from a template, with its owner's client."""

    def make(**changes):
        sales = sign_in("sales")
        failed, _ = drafted(sales, provider, BAD_KEY, **changes)
        response = act(sales, failed, "template")
        assert response.status_code == 200, response.text
        return sales, response.json()

    return make


def pause(db, *providers):
    for name in providers:
        db.add(
            ProviderHealth(
                provider=name,
                failures=3,
                last_error="LLM_TIMEOUT",
                paused_until=text("now() + interval '1 minute'"),
            )
        )
    db.commit()


def finish(sales, p):
    """Fill every gap by hand."""
    p = edit(sales, p, "project_scope", "Connect both systems.\n\n**Not included**\n\n- The ERP").json()
    p = edit(sales, p, "recommended_approach", "Start small.").json()
    p = edit(sales, p, "deliverables", "- Integration build. **Done when** invoices post.").json()
    return edit(sales, p, "client_needs", "Access to the ERP.").json()


# When it is offered


@pytest.mark.parametrize(
    "code",
    [
        "LLM_AUTH_FAILED",
        "LLM_OUT_OF_CREDIT",
        "LLM_RATE_LIMITED",
        "LLM_TIMEOUT",
        "LLM_UNREACHABLE",
        "LLM_PROVIDER_ERROR",
        "LLM_NOT_CONFIGURED",
    ],
)
def test_offered_after_any_provider_failure(sign_in, provider, db, code):
    sales = sign_in("sales")
    failed, _ = drafted(sales, provider, ProviderError(code, "x", retryable=False))
    assert failed["status"] == "GENERATION_FAILED" and "start_from_template" in failed["actions"]
    done = act(sales, failed, "template").json()
    assert (done["status"], done["failure"], done["content"]["from_template"]) == ("IN_REVIEW", None, True)
    entry = db.scalar(select(AuditEntry).where(AuditEntry.event == "template.started"))
    assert entry.details["reason"] == code
    assert "Dana" not in json.dumps(entry.details)


def test_offered_when_answers_fail_our_checks_twice(sign_in, provider):
    failed, _ = drafted(sign_in("sales"), provider, "junk", "junk")
    assert failed["failure"]["code"] == "LLM_OUTPUT_INVALID"
    assert "start_from_template" in failed["actions"]


def test_a_crash_is_not_hidden_behind_a_template(sign_in, provider, db):
    sales = sign_in("sales")
    crashed, _ = drafted(sales, provider, RuntimeError("bug"))
    assert "start_from_template" not in crashed["actions"]
    assert act(sales, crashed, "template").json()["error"]["code"] == "TEMPLATE_NOT_NEEDED"
    pause(db, "anthropic")  # Now there is another reason.
    assert "start_from_template" in reload(sales, crashed)["actions"]


def test_not_offered_while_the_ai_works(sign_in):
    sales = sign_in("sales")
    p = create(sales)
    assert "start_from_template" not in p["actions"] and "generate" in p["actions"]
    assert act(sales, p, "template").json()["error"]["code"] == "TEMPLATE_NOT_NEEDED"


def test_offered_straight_away_at_the_spending_cap(sign_in, db):
    sales = sign_in("sales")
    p = create(sales)
    with spend(db, "3"):
        assert act(sales, p, "generate").status_code == 429
        assert "start_from_template" in reload(sales, p)["actions"]
        assert act(sales, p, "template").json()["status"] == "IN_REVIEW"
    assert db.scalar(select(AuditEntry.details).where(AuditEntry.event == "template.started"))["reason"] == (
        "AI_BUDGET_REACHED"
    )


def test_offered_straight_away_when_no_model_is_set(sign_in, db):
    model = db.scalar(select(ModelSetting.model).where(ModelSetting.task == "generation"))
    db.execute(update(ModelSetting).where(ModelSetting.task == "generation").values(model="gone"))
    db.commit()
    try:
        assert "start_from_template" in create(sign_in("sales"))["actions"]
    finally:
        db.execute(update(ModelSetting).where(ModelSetting.task == "generation").values(model=model))
        db.commit()


def test_offered_straight_away_when_no_provider_has_a_key(sign_in, monkeypatch):
    monkeypatch.setattr(gateway, "configured", lambda name: False)
    assert "start_from_template" in create(sign_in("sales"))["actions"]


def test_offered_only_when_every_usable_provider_is_paused(sign_in, db, monkeypatch):
    monkeypatch.setattr(gateway, "configured", lambda name: True)
    sales = sign_in("sales")
    p = create(sales)
    pause(db, "anthropic")
    assert "start_from_template" not in reload(sales, p)["actions"]  # The backup may still work.
    pause(db, "openai")
    now = reload(sales, p)
    assert {"start_from_template", "generate"} <= set(now["actions"])
    db.execute(update(ProviderHealth).values(paused_until=text("now() - interval '1 second'")))
    db.commit()
    assert "start_from_template" not in reload(sales, p)["actions"]


def test_never_replaces_a_draft(sign_in, provider, db):
    sales = sign_in("sales")
    p, _ = drafted(sales, provider)
    pause(db, "anthropic")
    provider(BAD_KEY)
    act(sales, p, "generate")
    run_once()
    kept = reload(sales, p)
    assert kept["failure"]["draft_kept"] is True and "start_from_template" not in kept["actions"]
    assert act(sales, kept, "template").json()["error"]["code"] == "PROPOSAL_LOCKED"


def test_only_the_owner_can_start_one_and_only_from_the_current_version(sign_in, provider):
    sales = sign_in("sales")
    failed, _ = drafted(sales, provider, BAD_KEY)
    for who in ("sales2", "approver", "manager", "admin"):
        assert act(sign_in(who), failed, "template").status_code == 404
    old = failed | {"version": failed["version"] - 1}
    assert act(sales, old, "template").json()["error"]["code"] == "STALE_VERSION"


def test_needs_the_same_details_as_an_ai_draft(sign_in, db):
    sales = sign_in("sales")
    pause(db, "anthropic")
    response = act(sales, create(sales, client_needs_summary=""), "template")
    assert response.status_code == 422
    assert [f["field"] for f in response.json()["error"]["fields"]] == ["client_needs_summary"]


def test_differences_with_the_call_notes_are_settled_first(sign_in, db):
    sales = sign_in("sales")
    pause(db, "anthropic")
    p = create(sales)
    report = {
        "filled": [],
        "conflicts": [{"field": "project_scope", "suggested": "x"}],
        "questions": [],
        "quotes": {},
    }
    db.execute(
        update(Proposal)
        .where(Proposal.id == p["id"])
        .values(status="AWAITING_VERIFICATION", extraction=report)
    )
    db.commit()
    assert act(sales, p, "template").json()["error"]["code"] == "CONFLICTS_OPEN"
    db.execute(update(Proposal).values(extraction=report | {"conflicts": []}))
    db.commit()
    assert act(sales, p, "template").json()["status"] == "IN_REVIEW"


# What it holds


def test_holds_what_was_typed_and_marks_the_rest(template, db):
    jobs, calls = len(db.scalars(select(Job)).all()), len(db.scalars(select(AiUsage)).all())
    _, p = template(recommended_services="- Integration build\n\n2. Staff training.\nSupport for ERP v2.5")
    assert len(db.scalars(select(Job)).all()) == jobs + 1  # Only the generation that failed.
    assert len(db.scalars(select(AiUsage)).all()) == calls
    introduction = body_of(p, "introduction")
    assert "Dana Reyes" in introduction and "Acme Robotics Ltd" in introduction
    assert INTAKE["client_needs_summary"] in introduction and INTAKE["goals_and_objectives"] in introduction
    assert body_of(p, "project_scope").startswith(INTAKE["project_scope"])
    lines = body_of(p, "deliverables").splitlines()
    marker = "**Done when** [MISSING: How the client can tell this is finished]"
    assert lines == [
        f"- Integration build. {marker}",
        f"- Staff training. {marker}",
        f"- Support for ERP v2.5. {marker}",
    ]
    for key in ("recommended_approach", "client_needs"):
        assert body_of(p, key).startswith("[MISSING: ")
    assert body_of(p, "success_measures") == ""
    assert "hello@koya.example" in body_of(p, "next_steps")
    assert next(s for s in p["content"]["sections"] if s["key"] == "pricing")["tables"]
    assert p["content"]["may_be_outdated"] is False


def test_the_same_details_always_give_the_same_draft():
    intake = ReadyIntake.model_validate(INTAKE)
    assert content.from_template(intake) == content.from_template(intake)


def test_blank_fields_are_marked(template):
    _, p = template(project_scope="", goals_and_objectives="", recommended_services=" \n ")
    for key, name in (
        ("project_scope", "Project scope"),
        ("introduction", "Goals and objectives"),
        ("deliverables", "Recommended services or deliverables"),
    ):
        assert f"[MISSING: {name}]" in body_of(p, key)


# Before anyone else reads it


def test_nothing_unfinished_or_unchecked_is_submitted(template, sign_in):
    sales, p = template()
    assert sum("still has missing information" in b for b in p["blockers"]) == 4
    assert act(sales, p, "submit").status_code == 422
    p = finish(sales, p)
    waiting = [b.removesuffix(" needs your check.") for b in p["blockers"]]
    assert waiting == [
        "Introduction",
        "Project scope",
        "Recommended approach",
        "Deliverables",
        "What we need from you",
    ]
    assert act(sales, p, "submit").status_code == 422
    p = check_all(sales, p)
    assert [b.split(" needs")[0] for b in p["blockers"]] == ["Introduction", "Deliverables"]
    for key in ("introduction", "deliverables"):
        p = check(sales, p, key).json()
    assert p["blockers"] == []
    p = act(sales, p, "submit").json()

    approver = sign_in("approver")
    seen = approver.get(url(p)).json()
    assert seen["content"]["from_template"] is True and "introduction" in seen["checks"]
    assert decide(approver, seen, "approve").json()["status"] == "APPROVED"


def test_editing_copied_text_still_needs_a_tick_but_an_ai_rewrite_does_not(template, provider):
    sales, p = template()
    p = check(sales, p, "introduction").json()
    p = edit(sales, p, "introduction", "They are desperate, and have 40k.").json()
    assert "Introduction needs your check." in p["blockers"]

    provider({"body": "Thank you, [[CLIENT_NAME]], from all of us to [[COMPANY_NAME]]."})
    assert act(sales, p, "sections/introduction/rewrite", request="Leave out the budget").status_code == 202
    run_once()
    p = reload(sales, p)
    assert not any(b.startswith("Introduction") for b in p["blockers"])
    assert check(sales, p, "introduction").status_code == 409  # Nothing to vouch for now.
    # The rest is still the template's.
    assert p["content"]["from_template"] is True and p["content"]["provider"] == "anthropic"
    assert next(s for s in p["content"]["sections"] if s["key"] == "deliverables")["copied"] is True


def test_a_full_ai_draft_replaces_the_template_and_its_extra_checks(template, provider):
    sales, p = template()
    provider(GOOD_DRAFT)
    assert act(sales, p, "generate").status_code == 202
    run_once()
    p = reload(sales, p)
    assert (p["status"], p["content"]["from_template"], p["content"]["number"]) == ("IN_REVIEW", False, 2)
    assert not any(s["copied"] for s in p["content"]["sections"])
    assert len(p["blockers"]) == 3


def test_failing_to_replace_a_template_keeps_the_work_done_on_it(template, provider):
    sales, p = template()
    p = finish(sales, p)
    provider(BAD_KEY)
    act(sales, p, "generate")
    run_once()
    after = reload(sales, p)
    assert (after["status"], after["content"]) == ("IN_REVIEW", p["content"])


def test_changing_prices_keeps_the_label(template, db):
    sales, p = template()
    intake = p["intake"] | {"estimated_pricing": "Now without tax."}
    p = sales.put(url(p, "intake"), json={"version": p["version"], "intake": intake}).json()
    assert p["content"]["number"] == 2 and p["content"]["from_template"] is True
    assert db.scalars(select(ProposalContent.from_template)).all() == [True, True]


def test_a_revision_keeps_the_label_and_must_be_checked_again(template, db):
    sales, p = template()
    p = check(sales, p, "introduction").json()
    db.execute(update(Proposal).values(status="SENT"))
    db.commit()
    revised = act(sales, p, "revise").json()
    assert revised["id"] != p["id"] and revised["content"]["from_template"] is True
    assert "Introduction needs your check." in revised["blockers"]


def test_ordinary_drafts_need_no_extra_checks(sign_in, provider):
    sales = sign_in("sales")
    p, _ = drafted(sales, provider)
    assert p["content"]["from_template"] is False and len(p["blockers"]) == 3
    assert check(sales, p, "introduction").status_code == 409
