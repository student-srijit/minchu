"""Households, dependants and individual safety tracking.

A registered Villager (an account holder) can have dependants: children, older relatives, anyone who has no phone or no
login. A dependant is not a fake user. It is a person row of its own (table `dependants`) linked to the account holder's
household, with its own id.

Safety is tracked per INDIVIDUAL per INCIDENT (an incident is an alert). Every report is an append-only row in
`safety_records` with who reported it and how it was verified, so nothing is ever overwritten: a household's claim and a
volunteer's own check both stay on record. The holder's own answers still go through the existing Delivery/respond path
(core.respond); this module mirrors them into the same history, it does not replace that system.

Current status of one person in one incident (labels, safety first):
  VOLUNTEER_VERIFIED_NEEDS_HELP  a volunteer checked in person and they need help (stays until a volunteer verifies safe)
  NEED_HELP                      self or household reported help, and no later volunteer verification says otherwise
  VOLUNTEER_VERIFIED_SAFE        a volunteer checked in person and they are safe
  SELF_REPORTED_SAFE             the person said so themselves (account holders only)
  REPORTED_SAFE_BY_ACCOUNT_HOLDER  the account holder said so for them (never shown as independently verified)
  UNCONFIRMED                    nobody has said anything yet
The account holder saying "I am safe" never marks a dependant safe.
"""

from __future__ import annotations

import logging
import re
from datetime import date, datetime, timedelta
from types import SimpleNamespace
from typing import Any

from sqlalchemy import select

from .db import Alert, AuditLog, Delivery, Dependant, FieldNote, Household, Person, SafetyRecord, session_scope

log = logging.getLogger("minchu.household")

UNCONFIRMED = "UNCONFIRMED"
SELF_SAFE = "SELF_REPORTED_SAFE"
HOUSEHOLD_SAFE = "REPORTED_SAFE_BY_ACCOUNT_HOLDER"
NEED_HELP = "NEED_HELP"
VERIFIED_SAFE = "VOLUNTEER_VERIFIED_SAFE"
VERIFIED_HELP = "VOLUNTEER_VERIFIED_NEEDS_HELP"
ALL_STATUSES = (SELF_SAFE, HOUSEHOLD_SAFE, NEED_HELP, UNCONFIRMED, VERIFIED_SAFE, VERIFIED_HELP)

RELATIONSHIPS = ("child", "parent", "grandparent", "spouse", "sibling", "relative", "other")
PHONE_ACCESS = ("none", "basic", "smartphone")
MAX_DEPENDANTS = 15  # per household: a sanity cap, not a policy
INCIDENT_WINDOW = timedelta(hours=24)  # late confirmations ("the children are safe now") still count against the incident
VOLUNTEER_ROLES = {"volunteer", "officer"}
# `via` values that mean the person (or their phone) answered; anything else (volunteer:12, officer (dashboard)) is a check by a helper
SELF_VIA = {"app", "sms", "telegram", "ivr", "phone-simulator", "webpush", "self", "web"}


class HouseholdError(Exception):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(detail)
        self.status, self.detail = status, detail


# ------------------------------------------------------------------------------------------------ small helpers
def now_utc() -> datetime:
    return datetime.utcnow()


def clean_name(value: str) -> str:
    v = re.sub(r"[\x00-\x1f\x7f]", "", value or "")
    return re.sub(r"\s+", " ", v).strip()


def name_key(value: str) -> str:
    return clean_name(value).casefold()[:80]


def label_to_status(label: str) -> str:
    """'safe' | 'help' | 'unconfirmed' for counting."""
    return "help" if label in (NEED_HELP, VERIFIED_HELP) else ("unconfirmed" if label == UNCONFIRMED else "safe")


def audit(s, actor_type: str, actor_id: int | None, action: str, subject_type: str = "", subject_id: int | None = None, village_id: int | None = None, detail: str = "") -> None:  # noqa: ANN001
    s.add(AuditLog(ts=now_utc(), actor_type=actor_type, actor_id=actor_id, action=action, subject_type=subject_type, subject_id=subject_id, village_id=village_id, detail=detail[:300]))


def age_of(d: Dependant, today: date | None = None) -> int | None:
    today = today or date.today()
    if d.dob:
        return max(0, today.year - d.dob.year - ((today.month, today.day) < (d.dob.month, d.dob.day)))
    if d.age_years is not None:
        base = d.age_recorded_on or today
        return d.age_years + max(0, today.year - base.year - ((today.month, today.day) < (base.month, base.day)))
    return None


