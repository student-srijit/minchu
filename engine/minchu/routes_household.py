"""Household and individual-safety endpoints. Registered by main.create_app.

Villager (Bearer person token), their own household only:
  GET    /api/me/household                    holder + dependants + each one's status for the current incident
  POST   /api/me/dependants                   add a dependant (no login, no phone needed)
  PATCH  /api/me/dependants/{id}              edit
  DELETE /api/me/dependants/{id}?confirm=     soft-remove (history kept; guarded while an alert is live)
  POST   /api/me/safety                       {subject:'self'|<dependant id>, status:'safe'|'help'}: one person at a time
  POST   /api/me/safety/family                {ids?:[...], all?:bool}: confirm several dependants safe, each recorded separately
Volunteer of that village, or the Boss (operator token):
  GET    /api/households?village_id=          every household with every individual's status
  POST   /api/dependants/{id}/verify          a volunteer checked in person (kept apart from the household's claim)
  POST   /api/people/{pid}/verify             the same for an account holder
  POST   /api/field-notes, GET /api/field-notes   notes, assistance given, escalation to the Boss
  GET    /api/dependants/{id}/history         every record about one person, newest first
Boss only:
  GET    /api/ops/individuals                 counts of individuals, with drill-down district > taluk > village > household
  POST   /api/dependants/{id}/transfer        move a dependant to another household (history kept)
  GET    /api/audit                           who changed what
"""

from __future__ import annotations

from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select

from . import api, auth, helpdesk, household
from .auth import Caller
from .db import AuditLog, Dependant, FieldNote, Person, session_scope

router = APIRouter()


def _core():
    return api.core


def _guard(fn, *a, **kw):  # noqa: ANN001, ANN002, ANN003
    try:
        return fn(*a, **kw)
    except household.HouseholdError as exc:
        raise HTTPException(exc.status, exc.detail) from None


def _me(c: Caller) -> int:
    if c.person is None:
        raise HTTPException(401, "sign-in required")
    return c.person.id


# ----------------------------------------------------------------------------------------------- villager
class DependantIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    age_years: int | None = Field(default=None, ge=0, le=120)
    dob: date | None = None
    relationship: str = "other"
    phone_access: str = "none"
    notes: str = Field(default="", max_length=300)


class DependantPatch(BaseModel):
    name: str | None = Field(default=None, max_length=80)
    age_years: int | None = Field(default=None, ge=0, le=120)
    dob: date | None = None
    relationship: str | None = None
    phone_access: str | None = None
    notes: str | None = Field(default=None, max_length=300)


@router.get("/api/me/household")
def my_household(alert_id: int | None = None, c: Caller = Depends(auth.caller)) -> dict:
    pid = _me(c)
    with session_scope() as s:
        owner = s.get(Person, pid)
        a = _guard(household.incident_for_village, s, owner.village_id, alert_id)
        return household.household_view(s, owner, a, _core())


@router.post("/api/me/dependants")
def add_dependant(body: DependantIn, c: Caller = Depends(auth.caller)) -> dict:
    return _guard(household.add_dependant, _me(c), name=body.name, age_years=body.age_years, dob=body.dob, relationship=body.relationship, phone_access=body.phone_access, notes=body.notes)


@router.patch("/api/me/dependants/{dep_id}")
def edit_dependant(dep_id: int, body: DependantPatch, c: Caller = Depends(auth.caller)) -> dict:
    return _guard(household.update_dependant, _me(c), dep_id, body.model_dump(exclude_unset=True))


@router.delete("/api/me/dependants/{dep_id}")
def remove_dependant(dep_id: int, confirm: bool = False, reason: str = "", c: Caller = Depends(auth.caller)) -> dict:
    return _guard(household.remove_dependant, _me(c), dep_id, confirm=confirm, reason=reason)


class SafetyIn(BaseModel):
    subject: Literal["self"] | int = "self"
    status: Literal["safe", "help"]
    alert_id: int | None = None
    note: str = Field(default="", max_length=300)
    # the phone's location when help is pressed; the volunteer sees it, and the app can keep it live (see routes_help)
    lat: float | None = Field(default=None, ge=-90, le=90)
    lon: float | None = Field(default=None, ge=-180, le=180)
    accuracy_m: float | None = Field(default=None, ge=0, le=100000)


class FamilyIn(BaseModel):
    ids: list[int] = []
    all: bool = False
    alert_id: int | None = None


