"""Reading the audit log. Managers see all of it, admins only what happened to accounts and settings.

Nothing here can change it, and the database refuses to.
"""

import uuid
from typing import Any, Literal

from sqlalchemy import ColumnElement, and_, or_, select
from sqlalchemy.orm import Session

from app.models import AuditEntry, Proposal, Role, User
from app.schemas import LogEntry, LogPage, LogPerson, LogProposal

Kind = Literal["all", "sign_in", "accounts", "settings", "proposals"]
PAGE = 50

# Files outside a proposal are the company library's.
_NOT_A_PROPOSAL = AuditEntry.proposal_id.is_(None)


def _starts(*prefixes: str) -> ColumnElement[bool]:
    return and_(_NOT_A_PROPOSAL, or_(*(AuditEntry.event.startswith(p, autoescape=True) for p in prefixes)))


_KINDS: dict[str, ColumnElement[bool]] = {
    "sign_in": _starts("auth."),
    "accounts": _starts("people.", "role."),
    "settings": _starts("settings.", "file."),
    "proposals": AuditEntry.proposal_id.is_not(None),
}
# Named one by one, so a new sort of event stays hidden from admins until somebody decides otherwise.
_FOR_ADMINS = or_(_KINDS["sign_in"], _KINDS["accounts"], _KINDS["settings"])
# The rest is IDs, fingerprints and error codes.
_SHOWN = ("role", "roles", "changed", "state", "by", "reason", "task", "before", "after", "outcome")
_PEOPLE = ("user_id", "from", "to")


def _person(details: dict[str, Any], name: str) -> uuid.UUID | None:
    return uuid.UUID(details[name]) if details.get(name) else None


def read(db: Session, user: User, kind: Kind, person: uuid.UUID | None, before: int | None) -> LogPage:
    """Newest first. `before` is the last entry already shown, so new ones don't shift the pages."""
    query = select(AuditEntry)
    if Role.MANAGER not in user.roles:
        query = query.where(_FOR_ADMINS)
    if kind != "all":
        query = query.where(_KINDS[kind])
    if person:
        about = (AuditEntry.details[name].astext == str(person) for name in _PEOPLE)
        query = query.where(or_(AuditEntry.actor_id == person, *about))
    if before:
        query = query.where(AuditEntry.id < before)
    rows = list(db.scalars(query.order_by(AuditEntry.id.desc()).limit(PAGE + 1)))
    entries = rows[:PAGE]

    people = db.execute(select(User.id, User.name).order_by(User.name, User.id)).all()
    names = {who: name for who, name in people}
    wanted = {entry.proposal_id for entry in entries if entry.proposal_id}
    companies = dict(
        db.execute(
            select(Proposal.id, Proposal.intake["company_name"].astext).where(Proposal.id.in_(wanted))
        ).all()
    )
    return LogPage(
        items=[_entry(entry, names, companies) for entry in entries],
        next_before=entries[-1].id if len(rows) > PAGE else None,
        people=[LogPerson(id=who, name=name) for who, name in people],
    )


def _entry(entry: AuditEntry, names: dict[uuid.UUID, str], companies: dict[uuid.UUID, str]) -> LogEntry:
    details = entry.details
    actor, about = entry.actor_id, _person(details, "user_id")
    if entry.event == "auth.login_failed":
        # Somebody tried this account. That doesn't make it its owner.
        actor, about = None, actor
    proposal = None
    if entry.proposal_id in companies:
        proposal = LogProposal(id=entry.proposal_id, company_name=companies[entry.proposal_id] or "")
    return LogEntry(
        id=entry.id,
        at=entry.at,
        event=entry.event,
        actor_name=names.get(actor) if actor else None,
        about_name=names.get(about) if about else None,
        proposal=proposal,
        proposal_deleted=entry.proposal_id is not None and proposal is None,
        moved_from=names.get(_person(details, "from")),
        moved_to=names.get(_person(details, "to")),
        details={name: details[name] for name in _SHOWN if name in details},
    )