def dependant_dict(d: Dependant, seq: int | None = None) -> dict[str, Any]:
    return {
        "id": d.id,
        "seq": seq,
        "name": d.name,
        "age": age_of(d),
        "dob": d.dob.isoformat() if d.dob else None,
        "relationship": d.relationship,
        "phone_access": d.phone_access,
        "notes": d.notes,
        "active": d.active,
        "household_id": d.household_id,
        "owner_person_id": d.owner_person_id,
        "village_id": d.village_id,
        "created_at": d.created_at.isoformat() if d.created_at else None,
    }


# ------------------------------------------------------------------------------------------------ status resolution
def resolve(records: list[Any]) -> tuple[str, Any, Any]:
    """(label, latest self/household record, latest volunteer record) from one person's records for one incident."""
    recs = sorted(records, key=lambda r: r.id)
    lr = next((r for r in reversed(recs) if r.verification != "volunteer_verified"), None)
    lv = next((r for r in reversed(recs) if r.verification == "volunteer_verified"), None)
    if lv is not None and lv.status == "help":
        return VERIFIED_HELP, lr, lv
    if lr is not None and lr.status == "help" and (lv is None or lr.id > lv.id):
        return NEED_HELP, lr, lv
    if lv is not None and lv.status == "safe":
        return VERIFIED_SAFE, lr, lv
    if lr is not None and lr.status == "safe":
        return (SELF_SAFE if lr.verification == "self_reported" else HOUSEHOLD_SAFE), lr, lv
    return UNCONFIRMED, lr, lv


def _holder_fallback(s, alert_id: int, pid: int) -> Any | None:  # noqa: ANN001
    """The holder's answer as the existing alert system stored it, for answers that predate the history table."""
    d = s.scalar(select(Delivery).where(Delivery.alert_id == alert_id, Delivery.person_id == pid, Delivery.kind == "alert", Delivery.status.in_(["confirmed", "help"])).order_by(Delivery.id.desc()))
    if d is None:
        return None
    via = (d.resolved_by or d.channel or "").split(" (")[0]
    ver = "self_reported" if via in SELF_VIA or not via else "volunteer_verified"
    return SimpleNamespace(id=0, status="safe" if d.status == "confirmed" else "help", verification=ver, source=via or d.channel, reported_by_person_id=pid, created_at=d.responded_at or d.updated_at, note="")


def status_of(s, alert_id: int | None, subject_type: str, subject_id: int) -> dict[str, Any]:  # noqa: ANN001
    """The current status of one person in one incident, with how it is known."""
    if alert_id is None:
        return _status_dict(UNCONFIRMED, None, None, 0)
    recs = list(s.scalars(select(SafetyRecord).where(SafetyRecord.alert_id == alert_id, SafetyRecord.subject_type == subject_type, SafetyRecord.subject_id == subject_id)))
    if subject_type == "person" and not recs:
        fb = _holder_fallback(s, alert_id, subject_id)
        if fb is not None:
            recs = [fb]
    label, lr, lv = resolve(recs)
    return _status_dict(label, lr, lv, len(recs))


def _status_dict(label: str, lr: Any, lv: Any, n: int) -> dict[str, Any]:
    top = lv if label in (VERIFIED_HELP, VERIFIED_SAFE) else lr
    return {
        "label": label,
        "status": label_to_status(label),
        "verification": top.verification if top else None,
        "source": top.source if top else None,
        "reported_by_person_id": top.reported_by_person_id if top else None,
        "at": top.created_at.isoformat() if top and top.created_at else None,
        "note": (top.note if top else "") or "",
        "reported_label": None if lr is None else ("NEED_HELP" if lr.status == "help" else (SELF_SAFE if lr.verification == "self_reported" else HOUSEHOLD_SAFE)),
        "verified_label": None if lv is None else (VERIFIED_HELP if lv.status == "help" else VERIFIED_SAFE),
        "records": n,
    }


