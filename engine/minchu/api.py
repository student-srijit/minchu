"""HTTP + WebSocket API used by the dashboard, phone simulator, Mitra app,
ESP32 beacons and the Telegram bot."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Query, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse, PlainTextResponse, Response
import httpx
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select

from . import ai, auth, ground, messages, tts, webpush
from .channels import twilio
from .auth import Caller
from .config import normalize_phone, settings
from .core import FINAL, STATUS_RANK, Core
from .geo import haversine_km
from .db import Alert, Beacon, Delivery, EventLog, FieldReport, Person, PushSubscription, Storm, Village, session_scope
from .ratelimit import RateLimiter
from .simulator import SCENARIOS

router = APIRouter()
core: Core  # set by main.create_app


def bind(c: Core) -> None:
    global core
    core = c


def require_admin(x_minchu_token: str | None = Header(default=None)) -> None:
    if settings.admin_token and x_minchu_token != settings.admin_token:
        raise HTTPException(401, "admin token required")


_LANDING = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Minchu engine</title>
<style>
:root{color-scheme:dark}*{box-sizing:border-box}
body{margin:0;background:#0a0e13;color:#e6edf5;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;display:grid;place-items:center;min-height:100vh;padding:24px}
main{max-width:560px;width:100%}.bolt{width:56px;height:56px;border-radius:16px;background:#ffd23f;display:grid;place-items:center;margin-bottom:16px}
h1{margin:0 0 4px;font-size:28px}h1 span{color:#8b9bb0;font-weight:600}p{color:#8b9bb0;margin:6px 0 18px}
.ok{display:inline-flex;gap:8px;align-items:center;background:#111821;border:1px solid #223041;border-radius:999px;padding:6px 14px;color:#e6edf5;font-size:14px}
.ok i{width:9px;height:9px;border-radius:50%;background:#0aac23;display:inline-block}
ul{list-style:none;padding:0;margin:20px 0 0;display:grid;gap:10px}
a{display:block;background:#111821;border:1px solid #223041;border-radius:12px;padding:12px 14px;color:#e6edf5;text-decoration:none}
a:hover{border-color:#ffd23f}a small{display:block;color:#8b9bb0;font-size:13px}
footer{margin-top:22px;font-size:12.5px;color:#5f6f84}
</style></head><body><main>
<div class="bolt"><svg width="30" height="30" viewBox="0 0 24 24" fill="#1a1400"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></svg></div>
<h1>Minchu <span>ಮಿಂಚು</span></h1>
<p>The lightning warning that reaches the field. This address is the Minchu <b>engine</b>, the backend that the website and the Android app talk to. Most people want the website.</p>
<span class="ok"><i></i>Running &middot; __MODE__ mode &middot; __VILLAGES__ villages</span>
<ul>
<li><a href="https://minchu-web.onrender.com">Open the Minchu website<small>Live storm map, village beacons, alerts</small></a></li>
<li><a href="https://github.com/student-srijit/minchu/releases/latest/download/MinchuMitra.apk">Download the Android app<small>Minchu Mitra (APK, 29 MB, Android 7+)</small></a></li>
<li><a href="/api/health">Health check<small>/api/health</small></a></li>
<li><a href="/docs">API reference<small>/docs, interactive</small></a></li>
<li><a href="https://github.com/student-srijit/minchu">Source code and docs<small>github.com/student-srijit/minchu</small></a></li>
</ul>
<footer>Free-tier server: it sleeps when idle, so the first request after a break can take about a minute.</footer>
</main></body></html>"""


@router.get("/", include_in_schema=False)
def landing() -> HTMLResponse:
    """Friendly page for people who open the engine address in a browser."""
    return HTMLResponse(_LANDING.replace("__MODE__", core.mode).replace("__VILLAGES__", f"{len(core.villages):,}"))


# ----------------------------------------------------------------- meta
@router.get("/api/health")
def health() -> dict:
    return {"ok": True, "mode": core.mode, "villages": len(core.villages), "time": core.clock.now().isoformat()}


@router.get("/api/config")
def config() -> dict:
    return {
        "mode": core.mode,
        # sim mode is a DRILL: a rehearsal with a simulated storm. Live mode uses real weather only.
        "drill": core.mode == "sim",
        # True only when fake demo/synthetic people were seeded (development); never in a live deployment.
        "demo_data": settings.seed_demo,
        "speed": core.clock.speed,
        "scenarios": [s.to_dict() for s in SCENARIOS.values()],
        "integrations": settings.integrations(),
        "telegram_bot": core.telegram.username if core.telegram else None,
        "demo_person_id": core.demo_person_id,
        "demo_volunteer_id": core.demo_volunteer_id,
        "thresholds": {
            "strike_buffer_km": settings.strike_buffer_km,
            "warning_min": settings.warning_minutes,
            "watch_min": settings.watch_minutes,
            "all_clear_min": settings.all_clear_minutes,
            "danger_strike_km": settings.danger_strike_km,
            "max_attempts": settings.max_attempts,
            "retry_after_min": settings.retry_after_min,
        },
        "bbox": core.bbox,
        "public_base_url": settings.public_base_url or None,
        "admin_protected": bool(settings.admin_token),
    }


@router.get("/api/integrations/check")
async def integrations_check() -> dict:
    """Live round-trip check of every external service (takes a few seconds)."""
    from .health import run_all

    results = await run_all()
    return {"checked_at": datetime.now().isoformat(timespec="seconds"), "results": results}


@router.get("/api/state")
def state() -> dict:
    snap = core.snapshot()
    snap["grid"] = core.grid.payload() if core.grid is not None else None
    snap["events"] = list(core.events)[:80]
    snap["weather"] = core.weather
    snap["timeline"] = list(core.timeline)
    return snap


