"""Make a link for choosing a password, for when email is down or not set up:

    python -m app.reset_link ada@example.com --by "Your name" --reason "Email is down"

Give the link to that person only: whoever opens it first chooses the password. It works once, for an
hour. Making it is written to the audit log. The name is only what was typed here.
"""

import argparse
import sys

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import links
from app.db import SessionLocal
from app.grant import words
from app.lifecycle import record
from app.models import User
from app.services import passwords


def make(db: Session, email: str, by: str, reason: str) -> str | None:
    """None when there is no such account, or it can't sign in."""
    query = select(User).where(User.email == email.strip().lower(), User.is_active)
    person = db.scalar(query.with_for_update())
    if person is None:
        return None
    link = passwords.make(db, person)
    details = {"user_id": str(person.id), "by": by, "reason": reason}
    record(db, "auth.link_made_on_server", details=details)
    db.commit()
    return links.password_url(link.id)


def main() -> None:
    parser = argparse.ArgumentParser(
        prog="python -m app.reset_link", description="Make a link for choosing a password."
    )
    parser.add_argument("email")
    parser.add_argument("--by", required=True, type=words, help="who is running this")
    parser.add_argument("--reason", required=True, type=words)
    args = parser.parse_args()
    with SessionLocal() as db:
        link = make(db, args.email, args.by, args.reason)
    if link is None:
        sys.exit("There is no account with this email address, or it is suspended or turned off.")
    print(f"Works once, for an hour:\n{link}")


if __name__ == "__main__":
    main()