# ------------------------------------------------------------------------------------------------ incidents
def incident_for_village(s, village_id: int, alert_id: int | None = None, now: datetime | None = None) -> Alert | None:  # noqa: ANN001
    """The alert a report belongs to. An explicit alert id must be this village's and recent; otherwise the active
    warning/danger alert; otherwise the latest warning/danger alert of the last 24 hours (late confirmations)."""
    now = now or now_utc()
    if alert_id is not None:
        a = s.get(Alert, alert_id)
        if a is None or a.village_id != village_id:
            raise HouseholdError(404, "that alert is not in your village")
        if a.status != "active" and a.ts < now - INCIDENT_WINDOW:
            raise HouseholdError(409, "that alert ended more than 24 hours ago")
        return a
    base = select(Alert).where(Alert.village_id == village_id, Alert.level.in_(["warning", "danger"]))
    a = s.scalar(base.where(Alert.status == "active").order_by(Alert.id.desc()))
    if a is None:
        a = s.scalar(base.where(Alert.ts >= now - INCIDENT_WINDOW).order_by(Alert.id.desc()))
    return a


def incident_dict(a: Alert | None, core: Any = None) -> dict[str, Any] | None:
    if a is None:
        return None
    v = (getattr(core, "villages", {}) or {}).get(a.village_id, {})
    return {"alert_id": a.id, "level": a.level, "status": a.status, "village_id": a.village_id, "village": v.get("name"), "ts": a.ts.isoformat()}


# ------------------------------------------------------------------------------------------------ dependants
def _validate(name: str, age_years: int | None, dob: date | None, relationship: str, phone_access: str, notes: str) -> None:
    if not (1 <= len(clean_name(name)) <= 80):
        raise HouseholdError(422, "name is required (1 to 80 characters)")
    if dob is None and age_years is None:
        raise HouseholdError(422, "give an age or a date of birth")
    if age_years is not None and not (0 <= age_years <= 120):
        raise HouseholdError(422, "age must be between 0 and 120")
    if dob is not None and not (date.today() - timedelta(days=366 * 120) <= dob <= date.today()):
        raise HouseholdError(422, "date of birth is not valid")
    if relationship not in RELATIONSHIPS:
        raise HouseholdError(422, f"relationship must be one of {', '.join(RELATIONSHIPS)}")
    if phone_access not in PHONE_ACCESS:
        raise HouseholdError(422, f"phone access must be one of {', '.join(PHONE_ACCESS)}")
    if len(notes or "") > 300:
        raise HouseholdError(422, "notes are limited to 300 characters")


def _household(s, owner: Person) -> Household:  # noqa: ANN001
    h = s.scalar(select(Household).where(Household.owner_person_id == owner.id))
    if h is None:
        h = Household(owner_person_id=owner.id, village_id=owner.village_id)
        s.add(h)
        s.flush()
    return h


def _same_person(d: Dependant, name: str, dob: date | None, age_years: int | None) -> bool:
    """Probably the same person: same name and a compatible age (an unknown age is compatible with anything)."""
    if d.name_key != name_key(name):
        return False
    if dob and d.dob:
        return dob == d.dob
    ea, na = age_of(d), (age_years if age_years is not None else (age_of(SimpleNamespace(dob=dob, age_years=None, age_recorded_on=None)) if dob else None))
    return ea is None or na is None or abs(ea - na) <= 1


def active_dependants(s, owner_id: int) -> list[Dependant]:  # noqa: ANN001
    return list(s.scalars(select(Dependant).where(Dependant.owner_person_id == owner_id, Dependant.active.is_(True)).order_by(Dependant.id)))


def add_dependant(owner_id: int, *, name: str, age_years: int | None = None, dob: date | None = None, relationship: str = "other", phone_access: str = "none", notes: str = "", actor_type: str = "person") -> dict[str, Any]:
    _validate(name, age_years, dob, relationship, phone_access, notes)
    with session_scope() as s:
        owner = s.get(Person, owner_id)
        if owner is None or owner.is_synthetic:
            raise HouseholdError(404, "account not found")
        deps = active_dependants(s, owner_id)
        if len(deps) >= MAX_DEPENDANTS:
            raise HouseholdError(409, f"a household can have at most {MAX_DEPENDANTS} dependants")
        if any(_same_person(d, name, dob, age_years) for d in deps):
            raise HouseholdError(409, "this person is already in your household")
        h = _household(s, owner)
        d = Dependant(
            household_id=h.id, owner_person_id=owner_id, village_id=owner.village_id, name=clean_name(name), name_key=name_key(name), dob=dob,
            age_years=age_years if dob is None else None, age_recorded_on=date.today() if (dob is None and age_years is not None) else None,
            relationship=relationship, phone_access=phone_access, notes=(notes or "").strip()[:300], active=True,
        )
        s.add(d)
        s.flush()
        audit(s, actor_type, owner_id, "dependant.create", "dependant", d.id, owner.village_id, f"relationship={relationship} phone_access={phone_access}")
        return dependant_dict(d, seq=len(deps) + 1)