@router.post("/api/me/safety")
async def report_safety(body: SafetyIn, c: Caller = Depends(auth.caller)) -> dict:
    """One person at a time. 'self' is the account holder (through the same path as every other channel); a number is a
    dependant, recorded as reported by the account holder: never as verified, never copied to anyone else."""
    pid = _me(c)
    core = _core()
    with session_scope() as s:
        owner = s.get(Person, pid)
        vid, holder_name = owner.village_id, owner.name
        a = _guard(household.incident_for_village, s, vid, body.alert_id)
        if a is None:
            raise HTTPException(409, "there is no recent lightning alert for your village")
        aid = a.id
    if body.subject == "self":
        if not await core.mark_person(aid, pid, body.status, by="app"):
            with session_scope() as s:
                household.record(s, alert=s.get(household.Alert, aid), subject_type="person", subject_id=pid, status=body.status, source="app", verification="self_reported", reported_by=pid, owner_id=pid, note=body.note)
            if body.status == "help":
                await household.announce_help(core, village_id=vid, who=holder_name, holder=holder_name, dependant=False, alert_id=aid)
        rid = None
        if body.status == "help":
            with session_scope() as s:
                rid = helpdesk.open_request(s, village_id=vid, person_id=pid, alert_id=aid, lat=body.lat, lon=body.lon, accuracy_m=body.accuracy_m, note=body.note).id
        with session_scope() as s:
            return {"subject": "self", "alert_id": aid, "request_id": rid, "status": household.status_of(s, aid, "person", pid)}
    res = _guard(household.report_for_dependants, pid, [(int(body.subject), body.status)], source="app", alert_id=aid, note=body.note)
    if body.status == "help":
        await household.announce_help(core, village_id=vid, who=res["recorded"][0]["name"], holder=holder_name, dependant=True, alert_id=aid)
    rid = None
    if body.status == "help":
        with session_scope() as s:
            rid = helpdesk.open_request(s, village_id=vid, person_id=pid, dependant_id=int(body.subject), alert_id=aid, lat=body.lat, lon=body.lon, accuracy_m=body.accuracy_m, note=body.note).id
    with session_scope() as s:
        return {"subject": int(body.subject), "alert_id": aid, "request_id": rid, "status": household.status_of(s, aid, "dependant", int(body.subject))}


@router.post("/api/me/safety/family")
def report_family_safe(body: FamilyIn, c: Caller = Depends(auth.caller)) -> dict:
    """Confirm several dependants safe in one step. Each gets its own record (reported by the account holder)."""
    pid = _me(c)
    with session_scope() as s:
        ids = [d.id for d in household.active_dependants(s, pid)] if body.all else list(dict.fromkeys(body.ids))
    if not ids:
        raise HTTPException(422, "choose who is safe, or all")
    res = _guard(household.report_for_dependants, pid, [(i, "safe") for i in ids], source="app", alert_id=body.alert_id)
    return {"alert_id": res["alert_id"], "recorded": res["recorded"]}


# ----------------------------------------------------------------------------------------------- volunteer / Boss
def _village_access(c: Caller, village_id: int) -> None:
    if c.operator:
        return
    if c.person is None:
        raise HTTPException(401, "sign-in required")
    if not household.can_act_in_village(c.person, False, village_id):
        raise HTTPException(403, "only the volunteer of this village or the Boss can do this")


@router.get("/api/households")
def households(village_id: int | None = None, status: Literal["", "safe", "help", "unconfirmed"] = "", q: str = "", c: Caller = Depends(auth.caller)) -> dict:
    if village_id is None:
        if c.person is None or c.operator:
            raise HTTPException(422, "village_id is required")
        village_id = c.person.village_id
    if village_id not in _core().villages:
        raise HTTPException(404, "unknown village")
    _village_access(c, village_id)
    with session_scope() as s:
        a = household.incident_for_village(s, village_id)
        return household.households_for_village(s, village_id, a, _core(), q=q, status=status)


class VerifyIn(BaseModel):
    status: Literal["safe", "help"]
    note: str = Field(default="", max_length=300)
    alert_id: int | None = None


async def _verified(subject_type: str, subject_id: int, body: VerifyIn, c: Caller) -> dict:
    with session_scope() as s:
        if subject_type == "dependant":
            row = s.get(Dependant, subject_id)
            village_id = row.village_id if row else None
        else:
            row = s.get(Person, subject_id)
            village_id = row.village_id if row else None
    if village_id is None:
        raise HTTPException(404, "not found")
    _village_access(c, village_id)
    res = _guard(household.verify, subject_type, subject_id, status=body.status, by_person_id=None if c.operator else c.person.id, by_role="operator" if c.operator else "volunteer", alert_id=body.alert_id, note=body.note)
    if body.status == "help":
        core = _core()
        v = core.villages.get(village_id, {})
        await core.emit("help", f"🆘 Volunteer confirmed in person: someone needs help · {v.get('name')}", "critical", village_id, {"subject_type": subject_type, "subject_id": subject_id})
    return res


