"""People choose their own password, through a link emailed to them. Nobody else ever sees it.

A link works once, for an hour. Several can wait at the same time, because emails arrive late and in any
order. Using one cancels the rest.
"""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app import links, mail
from app.config import get_settings
from app.errors import AppError
from app.lifecycle import record
from app.models import LoginFailure, PasswordLink, ResetRequest, User
from app.services import jobs
from app.services.auth import hash_password, sign_out

LASTS = timedelta(hours=1)
# How many links someone can ask for in that time. Enough for a lost email, too few to flood an inbox.
MAX_WAITING = 3


def _problem(code: str, message: str, status: int) -> AppError:
    return AppError(code, message, status=status, stage="password")


def make(db: Session, user: User, *, forgotten: bool = False) -> PasswordLink:
    link = PasswordLink(
        id=uuid.uuid4(), user_id=user.id, forgotten=forgotten, expires_at=datetime.now(UTC) + LASTS
    )
    db.add(link)
    return link


def cancel(db: Session, user: User) -> None:
    db.execute(delete(PasswordLink).where(PasswordLink.user_id == user.id))


def email_link(db: Session, user: User, actor_id: uuid.UUID | None, *, forgotten: bool = False) -> None:
    """The job holds only the link's ID. The link itself is worked out as the email is written."""
    link = make(db, user, forgotten=forgotten)
    about = "password_reset" if user.has_password else "password_first"
    jobs.enqueue(db, jobs.NOTIFY, None, actor_id, {"about": about, "link_id": str(link.id)})


def cannot_email(address: str) -> str | None:
    if get_settings().email_mode == "disabled":
        return "email_off"
    return None if mail.allowed(address) else "address_refused"


def forgot(db: Session, email: str, ip: str) -> None:
    """Answers the same whether or not there is such an account."""
    if get_settings().email_mode == "disabled":
        raise _problem(
            "EMAIL_DISABLED",
            "Email isn't set up yet, so we can't send a link. Ask whoever runs the server for one.",
            503,
        )
    settings = get_settings()
    since = datetime.now(UTC) - timedelta(minutes=settings.login_window_minutes)
    asked = select(func.count()).where(ResetRequest.ip == ip, ResetRequest.at > since)
    if (db.scalar(asked) or 0) >= settings.login_max_failures_per_ip:
        raise AppError(
            "TOO_MANY_ATTEMPTS",
            f"Too many requests. Try again in {settings.login_window_minutes} minutes.",
            status=429,
            stage="password",
            retryable=True,
        )
    db.add(ResetRequest(ip=ip))
    # Locked, so requests arriving together are counted one by one.
    user = db.scalar(select(User).where(User.email == email, User.is_active).with_for_update())
    if user and cannot_email(user.email) is None:
        waiting = select(func.count()).where(
            PasswordLink.user_id == user.id, PasswordLink.forgotten, PasswordLink.expires_at > func.now()
        )
        if (db.scalar(waiting) or 0) < MAX_WAITING:
            email_link(db, user, None, forgotten=True)
            record(db, "auth.link_requested", details={"user_id": str(user.id)})
    db.commit()


def open_link(db: Session, token: str) -> User:
    """Whose password it sets. Their account is locked, so of two links used at once only one works."""
    link_id = links.read_password(token)
    link = db.get(PasswordLink, link_id) if link_id else None
    if link:
        user = db.scalar(select(User).where(User.id == link.user_id, User.is_active).with_for_update())
        waiting = select(PasswordLink.id).where(
            PasswordLink.id == link_id, PasswordLink.expires_at > func.now()
        )
        if user and db.scalar(waiting):
            return user
    raise _problem("LINK_NOT_ACTIVE", "This link has expired, or was already used. Ask for a new one.", 404)


def choose(db: Session, token: str, password: str) -> None:
    user = open_link(db, token)
    user.password_hash = hash_password(password)
    cancel(db, user)
    sign_out(db, user)
    # They proved who they are, so earlier wrong guesses no longer keep them out.
    db.execute(delete(LoginFailure).where(LoginFailure.email == user.email))
    record(db, "auth.password_chosen", actor_id=user.id)
    db.commit()