@router.get("/api/region")
def region() -> dict:
    taluks: dict[tuple[str, str], dict] = {}
    for v in core.villages.values():
        k = (v["district"], v["taluk"])
        t = taluks.setdefault(k, {"district": v["district"], "district_kn": v["district_kn"], "taluk": v["taluk"], "taluk_kn": v["taluk_kn"], "villages": 0, "population": 0})
        t["villages"] += 1
        t["population"] += v["population"]
    return {"taluks": sorted(taluks.values(), key=lambda t: (t["district"], t["taluk"])), "bbox": core.bbox}


# ----------------------------------------------------------------- villages
@router.get("/api/villages")
def villages() -> dict:
    """Compact list for the map: [id, name, name_kn, lat, lon, taluk, district, population, place]."""
    rows = [
        [v["id"], v["name"], v["name_kn"], v["lat"], v["lon"], v["taluk"], v["district"], v["population"], v["place"][0]]
        for v in core.villages.values()
    ]
    return {"fields": ["id", "name", "name_kn", "lat", "lon", "taluk", "district", "population", "place"], "rows": rows}


@router.get("/api/villages/search")
def village_search(q: str, limit: int = 10) -> list[dict]:
    return [
        {k: v[k] for k in ("id", "name", "name_kn", "taluk", "district", "lat", "lon", "population")}
        for v in core.search_villages(q, limit=min(limit, 50))
    ]


@router.get("/api/villages/{vid}")
def village_detail(vid: int) -> dict:
    v = core.villages.get(vid)
    if not v:
        raise HTTPException(404, "village not found")
    with session_scope() as s:
        counts = dict(s.execute(select(Person.role, func.count()).where(Person.village_id == vid).group_by(Person.role)).all())
        alerts = [a.to_dict() for a in s.scalars(select(Alert).where(Alert.village_id == vid).order_by(Alert.id.desc()).limit(10))]
        beacons = [b.to_dict() for b in s.scalars(select(Beacon).where(Beacon.village_id == vid))]
        volunteers = [p.to_dict() for p in s.scalars(select(Person).where(Person.village_id == vid, Person.role == "volunteer"))]
    st = core.vstate.get(vid)
    return {
        **v,
        "people": counts,
        "registered": sum(counts.values()),
        "alerts": alerts,
        "beacons": beacons,
        "volunteers": volunteers,
        "state": None if not st else {"level": st.current, "alert_level": st.alert_level, "eta_min": st.eta, "cell": st.cell, "distance_km": st.distance_km, "alert_id": st.alert_id},
        "shelter_text": {lang: messages.shelter_phrase(v.get("shelter"), lang) for lang in ("kn", "en", "hi", "te")},
    }


# ----------------------------------------------------------------- people
class PersonIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    name_kn: str = ""
    phone: str = ""
    village_id: int
    language: str = "kn"
    role: str = "farmer"
    channels: list[str] = ["telegram", "app"]
    keypad_phone: bool = True
    notes: str = ""
    # the phone's location at registration, used ONLY to check the chosen village is near: never stored
    lat: float | None = Field(default=None, ge=-90, le=90)
    lon: float | None = Field(default=None, ge=-180, le=180)


class PersonPatch(BaseModel):
    name: str | None = None
    phone: str | None = None
    language: str | None = None
    role: str | None = None
    channels: list[str] | None = None
    keypad_phone: bool | None = None
    notes: str | None = None
    push_token: str | None = None


ALLOWED_CHANNELS = {"telegram", "app"}  # the free channels; a phone number alone cannot be called
DEMO_CHANNEL = "voice"  # the optional Twilio trial call: kept only for an approved demo number (MINCHU_DEMO_PHONE)


def _channels(requested: list[str], phone: str, current: list[str] | None = None) -> list[str]:
    """Free channels as asked, plus the demo call when (and only when) the phone is an approved demo number.
    "webpush" is never asked for here: it is added by subscribing and kept while a subscription exists."""
    chans = [c for c in requested if c in ALLOWED_CHANNELS]
    if current and "webpush" in current:
        chans.append("webpush")
    if phone and twilio.is_approved(phone):
        chans += [DEMO_CHANNEL, "sms"]  # approved demo number: the Twilio trial call and the two-way text
    return chans


def _clean_phone(phone: str) -> str:
    return normalize_phone(phone)


@router.get("/api/people")
def people(
    village_id: int | None = None,
    role: str | None = None,
    q: str | None = None,
    real: bool = False,
    limit: int = Query(100, le=1000),
    offset: int = 0,
    c: Caller = Depends(auth.caller),
) -> dict:
    """Who is registered. Operator only: these are real people's names and villages."""
    auth.require_operator(c)
    with session_scope() as s:
        stmt = select(Person)
        if village_id:
            stmt = stmt.where(Person.village_id == village_id)
        if role:
            stmt = stmt.where(Person.role == role)
        if real:
            stmt = stmt.where(Person.is_synthetic.is_(False))
        if q:
            like = f"%{q}%"
            stmt = stmt.where(or_(Person.name.ilike(like), Person.name_kn.ilike(like)))  # not by phone: keeps numbers unsearchable
        total = s.scalar(select(func.count()).select_from(stmt.subquery()))
        rows = list(s.scalars(stmt.order_by(Person.is_synthetic, Person.id.desc()).offset(offset).limit(limit)))
        out = []
        for p in rows:
            d = p.to_dict()
            v = core.villages.get(p.village_id, {})
            d["village"] = v.get("name")
            d["village_kn"] = v.get("name_kn")
            d["taluk"] = v.get("taluk")
            out.append(d)
    return {"total": total, "items": out}


@router.get("/api/people/{pid}")
def person(pid: int, c: Caller = Depends(auth.caller)) -> dict:
    auth.require_person(c, pid)
    with session_scope() as s:
        p = s.get(Person, pid)
        if not p:
            raise HTTPException(404, "person not found")
        d = p.to_dict()
        recent = [x.to_dict() for x in s.scalars(select(Delivery).where(Delivery.person_id == pid).order_by(Delivery.id.desc()).limit(20))]
    v = core.villages.get(d["village_id"], {})
    st = core.vstate.get(d["village_id"])
    return {**d, "village": v, "deliveries": recent, "village_state": None if not st else {"level": st.current, "eta_min": st.eta, "alert_id": st.alert_id}}


