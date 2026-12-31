"""A first draft without AI, for when no model can write one. Calls nothing outside this app."""

import uuid

from sqlalchemy.orm import Session

from app import content, extracting, lifecycle
from app.config import get_settings
from app.errors import AppError
from app.models import ProposalContent, Status, User
from app.schemas import ProposalOut, fingerprint
from app.services.access import latest_content, lock_own, wrong_state
from app.services.present import saved
from app.services.proposals import check_conflicts, ready_intake
from app.services.template_rule import template_reason


def start(db: Session, user: User, proposal_id: uuid.UUID, version: int) -> ProposalOut:
    proposal = lock_own(db, user, proposal_id, version)
    if Status(proposal.status) not in lifecycle.TEMPLATE_FROM or latest_content(db, proposal.id):
        raise wrong_state(proposal, "A template is only for a proposal that has no draft yet.")
    why = template_reason(db, proposal)
    if why is None:
        raise AppError(
            "TEMPLATE_NOT_NEEDED",
            "The AI can write this draft, so generate it instead.",
            status=409,
            stage="generation",
            proposal_id=str(proposal.id),
        )
    intake = ready_intake(proposal)
    check_conflicts(proposal)
    sections = content.from_template(intake, get_settings().email_contact or "")
    missing = content.gaps(sections)
    content_hash = fingerprint(sections)
    db.add(
        ProposalContent(
            proposal_id=proposal.id,
            number=1,
            sections={"items": sections},
            missing_information=missing,
            content_hash=content_hash,
            source_hash=content.source_fingerprint(intake),
            change="template",
            provider="template",
            model="template",
            prompt_version=content.TEMPLATE_VERSION,
            from_template=True,
        )
    )
    proposal.failure = None
    proposal.extraction = extracting.only_quotes(proposal.extraction)
    lifecycle.transition(
        db,
        proposal,
        Status.IN_REVIEW,
        "template.started",
        actor_id=user.id,
        details={
            "content_number": 1,
            "content_hash": content_hash,
            "template_version": content.TEMPLATE_VERSION,
            "reason": why,
            "gaps": len(missing),
        },
    )
    return saved(db, user, proposal)
