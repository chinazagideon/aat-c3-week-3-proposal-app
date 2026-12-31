"""Accounts, managed by admins. There is no public signup."""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.errors import AppError
from app.lifecycle import record
from app.models import AccountState, RequestState, Role, RoleRequest, User
from app.schemas import AddedOut, PersonIn, PersonOut, PersonRequest, PersonUpdate
from app.services import leavers, passwords, role_requests
from app.services.auth import sign_out

# How long an admin still sees that a role was declined, and why.
DECLINED_SHOWN = timedelta(days=7)


def _problem(code: str, message: str, status: int = 409) -> AppError:
    return AppError(code, message, status=status, stage="people")


def _present(db: Session, people: list[User]) -> list[PersonOut]:
    now = datetime.now(UTC)
    rows = db.execute(
        select(RoleRequest, User.name)
        .outerjoin(User, User.id == RoleRequest.decided_by)
        .where(RoleRequest.user_id.in_(person.id for person in people))
        .order_by(RoleRequest.created_at)
    ).all()
    newest = {(request.user_id, request.role): (request, name) for request, name in rows}
    result = []
    for person in people:
        shown = PersonOut.model_validate(person)
        for role in role_requests.CONTROLLED:
            request, name = newest.get((person.id, role), (None, None))
            if request is None or role in person.roles:
                continue
            waiting = request.state == RequestState.PENDING and request.expires_at > now
            declined = request.state == RequestState.DECLINED and request.decided_at > now - DECLINED_SHOWN
            if waiting or declined:
                shown.requests.append(
                    PersonRequest(
                        role=role,
                        state=request.state,
                        expires_at=request.expires_at,
                        decided_by=name,
                        reason=request.reason,
                    )
                )
        result.append(shown)
    return result


def list_people(db: Session) -> list[PersonOut]:
    people = db.scalars(select(User).order_by(User.is_active.desc(), User.name, User.id))
    return _present(db, list(people))


def _saved(db: Session, person: User) -> PersonOut:
    db.commit()
    db.refresh(person)
    return _present(db, [person])[0]


def add(db: Session, admin: User, details: PersonIn) -> AddedOut:
    role_requests.lock_people(db)
    person = User(
        email=details.email.lower(),
        name=details.name,
        roles=details.roles.difference(role_requests.CONTROLLED),
        password_hash="",
    )
    db.add(person)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise _problem("EMAIL_TAKEN", "Someone already has an account with this email address.") from None
    record(db, "people.added", actor_id=admin.id, details={"user_id": str(person.id), "roles": person.roles})
    role_requests.sync(db, admin, person, details.roles)
    not_sent = passwords.cannot_email(person.email)
    if not_sent is None:
        passwords.email_link(db, person, admin.id)
    return AddedOut(person=_saved(db, person), not_sent=not_sent)


def _other(db: Session, admin: User, person_id: uuid.UUID) -> User:
    """Lock an account for a change. Nobody can change their own, so one admin always remains."""
    if person_id == admin.id:
        raise _problem("OWN_ACCOUNT", "You can't change your own account. Ask another admin.")
    role_requests.lock_people(db)
    db.refresh(admin)
    if not admin.is_active or Role.ADMIN not in admin.roles:
        raise _problem("FORBIDDEN", "Only admins can do this.", 403)
    person = db.get(User, person_id, populate_existing=True, with_for_update=True)
    if person is None:
        raise _problem("PERSON_NOT_FOUND", "That account doesn't exist.", 404)
    return person


def _check_nothing_is_lost(db: Session, person: User, given: list[Role], turns_off: bool) -> None:
    """Suspending is always possible. Turning off, or taking a role away, mustn't leave work with nobody.

    The last admin needs no check: only an active admin gets here, and never for their own account.
    """
    instead = " You can suspend the account for now." if turns_off and person.is_active else ""
    if Role.MANAGER in person.roles and (turns_off or Role.MANAGER not in given):
        if not role_requests.another_manager(db, person):
            raise _problem(
                "LAST_MANAGER", f"There is no other active manager. Someone must become one first.{instead}"
            )
    stops_selling = Role.SALESPERSON in person.roles and Role.SALESPERSON not in given
    if (turns_off or stops_selling) and leavers.has_unfinished(db, person):
        raise _problem(
            "HAS_PROPOSALS",
            "This person has proposals that aren't sent yet, or client links that still work. "
            f"A manager must move the proposals to someone else, or turn off the links, first.{instead}",
        )


def update(db: Session, admin: User, person_id: uuid.UUID, details: PersonUpdate) -> PersonOut:
    """Roles are given and taken at once, except the two that a manager must confirm first."""
    person = _other(db, admin, person_id)
    held = person.roles
    given = [r for r in Role if r in details.roles and (r in held or r not in role_requests.CONTROLLED)]
    after = details.model_dump() | {"roles": given}
    changed = sorted(name for name, value in after.items() if getattr(person, name) != value)
    turns_off = details.state == AccountState.OFF and person.state != AccountState.OFF
    _check_nothing_is_lost(db, person, given, turns_off)
    suspends = details.state == AccountState.SUSPENDED and person.state != AccountState.SUSPENDED
    if changed:
        for name in changed:
            setattr(person, name, after[name])
        if "roles" in changed or not person.is_active:
            sign_out(db, person)
        if not person.is_active:
            passwords.cancel(db, person)
        record(
            db,
            "people.changed",
            actor_id=admin.id,
            details={
                "user_id": str(person.id),
                "changed": changed,
                "roles": person.roles,
                "state": person.state,
            },
        )
    if removed := [role for role in held if role not in given]:
        role_requests.tell_removed(db, admin, person, removed)
    if suspends and leavers.has_unfinished(db, person):
        role_requests.tell_suspended(db, admin, person)
    role_requests.sync(db, admin, person, details.roles if person.is_active else [])
    return _saved(db, person)


def send_link(db: Session, admin: User, person_id: uuid.UUID) -> None:
    """Their password stays as it is until they use the link."""
    person = _other(db, admin, person_id)
    if not person.is_active:
        raise _problem("ACCOUNT_OFF", "This account is suspended or turned off. Turn it on first.")
    if why := passwords.cannot_email(person.email):
        raise _problem(
            "LINK_NOT_SENT",
            {
                "email_off": "Email isn't set up yet, so no link was sent.",
                "address_refused": "We can't email this address. It's made up, or not on the approved list.",
            }[why]
            + " Someone with server access can make a link instead.",
        )
    passwords.email_link(db, person, admin.id)
    record(db, "people.link_sent", actor_id=admin.id, details={"user_id": str(person.id)})
    db.commit()
