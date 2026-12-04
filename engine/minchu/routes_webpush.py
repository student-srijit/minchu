"""Web Push endpoints: the website's service worker subscribes here, and a person can send themselves a test.

    GET  /api/webpush/key          -> {public_key}                      (public)
    POST /api/webpush/subscribe    Bearer person token (or operator + person_id)
    POST /api/webpush/unsubscribe  Bearer person token
    POST /api/webpush/test         Bearer person token                  (3 per hour)
    GET  /api/webpush/status       Bearer person token                  -> {subscribed, count}

Endpoints and keys are stored but never returned.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field

from . import auth, webpush
from .auth import Caller
from .db import Person, session_scope
from .ratelimit import RateLimiter

router = APIRouter(prefix="/api/webpush")
_core = None
_test_limit = RateLimiter(3, 3600)  # test notifications per person per hour
_subscribe_limit = RateLimiter(30, 3600)  # subscribe calls per person per hour (a browser re-subscribes rarely)


def bind(core) -> None:  # noqa: ANN001
    global _core
    _core = core


class Keys(BaseModel):
    p256dh: str = Field(max_length=200)
    auth: str = Field(max_length=100)


class SubscribeIn(BaseModel):
    endpoint: str = Field(max_length=2000)
    keys: Keys
    user_agent: str | None = Field(default=None, max_length=400)
    person_id: int | None = None  # operator only: whose browser this is


class UnsubscribeIn(BaseModel):
    endpoint: str = Field(max_length=2000)
    person_id: int | None = None


def _require_lib() -> None:
    if not webpush.available():
        raise HTTPException(503, "web push is not available on this server")


def _who(c: Caller, authorization: str | None, person_id: int | None) -> int:
    """The person acting. The operator may name one (person_id); a signed-in person can only act for themselves."""
    if c.operator and person_id is not None:
        return person_id
    person = c.person
    if person is None and authorization and authorization.lower().startswith("bearer "):
        person = auth.verify(authorization[7:])  # with no admin token configured (development) every caller counts as operator
    if person is not None:
        if person_id is not None and person_id != person.id:
            raise HTTPException(403, "this is not your record")
        return person.id
    if c.operator:
        raise HTTPException(400, "person_id is required for the operator")
    raise HTTPException(401, "sign-in required")


@router.get("/key")
def key() -> dict:
    _require_lib()
    try:
        return {"public_key": webpush.public_key()}
    except Exception:  # noqa: BLE001 - e.g. the database is unreachable or VAPID_PRIVATE_KEY is malformed
        raise HTTPException(503, "web push keys are not available yet; try again shortly") from None


@router.post("/subscribe")
def subscribe(body: SubscribeIn, c: Caller = Depends(auth.caller), authorization: str | None = Header(default=None)) -> dict:
    _require_lib()
    pid = _who(c, authorization, body.person_id)
    if not webpush.endpoint_allowed(body.endpoint):
        raise HTTPException(422, "that is not an https push-service address from a known browser vendor")
    if not webpush.keys_valid(body.keys.p256dh, body.keys.auth):
        raise HTTPException(422, "invalid subscription keys")
    if not _subscribe_limit.allow(str(pid)):
        raise HTTPException(429, "too many subscriptions; try again later", headers={"Retry-After": "3600"})
    try:
        n = webpush.subscribe(pid, body.endpoint, body.keys.p256dh, body.keys.auth, body.user_agent or "")
    except LookupError:
        raise HTTPException(404, "person not found") from None
    return {"ok": True, "count": n}


@router.post("/unsubscribe")
def unsubscribe(body: UnsubscribeIn, c: Caller = Depends(auth.caller), authorization: str | None = Header(default=None)) -> dict:
    pid = _who(c, authorization, body.person_id)
    return {"ok": True, "count": webpush.unsubscribe(pid, body.endpoint)}


@router.post("/test")
async def test(c: Caller = Depends(auth.caller), authorization: str | None = Header(default=None)) -> dict:
    """Send this person a clearly labelled TEST notification on their subscribed browsers."""
    _require_lib()
    pid = _who(c, authorization, None)
    if not _test_limit.allow(str(pid)):
        raise HTTPException(429, "at most 3 test notifications an hour", headers={"Retry-After": "3600"})
    with session_scope() as s:
        p = s.get(Person, pid)
        if p is None:
            raise HTTPException(404, "person not found")
        lang = p.language
    sent, failed = await webpush.send_test(pid, lang)
    return {"sent": sent, "failed": failed}


@router.get("/status")
def status(c: Caller = Depends(auth.caller), authorization: str | None = Header(default=None), person_id: int | None = Query(default=None)) -> dict:
    pid = _who(c, authorization, person_id)
    n = webpush.count(pid)
    return {"subscribed": n > 0, "count": n}