_register_log: dict[str, list[float]] = {}
REGISTER_LIMIT = 30  # registrations per hour from one address (the operator is exempt)


def _rate_limited(request: Request) -> bool:
    import time

    ip = (request.headers.get("x-forwarded-for") or (request.client.host if request.client else "?")).split(",")[0].strip()
    now = time.monotonic()
    hits = [t for t in _register_log.get(ip, []) if now - t < 3600]
    if len(hits) >= REGISTER_LIMIT:
        _register_log[ip] = hits
        return True
    hits.append(now)
    _register_log[ip] = hits
    if len(_register_log) > 5000:  # keep memory bounded
        for k in [k for k, v in _register_log.items() if not v or now - v[-1] > 3600]:
            _register_log.pop(k, None)
    return False


@router.post("/api/people")
async def create_person(body: PersonIn, request: Request, c: Caller = Depends(auth.caller)) -> dict:
    """Register a person. The reply carries their sign-in `token` ONCE; only a hash is kept."""
    if not c.operator:
        if body.role == "officer":
            raise HTTPException(403, "officer accounts are created by the operator")
        if _rate_limited(request):
            raise HTTPException(429, "too many registrations from this address; try again later")
    if body.village_id not in core.villages:
        raise HTTPException(400, "unknown village")
    phone_clean = _clean_phone(body.phone)
    if body.role in ("volunteer", "officer") and not c.operator and len("".join(ch for ch in phone_clean if ch.isdigit())) < 10:
        raise HTTPException(422, "a volunteer needs a phone number: villagers in your village use it to call you in an emergency")
    near: bool | None = None
    dist: float | None = None
    if body.lat is not None and body.lon is not None:
        vv = core.villages[body.village_id]
        dist = round(haversine_km(body.lat, body.lon, vv["lat"], vv["lon"]), 1)
        near = dist <= 20.0
    chans = _channels(body.channels, _clean_phone(body.phone)) or ["app"]
    with session_scope() as s:
        p = Person(
            name=body.name.strip(),
            name_kn=body.name_kn.strip(),
            phone=_clean_phone(body.phone),
            village_id=body.village_id,
            language=body.language if body.language in messages.LANG_NAMES else "kn",
            role=body.role if body.role in {"farmer", "labourer", "shepherd", "volunteer", "officer"} else "farmer",
            channels=",".join(chans),
            keypad_phone=body.keypad_phone,
            is_synthetic=False,
            notes=body.notes,
            location_verified=near,
            reg_distance_km=dist,
        )
        s.add(p)
        s.flush()
        token = auth.issue(p)
        d = p.to_dict()
    d["token"] = token
    v = core.villages[body.village_id]
    await core.emit("register", f"📝 Registered {d['name']} ({d['role']}) · {v['name']}, {v['taluk']}", "info", body.village_id)
    return d


@router.patch("/api/people/{pid}")
def patch_person(pid: int, body: PersonPatch, c: Caller = Depends(auth.caller)) -> dict:
    auth.require_person(c, pid)
    with session_scope() as s:
        p = s.get(Person, pid)
        if not p:
            raise HTTPException(404, "person not found")
        data = body.model_dump(exclude_none=True)
        if "role" in data and not c.operator and data["role"] not in {"farmer", "labourer", "shepherd", "volunteer"}:
            raise HTTPException(403, "only the operator can make someone an officer")
        if "phone" in data:
            data["phone"] = _clean_phone(data["phone"])
        if "channels" in data or "phone" in data:
            phone = data.get("phone", p.phone)
            asked = data["channels"] if "channels" in data else [c for c in p.channel_list if c in ALLOWED_CHANNELS]
            data["channels"] = ",".join(_channels(asked, phone, p.channel_list)) or "app"
        for k, val in data.items():
            setattr(p, k, val)
        # A person claimed from a real app/device becomes a real recipient. Their
        # SIM- placeholder number still can never be dialled (see Core._routes).
        if p.is_synthetic and ("push_token" in data or "app" in p.channel_list):
            p.is_synthetic = False
        return p.to_dict()


@router.delete("/api/people/{pid}", dependencies=[Depends(require_admin)])
def delete_person(pid: int) -> dict:
    with session_scope() as s:
        p = s.get(Person, pid)
        if not p:
            raise HTTPException(404, "person not found")
        if p.is_demo:
            raise HTTPException(400, "demo people cannot be deleted")
        s.query(Delivery).filter(Delivery.person_id == pid).delete()
        s.query(PushSubscription).filter(PushSubscription.person_id == pid).delete()
        s.delete(p)
    return {"ok": True}


class PushIn(BaseModel):
    person_id: int
    token: str


@router.post("/api/push/register")
def push_register(body: PushIn, c: Caller = Depends(auth.caller)) -> dict:
    auth.require_person(c, body.person_id)
    with session_scope() as s:
        p = s.get(Person, body.person_id)
        if not p:
            raise HTTPException(404, "person not found")
        p.push_token = body.token
        if "app" not in p.channel_list:
            p.channels = ",".join(p.channel_list + ["app"])
        p.is_synthetic = False
    return {"ok": True}


class LoginIn(BaseModel):
    token: str


@router.post("/api/auth/login")
def login(body: LoginIn) -> dict:
    """Check a sign-in token (for example one typed in on a new phone). Returns who it belongs to."""
    p = auth.verify(body.token)
    if not p:
        raise HTTPException(401, "that sign-in code is not valid")
    d = p.to_dict()
    v = core.villages.get(p.village_id, {})
    d["village"], d["village_kn"], d["taluk"] = v.get("name"), v.get("name_kn"), v.get("taluk")
    return d


@router.get("/api/auth/me")
def whoami(c: Caller = Depends(auth.caller)) -> dict:
    if c.person is None:
        raise HTTPException(401, "sign-in required")
    return c.person.to_dict()


