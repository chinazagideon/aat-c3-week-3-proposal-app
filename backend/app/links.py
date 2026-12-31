"""Private links: an ID plus a signature nobody else can make. Clients read a proposal with one, and our own
people choose a password with another. A link of one kind never works as the other.
"""

import hashlib
import hmac
import uuid

from app.config import get_settings

PROPOSAL = b"proposal-link:"
PASSWORD = b"password-link:"


def _sign(purpose: bytes, link_id: uuid.UUID) -> str:
    secret = get_settings().link_secret.get_secret_value().encode()
    return hmac.new(secret, purpose + link_id.bytes, hashlib.sha256).hexdigest()


def _token(purpose: bytes, link_id: uuid.UUID) -> str:
    # Worked out from the ID, not stored, so every retry of an email carries the same link.
    return link_id.hex + _sign(purpose, link_id)


def token(delivery_id: uuid.UUID) -> str:
    return _token(PROPOSAL, delivery_id)


def url(delivery_id: uuid.UUID) -> str:
    return f"{get_settings().public_url.rstrip('/')}/p/{token(delivery_id)}"


def password_url(link_id: uuid.UUID) -> str:
    # Browsers never send what follows the "#", so the link stays out of every server's logs.
    return f"{get_settings().public_url.rstrip('/')}/set-password#{_token(PASSWORD, link_id)}"


def read(value: str) -> uuid.UUID | None:
    return _read(PROPOSAL, value)


def read_password(value: str) -> uuid.UUID | None:
    return _read(PASSWORD, value)


def _read(purpose: bytes, value: str) -> uuid.UUID | None:
    if len(value) != 96 or not value.isascii():
        return None
    try:
        link_id = uuid.UUID(hex=value[:32])
    except ValueError:
        return None
    return link_id if hmac.compare_digest(value, _token(purpose, link_id)) else None
