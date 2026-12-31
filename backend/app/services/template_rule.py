"""When a proposal may start from a template: only when no AI can write its first draft."""

from sqlalchemy.orm import Session

from app import lifecycle
from app.llm import gateway
from app.models import Proposal, Status
from app.services.access import latest_content

# Failures that leave the salesperson stuck through no fault of theirs. A crash isn't one of them: it may be
# our own bug, which a template would hide.
QUALIFYING = frozenset(
    {
        "LLM_AUTH_FAILED",
        "LLM_OUT_OF_CREDIT",
        "LLM_RATE_LIMITED",
        "LLM_TIMEOUT",
        "LLM_UNREACHABLE",
        "LLM_PROVIDER_ERROR",
        "LLM_NOT_CONFIGURED",
        "LLM_OUTPUT_INVALID",
        "MODEL_NOT_CONFIGURED",
        "AI_BUDGET_REACHED",
    }
)


def template_reason(db: Session, proposal: Proposal) -> str | None:
    """Why this proposal may start from a template, or None. The caller checks who is asking."""
    if Status(proposal.status) not in lifecycle.TEMPLATE_FROM or latest_content(db, proposal.id):
        return None
    if proposal.status == Status.GENERATION_FAILED:
        code = (proposal.failure or {}).get("code")
        if code in QUALIFYING:
            return code
    return gateway.unavailable(db, "generation")