@router.post("/api/auth/rotate")
def rotate(c: Caller = Depends(auth.caller)) -> dict:
    """Replace the caller's token (e.g. a lost phone). The old token stops working at once."""
    if c.person is None:
        raise HTTPException(401, "sign-in required")
    with session_scope() as s:
        p = s.get(Person, c.person.id)
        token = auth.issue(p)
    return {"token": token}


@router.post("/api/people/{pid}/token", dependencies=[Depends(require_admin)])
def issue_token(pid: int) -> dict:
    """Operator: give a person a fresh sign-in token (people registered before sign-in existed, or lost phones)."""
    with session_scope() as s:
        p = s.get(Person, pid)
        if not p:
            raise HTTPException(404, "person not found")
        token = auth.issue(p)
    return {"person_id": pid, "token": token}


# ----------------------------------------------------------------- simulation / control
class ScenarioIn(BaseModel):
    scenario: str = "raichur_squall"
    speed: float | None = None


class SpeedIn(BaseModel):
    speed: float


class ModeIn(BaseModel):
    mode: str


@router.post("/api/sim/start", dependencies=[Depends(require_admin)])
async def sim_start(body: ScenarioIn) -> dict:
    if body.scenario not in SCENARIOS:
        raise HTTPException(400, "unknown scenario")
    return await core.start_scenario(body.scenario, body.speed)


@router.post("/api/sim/stop", dependencies=[Depends(require_admin)])
async def sim_stop() -> dict:
    await core.stop_scenario()
    return {"ok": True}


@router.post("/api/sim/speed", dependencies=[Depends(require_admin)])
async def sim_speed(body: SpeedIn) -> dict:
    await core.set_speed(body.speed)
    return {"speed": core.clock.speed}


@router.post("/api/sim/reset", dependencies=[Depends(require_admin)])
async def sim_reset() -> dict:
    await core.reset()
    return {"ok": True}


@router.post("/api/mode", dependencies=[Depends(require_admin)])
async def set_mode(body: ModeIn) -> dict:
    try:
        await core.set_mode(body.mode)
    except ValueError:
        raise HTTPException(400, "mode must be sim or live")
    return {"mode": core.mode}


# ----------------------------------------------------------------- alerts & deliveries
@router.get("/api/alerts")
def alerts(active: bool = False, storm_id: int | None = None, limit: int = Query(200, le=2000)) -> list[dict]:
    with session_scope() as s:
        stmt = select(Alert)
        if active:
            stmt = stmt.where(Alert.status == "active")
        if storm_id:
            stmt = stmt.where(Alert.storm_id == storm_id)
        rows = list(s.scalars(stmt.order_by(Alert.id.desc()).limit(limit)))
        ids = [a.id for a in rows]
        agg = {}
        if ids:
            for aid, status, n in s.execute(
                select(Delivery.alert_id, Delivery.status, func.count(func.distinct(Delivery.person_id)))
                .where(Delivery.alert_id.in_(ids), Delivery.kind == "alert")
                .group_by(Delivery.alert_id, Delivery.status)
            ):
                agg.setdefault(aid, {})[status] = n
        out = []
        for a in rows:
            d = a.to_dict()
            v = core.villages.get(a.village_id, {})
            d["village"] = v.get("name")
            d["village_kn"] = v.get("name_kn")
            d["taluk"] = v.get("taluk")
            d["delivery_status"] = agg.get(a.id, {})
            out.append(d)
    return out


@router.get("/api/alerts/{aid}")
def alert_detail(aid: int, c: Caller = Depends(auth.caller)) -> dict:
    auth.require_operator(c)  # lists who was contacted
    with session_scope() as s:
        a = s.get(Alert, aid)
        if not a:
            raise HTTPException(404, "alert not found")
        d = a.to_dict()
        rows = s.execute(select(Delivery, Person).join(Person, Person.id == Delivery.person_id).where(Delivery.alert_id == aid).order_by(Delivery.id)).all()
        dels = []
        for dl, p in rows:
            x = dl.to_dict()
            x["person"] = {"id": p.id, "name": p.name, "name_kn": p.name_kn, "role": p.role, "is_synthetic": p.is_synthetic}
            dels.append(x)
    d["village"] = core.villages.get(d["village_id"])
    d["deliveries"] = dels
    return d


@router.post("/api/alerts/{aid}/audio")
async def alert_audio(aid: int, lang: str = "kn") -> dict:
    with session_scope() as s:
        a = s.get(Alert, aid)
        if not a:
            raise HTTPException(404, "alert not found")
        level, vid, eta = a.level, a.village_id, a.eta_min
        text = a.message_kn if lang == "kn" and a.message_kn else None
    if level == "watch":
        level = "warning"
    if not text:
        v = core.villages[vid]
        text = messages.render(level, lang, eta=eta, shelter=v.get("shelter"), village=v["name"]).text
    url, provider = await tts.synthesize(text, lang)
    return {"text": text, "audio_url": url, "provider": provider}


class RespondIn(BaseModel):
    digit: str
    via: str = "app"


def _own_delivery(did: int, c: Caller) -> None:
    """The delivery must be the caller's own (or the operator's to act on)."""
    if c.operator:
        return
    if c.person is None:
        raise HTTPException(401, "sign-in required")
    with session_scope() as s:
        d = s.get(Delivery, did)
        if not d:
            raise HTTPException(404, "delivery not found")
        if d.person_id != c.person.id:
            raise HTTPException(403, "this is not your message")


@router.post("/api/deliveries/{did}/respond")
async def respond(did: int, body: RespondIn, c: Caller = Depends(auth.caller), x_minchu_respond: str | None = Header(default=None)) -> dict:
    # A Web Push notification's buttons carry a one-delivery token (X-Minchu-Respond): it works here and nowhere else.
    if x_minchu_respond is not None and webpush.verify_respond_token(did, x_minchu_respond):
        with session_scope() as s:
            if s.get(Delivery, did) is None:
                raise HTTPException(404, "delivery not found")
    elif x_minchu_respond is not None and not (c.operator or c.person is not None):
        raise HTTPException(403, "this answer link is not valid (expired, tampered, or for another message)")
    else:
        _own_delivery(did, c)
    reply = await core.respond(did, body.digit, via=body.via)
    audio = None
    if reply:
        with session_scope() as s:
            d = s.get(Delivery, did)
            lang = d.language if d else "kn"
        audio, _ = await tts.synthesize(reply, lang)
    return {"reply": reply, "audio_url": audio}