def update_dependant(owner_id: int, dep_id: int, changes: dict[str, Any], actor_type: str = "person") -> dict[str, Any]:
    with session_scope() as s:
        d = s.get(Dependant, dep_id)
        if d is None or d.owner_person_id != owner_id or not d.active:
            raise HouseholdError(404, "dependant not found")  # also the answer for someone else's dependant: no hint that it exists
        merged = {
            "name": changes.get("name", d.name),
            "age_years": changes["age_years"] if "age_years" in changes else d.age_years,
            "dob": changes["dob"] if "dob" in changes else d.dob,
            "relationship": changes.get("relationship", d.relationship),
            "phone_access": changes.get("phone_access", d.phone_access),
            "notes": changes.get("notes", d.notes),
        }
        if "age_years" in changes and changes["age_years"] is not None and "dob" not in changes:
            merged["dob"] = None
        _validate(merged["name"], merged["age_years"], merged["dob"], merged["relationship"], merged["phone_access"], merged["notes"])
        for other in active_dependants(s, owner_id):
            if other.id != d.id and _same_person(other, merged["name"], merged["dob"], merged["age_years"]):
                raise HouseholdError(409, "this person is already in your household")
        d.name, d.name_key = clean_name(merged["name"]), name_key(merged["name"])
        d.dob = merged["dob"]
        d.age_years = merged["age_years"] if merged["dob"] is None else None
        d.age_recorded_on = date.today() if (merged["dob"] is None and merged["age_years"] is not None and ("age_years" in changes)) else (d.age_recorded_on if merged["dob"] is None else None)
        d.relationship, d.phone_access, d.notes = merged["relationship"], merged["phone_access"], (merged["notes"] or "").strip()[:300]
        d.updated_at = now_utc()
        audit(s, actor_type, owner_id, "dependant.update", "dependant", d.id, d.village_id, "fields=" + ",".join(sorted(changes)))
        return dependant_dict(d)


def remove_dependant(owner_id: int, dep_id: int, *, confirm: bool = False, reason: str = "", now: datetime | None = None, actor_type: str = "person") -> dict[str, Any]:
    """Soft-remove: the row and every safety record stay. While an incident is open, removal needs confirm=True, and is
    refused outright for someone currently reported as needing help (that case must be resolved, not hidden)."""
    with session_scope() as s:
        d = s.get(Dependant, dep_id)
        if d is None or d.owner_person_id != owner_id or not d.active:
            raise HouseholdError(404, "dependant not found")
        a = incident_for_village(s, d.village_id, None, now)
        if a is not None and a.status == "active":
            st = status_of(s, a.id, "dependant", d.id)["label"]
            if st in (NEED_HELP, VERIFIED_HELP):
                raise HouseholdError(409, "this person is reported as needing help in a live alert: ask your village volunteer to resolve it first")
            if not confirm:
                raise HouseholdError(409, "a lightning alert is active in your village: confirm to remove this person anyway")
        d.active = False
        d.removed_at = now_utc()
        d.removed_reason = clean_name(reason)[:120]
        audit(s, actor_type, owner_id, "dependant.remove", "dependant", d.id, d.village_id, d.removed_reason)
        return {"ok": True, "id": d.id, "history_kept": True}


def transfer_dependant(dep_id: int, to_owner_id: int, actor_id: int | None = None) -> dict[str, Any]:
    """Operator only (the other household has to agree out of band). The dependant keeps their id and all history;
    every record already carries the account holder it was filed under."""
    with session_scope() as s:
        d = s.get(Dependant, dep_id)
        if d is None or not d.active:
            raise HouseholdError(404, "dependant not found")
        new_owner = s.get(Person, to_owner_id)
        if new_owner is None or new_owner.is_synthetic:
            raise HouseholdError(404, "new account holder not found")
        if new_owner.id == d.owner_person_id:
            raise HouseholdError(409, "already in that household")
        if any(_same_person(x, d.name, d.dob, d.age_years) for x in active_dependants(s, new_owner.id)):
            raise HouseholdError(409, "that household already has this person")
        old = d.owner_person_id
        h = _household(s, new_owner)
        d.household_id, d.owner_person_id, d.village_id, d.updated_at = h.id, new_owner.id, new_owner.village_id, now_utc()
        audit(s, "operator", actor_id, "dependant.transfer", "dependant", d.id, new_owner.village_id, f"from_owner={old} to_owner={new_owner.id}")
        return dependant_dict(d)


