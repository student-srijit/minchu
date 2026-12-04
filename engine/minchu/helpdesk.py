"""Help requests: someone pressed "I need help", and the village volunteer sees who, where, and can call.

- One open request per person (and dependant) at a time: pressing again refreshes it instead of piling up.
- The person's phone can keep sharing its LIVE location while the request is open (latest point only, no trail).
  The location is wiped the moment the request is resolved. It is shown only to the village's volunteers and the Boss.
- Calls: the volunteer taps Call and the phone's own dialer opens with the number (a tel: link, free, their own SIM).
  Twilio is used only for the thunderstorm alert call, not for this.
- A villager can always see their village volunteers' names and numbers to call in an emergency (volunteers give their
  number when they register, and are told it is shown to villagers of their village).
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select

from .db import Dependant, HelpRequest, Person, session_scope
from .geo import haversine_km
from .household import VOLUNTEER_ROLES, HouseholdError, audit, now_utc

log = logging.getLogger("minchu.help")
REUSE_WINDOW = timedelta(hours=6)  # pressing help again within this refreshes the open request
MIN_LOCATION_GAP_S = 5  # faster updates are ignored (a phone can be chatty)
LOCATION_ONLY_WHILE_OPEN = True


def valid_coords(lat: float | None, lon: float | None) -> bool:
    return lat is not None and lon is not None and -90 <= lat <= 90 and -180 <= lon <= 180 and not (lat == 0 and lon == 0)


def open_request(s, *, village_id: int, person_id: int, dependant_id: int | None = None, alert_id: int | None = None, lat: float | None = None, lon: float | None = None, accuracy_m: float | None = None, note: str = "") -> HelpRequest:  # noqa: ANN001
    """Create the request, or refresh the one already open for this person (and dependant). Never raises on bad coordinates:
    a request without a location is still a request."""
    now = now_utc()
    r = s.scalar(
        select(HelpRequest)
        .where(HelpRequest.person_id == person_id, HelpRequest.dependant_id == dependant_id, HelpRequest.status != "resolved", HelpRequest.created_at >= now - REUSE_WINDOW)
        .order_by(HelpRequest.id.desc())
    )
    if r is None:
        r = HelpRequest(person_id=person_id, dependant_id=dependant_id, village_id=village_id, alert_id=alert_id, status="open", note=(note or "")[:300], created_at=now)
        s.add(r)
        s.flush()
        audit(s, "person", person_id, "help.open", "dependant" if dependant_id else "person", dependant_id or person_id, village_id, "")
    if valid_coords(lat, lon):
        r.lat, r.lon, r.accuracy_m, r.loc_at = round(float(lat), 5), round(float(lon), 5), accuracy_m, now
    return r


def open_for_holder(village_id: int, person_id: int, alert_id: int | None) -> None:
    """The account holder pressed help on any channel (core.respond calls this)."""
    with session_scope() as s:
        open_request(s, village_id=village_id, person_id=person_id, alert_id=alert_id)


def update_location(person_id: int, request_id: int, lat: float, lon: float, accuracy_m: float | None = None) -> dict[str, Any]:
    if not valid_coords(lat, lon):
        raise HouseholdError(422, "that is not a valid location")
    with session_scope() as s:
        r = s.get(HelpRequest, request_id)
        if r is None or r.person_id != person_id:
            raise HouseholdError(404, "help request not found")  # also the answer for someone else's request
        if r.status == "resolved":
            raise HouseholdError(409, "this request is resolved: location sharing has stopped")
        now = now_utc()
        if r.loc_at is not None and (now - r.loc_at).total_seconds() < MIN_LOCATION_GAP_S:
            return {"ok": True, "skipped": True, "status": r.status}
        r.lat, r.lon, r.accuracy_m, r.loc_at = round(float(lat), 5), round(float(lon), 5), accuracy_m, now
        return {"ok": True, "skipped": False, "status": r.status}


def _asker(s, r: HelpRequest) -> dict[str, Any]:  # noqa: ANN001
    p = s.get(Person, r.person_id)
    dep = s.get(Dependant, r.dependant_id) if r.dependant_id else None
    return {"person": {"id": p.id, "name": p.name, "phone": p.phone or "", "language": p.language} if p else None, "dependant": {"id": dep.id, "name": dep.name} if dep else None}


def request_dict(s, r: HelpRequest, core: Any = None, for_volunteer: bool = True) -> dict[str, Any]:  # noqa: ANN001
    now = now_utc()
    v = (getattr(core, "villages", {}) or {}).get(r.village_id, {})
    out: dict[str, Any] = {
        "id": r.id, "status": r.status, "created_at": r.created_at.isoformat(), "age_min": round((now - r.created_at).total_seconds() / 60, 1),
        "village_id": r.village_id, "village": v.get("name"), "alert_id": r.alert_id,
        "ack_by_name": None, "ack_at": r.ack_at.isoformat() if r.ack_at else None, "resolved_at": r.resolved_at.isoformat() if r.resolved_at else None,
    }
    if r.ack_by:
        a = s.get(Person, r.ack_by)
        out["ack_by_name"] = a.name if a else None
    if for_volunteer:
        out.update(_asker(s, r))
        out["location"] = None
        if r.lat is not None and r.lon is not None and r.status != "resolved":
            age = (now - r.loc_at).total_seconds() if r.loc_at else None
            out["location"] = {
                "lat": r.lat, "lon": r.lon, "accuracy_m": r.accuracy_m, "age_s": None if age is None else round(age),
                "live": age is not None and age < 120,
                "distance_km": round(haversine_km(r.lat, r.lon, v["lat"], v["lon"]), 1) if v else None,
                "maps_url": f"https://www.google.com/maps?q={r.lat},{r.lon}",
            }
    return out


def village_requests(s, village_id: int, status: str, core: Any = None) -> dict[str, Any]:  # noqa: ANN001
    stmt = select(HelpRequest).where(HelpRequest.village_id == village_id)
    if status == "open":
        stmt = stmt.where(HelpRequest.status != "resolved")
    elif status in ("acknowledged", "resolved"):
        stmt = stmt.where(HelpRequest.status == status)
    rows = list(s.scalars(stmt.order_by(HelpRequest.id.desc()).limit(100)))
    counts = {"open": 0, "acknowledged": 0, "resolved": 0}
    for st, n in ((x.status, 1) for x in s.scalars(select(HelpRequest).where(HelpRequest.village_id == village_id, HelpRequest.created_at >= now_utc() - timedelta(days=2)))):
        counts[st] = counts.get(st, 0) + n
    items = [request_dict(s, r, core) for r in rows]
    items.sort(key=lambda x: (x["status"] == "resolved", x["status"] == "acknowledged", -x["age_min"]))
    return {"village_id": village_id, "counts": counts, "items": items}


def volunteers_of(s, village_id: int) -> list[dict[str, Any]]:  # noqa: ANN001
    rows = s.scalars(select(Person).where(Person.village_id == village_id, Person.role.in_(list(VOLUNTEER_ROLES)), Person.is_synthetic.is_(False), Person.phone != "").order_by(Person.id))
    return [{"id": p.id, "name": p.name, "phone": p.phone} for p in rows]


def my_requests(s, person_id: int) -> list[dict[str, Any]]:  # noqa: ANN001
    rows = s.scalars(select(HelpRequest).where(HelpRequest.person_id == person_id).order_by(HelpRequest.id.desc()).limit(10))
    return [request_dict(s, r, None, for_volunteer=False) | {"sharing_location": r.status != "resolved"} for r in rows]


def acknowledge(request_id: int, by: Person | None, note: str = "") -> dict[str, Any]:
    with session_scope() as s:
        r = s.get(HelpRequest, request_id)
        if r is None:
            raise HouseholdError(404, "help request not found")
        if r.status == "open":
            r.status, r.ack_by, r.ack_at = "acknowledged", by.id if by else None, now_utc()
            audit(s, "volunteer" if by else "operator", by.id if by else None, "help.ack", "person", r.person_id, r.village_id, (note or "")[:120])
        return {"id": r.id, "status": r.status, "person_id": r.person_id, "village_id": r.village_id, "by": by.name if by else "the control room"}


def resolve(request_id: int, by: Person | None, note: str = "") -> dict[str, Any]:
    """Closes the request and WIPES the shared location."""
    with session_scope() as s:
        r = s.get(HelpRequest, request_id)
        if r is None:
            raise HouseholdError(404, "help request not found")
        if r.status != "resolved":
            r.status, r.resolved_at = "resolved", now_utc()
            r.lat = r.lon = r.accuracy_m = None
            r.loc_at = None
            audit(s, "volunteer" if by else "operator", by.id if by else None, "help.resolve", "person", r.person_id, r.village_id, (note or "")[:120])
        return {"id": r.id, "status": r.status, "person_id": r.person_id, "village_id": r.village_id}


async def notify_person(core: Any, person_id: int, text: str, data: dict[str, Any] | None = None) -> None:
    """Tell one villager (live app connection, Expo push, Telegram). Never raises."""
    from .channels import push

    with session_scope() as s:
        p = s.get(Person, person_id)
        info = None if p is None else {"push": p.push_token, "chat": p.telegram_chat_id}
    if info is None:
        return
    try:
        await core.hub.publish(f"app:{person_id}", {"type": "ops", "event": "request_update", "text": text, **(data or {})})
        if info["push"]:
            await push.send_push([info["push"]], "Minchu", text[:180], {"type": "request_update", **(data or {})})
        if info["chat"] and getattr(core, "telegram", None) is not None:
            await core.telegram.send(info["chat"], text)
    except Exception as exc:  # noqa: BLE001
        log.warning("could not notify person %s: %r", person_id, exc)