@router.post("/api/deliveries/{did}/answer")
async def answer(did: int, c: Caller = Depends(auth.caller)) -> dict:
    """Phone simulator picked up the call (stops the no-answer timer)."""
    _own_delivery(did, c)
    core.virtual_deadlines.pop(did, None)
    core.update_delivery(did, "answered")
    return {"ok": True}


@router.post("/api/deliveries/{did}/decline")
async def decline(did: int, c: Caller = Depends(auth.caller)) -> dict:
    _own_delivery(did, c)
    core.virtual_deadlines.pop(did, None)
    await core.no_answer(did)
    return {"ok": True}


@router.get("/api/deliveries")
def deliveries(status: str | None = None, village_id: int | None = None, real: bool = False, limit: int = Query(100, le=1000), c: Caller = Depends(auth.caller)) -> list[dict]:
    auth.require_operator(c)
    with session_scope() as s:
        stmt = select(Delivery)
        if status:
            stmt = stmt.where(Delivery.status == status)
        if village_id:
            stmt = stmt.where(Delivery.village_id == village_id)
        if real:
            stmt = stmt.where(Delivery.provider != "sim")
        return [d.to_dict() for d in s.scalars(stmt.order_by(Delivery.id.desc()).limit(limit))]


@router.get("/api/checkon")
def checkon(village_id: int | None = None, volunteer_id: int | None = None, taluk: str | None = None, limit: int = Query(300, le=2000), c: Caller = Depends(auth.caller)) -> dict:
    """People who have not confirmed safe for an active alert - the volunteer's to-do list.
    A volunteer sees only their own village (whatever they ask for); the operator sees any."""
    if not c.operator:
        if c.person is None:
            raise HTTPException(401, "sign-in required")
        if c.person.role not in {"volunteer", "officer"}:
            raise HTTPException(403, "only volunteers can see the check-on list")
        village_id, volunteer_id, taluk = c.person.village_id, None, None
    with session_scope() as s:
        if volunteer_id and not village_id:
            vol = s.get(Person, volunteer_id)
            if not vol:
                raise HTTPException(404, "volunteer not found")
            village_id = vol.village_id
        stmt = select(Alert).where(Alert.status == "active", Alert.level.in_(["warning", "danger"]))
        if village_id:
            stmt = stmt.where(Alert.village_id == village_id)
        alerts_ = list(s.scalars(stmt))
        if taluk:
            alerts_ = [a for a in alerts_ if core.villages.get(a.village_id, {}).get("taluk") == taluk]
        ids = [a.id for a in alerts_]
        items = []
        if ids:
            rows = s.execute(
                select(Delivery, Person).join(Person, Person.id == Delivery.person_id).where(Delivery.alert_id.in_(ids), Delivery.kind == "alert")
            ).all()
            best: dict[tuple[int, int], tuple[Delivery, Person]] = {}
            for d, p in rows:
                k = (d.alert_id, p.id)
                cur = best.get(k)
                if cur is None or STATUS_RANK.get(d.status, 0) > STATUS_RANK.get(cur[0].status, 0) or (d.escalated and not cur[0].escalated):
                    best[k] = (d, p)
            for (aid, _), (d, p) in best.items():
                if d.status == "confirmed" or p.role == "volunteer":
                    continue
                v = core.villages.get(d.village_id, {})
                items.append(
                    {
                        "alert_id": aid,
                        "delivery_id": d.id,
                        "person": p.to_dict(),
                        "village": v.get("name"),
                        "village_kn": v.get("name_kn"),
                        "village_id": d.village_id,
                        "status": d.status,
                        "attempts": d.attempts,
                        "escalated": d.escalated,
                        "priority": 0 if d.status == "help" else (1 if d.escalated else 2),
                    }
                )
        items.sort(key=lambda x: (x["priority"], x["village"] or "", x["person"]["name"]))
    counts = {"help": sum(1 for i in items if i["status"] == "help"), "escalated": sum(1 for i in items if i["escalated"] and i["status"] != "help"), "pending": len(items)}
    return {"village_id": village_id, "counts": counts, "items": items[:limit]}


class MarkIn(BaseModel):
    alert_id: int
    person_id: int
    outcome: str  # safe|help
    by: str = "volunteer"


@router.post("/api/checkon/mark")
async def checkon_mark(body: MarkIn, c: Caller = Depends(auth.caller)) -> dict:
    if body.outcome not in {"safe", "help"}:
        raise HTTPException(400, "outcome must be safe or help")
    by = body.by
    if not c.operator:
        if c.person is None:
            raise HTTPException(401, "sign-in required")
        if c.person.role not in {"volunteer", "officer"}:
            raise HTTPException(403, "only volunteers can mark people")
        with session_scope() as s:
            a = s.get(Alert, body.alert_id)
            avid = a.village_id if a else None
        if avid != c.person.village_id:
            raise HTTPException(403, "that alert is not in your village")
        by = f"volunteer:{c.person.id}"  # recorded by the server, not claimed by the client
    ok = await core.mark_person(body.alert_id, body.person_id, body.outcome, by=by)
    if not ok:
        raise HTTPException(404, "no delivery for that person/alert")
    return {"ok": True}


# ----------------------------------------------------------------- field reports
class ReportIn(BaseModel):
    kind: str
    note: str = ""
    person_id: int | None = None
    village_id: int | None = None
    lat: float | None = None
    lon: float | None = None