# ------------------------------------------------------------------------------------------------ recording safety
def record(s, *, alert: Alert, subject_type: str, subject_id: int, status: str, source: str, verification: str, reported_by: int | None, owner_id: int | None, note: str = "", external_id: str | None = None, actor_type: str = "person") -> SafetyRecord:  # noqa: ANN001
    if status not in ("safe", "help"):
        raise HouseholdError(422, "status must be safe or help")
    r = SafetyRecord(
        alert_id=alert.id, village_id=alert.village_id, subject_type=subject_type, subject_id=subject_id, status=status, source=source[:16],
        verification=verification, reported_by_person_id=reported_by, household_owner_id=owner_id, note=clean_name(note)[:300], external_id=external_id, created_at=now_utc(),
    )
    s.add(r)
    s.flush()
    audit(s, actor_type, reported_by, "safety.record", subject_type, subject_id, alert.village_id, f"alert={alert.id} {status} {verification} via {source}")
    return r


def mirror_holder_response(alert_id: int, pid: int, village_id: int, status: str, via: str) -> bool:
    """Called by core.respond for a final answer from (or about) an account holder: keep the history table in step."""
    if status not in ("confirmed", "help"):
        return False
    word = "safe" if status == "confirmed" else "help"
    head = (via or "").split(" (")[0].split(":")[0]
    verified = head in ("volunteer", "officer") or (via or "").startswith(("volunteer", "officer"))
    with session_scope() as s:
        a = s.get(Alert, alert_id)
        if a is None:
            return False
        last = s.scalar(select(SafetyRecord).where(SafetyRecord.alert_id == alert_id, SafetyRecord.subject_type == "person", SafetyRecord.subject_id == pid).order_by(SafetyRecord.id.desc()))
        if last is not None and last.status == word and last.verification == ("volunteer_verified" if verified else "self_reported") and (now_utc() - last.created_at).total_seconds() < 60:
            return False  # the same answer arriving twice (two channels)
        record(s, alert=a, subject_type="person", subject_id=pid, status=word, source=(head if not verified else "volunteer")[:16] or "app",
               verification="volunteer_verified" if verified else "self_reported", reported_by=pid if not verified else None, owner_id=pid,
               actor_type="volunteer" if verified else "person")
    return True


def report_for_dependants(owner_id: int, items: list[tuple[int, str]], *, source: str, alert_id: int | None = None, note: str = "", now: datetime | None = None, external_id: str | None = None) -> dict[str, Any]:
    """The account holder reports on dependants, each one separately. Never touches the holder's own status."""
    with session_scope() as s:
        owner = s.get(Person, owner_id)
        if owner is None:
            raise HouseholdError(404, "account not found")
        a = incident_for_village(s, owner.village_id, alert_id, now)
        if a is None:
            raise HouseholdError(409, "there is no recent lightning alert for your village")
        mine = {d.id: d for d in active_dependants(s, owner_id)}
        out = []
        for dep_id, status in items:
            d = mine.get(dep_id)
            if d is None:
                raise HouseholdError(404, "dependant not found")  # someone else's, removed, or invented: same answer
            record(s, alert=a, subject_type="dependant", subject_id=dep_id, status=status, source=source, verification="household_reported", reported_by=owner_id, owner_id=owner_id, note=note, external_id=external_id)
            out.append({"id": dep_id, "name": d.name, "status": status})
        return {"alert_id": a.id, "village_id": a.village_id, "recorded": out, "owner_name": owner.name}