@router.post("/api/dependants/{dep_id}/verify")
async def verify_dependant(dep_id: int, body: VerifyIn, c: Caller = Depends(auth.caller)) -> dict:
    return await _verified("dependant", dep_id, body, c)


@router.post("/api/people/{pid}/verify")
async def verify_person(pid: int, body: VerifyIn, c: Caller = Depends(auth.caller)) -> dict:
    return await _verified("person", pid, body, c)


class NoteIn(BaseModel):
    subject_type: Literal["person", "dependant"]
    subject_id: int
    kind: Literal["note", "assistance", "escalation"] = "note"
    text: str = Field(min_length=1, max_length=500)
    alert_id: int | None = None


def _subject_village(subject_type: str, subject_id: int) -> int:
    with session_scope() as s:
        row = s.get(Dependant if subject_type == "dependant" else Person, subject_id)
        if row is None:
            raise HTTPException(404, "not found")
        return row.village_id


@router.post("/api/field-notes")
async def add_field_note(body: NoteIn, c: Caller = Depends(auth.caller)) -> dict:
    vid = _subject_village(body.subject_type, body.subject_id)
    _village_access(c, vid)
    n = _guard(household.add_note, village_id=vid, subject_type=body.subject_type, subject_id=body.subject_id, kind=body.kind, text=body.text,
               by_person_id=None if c.operator else c.person.id, by_role="operator" if c.operator else "volunteer", alert_id=body.alert_id)
    if body.kind == "escalation":
        core = _core()
        v = core.villages.get(vid, {})
        await core.emit("escalation", f"⬆️ Volunteer escalated a case to the Boss · {v.get('name')}, {v.get('taluk')}: {body.text[:120]}", "critical", vid, {"subject_type": body.subject_type, "subject_id": body.subject_id})
    return n


@router.get("/api/field-notes")
def list_field_notes(subject_type: Literal["person", "dependant"], subject_id: int, c: Caller = Depends(auth.caller)) -> list[dict]:
    vid = _subject_village(subject_type, subject_id)
    _village_access(c, vid)
    with session_scope() as s:
        rows = s.scalars(select(FieldNote).where(FieldNote.subject_type == subject_type, FieldNote.subject_id == subject_id).order_by(FieldNote.id.desc()).limit(100))
        return [{"id": n.id, "kind": n.kind, "text": n.text, "by_role": n.by_role, "alert_id": n.alert_id, "created_at": n.created_at.isoformat()} for n in rows]


@router.get("/api/dependants/{dep_id}/history")
def dependant_history(dep_id: int, c: Caller = Depends(auth.caller)) -> dict:
    with session_scope() as s:
        d = s.get(Dependant, dep_id)
        if d is None:
            raise HTTPException(404, "not found")
        owner, vid = d.owner_person_id, d.village_id
        if not (c.operator or (c.person is not None and c.person.id == owner)):
            _village_access(c, vid)
        return {"dependant": household.dependant_dict(d), "records": household.history(s, "dependant", dep_id)}


# ----------------------------------------------------------------------------------------------- Boss
class TransferIn(BaseModel):
    to_owner_person_id: int


@router.post("/api/dependants/{dep_id}/transfer")
def transfer(dep_id: int, body: TransferIn, c: Caller = Depends(auth.caller)) -> dict:
    auth.require_operator(c)
    return _guard(household.transfer_dependant, dep_id, body.to_owner_person_id)


@router.get("/api/ops/individuals")
def individuals(district: str = "", taluk: str = "", village_id: int | None = None, c: Caller = Depends(auth.caller)) -> dict:
    auth.require_operator(c)
    with session_scope() as s:
        out = household.individuals_summary(s, _core(), district=district, taluk=taluk, village_id=village_id)
        if village_id is not None:
            if village_id not in _core().villages:
                raise HTTPException(404, "unknown village")
            a = household.incident_for_village(s, village_id)
            out["households"] = household.households_for_village(s, village_id, a, _core())["households"]
        return out


@router.get("/api/audit")
def audit_log(limit: int = Query(100, le=500), action: str = "", c: Caller = Depends(auth.caller)) -> list[dict]:
    auth.require_operator(c)
    with session_scope() as s:
        stmt = select(AuditLog).order_by(AuditLog.id.desc()).limit(limit)
        if action:
            stmt = select(AuditLog).where(AuditLog.action.like(f"{action}%")).order_by(AuditLog.id.desc()).limit(limit)
        return [{"id": r.id, "ts": r.ts.isoformat(), "actor_type": r.actor_type, "actor_id": r.actor_id, "action": r.action, "subject_type": r.subject_type, "subject_id": r.subject_id, "village_id": r.village_id, "detail": r.detail} for r in s.scalars(stmt)]