@router.post("/api/reports")
async def create_report(body: ReportIn, c: Caller = Depends(auth.caller)) -> dict:
    if body.kind not in {"strike", "damage", "injury", "shelter_full", "other"}:
        raise HTTPException(400, "bad kind")
    ground.allow_report(c.person.id if c.person else None)  # at most 6 reports an hour per person, checked before anything is stored
    auth.require_signed_in(c)  # no anonymous reports: they would reach the dashboard and the officer's feed
    if c.person is not None:
        body.person_id, body.village_id = c.person.id, c.person.village_id
    vid = body.village_id
    if vid is None and body.person_id:
        with session_scope() as s:
            p = s.get(Person, body.person_id)
            vid = p.village_id if p else None
    with session_scope() as s:
        r = FieldReport(person_id=body.person_id, village_id=vid, kind=body.kind, note=body.note[:1000], lat=body.lat, lon=body.lon, ts=core.clock.now())
        s.add(r)
        s.flush()
        d = r.to_dict()
    v = core.villages.get(vid or -1, {})
    icon = {"strike": "⚡", "damage": "🏚️", "injury": "🚑", "shelter_full": "🏫", "other": "📝"}[body.kind]
    sev = "critical" if body.kind == "injury" else "medium"
    await core.emit("field_report", f"{icon} Field report ({body.kind.replace('_', ' ')}) · {v.get('name', 'unknown village')}: {body.note[:120]}", sev, vid, {"report": d})
    return d


@router.get("/api/reports")
def reports(limit: int = 100, c: Caller = Depends(auth.caller)) -> list[dict]:
    with session_scope() as s:
        out = []
        for r in s.scalars(select(FieldReport).order_by(FieldReport.id.desc()).limit(limit)):
            d = r.to_dict()
            if not c.operator:
                d["person_id"] = None  # who reported is not public
            d["village"] = core.villages.get(r.village_id or -1, {}).get("name")
            out.append(d)
        return out


# ----------------------------------------------------------------- beacons
@router.get("/api/beacons")
def beacons() -> list[dict]:
    out = []
    for b in core.beacons.values():
        v = core.villages.get(b["village_id"], {})
        out.append({**b, "village": v.get("name"), "village_kn": v.get("name_kn"), "taluk": v.get("taluk"), "lat": v.get("lat"), "lon": v.get("lon")})
    return out


@router.get("/api/beacons/{bid}/state")
def beacon_state(bid: str) -> dict:
    """Tiny JSON polled by ESP32 beacons every few seconds."""
    if bid not in core.beacons:
        raise HTTPException(404, "unknown beacon")
    return core.beacon_state(bid)


class HeartbeatIn(BaseModel):
    battery: float | None = None
    firmware: str = ""
    rssi: int | None = None


@router.post("/api/beacons/{bid}/heartbeat")
def beacon_heartbeat(bid: str, body: HeartbeatIn) -> dict:
    if bid not in core.beacons:
        raise HTTPException(404, "unknown beacon")
    now = datetime.utcnow()
    with session_scope() as s:
        b = s.get(Beacon, bid)
        if b:
            b.last_seen, b.battery, b.firmware, b.is_virtual = now, body.battery, body.firmware[:32], False
    core.beacons[bid].update({"last_seen": now.isoformat(), "battery": body.battery, "firmware": body.firmware, "is_virtual": False})
    return core.beacon_state(bid)


# ----------------------------------------------------------------- analytics & reports
@router.get("/api/stats")
def stats() -> dict:
    with session_scope() as s:
        people_total = s.scalar(select(func.count()).select_from(Person))
        real_total = s.scalar(select(func.count()).select_from(Person).where(Person.is_synthetic.is_(False)))
        by_role = dict(s.execute(select(Person.role, func.count()).group_by(Person.role)).all())
        by_lang = dict(s.execute(select(Person.language, func.count()).group_by(Person.language)).all())
        keypad = s.scalar(select(func.count()).select_from(Person).where(Person.keypad_phone.is_(True)))
        storms = s.scalar(select(func.count()).select_from(Storm))
        alerts_total = s.scalar(select(func.count()).select_from(Alert))
        by_channel = dict(s.execute(select(Delivery.channel, func.count()).group_by(Delivery.channel)).all())
        by_status = dict(s.execute(select(Delivery.status, func.count()).where(Delivery.kind == "alert").group_by(Delivery.status)).all())
    with_shelter = sum(1 for v in core.villages.values() if v.get("shelter"))
    taluk_rows: dict[str, dict] = {}
    for v in core.villages.values():
        t = taluk_rows.setdefault(v["taluk"], {"taluk": v["taluk"], "district": v["district"], "villages": 0, "population": 0, "warning": 0, "danger": 0})
        t["villages"] += 1
        t["population"] += v["population"]
    for vid, st in core.vstate.items():
        t = taluk_rows[core.villages[vid]["taluk"]]
        if st.current in {"warning", "danger"}:
            t[st.current] += 1
    pending_by_taluk: dict[str, list[int]] = {}
    for (aid, pid), o in core.outcomes.items():
        tk = core.villages.get(o.village_id, {}).get("taluk")
        if tk:
            arr = pending_by_taluk.setdefault(tk, [0, 0, 0])
            arr[0] += 1
            arr[1] += o.status == "confirmed"
            arr[2] += o.status == "help"
    for tk, (n, safe, hlp) in pending_by_taluk.items():
        taluk_rows[tk].update({"alerted": n, "safe": safe, "help": hlp})
    return {
        "coverage": {
            "villages": len(core.villages),
            "villages_with_shelter": with_shelter,
            "population": sum(v["population"] for v in core.villages.values()),
            "registered": people_total,
            "registered_real": real_total,
            "by_role": by_role,
            "by_language": by_lang,
            "keypad_phones": keypad,
            "beacons": len(core.beacons),
        },
        "history": {"storms": storms, "alerts": alerts_total, "messages_by_channel": by_channel, "alert_delivery_status": by_status},
        "live": core.stats(),
        "timeline": list(core.timeline),
        "taluks": sorted(taluk_rows.values(), key=lambda t: (-(t.get("alerted") or 0), -t["danger"], -t["warning"], t["taluk"])),
    }