def verify(subject_type: str, subject_id: int, *, status: str, by_person_id: int | None, by_role: str, alert_id: int | None = None, note: str = "", source: str = "volunteer", now: datetime | None = None) -> dict[str, Any]:
    """A volunteer (or the Boss) checked in person. Recorded as its own verified record: the household's claim stays."""
    with session_scope() as s:
        if subject_type == "dependant":
            d = s.get(Dependant, subject_id)
            if d is None:
                raise HouseholdError(404, "dependant not found")
            village_id, owner_id = d.village_id, d.owner_person_id
        else:
            p = s.get(Person, subject_id)
            if p is None or p.is_synthetic:
                raise HouseholdError(404, "person not found")
            village_id, owner_id = p.village_id, p.id
        a = incident_for_village(s, village_id, alert_id, now)
        if a is None:
            raise HouseholdError(409, "there is no recent lightning alert for this village")
        record(s, alert=a, subject_type=subject_type, subject_id=subject_id, status=status, source=source, verification="volunteer_verified", reported_by=by_person_id, owner_id=owner_id, note=note, actor_type=by_role)
        return {"alert_id": a.id, "village_id": village_id, "owner_id": owner_id, "status": status_of(s, a.id, subject_type, subject_id)}


def add_note(*, village_id: int, subject_type: str, subject_id: int, kind: str, text: str, by_person_id: int | None, by_role: str, alert_id: int | None = None) -> dict[str, Any]:
    if kind not in ("note", "assistance", "escalation"):
        raise HouseholdError(422, "kind must be note, assistance or escalation")
    text = clean_name(text)
    if not (1 <= len(text) <= 500):
        raise HouseholdError(422, "write 1 to 500 characters")
    with session_scope() as s:
        n = FieldNote(village_id=village_id, subject_type=subject_type, subject_id=subject_id, alert_id=alert_id, kind=kind, text=text, by_person_id=by_person_id, by_role=by_role[:12], created_at=now_utc())
        s.add(n)
        s.flush()
        audit(s, by_role, by_person_id, f"note.{kind}", subject_type, subject_id, village_id, "")
        return {"id": n.id, "kind": kind, "text": text, "created_at": n.created_at.isoformat()}


# ------------------------------------------------------------------------------------------------ views
def household_view(s, owner: Person, alert: Alert | None, core: Any = None) -> dict[str, Any]:  # noqa: ANN001
    aid = alert.id if alert else None
    deps = active_dependants(s, owner.id)
    return {
        "owner": {"id": owner.id, "name": owner.name, "role": owner.role, "village_id": owner.village_id, "phone": owner.phone or "", "status": status_of(s, aid, "person", owner.id)},
        "incident": incident_dict(alert, core),
        "dependants": [{**dependant_dict(d, seq=i + 1), "status": status_of(s, aid, "dependant", d.id)} for i, d in enumerate(deps)],
    }


def can_act_in_village(person: Person | None, operator: bool, village_id: int) -> bool:
    return operator or (person is not None and person.role in VOLUNTEER_ROLES and person.village_id == village_id)


def households_for_village(s, village_id: int, alert: Alert | None, core: Any = None, q: str = "", status: str = "", limit: int = 300) -> dict[str, Any]:  # noqa: ANN001
    """Every account holder in the village (volunteers excluded) with their dependants, each person's own status."""
    owners = list(s.scalars(select(Person).where(Person.village_id == village_id, Person.is_synthetic.is_(False), Person.role.notin_(list(VOLUNTEER_ROLES))).order_by(Person.id)))
    out = []
    counts = {"households": 0, "individuals": 0, "unconfirmed": 0, "need_help": 0, "safe": 0, "unresolved_households": 0}
    for o in owners:
        v = household_view(s, o, alert, core)
        people = [{"kind": "holder", **v["owner"]}] + [{"kind": "dependant", **d} for d in v["dependants"]]
        unresolved = any(p["status"]["status"] in ("help", "unconfirmed") for p in people)
        if q and q.casefold() not in " ".join(p["name"].casefold() for p in people):
            continue
        if status and not any(p["status"]["status"] == status for p in people):
            continue
        for p in people:
            counts["individuals"] += 1
            counts[{"help": "need_help", "unconfirmed": "unconfirmed", "safe": "safe"}[p["status"]["status"]]] += 1
        counts["households"] += 1
        counts["unresolved_households"] += 1 if unresolved else 0
        out.append({"owner_id": o.id, "owner_name": o.name, "owner_phone": o.phone or "", "language": o.language, "dependants_count": len(v["dependants"]), "unresolved": unresolved, "people": people})
    out.sort(key=lambda h: (not any(p["status"]["status"] == "help" for p in h["people"]), not h["unresolved"], h["owner_name"].casefold()))
    return {"village_id": village_id, "incident": incident_dict(alert, core), "counts": counts, "households": out[:limit]}


