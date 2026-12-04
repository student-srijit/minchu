"""Help requests, live location and the emergency call options. Registered by main.create_app.

Villager (Bearer person token):
  GET  /api/me/volunteers                      my village volunteers' names and numbers (to call in an emergency)
  GET  /api/me/help                            my own help requests and who has seen them
  POST /api/me/help/{id}/location              keep sharing my live location while the request is open
  GET  /api/nearby-villages?lat=&lon=            the villages closest to a point (use my location); PATCH /api/me/village changes mine
Volunteer of that village, or the Boss (operator token + ?village_id=):
  GET  /api/village/help?status=open|all       the inbox: who, where (latest shared location), how long ago
  POST /api/village/help/{id}/ack              "I have seen it and I am coming" (the person is told)
  POST /api/village/help/{id}/resolve          closes it and WIPES the shared location
  POST /api/village/help/{id}/call             Twilio free trial: ring me, then connect me (approved demo numbers only)
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select

from . import api, auth, helpdesk, household
from .auth import Caller
from .db import HelpRequest, Person, session_scope

router = APIRouter()


def _guard(fn, *a, **kw):  # noqa: ANN001, ANN002, ANN003
    try:
        return fn(*a, **kw)
    except household.HouseholdError as exc:
        raise HTTPException(exc.status, exc.detail) from None


def _me(c: Caller) -> Person:
    if c.person is None:
        raise HTTPException(401, "sign-in required")
    return c.person


@router.get("/api/me/volunteers")
def my_volunteers(c: Caller = Depends(auth.caller)) -> dict:
    p = _me(c)
    with session_scope() as s:
        return {"village_id": p.village_id, "volunteers": helpdesk.volunteers_of(s, p.village_id)}


@router.get("/api/me/help")
def my_help(c: Caller = Depends(auth.caller)) -> dict:
    p = _me(c)
    with session_scope() as s:
        return {"items": helpdesk.my_requests(s, p.id)}


class LocationIn(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    accuracy_m: float | None = Field(default=None, ge=0, le=100000)


@router.post("/api/me/help/{rid}/location")
def share_location(rid: int, body: LocationIn, c: Caller = Depends(auth.caller)) -> dict:
    return _guard(helpdesk.update_location, _me(c).id, rid, body.lat, body.lon, body.accuracy_m)


# ----------------------------------------------------------------------------------------------- volunteer / Boss
def _village_of(c: Caller, village_id: int | None) -> int:
    if village_id is None:
        if c.person is None or c.operator:
            raise HTTPException(422, "village_id is required")
        village_id = c.person.village_id
    if village_id not in api.core.villages:
        raise HTTPException(404, "unknown village")
    if not household.can_act_in_village(c.person, c.operator, village_id):
        if c.person is None and not c.operator:
            raise HTTPException(401, "sign-in required")
        raise HTTPException(403, "only the volunteer of this village or the Boss can see this")
    return village_id


def _request_village(rid: int) -> int:
    with session_scope() as s:
        r = s.get(HelpRequest, rid)
        if r is None:
            raise HTTPException(404, "help request not found")
        return r.village_id


@router.get("/api/village/help")
def village_help(village_id: int | None = None, status: Literal["open", "acknowledged", "resolved", "all"] = "open", c: Caller = Depends(auth.caller)) -> dict:
    vid = _village_of(c, village_id)
    with session_scope() as s:
        return helpdesk.village_requests(s, vid, status, api.core)


class NoteIn(BaseModel):
    note: str = Field(default="", max_length=300)


@router.post("/api/village/help/{rid}/ack")
async def ack(rid: int, body: NoteIn, c: Caller = Depends(auth.caller)) -> dict:
    _village_of(c, _request_village(rid))
    r = _guard(helpdesk.acknowledge, rid, None if c.operator else c.person, body.note)
    await helpdesk.notify_person(api.core, r["person_id"], f"Your village volunteer {r['by']} has seen your help request and is coming.", {"request_id": rid})
    return r


@router.post("/api/village/help/{rid}/resolve")
async def resolve(rid: int, body: NoteIn, c: Caller = Depends(auth.caller)) -> dict:
    _village_of(c, _request_village(rid))
    r = _guard(helpdesk.resolve, rid, None if c.operator else c.person, body.note)
    await helpdesk.notify_person(api.core, r["person_id"], "Your help request was closed. Stay safe. If you still need help call 112.", {"request_id": rid})
    return r


# ----------------------------------------------------------------------------------- location: villages near me, changing village
@router.get("/api/nearby-villages")
def villages_near(lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180), limit: int = 5) -> list[dict]:
    """The villages closest to a point (for 'use my location'). Public: it says nothing about any person."""
    from .geo import haversine_km

    rows = sorted(
        ((haversine_km(lat, lon, v["lat"], v["lon"]), v) for v in api.core.villages.values()),
        key=lambda x: x[0],
    )[: max(1, min(limit, 10))]
    return [{"id": v["id"], "name": v["name"], "name_kn": v.get("name_kn", ""), "taluk": v["taluk"], "district": v["district"], "distance_km": round(d, 1)} for d, v in rows]


class VillageChange(BaseModel):
    village_id: int
    lat: float | None = Field(default=None, ge=-90, le=90)
    lon: float | None = Field(default=None, ge=-180, le=180)
    confirm_other: bool = False  # "I am choosing a village that is not where I am now"


@router.patch("/api/me/village")
def change_village(body: VillageChange, c: Caller = Depends(auth.caller)) -> dict:
    """Move my account (and my dependants) to another village. If my phone says I am far from it, I must confirm."""
    from .db import Dependant, Household
    from .geo import haversine_km

    p = _me(c)
    v = api.core.villages.get(body.village_id)
    if v is None:
        raise HTTPException(404, "unknown village")
    dist = near = None
    if body.lat is not None and body.lon is not None:
        dist = round(haversine_km(body.lat, body.lon, v["lat"], v["lon"]), 1)
        near = dist <= 20.0
        if not near and not body.confirm_other:
            raise HTTPException(409, f"This village is about {dist:.0f} km from where you are. Choose a nearer village, or confirm that you mean another place.")
    with session_scope() as s:
        row = s.get(Person, p.id)
        old = row.village_id
        row.village_id, row.location_verified, row.reg_distance_km = body.village_id, near, dist
        for d in s.scalars(select(Dependant).where(Dependant.owner_person_id == p.id)):
            d.village_id = body.village_id  # the family stays with the account
        h = s.scalar(select(household.Household).where(household.Household.owner_person_id == p.id))
        if h is not None:
            h.village_id = body.village_id
        household.audit(s, "person", p.id, "person.move", "person", p.id, body.village_id, f"from village {old}")
        out = row.to_dict()
    out["village"], out["village_kn"], out["taluk"] = v["name"], v.get("name_kn", ""), v["taluk"]
    return out