@router.get("/api/storms")
def storms() -> list[dict]:
    with session_scope() as s:
        return [st.to_dict() for st in s.scalars(select(Storm).order_by(Storm.id.desc()).limit(50))]


@router.get("/api/storms/{sid}")
def storm(sid: int) -> dict:
    with session_scope() as s:
        st = s.get(Storm, sid)
        if not st:
            raise HTTPException(404, "storm not found")
        d = st.to_dict()
    if not d["stats"]:
        d["stats"] = core.storm_stats(sid)
    return d


@router.post("/api/storms/{sid}/report", dependencies=[Depends(require_admin)])
async def storm_report(sid: int) -> dict:
    with session_scope() as s:
        if not s.get(Storm, sid):
            raise HTTPException(404, "storm not found")
    stats_ = core.storm_stats(sid)
    summary = await ai.storm_report(stats_)
    from .core import template_report

    ai_made = bool(summary)
    summary = summary or template_report(stats_)
    with session_scope() as s:
        st = s.get(Storm, sid)
        st.stats, st.summary_md, st.ai_generated = stats_, summary, ai_made
        return st.to_dict()


@router.post("/api/brief", dependencies=[Depends(require_admin)])
async def brief() -> dict:
    data = core.situation_data()
    text = await ai.situation_brief(data)
    if text:
        return {"brief": text, "ai": True, "data": data}
    s = data["stats"]
    lines = [
        f"**Situation** - {len(data['cells'])} active storm cell(s). "
        + " ".join(f"{c['id']} is {c['near']}, moving {c['moving']} at {c['speed_kmh']} km/h." for c in data["cells"][:3]),
        "",
        "**Priority actions**",
    ]
    n = 1
    if data["help_requests"]:
        lines.append(f"{n}. Dispatch help to: " + ", ".join(f"{h['village']} ({h['people']})" for h in data["help_requests"]))
        n += 1
    if data["most_unconfirmed"]:
        lines.append(f"{n}. Volunteers to check unconfirmed people in: " + ", ".join(f"{u['village']} ({u['people']})" for u in data["most_unconfirmed"][:4]))
        n += 1
    if data["villages_at_risk"]:
        lines.append(f"{n}. Next villages in the path: " + ", ".join(f"{v['village']} (~{int(v['eta_min'] or 0)} min)" for v in data["villages_at_risk"][:5]))
    lines += ["", f"**Outlook** - {s['villages']['warning'] + s['villages']['danger']} villages under warning/danger; {s['people']['safe']} of {s['people']['alerted']} alerted people confirmed safe."]
    return {"brief": "\n".join(lines), "ai": False, "data": data}


class PreviewIn(BaseModel):
    village_id: int
    level: str = "warning"
    eta: float | None = 20
    lang: str = "kn"
    use_ai: bool = False


@router.post("/api/preview")
async def preview(body: PreviewIn) -> dict:
    v = core.villages.get(body.village_id)
    if not v or body.level not in messages.TEMPLATES:
        raise HTTPException(400, "bad village or level")
    texts = {lang: messages.render(body.level, lang, eta=body.eta, shelter=v.get("shelter"), village=v["name"]) for lang in ("kn", "hi", "te", "en")}
    text, english = texts[body.lang].text, texts["en"].text
    url, provider = await tts.synthesize(text, body.lang)
    chat = messages.chat_text(body.level, body.lang, text, v["name"])
    # "ai" is always False: alerts are fixed templates. "sms" is the old name of the chat-message form, kept for older clients.
    return {"text": text, "english": english, "audio_url": url, "tts": provider, "ai": False, "chat": chat, "sms": chat}


class TestAlertIn(BaseModel):
    person_id: int
    level: str = "warning"
    eta: float = 20


@router.post("/api/test-alert", dependencies=[Depends(require_admin)])
async def test_alert(body: TestAlertIn) -> dict:
    """Send a one-off, clearly labelled TEST alert to one real person. Operator only (admin token)."""
    with session_scope() as s:
        p = s.get(Person, body.person_id)
        if not p:
            raise HTTPException(404, "person not found")
        if p.is_synthetic:
            raise HTTPException(400, "synthetic people cannot receive real alerts")
        vid = p.village_id
        now = core.clock.now()
        a = Alert(village_id=vid, level=body.level, eta_min=body.eta, ts=now, status="cleared", cleared_at=now, cell_id="TEST")
        s.add(a)
        s.flush()
        aid = a.id
    v = core.villages[vid]
    texts = core._messages_for(vid, body.level, body.eta)
    lang = p.language if p.language in texts else "kn"
    from .db import Delivery as D

    created = []
    with session_scope() as s:
        p = s.get(Person, body.person_id)
        a = s.get(Alert, aid)
        a.message_kn, a.message_en = messages.test_text(texts["kn"].text, "kn"), messages.test_text(texts["en"].text, "en")
        routes = core._routes(p, "alert")
        if not routes:
            raise HTTPException(409, "this person has no free channel (Telegram or the app) to receive a test")
        for channel, provider in routes:
            d = D(alert_id=aid, person_id=p.id, village_id=vid, kind="alert", channel=channel, provider=provider, status="queued", language=lang, text=messages.test_text(texts[lang].text, lang), created_at=now, updated_at=now)
            s.add(d)
            s.flush()
            created.append(d.id)
    for did in created:
        core.queue.put_nowait(did)
    await core.emit("test", f"🧪 Test alert sent to {p.name} · {v['name']}", "info", vid)
    return {"alert_id": aid, "deliveries": created}


@router.get("/api/events")
def events(limit: int = 100) -> list[dict]:
    with session_scope() as s:
        return [e.to_dict() for e in s.scalars(select(EventLog).order_by(EventLog.id.desc()).limit(limit))]


_stt_limit = RateLimiter(30, 3600)  # voice notes per hour per address (they use the free Groq quota)
_ask_limit = RateLimiter(20, 3600)  # questions per hour per address