def history(s, subject_type: str, subject_id: int, limit: int = 100) -> list[dict[str, Any]]:  # noqa: ANN001
    rows = s.scalars(select(SafetyRecord).where(SafetyRecord.subject_type == subject_type, SafetyRecord.subject_id == subject_id).order_by(SafetyRecord.id.desc()).limit(limit))
    return [
        {"id": r.id, "alert_id": r.alert_id, "status": r.status, "verification": r.verification, "source": r.source, "reported_by_person_id": r.reported_by_person_id, "household_owner_id": r.household_owner_id, "note": r.note, "at": r.created_at.isoformat()}
        for r in rows
    ]


# ------------------------------------------------------------------------------------------------ Boss summary
def individuals_summary(s, core: Any, district: str = "", taluk: str = "", village_id: int | None = None) -> dict[str, Any]:  # noqa: ANN001
    """Counts of INDIVIDUALS (holders + dependants), not accounts. Status counts cover people in villages that have a
    live (or last-24h) incident; the totals cover everyone registered. One holder's answer is one person's answer."""
    vill = core.villages
    in_scope = {vid for vid, v in vill.items() if (not district or v.get("district") == district) and (not taluk or v.get("taluk") == taluk) and (village_id is None or vid == village_id)}
    holders = [p for p in s.scalars(select(Person).where(Person.is_synthetic.is_(False), Person.role.notin_(list(VOLUNTEER_ROLES)))) if p.village_id in in_scope]
    deps = [d for d in s.scalars(select(Dependant).where(Dependant.active.is_(True))) if d.village_id in in_scope]
    totals = {"registered_villagers": len(holders), "dependants": len(deps), "people_covered": len(holders) + len(deps)}

    alerts: dict[int, Alert] = {}
    now = now_utc()
    rows = s.scalars(select(Alert).where(Alert.level.in_(["warning", "danger"]), Alert.ts >= now - INCIDENT_WINDOW).order_by(Alert.id))
    for a in rows:
        if a.village_id in in_scope and (a.status == "active" or a.village_id not in alerts or alerts[a.village_id].status != "active"):
            alerts[a.village_id] = a  # the newest, preferring a live one
    by_alert = {a.id: a for a in alerts.values()}
    recs: dict[tuple[int, str, int], list[SafetyRecord]] = {}
    if by_alert:
        for r in s.scalars(select(SafetyRecord).where(SafetyRecord.alert_id.in_(list(by_alert)))):
            recs.setdefault((r.alert_id, r.subject_type, r.subject_id), []).append(r)
    fallback: dict[tuple[int, int], Any] = {}
    if by_alert:
        for d in s.scalars(select(Delivery).where(Delivery.alert_id.in_(list(by_alert)), Delivery.kind == "alert", Delivery.status.in_(["confirmed", "help"]))):
            fallback[(d.alert_id, d.person_id)] = d

    def label_for(alert: Alert, st: str, sid: int) -> str:
        rs = recs.get((alert.id, st, sid), [])
        if st == "person" and not rs and (alert.id, sid) in fallback:
            d = fallback[(alert.id, sid)]
            via = (d.resolved_by or d.channel or "").split(" (")[0]
            rs = [SimpleNamespace(id=0, status="safe" if d.status == "confirmed" else "help", verification="self_reported" if (via in SELF_VIA or not via) else "volunteer_verified")]
        return resolve(rs)[0]

    counts = {k: 0 for k in ALL_STATUSES}
    per_village: dict[int, dict[str, int]] = {}
    unresolved: list[dict[str, Any]] = []
    for h in holders:
        a = alerts.get(h.village_id)
        if a is None:
            continue
        hd = [d for d in deps if d.owner_person_id == h.id]
        labels = [("holder", h.name, label_for(a, "person", h.id))] + [("dependant", d.name, label_for(a, "dependant", d.id)) for d in hd]
        pv = per_village.setdefault(h.village_id, {k: 0 for k in ALL_STATUSES})
        for _, _, lab in labels:
            counts[lab] += 1
            pv[lab] += 1
        bad = [(k, n, lab) for k, n, lab in labels if lab in (UNCONFIRMED, NEED_HELP, VERIFIED_HELP)]
        if hd and bad:
            unresolved.append({"owner_id": h.id, "owner_name": h.name, "village_id": h.village_id, "village": vill.get(h.village_id, {}).get("name"), "unresolved": [{"name": n, "kind": k, "status": lab} for k, n, lab in bad], "dependants": len(hd)})
    in_incident = sum(counts.values())

    # one level of drill-down: district -> taluk -> village -> households
    if village_id is not None:
        level, key = "household", None
    elif taluk:
        level, key = "village", "name"
    elif district:
        level, key = "taluk", "taluk"
    else:
        level, key = "district", "district"
    groups: dict[str, dict[str, Any]] = {}
    for h in holders:
        v = vill.get(h.village_id, {})
        g = (v.get("name") if level == "village" else v.get("taluk") if level == "taluk" else v.get("district")) if level != "household" else None
        if g is None:
            continue
        e = groups.setdefault(g, {"name": g, "village_id": h.village_id if level == "village" else None, "registered_villagers": 0, "dependants": 0, "people_covered": 0, **{k: 0 for k in ALL_STATUSES}})
        e["registered_villagers"] += 1
        e["dependants"] += sum(1 for d in deps if d.owner_person_id == h.id)
        e["people_covered"] = e["registered_villagers"] + e["dependants"]
    for vid, pv in per_village.items():
        v = vill.get(vid, {})
        g = v.get("name") if level == "village" else v.get("taluk") if level == "taluk" else v.get("district")
        if g in groups:
            for k, n in pv.items():
                groups[g][k] += n
    return {
        "scope": {"district": district or None, "taluk": taluk or None, "village_id": village_id},
        "totals": totals,
        "incident": {"villages_with_incident": len(alerts), "individuals_in_incident": in_incident,
                     "self_reported_safe": counts[SELF_SAFE], "reported_safe_by_household": counts[HOUSEHOLD_SAFE], "need_help": counts[NEED_HELP],
                     "unconfirmed": counts[UNCONFIRMED], "verified_safe": counts[VERIFIED_SAFE], "verified_needs_help": counts[VERIFIED_HELP]},
        "level": level,
        "groups": sorted(groups.values(), key=lambda g: (-(g[NEED_HELP] + g[VERIFIED_HELP]), -g[UNCONFIRMED], g["name"])),
        "unresolved_households": unresolved[:100],
    }


