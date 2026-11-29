"""Per-person sign-in tokens.

Registering a person returns a token once: "<person id>.<secret>". Only the SHA-256 of the secret is
stored, so a database leak does not leak sign-ins. The secret is 192 random bits, so a plain hash is
enough (there is nothing to brute-force). A token is sent as `Authorization: Bearer <token>`.

The operator (admin token, `X-Minchu-Token`) can act for anyone and can issue a fresh token for a
person who lost theirs. When no admin token is configured (local development) everyone is an
operator, the same convention every other operator endpoint uses.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
from dataclasses import dataclass

from fastapi import Header, HTTPException

from .config import settings
from .db import Person, session_scope


def _digest(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


def issue(person: Person) -> str:
    """Give `person` a new token (invalidating the old one) and return it. Call inside a session."""
    secret = secrets.token_urlsafe(24)
    person.token_hash = _digest(secret)
    return f"{person.id}.{secret}"


def _parse(token: str | None) -> tuple[int, str] | None:
    if not token or "." not in token:
        return None
    pid, _, secret = token.strip().partition(".")
    if not pid.isdigit() or not secret or len(secret) > 200:
        return None
    return int(pid), secret


def verify(token: str | None) -> Person | None:
    """The person this token belongs to, or None. Constant-time comparison."""
    parsed = _parse(token)
    if not parsed:
        return None
    pid, secret = parsed
    with session_scope() as s:
        p = s.get(Person, pid)
        if not p or not p.token_hash:
            return None
        if not hmac.compare_digest(p.token_hash, _digest(secret)):
            return None
        s.expunge(p)
        return p


def is_operator(admin_header: str | None) -> bool:
    if not settings.admin_token:
        return True  # development: no admin token configured
    return bool(admin_header) and hmac.compare_digest(admin_header, settings.admin_token)


@dataclass
class Caller:
    operator: bool = False
    person: Person | None = None

    @property
    def person_id(self) -> int | None:
        return self.person.id if self.person else None


def caller(authorization: str | None = Header(default=None), x_minchu_token: str | None = Header(default=None)) -> Caller:
    """Who is calling: the operator, a signed-in person, or nobody (both empty)."""
    if is_operator(x_minchu_token):
        return Caller(operator=True)
    token = authorization[7:] if authorization and authorization.lower().startswith("bearer ") else None
    return Caller(person=verify(token))


def require_operator(c: Caller) -> None:
    if not c.operator:
        raise HTTPException(401, "operator token required")


def require_person(c: Caller, pid: int) -> None:
    """The operator, or the signed-in person whose id is `pid`."""
    if c.operator:
        return
    if c.person is None:
        raise HTTPException(401, "sign-in required")
    if c.person.id != pid:
        raise HTTPException(403, "this is not your record")


def require_signed_in(c: Caller) -> None:
    if not c.operator and c.person is None:
        raise HTTPException(401, "sign-in required")


def ws_allowed(topic: str, token: str | None, admin: str | None) -> bool:
    """Topics that carry one person's alerts (`app:<id>`, `phone:<id>`) need that person's token."""
    kind, _, rest = topic.partition(":")
    if kind not in {"app", "phone", "*"}:
        return True
    if is_operator(admin):
        return True
    if kind == "*":  # the wildcard would receive every person's alerts
        return False
    p = verify(token)
    return bool(p and rest.isdigit() and p.id == int(rest))