def _ip(request: Request) -> str:
    return (request.headers.get("x-forwarded-for") or (request.client.host if request.client else "?")).split(",")[0].strip()


@router.post("/api/stt")
async def stt(request: Request, file: UploadFile = File(...), lang: str | None = Form(default=None)) -> dict:
    """Speech to text (Whisper on Groq) for Kannada, Hindi, Telugu and English voice notes."""
    if not settings.groq_enabled:
        raise HTTPException(503, "speech-to-text needs GROQ_API_KEY")
    if not _stt_limit.allow(_ip(request)):
        raise HTTPException(429, "too many voice notes from this address; try again later")
    audio = await file.read()
    if len(audio) > 20 * 1024 * 1024:
        raise HTTPException(413, "audio is too large (20 MB limit)")
    try:
        text = await ai.transcribe(audio, file.filename or "audio.m4a", lang)
    except httpx.HTTPError as exc:
        raise HTTPException(502, f"speech-to-text failed: {exc.__class__.__name__}")
    return {"text": text}


class AskIn(BaseModel):
    question: str = Field(min_length=2, max_length=500)
    language: str = "kn"
    village_id: int | None = None


@router.post("/api/ask")
async def ask(body: AskIn, request: Request) -> dict:
    """Ask Minchu: a villager's lightning-safety question, answered in their language (Groq), using what the warning
    system knows about their village. Without a key, or if Groq is down, the standard safety text is returned."""
    if not _ask_limit.allow(_ip(request)):
        raise HTTPException(429, "too many questions from this address; try again later")
    lang = body.language if body.language in messages.LANG_NAMES else "kn"
    ctx = None
    if body.village_id is not None:
        ctx = core.village_context(body.village_id)
        if ctx is None:
            raise HTTPException(400, "unknown village")
    answer, used = await ai.ask(body.question, lang, ctx)
    return {"answer": answer, "lang": lang, "ai": used}


# ----------------------------------------------------------------- Twilio webhooks (optional demo call)
_twilio_hits = RateLimiter(120, 60.0)  # webhooks per minute per source address: a demo makes a handful


async def _twilio_params(request: Request) -> dict[str, str]:
    """Only a configured, correctly signed request from Twilio gets through."""
    if not settings.twilio_enabled:
        raise HTTPException(404, "not found")  # the optional demo call is off: these routes do not exist
    ip = (request.headers.get("x-forwarded-for") or (request.client.host if request.client else "?")).split(",")[0].strip()
    if not _twilio_hits.allow(ip):
        raise HTTPException(429, "too many requests")
    if int(request.headers.get("content-length") or 0) > 20_000:
        raise HTTPException(413, "request too large")
    form = await request.form()
    params = {k: str(v)[:500] for k, v in form.items()}
    url = str(request.url)
    if settings.public_base_url:
        url = settings.public_base_url + request.url.path + (f"?{request.url.query}" if request.url.query else "")
    if not twilio.valid_signature(url, params, request.headers.get("X-Twilio-Signature")):
        raise HTTPException(403, "invalid Twilio signature")
    return params


def _xml(body: str) -> Response:
    return Response(content=body, media_type="application/xml")


@router.post("/twilio/voice/{did}")
async def twilio_voice(did: int, request: Request, repeat: int = 0) -> Response:
    await _twilio_params(request)
    if core._is_twilio_delivery(did):
        core.update_delivery(did, "answered")
    return _xml(core.twiml_for(did, repeat=bool(repeat)))


@router.post("/twilio/gather/{did}")
async def twilio_gather(did: int, request: Request) -> Response:
    params = await _twilio_params(request)
    return _xml(await core.twilio_gather(did, params.get("Digits", "")))


@router.post("/twilio/status/{did}")
async def twilio_status(did: int, request: Request) -> PlainTextResponse:
    params = await _twilio_params(request)
    await core.twilio_status(did, params.get("CallStatus", ""))
    return PlainTextResponse("ok")


@router.post("/twilio/sms")
async def twilio_sms(request: Request) -> Response:
    params = await _twilio_params(request)
    reply = await core.sms_inbound(params.get("From", ""), params.get("Body", ""), params.get("MessageSid") or params.get("SmsMessageSid"))
    if reply:
        from xml.sax.saxutils import escape

        return _xml(f'<?xml version="1.0" encoding="UTF-8"?><Response><Message>{escape(reply)}</Message></Response>')
    return _xml('<?xml version="1.0" encoding="UTF-8"?><Response></Response>')


@router.post("/twilio/inbound")
async def twilio_inbound(request: Request) -> Response:
    """A call to the Twilio number: an approved demo number hears its village status, anyone else a fixed line."""
    params = await _twilio_params(request)
    text, lang = core.inbound_call_status(params.get("From", ""))
    audio, _ = await tts.synthesize(text, lang)
    return _xml(twilio.say_twiml(text, lang, core._abs(audio)))


# ----------------------------------------------------------------- WebSocket
@router.websocket("/ws")
async def ws_endpoint(ws: WebSocket, topics: str = "dashboard", token: str | None = None, admin: str | None = None) -> None:
    # `app:<id>` / `phone:<id>` carry one person's alerts, so they need that person's token (or the operator's)
    def allowed(ts) -> set[str]:
        ok = {t for t in ts if auth.ws_allowed(t, token, admin)}
        return ok or {"dashboard"}  # never fall through to the hub's "empty means everything"

    wanted = allowed(t for t in topics.split(",") if t)
    await core.hub.connect(ws, wanted)
    try:
        await ws.send_json({"type": "hello", "topics": sorted(wanted), "mode": core.mode})
        while True:
            msg: Any = await ws.receive_json()
            if isinstance(msg, dict) and "subscribe" in msg:
                core.hub.set_topics(ws, allowed(t for t in msg["subscribe"] if isinstance(t, str)))
            elif isinstance(msg, dict) and msg.get("type") == "ping":
                await ws.send_json({"type": "pong", "t": core.clock.now().isoformat()})
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        await core.hub.disconnect(ws)