# ------------------------------------------------------------------------------------------------ notifications
async def notify_volunteers(core: Any, village_id: int, text: str, data: dict[str, Any]) -> int:
    """Tell the village's volunteers (app live connection, Expo push, Telegram). Never raises: a dead channel must not
    stop a help request being recorded. Returns how many volunteers were reachable by at least one channel."""
    from .channels import push

    with session_scope() as s:
        vols = [{"id": p.id, "push": p.push_token, "chat": p.telegram_chat_id} for p in s.scalars(select(Person).where(Person.village_id == village_id, Person.role.in_(list(VOLUNTEER_ROLES)), Person.is_synthetic.is_(False)))]
    reached = 0
    for v in vols:
        ok = False
        try:
            await core.hub.publish(f"app:{v['id']}", {"type": "ops", "event": "help_request", "village_id": village_id, "text": text, **data})
            ok = core.hub.has_topic(f"app:{v['id']}")
            if v["push"]:
                ok = bool(await push.send_push([v["push"]], "🆘 Help needed", text[:180], {"type": "help_request", "village_id": village_id, **data})) or ok
            if v["chat"] and getattr(core, "telegram", None) is not None:
                await core.telegram.send(v["chat"], "🆘 " + text)
                ok = True
        except Exception as exc:  # noqa: BLE001
            log.warning("could not notify volunteer %s: %r", v["id"], exc)
        reached += 1 if ok else 0
    return reached


async def announce_help(core: Any, *, village_id: int, who: str, holder: str, dependant: bool, alert_id: int) -> int:
    """Boss dashboard + village channel + volunteers' phones, for someone who needs help."""
    v = core.villages.get(village_id, {})
    text = f"{who} needs help" + (f" (family of {holder})" if dependant else "") + f" · {v.get('name', '')}, {v.get('taluk', '')}"
    await core.emit("help", f"🆘 {text}", "critical", village_id, {"alert_id": alert_id, "dependant": dependant})
    await core.hub.publish(f"village:{village_id}", {"type": "help", "village_id": village_id, "dependant": dependant})
    return await notify_volunteers(core, village_id, text, {"alert_id": alert_id})
