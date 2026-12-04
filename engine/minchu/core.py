"""The Minchu engine: storm source -> nowcast -> alert decisions -> deliveries
-> responses -> escalation -> all-clear -> post-storm report."""

from __future__ import annotations

import asyncio
import heapq
import itertools
import logging
import random
import statistics
import time
from collections import Counter, deque
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select, update

from . import ai, ground, helpdesk, household, messages, sms_flow, tts, webpush
from .channels import push, sms, twilio
from .channels.mqtt import BeaconMqtt
from .config import normalize_phone, settings
from .db import Alert, Beacon, Delivery, EventLog, FieldReport, Person, Storm, Village, session_scope
from .geo import compass8, haversine_km
from .nowcast import LEVEL_RANK, Nowcaster, VillageThreat
from .realtime import Hub
from .simulator import SCENARIOS, Simulator
from .storm import IST, Cell, RiskGrid, SimClock, Strike
from .weather import LiveWeather, fetch_conditions

log = logging.getLogger("minchu.core")

STATUS_RANK = {"failed": 0, "no_answer": 1, "queued": 2, "ringing": 3, "delivered": 4, "answered": 5, "help": 6, "confirmed": 7}
FINAL = {"confirmed", "help"}
LEVEL_CODE = {"clear": 0, "watch": 1, "warning": 2, "danger": 3}


@dataclass
class VillageState:
    alert_id: int | None = None
    alert_level: str = "clear"  # highest level alerted in this episode
    current: str = "clear"  # latest computed level
    eta: float | None = None
    cell: str = ""
    distance_km: float | None = None
    since: datetime | None = None
    last_threat: datetime | None = None


@dataclass
class PersonOutcome:
    status: str = "queued"
    attempts: int = 0
    escalated: bool = False
    sent_at: datetime | None = None
    responded_at: datetime | None = None
    village_id: int = 0


@dataclass(order=True)
class Scheduled:
    due: datetime
    seq: int
    delivery_id: int = field(compare=False)
    action: str = field(compare=False)


class Core:
    def __init__(self, hub: Hub) -> None:
        self.hub = hub
        self.mode = settings.mode if settings.mode in {"sim", "live"} else "sim"
        self.clock = SimClock(speed=settings.sim_speed if self.mode == "sim" else 1.0)
        self.sim = Simulator()
        self.live: LiveWeather | None = None
        self.villages: dict[int, dict] = {}
        self.nowcaster: Nowcaster | None = None
        self.grid: RiskGrid | None = None
        self.vstate: dict[int, VillageState] = {}
        self.outcomes: dict[tuple[int, int], PersonOutcome] = {}  # (alert_id, person_id)
        self.alert_village: dict[int, int] = {}
        self.storm_id: int | None = None
        self.storm_started: datetime | None = None
        self.events: deque[dict] = deque(maxlen=250)
        self.schedule: list[Scheduled] = []
        self._seq = itertools.count()
        self.rng = random.Random(11)
        self.queue: asyncio.Queue[int] = asyncio.Queue()
        self.virtual_deadlines: dict[int, float] = {}
        self.weather: list[dict] = []
        self.weather_at: float = 0.0
        self.telegram = None
        self.mqtt = BeaconMqtt()
        self.beacons: dict[str, dict] = {}
        self.timeline: deque[dict] = deque(maxlen=400)
        self._tick = 0
        self._last_step: datetime | None = None
        self._live_refresh_task: asyncio.Task | None = None
        self._live_next: float = 0.0
        self.started_wall = time.time()
        self.demo_person_id: int | None = None
        self.demo_volunteer_id: int | None = None
        self._escalation_announced: set[int] = set()

    # ------------------------------------------------------------------ setup
    def load(self) -> None:
        with session_scope() as s:
            vs = list(s.scalars(select(Village)))
            self.villages = {v.id: v.to_dict() for v in vs}
            for b in s.scalars(select(Beacon)):
                self.beacons[b.id] = b.to_dict()
            demo = s.scalar(select(Person).where(Person.is_demo.is_(True), Person.role != "volunteer").order_by(Person.id))
            vol = s.scalar(select(Person).where(Person.is_demo.is_(True), Person.role == "volunteer").order_by(Person.id))
            self.demo_person_id = demo.id if demo else None
            self.demo_volunteer_id = vol.id if vol else None
        ids = list(self.villages)
        self.nowcaster = Nowcaster(ids, [self.villages[i]["lat"] for i in ids], [self.villages[i]["lon"] for i in ids])
        lats = [v["lat"] for v in self.villages.values()]
        lons = [v["lon"] for v in self.villages.values()]
        self.bbox = (min(lats) - 0.15, max(lats) + 0.15, min(lons) - 0.15, max(lons) + 0.15)
        self.grid = RiskGrid(*self.bbox, step=0.05)
        log.info("loaded %d villages, %d beacons", len(self.villages), len(self.beacons))

    # ------------------------------------------------------------------ events
    async def emit(self, kind: str, text: str, severity: str = "info", village_id: int | None = None, data: dict | None = None, persist: bool = True) -> None:
        now = self.clock.now()
        ev = {"ts": now.isoformat(), "kind": kind, "severity": severity, "text": text, "village_id": village_id, "data": data or {}}
        self.events.appendleft(ev)
        if persist:
            with session_scope() as s:
                s.add(EventLog(ts=now, kind=kind, severity=severity, text=text, village_id=village_id, data=data))
        await self.hub.publish("dashboard", {"type": "event", "event": ev})

    # ------------------------------------------------------------------ control
    async def start_scenario(self, scenario_id: str, speed: float | None = None) -> dict:
        await self.reset(keep_events=False)
        self.mode = "sim"
        self.clock.reset(speed=speed if speed is not None else settings.sim_speed)
        sc = self.sim.start(scenario_id, self.clock.now())
        await self.emit("scenario", f"Scenario started: {sc.name}", "info", data={"scenario": sc.id})
        return sc.to_dict()

    async def stop_scenario(self) -> None:
        self.sim.stop()
        await self.emit("scenario", "Scenario stopped by operator", "info")

    async def set_speed(self, speed: float) -> None:
        if self.mode == "live":
            return
        self.clock.set_speed(max(0.0, min(speed, 120.0)))

    async def set_mode(self, mode: str) -> None:
        if mode not in {"sim", "live"}:
            raise ValueError(mode)
        await self.reset(keep_events=True)
        self.mode = mode
        if mode == "live":
            self.clock.reset(speed=1.0)
            self.live = LiveWeather(self.bbox, settings.live_grid_step)
            self._live_next = 0.0
            await self.emit("mode", "Switched to LIVE mode - Open-Meteo thunderstorm detection", "info")
        else:
            self.clock.reset(speed=settings.sim_speed)
            await self.emit("mode", "Switched to simulation mode", "info")

    async def reset(self, keep_events: bool = False) -> None:
        """Clear storm state (alerts in the DB are kept for history but closed)."""
        now = self.clock.now()
        self.sim.clear()
        self.vstate.clear()
        self.outcomes.clear()
        self.alert_village.clear()
        self.schedule.clear()
        self.virtual_deadlines.clear()
        self.timeline.clear()
        if self.grid is not None:
            self.grid.values[:] = 0
        with session_scope() as s:
            s.execute(update(Alert).where(Alert.status == "active").values(status="cleared", cleared_at=now))
            s.execute(update(Delivery).where(Delivery.status.in_(["queued", "ringing"])).values(status="failed", error="reset"))
            s.execute(update(Beacon).values(level="clear"))
            if self.storm_id:
                st = s.get(Storm, self.storm_id)
                if st and not st.ended_at:
                    st.ended_at = now
        for b in self.beacons.values():
            b["level"] = "clear"
            self.mqtt.publish(b["id"], {"level": "clear"})
        self.storm_id = None
        self.storm_started = None
        if not keep_events:
            self.events.clear()
        while not self.queue.empty():
            self.queue.get_nowait()
        await self.hub.publish("*", {"type": "reset"})

    # ------------------------------------------------------------------ main loop
    async def run(self) -> None:
        if settings.autostart_scenario and self.mode == "sim":
            await self.start_scenario(settings.default_scenario)
        while True:
            t0 = time.monotonic()
            try:
                await self.step()
            except Exception:
                log.exception("engine step failed")
            await asyncio.sleep(max(0.05, 1.0 - (time.monotonic() - t0)))

    @property
    def cells(self) -> list[Cell]:
        if self.mode == "live":
            return self.live.cells if self.live else []
        return self.sim.cells

    @property
    def strikes(self) -> list[Strike]:
        return self.sim.strikes if self.mode == "sim" else []

    async def step(self) -> None:
        now = self.clock.now()
        dt_min = 0.0 if self._last_step is None else max(0.0, (now - self._last_step).total_seconds() / 60)
        self._last_step = now
        self._tick += 1

        if self.mode == "sim":
            self.sim.step(now)
            if self._tick % 2 == 0 and self.grid is not None:
                self.grid.from_cells(self.sim.cells)
        else:
            await self._live_tick(dt_min)

        assert self.nowcaster is not None
        threats = self.nowcaster.evaluate(
            self.cells,
            self.strikes,
            now,
            buffer_km=settings.strike_buffer_km,
            warning_min=settings.warning_minutes,
            watch_min=settings.watch_minutes,
            danger_strike_km=settings.danger_strike_km,
        )
        await self.process_threats(threats, now)
        await self.process_schedule(now)
        await self.process_virtual_timeouts(now)
        await ground.maybe_announce(self)  # citizen lightning reports -> dashboard feed (throttled inside)

        if self.mode == "sim" and self.sim.running and self.sim.finished(now, settings.all_clear_minutes):
            name = self.sim.scenario.name if self.sim.scenario else ""
            self.sim.stop()
            await self.emit("scenario", f"Scenario complete: {name}", "info")
            await self.finish_storm()
        if self.mode == "live" and self.storm_id and not any(v.alert_id for v in self.vstate.values()):
            await self.finish_storm()

        if self._tick % 5 == 0:
            self.record_timeline(now)
        await self.hub.publish("dashboard", self.snapshot(now))
        if self._tick % 3 == 1 and self.grid is not None:
            await self.hub.publish("dashboard", {"type": "grid", "grid": self.grid.payload()})
        if settings.weather_panel and time.time() - self.weather_at > 600:
            self.weather_at = time.time()
            asyncio.create_task(self.refresh_weather_panel())

    async def _live_tick(self, dt_min: float) -> None:
        if self.live is None:
            self.live = LiveWeather(self.bbox, settings.live_grid_step)
        if time.monotonic() >= self._live_next and (self._live_refresh_task is None or self._live_refresh_task.done()):
            self._live_next = time.monotonic() + settings.live_refresh_s

            async def _refresh() -> None:
                assert self.live is not None
                try:
                    await self.live.refresh(self.clock.now())
                    if self.grid is not None:
                        self.grid = self.live.grid
                    feed = "MET Norway" if self.live.source == "met.no" else "Open-Meteo"
                    await self.emit(
                        "live",
                        f"Live weather refresh ({feed}): {self.live.points} grid points, {len(self.live.cells)} storm cell(s) detected",
                        "info",
                        persist=False,
                    )
                except Exception as exc:
                    self.live.last_error = repr(exc)
                    self._live_next = time.monotonic() + 60
                    log.warning("live refresh failed: %r", exc)

            self._live_refresh_task = asyncio.create_task(_refresh())
        else:
            self.live.advect(dt_min)

    async def refresh_weather_panel(self) -> None:
        towns = sorted((v for v in self.villages.values() if v["place"] == "town"), key=lambda v: -v["population"])[:6]
        if not towns:
            return
        try:
            self.weather = await fetch_conditions(towns)
            await self.hub.publish("dashboard", {"type": "weather", "weather": self.weather})
        except Exception as exc:
            log.info("weather panel refresh failed: %r", exc)

    # ------------------------------------------------------------------ alert decisions
    async def process_threats(self, threats: dict[int, VillageThreat], now: datetime) -> None:
        for vid, th in threats.items():
            st = self.vstate.setdefault(vid, VillageState())
            st.current, st.eta, st.cell, st.distance_km = th.level, th.eta_min, th.cell_id, th.distance_km
            if th.level in {"warning", "danger"} or (th.level == "watch" and st.alert_level in {"clear", "watch"}):
                st.last_threat = now
            if LEVEL_RANK[th.level] > LEVEL_RANK[st.alert_level]:
                await self.escalate(vid, st, th, now)

        for vid, st in list(self.vstate.items()):
            if vid in threats:
                continue
            st.current, st.eta, st.distance_km = "clear", None, None
            if st.alert_id is None:
                if st.last_threat is None or now - st.last_threat > timedelta(minutes=5):
                    self.vstate.pop(vid, None)
                continue
            quiet = st.last_threat is None or now - st.last_threat >= timedelta(minutes=settings.all_clear_minutes)
            if st.alert_level == "watch":
                if st.last_threat is None or now - st.last_threat >= timedelta(minutes=10):
                    await self.close_watch(vid, st, now)
            elif quiet:
                assert self.nowcaster is not None
                ns = self.nowcaster.nearest_strike_km(vid, self.strikes, now - timedelta(minutes=settings.all_clear_minutes))
                if ns is None or ns > 15:
                    await self.all_clear(vid, st, now)

    def _ensure_storm(self, now: datetime) -> int:
        if self.storm_id:
            return self.storm_id
        if self.mode == "sim" and self.sim.scenario:
            title, scen = self.sim.scenario.name, self.sim.scenario.id
        else:
            title, scen = f"Thunderstorm event · {now.strftime('%d %b %Y %H:%M')}", "live"
        with session_scope() as s:
            st = Storm(title=title, scenario=scen, mode=self.mode, started_at=now)
            s.add(st)
            s.flush()
            self.storm_id = st.id
        self.storm_started = now
        return self.storm_id

    async def escalate(self, vid: int, st: VillageState, th: VillageThreat, now: datetime) -> None:
        v = self.villages[vid]
        prev = st.alert_level
        storm_id = self._ensure_storm(now)
        with session_scope() as s:
            if st.alert_id is None:
                a = Alert(village_id=vid, level=th.level, cell_id=th.cell_id, eta_min=th.eta_min, distance_km=th.distance_km, ts=now, storm_id=storm_id)
                s.add(a)
                s.flush()
                st.alert_id = a.id
                st.since = now
                self.alert_village[a.id] = vid
            else:
                a = s.get(Alert, st.alert_id)
                if a:
                    # eta_min records the lead time people actually got: keep the
                    # value from the moment the warning went out (watch -> warning)
                    if prev == "watch":
                        a.eta_min, a.distance_km = th.eta_min, th.distance_km
                    a.level = th.level
        st.alert_level = th.level
        eta_txt = "now" if not th.eta_min else f"~{messages.round_eta(th.eta_min)} min"
        if th.level == "watch":
            self.set_beacon_level(vid, "watch")
            await self.fan_out(vid, st.alert_id, "watch", th.eta_min, roles={"volunteer"})
            await self.emit("watch", f"WATCH · {v['name']} ({v['taluk']}) - storm {eta_txt}", "low", vid)
        elif th.level in {"warning", "danger"} and prev in {"clear", "watch"}:
            self.set_beacon_level(vid, th.level)
            n = await self.fan_out(vid, st.alert_id, th.level, th.eta_min)
            sev = "critical" if th.level == "danger" else "high"
            await self.emit(th.level, f"{th.level.upper()} · {v['name']} ({v['taluk']}) - lightning {eta_txt}. Alerting {n} people", sev, vid, {"people": n})
        elif th.level == "danger" and prev == "warning":
            self.set_beacon_level(vid, "danger")
            await self.emit("danger", f"DANGER · lightning now striking near {v['name']} ({v['taluk']})", "critical", vid)
        await self.hub.publish(f"village:{vid}", {"type": "village_alert", "village_id": vid, "level": th.level, "eta_min": th.eta_min, "alert_id": st.alert_id})

    async def close_watch(self, vid: int, st: VillageState, now: datetime) -> None:
        with session_scope() as s:
            a = s.get(Alert, st.alert_id) if st.alert_id else None
            if a:
                a.status, a.cleared_at = "cleared", now
        self.set_beacon_level(vid, "clear")
        self.vstate.pop(vid, None)
        await self.hub.publish(f"village:{vid}", {"type": "village_alert", "village_id": vid, "level": "clear"})

    async def all_clear(self, vid: int, st: VillageState, now: datetime) -> None:
        v = self.villages[vid]
        alert_id = st.alert_id
        with session_scope() as s:
            a = s.get(Alert, alert_id) if alert_id else None
            if a:
                a.status, a.cleared_at = "cleared", now
        self.set_beacon_level(vid, "all_clear")
        if alert_id:
            await self.fan_out(vid, alert_id, "all_clear", None, only_alerted=True)
        await self.emit("all_clear", f"ALL CLEAR · {v['name']} - no strikes within 15 km for {int(settings.all_clear_minutes)} min", "ok", vid)
        await self.hub.publish(f"village:{vid}", {"type": "village_alert", "village_id": vid, "level": "all_clear", "alert_id": alert_id})
        self.vstate.pop(vid, None)

    # ------------------------------------------------------------------ beacons
    def set_beacon_level(self, vid: int, level: str) -> None:
        changed = []
        for b in self.beacons.values():
            if b["village_id"] == vid and b["level"] != level:
                b["level"] = level
                changed.append(b["id"])
        if not changed:
            return
        with session_scope() as s:
            s.execute(update(Beacon).where(Beacon.id.in_(changed)).values(level=level))
        for bid in changed:
            self.mqtt.publish(bid, self.beacon_state(bid))
            asyncio.create_task(self.hub.publish(f"beacon:{bid}", {"type": "beacon", **self.beacon_state(bid)}))

    def beacon_state(self, bid: str) -> dict:
        b = self.beacons.get(bid)
        if not b:
            return {"id": bid, "level": "unknown"}
        v = self.villages.get(b["village_id"], {})
        st = self.vstate.get(b["village_id"])
        return {
            "id": bid,
            "level": b["level"],
            "village": v.get("name", ""),
            "village_kn": v.get("name_kn", ""),
            "eta_min": st.eta if st else None,
            "siren": b["level"] in {"warning", "danger"},
            "pattern": {"danger": "fast", "warning": "slow", "watch": "steady", "all_clear": "steady"}.get(b["level"], "off"),
            "t": self.clock.now().isoformat(),
        }

    # ------------------------------------------------------------------ messages
    def _messages_for(self, vid: int, level: str, eta: float | None) -> dict[str, messages.AlertText]:
        v = self.villages[vid]
        village_name = v.get("name_kn") or v["name"]
        out = {}
        for lang in ("kn", "hi", "te", "en"):
            name = village_name if lang == "kn" else v["name"]
            out[lang] = messages.render(level, lang, eta=eta, shelter=v.get("shelter"), village=name)
        return out

    async def fan_out(self, vid: int, alert_id: int | None, level: str, eta: float | None, roles: set[str] | None = None, only_alerted: bool = False) -> int:
        """Create deliveries for everyone registered in the village. Returns people count."""
        if alert_id is None:
            return 0
        now = self.clock.now()
        texts = self._messages_for(vid, level, eta)
        kind = {"watch": "watch", "all_clear": "all_clear"}.get(level, "alert")
        with session_scope() as s:
            q = select(Person).where(Person.village_id == vid)
            people = list(s.scalars(q))
            if roles:
                people = [p for p in people if p.role in roles]
            if only_alerted:
                alerted = {pid for (aid, pid) in self.outcomes if aid == alert_id}
                people = [p for p in people if p.id in alerted]
        drill = self.mode == "sim"  # simulated storm: every message to a real person is labelled as a drill

        with session_scope() as s:
            a = s.get(Alert, alert_id)
            if a and kind == "alert":
                a.message_kn, a.message_en = texts["kn"].text, texts["en"].text
                if drill:
                    a.message_kn = messages.drill_text(a.message_kn, "kn")
                    a.message_en = messages.drill_text(a.message_en, "en")
                a.ai_generated = False  # alerts are always the fixed templates
            rows: list[Delivery] = []
            unreachable: list[int] = []
            for p in people:
                lang = p.language if p.language in texts else "kn"
                text = texts[lang].text
                if drill:
                    text = messages.drill_text(text, lang)
                routes = self._routes(p, kind)
                if not routes and kind == "alert":
                    # No free channel reaches this person (a phone number alone cannot be called: no paid telephony).
                    # Say so honestly and put them straight on the volunteer's check-on list.
                    s.add(Delivery(alert_id=alert_id, person_id=p.id, village_id=vid, kind=kind, channel="none", provider="none", status="failed",
                                   language=lang, text=text, error="no free channel: register on Telegram or the app", escalated=True, created_at=now, updated_at=now))
                    unreachable.append(p.id)
                for channel, provider in routes:
                    d = Delivery(
                        alert_id=alert_id,
                        person_id=p.id,
                        village_id=vid,
                        kind=kind,
                        channel=channel,
                        provider=provider,
                        status="queued",
                        language=lang,
                        text=text,
                        created_at=now,
                        updated_at=now,
                    )
                    s.add(d)
                    rows.append(d)
            s.flush()
            created = [(d.id, d.person_id, d.provider, d.channel) for d in rows]
            synthetic_flags = {p.id: (p.is_synthetic, p.keypad_phone, p.role) for p in people}
        for pid in unreachable:
            self.outcomes[(alert_id, pid)] = PersonOutcome(status="failed", escalated=True, sent_at=now, village_id=vid)
        if unreachable:
            v = self.villages[vid]
            await self.emit("escalation", f"{len(unreachable)} registered person(s) in {v['name']} have no Telegram or app channel and cannot be alerted: volunteer check-on", "medium", vid, {"people": len(unreachable)}, persist=False)

        for did, pid, provider, channel in created:
            if kind == "alert":
                key = (alert_id, pid)
                if key not in self.outcomes:
                    self.outcomes[key] = PersonOutcome(sent_at=now, village_id=vid)
            if provider == "sim":
                is_syn, keypad, role = synthetic_flags[pid]
                self._schedule_synthetic(did, kind, keypad, role, now, attempt=1)
                self._set_status_mem(alert_id, pid, "ringing" if channel == "voice" else "delivered", kind)
            else:
                self.queue.put_nowait(did)
        return len(people)

    def _twilio_ok(self, p: Person) -> bool:
        """May this person get a Twilio call? Only with Twilio configured AND the number an approved demo number
        (twilio._post enforces the same rule again at the API call, so this is a courtesy, not the safeguard)."""
        return settings.twilio_enabled and bool(p.phone) and not p.phone.startswith("SIM-") and twilio.is_approved(p.phone)

    def _abs(self, path: str | None) -> str | None:
        """An absolute URL for a path the engine serves (Twilio needs one to <Play> the voice)."""
        if not path:
            return None
        return f"{settings.public_base_url}{path}" if settings.public_base_url else None

    def _routes(self, p: Person, kind: str) -> list[tuple[str, str]]:
        """Which channel/provider pairs to use for this person. Only free channels exist: Telegram and the app
        (websocket + Expo push). A phone number alone cannot be reached (that would need paid telephony), so such a
        person gets no route and is handled by the caller (failed delivery, volunteer check-on)."""
        if p.is_synthetic:
            chans = p.channel_list or ["voice"]
            primary = "app" if p.role == "volunteer" else ("voice" if "voice" in chans else chans[0])
            if kind == "all_clear":
                primary = "sms" if "sms" in chans else primary
            return [(primary, "sim")]
        routes: list[tuple[str, str]] = []
        # an approved phone number (MINCHU_DEMO_PHONE, or verified in Twilio) also gets the alert call and the reply-menu text
        extra = [c for c in ("voice", "sms") if c not in p.channel_list] if self._twilio_ok(p) else []
        for c in [*p.channel_list, *extra]:
            if c == "voice":
                if kind == "watch":
                    continue  # a watch is never worth a phone call
                if self._twilio_ok(p):
                    routes.append(("voice", "twilio"))  # the optional Twilio trial, approved demo numbers only
                elif p.is_demo:
                    routes.append(("voice", "virtual"))  # the in-browser phone simulator (development / seeded demo person)
            elif c == "sms" and kind != "watch":  # a watch is not worth a text with a reply menu
                sp = sms.provider()
                if sp is not None and p.phone and not p.phone.startswith("SIM-") and sp.can_send_to(p.phone):
                    routes.append(("sms", sp.name))  # a text with the reply menu (approved demo numbers only, via the Twilio trial)
            elif c == "telegram" and p.telegram_chat_id and self.telegram is not None:
                routes.append(("telegram", "telegram"))
            elif c == "app":
                routes.append(("app", "app"))
            elif c == "webpush":
                routes.append(("webpush", "webpush"))  # the browser subscriptions are resolved at dispatch time
        if p.telegram_chat_id and self.telegram is not None and ("telegram", "telegram") not in routes:
            routes.append(("telegram", "telegram"))
        return routes

    # ------------------------------------------------------------------ synthetic villagers
    def _push_schedule(self, due: datetime, did: int, action: str) -> None:
        heapq.heappush(self.schedule, Scheduled(due, next(self._seq), did, action))

    def _schedule_synthetic(self, did: int, kind: str, keypad: bool, role: str, now: datetime, attempt: int) -> None:
        r = self.rng
        if kind != "alert":
            self._push_schedule(now + timedelta(minutes=r.uniform(0.2, 1.2)), did, "delivered")
            return
        if not settings.simulate_responses:
            return
        p_answer = {1: 0.74, 2: 0.6, 3: 0.5}.get(attempt, 0.45) + (0.06 if role == "volunteer" else 0) - (0.04 if role == "shepherd" else 0)
        if r.random() < p_answer:
            delay = r.uniform(0.6, 2.8)
            x = r.random()
            action = "digit:1" if x < 0.87 else ("digit:2" if x < 0.92 else "answered")
            self._push_schedule(now + timedelta(minutes=delay), did, action)
        else:
            self._push_schedule(now + timedelta(minutes=r.uniform(0.7, 1.0)), did, "no_answer")

    async def process_schedule(self, now: datetime) -> None:
        batch = 0
        while self.schedule and self.schedule[0].due <= now and batch < 800:
            item = heapq.heappop(self.schedule)
            batch += 1
            a = item.action
            if a.startswith("digit:"):
                await self.respond(item.delivery_id, a.split(":", 1)[1], via="ivr", quiet=True)
            elif a == "answered":
                self.update_delivery(item.delivery_id, "answered")
            elif a == "delivered":
                self.update_delivery(item.delivery_id, "delivered")
            elif a == "no_answer":
                await self.no_answer(item.delivery_id)
            elif a == "retry":
                await self.retry(item.delivery_id)
            elif a.startswith("volunteer:"):
                await self.volunteer_resolve(item.delivery_id, a.split(":", 1)[1], by="volunteer (simulated)")

    async def no_answer(self, did: int) -> None:
        now = self.clock.now()
        with session_scope() as s:
            d = s.get(Delivery, did)
            if d is None or d.status in FINAL:
                return
            d.attempts = (d.attempts or 0) + 1
            d.status = "no_answer"
            d.updated_at = now
            alert_id, pid, kind, provider = d.alert_id, d.person_id, d.kind, d.provider
            attempts = d.attempts
            alert_active = (s.get(Alert, alert_id).status == "active") if s.get(Alert, alert_id) else False
        self._set_status_mem(alert_id, pid, "no_answer", kind, attempts=attempts)
        await self._publish_delivery(did)
        if kind != "alert":
            return
        if attempts < settings.max_attempts and alert_active:
            self._push_schedule(now + timedelta(minutes=settings.retry_after_min), did, "retry")
        else:
            await self.escalate_person(did)

    async def retry(self, did: int) -> None:
        now = self.clock.now()
        with session_scope() as s:
            d = s.get(Delivery, did)
            if d is None or d.status in FINAL:
                return
            a = s.get(Alert, d.alert_id)
            if a is None or a.status != "active":
                return
            d.status = "ringing" if d.channel == "voice" else "queued"
            d.updated_at = now
            provider, attempt = d.provider, (d.attempts or 0) + 1
            p = s.get(Person, d.person_id)
            keypad, role = (p.keypad_phone, p.role) if p else (True, "farmer")
            alert_id, pid = d.alert_id, d.person_id
        self._set_status_mem(alert_id, pid, "ringing", "alert")
        if provider == "sim":
            self._schedule_synthetic(did, "alert", keypad, role, now, attempt=attempt)
        else:
            self.queue.put_nowait(did)
        await self._publish_delivery(did)

    async def escalate_person(self, did: int) -> None:
        """Unreachable after all attempts -> goes on the volunteer's check-on list."""
        now = self.clock.now()
        with session_scope() as s:
            d = s.get(Delivery, did)
            if d is None:
                return
            d.escalated = True
            alert_id, pid, vid, provider = d.alert_id, d.person_id, d.village_id, d.provider
            p = s.get(Person, pid)
            name = p.name if p else "?"
        o = self.outcomes.get((alert_id, pid))
        if o:
            o.escalated = True
        v = self.villages.get(vid, {})
        # Real people get their own feed line; simulated ones are summarised once
        # per village alert so help requests stay visible in the feed.
        if provider != "sim":
            await self.emit("escalation", f"Unreachable after {settings.max_attempts} tries: {name}, {v.get('name')} → volunteer check-on", "medium", vid, {"person_id": pid, "delivery_id": did}, persist=False)
        elif alert_id not in self._escalation_announced:
            self._escalation_announced.add(alert_id)
            await self.emit("escalation", f"🚶 Volunteer sent to check on unreachable people in {v.get('name')} ({v.get('taluk')})", "medium", vid, {"alert_id": alert_id}, persist=False)
        await self.hub.publish(f"village:{vid}", {"type": "checkon", "village_id": vid, "person_id": pid, "delivery_id": did})
        if provider == "sim" and settings.simulate_responses:
            x = self.rng.random()
            outcome = "safe" if x < 0.86 else ("help" if x < 0.91 else "")
            if outcome:
                self._push_schedule(now + timedelta(minutes=self.rng.uniform(3, 11)), did, f"volunteer:{outcome}")

    # ------------------------------------------------------------------ status plumbing
    def _set_status_mem(self, alert_id: int, pid: int, status: str, kind: str, attempts: int | None = None) -> None:
        if kind != "alert":
            return
        o = self.outcomes.get((alert_id, pid))
        if o is None:
            return
        if attempts is not None:
            o.attempts = attempts
        if o.status in FINAL and status not in FINAL:
            return
        if status in FINAL or STATUS_RANK.get(status, 0) >= STATUS_RANK.get(o.status, 0) or status == "no_answer":
            o.status = status
            if status in FINAL and o.responded_at is None:
                o.responded_at = self.clock.now()

    def update_delivery(self, did: int, status: str, error: str = "", external_id: str | None = None) -> None:
        now = self.clock.now()
        with session_scope() as s:
            d = s.get(Delivery, did)
            if d is None:
                return
            if d.status in FINAL and status not in FINAL:
                return
            d.status = status
            d.updated_at = now
            if error:
                d.error = error[:500]
            if external_id:
                d.external_id = external_id
            alert_id, pid, kind = d.alert_id, d.person_id, d.kind
        self._set_status_mem(alert_id, pid, status, kind)
        asyncio.create_task(self._publish_delivery(did))

    async def _publish_delivery(self, did: int) -> None:
        with session_scope() as s:
            d = s.get(Delivery, did)
            if d is None:
                return
            msg = {"type": "delivery", "delivery": d.to_dict()}
            pid, vid, provider = d.person_id, d.village_id, d.provider
        if provider != "sim":
            await self.hub.publish("dashboard", msg)
        await self.hub.publish(f"phone:{pid}", msg)
        await self.hub.publish(f"village:{vid}", msg)

    async def respond(self, did: int, digit: str, via: str = "ivr", quiet: bool = False) -> str | None:
        """A villager pressed a key / tapped a button / replied to an SMS."""
        now = self.clock.now()
        digit = (digit or "").strip()[:1]
        status = {"1": "confirmed", "2": "help"}.get(digit, "answered")
        with session_scope() as s:
            d = s.get(Delivery, did)
            if d is None:
                return None
            if digit == "9":
                return d.text
            d.digit = digit or d.digit
            d.status = status if d.status not in FINAL or status in FINAL else d.status
            d.responded_at = d.responded_at or now
            d.updated_at = now
            d.resolved_by = via
            alert_id, pid, vid, lang, kind = d.alert_id, d.person_id, d.village_id, d.language, d.kind
            p = s.get(Person, pid)
            name = p.name if p else "?"
            is_syn = p.is_synthetic if p else True
            if status in FINAL:
                # resolve this person's other deliveries for the same alert
                s.execute(
                    update(Delivery)
                    .where(Delivery.alert_id == alert_id, Delivery.person_id == pid, Delivery.id != did, Delivery.status.notin_(list(FINAL)))
                    .values(status=status, resolved_by=f"{via} (other channel)", updated_at=now)
                )
        self.virtual_deadlines.pop(did, None)
        self._set_status_mem(alert_id, pid, status, kind)
        await self._publish_delivery(did)
        v = self.villages.get(vid, {})
        if status == "help":
            await self.emit("help", f"🆘 Help requested: {name}, {v.get('name')} ({v.get('taluk')})", "critical", vid, {"person_id": pid, "delivery_id": did}, persist=not is_syn)
            await self.hub.publish(f"village:{vid}", {"type": "help", "village_id": vid, "person_id": pid, "delivery_id": did})
        elif status == "confirmed" and not quiet:
            await self.emit("safe", f"✅ {name} confirmed safe via {via} · {v.get('name')}", "ok", vid, {"person_id": pid})
        if not is_syn and kind == "alert" and status in FINAL:
            household.mirror_holder_response(alert_id, pid, vid, status, via)  # the per-person history (dependants live next to it)
            if status == "help":
                helpdesk.open_for_holder(vid, pid, alert_id)  # the volunteer's inbox, and where live location will be attached
                await household.notify_volunteers(self, vid, f"{name} needs help · {v.get('name')}", {"alert_id": alert_id, "person_id": pid})
        if status == "confirmed":
            return messages.TEMPLATES["confirm_safe"].get(lang, messages.TEMPLATES["confirm_safe"]["en"])
        if status == "help":
            return messages.TEMPLATES["confirm_help"].get(lang, messages.TEMPLATES["confirm_help"]["en"])
        return None

    async def volunteer_resolve(self, did: int, outcome: str, by: str = "volunteer") -> None:
        if outcome not in {"safe", "help"}:
            return
        await self.respond(did, "1" if outcome == "safe" else "2", via=by, quiet=True)

    async def mark_person(self, alert_id: int, person_id: int, outcome: str, by: str) -> bool:
        with session_scope() as s:
            d = s.scalar(select(Delivery).where(Delivery.alert_id == alert_id, Delivery.person_id == person_id).order_by(Delivery.id))
            did = d.id if d else None
        if did is None:
            return False
        await self.respond(did, "1" if outcome == "safe" else "2", via=by)
        return True

    # ------------------------------------------------------------------ real deliveries
    async def delivery_worker(self, worker_id: int) -> None:
        while True:
            did = await self.queue.get()
            try:
                await self.dispatch(did)
            except Exception as exc:
                log.exception("dispatch %s failed", did)
                self.update_delivery(did, "failed", error=repr(exc))
            finally:
                self.queue.task_done()

    async def dispatch(self, did: int) -> None:
        with session_scope() as s:
            d = s.get(Delivery, did)
            if d is None or d.status in FINAL:
                return
            p = s.get(Person, d.person_id)
            a = s.get(Alert, d.alert_id)
            if p is None or a is None:
                return
            info = {
                "id": d.id, "channel": d.channel, "provider": d.provider, "kind": d.kind, "text": d.text, "lang": d.language,
                "phone": p.phone, "chat": p.telegram_chat_id, "push": p.push_token, "person_id": p.id, "name": p.name,
                "village_id": d.village_id, "level": a.level if d.kind == "alert" else d.kind, "alert_id": a.id,
            }
        v = self.villages.get(info["village_id"], {})
        audio_path, audio_url = None, None
        if info["channel"] in {"voice", "telegram", "app"}:
            audio_url, _ = await tts.synthesize(info["text"], info["lang"])
            if audio_url:
                audio_path = settings.audio_dir / audio_url.rsplit("/", 1)[-1]
                with session_scope() as s:
                    d = s.get(Delivery, did)
                    if d:
                        d.audio_url = audio_url
        prov, chan = info["provider"], info["channel"]
        if prov == "virtual":
            self.virtual_deadlines[did] = time.monotonic() + settings.call_timeout_s
            self.update_delivery(did, "ringing")
            await self.hub.publish(
                f"phone:{info['person_id']}",
                {
                    "type": "call", "delivery_id": did, "person_id": info["person_id"], "name": info["name"], "kind": info["kind"],
                    "level": info["level"], "text": info["text"], "lang": info["lang"], "audio_url": audio_url,
                    "village": v.get("name"), "village_kn": v.get("name_kn"), "caller": "Minchu ⚡ 1077",
                },
            )
            await self.hub.publish("phones", {"type": "ringing", "delivery_id": did, "person_id": info["person_id"]})
        elif prov == "twilio" and chan == "voice":
            base = settings.public_base_url
            try:
                if base:
                    sid = await twilio.create_call(info["phone"], url=f"{base}/twilio/voice/{did}", status_callback=f"{base}/twilio/status/{did}")
                else:  # no public URL for Twilio to call back: speak the message once, no keypad
                    sid = await twilio.create_call(info["phone"], twiml=twilio.alert_twiml(info["text"], info["lang"], None, None, None))
            except twilio.NotApprovedNumber:
                with session_scope() as s:
                    d = s.get(Delivery, did)
                    if d:
                        d.escalated = True
                self.update_delivery(did, "failed", error="not an approved demo number")
                return
            self.update_delivery(did, "ringing", external_id=sid)
            await self.emit("call", f"📞 Demo call to {info['name']} ({v.get('name')}) via the Twilio trial", "info", info["village_id"], persist=False)
        elif chan == "sms" and prov == "twilio":
            sp = sms.provider()
            try:
                if sp is None or not sp.can_send_to(info["phone"]):
                    raise twilio.NotApprovedNumber("no SMS provider for this number")
                with session_scope() as s:
                    has_deps = bool(household.active_dependants(s, info["person_id"]))
                sid = await sp.send(info["phone"], sms.alert_text(info["text"], info["lang"], village=v.get("name", ""), has_dependants=has_deps))
            except Exception as exc:  # noqa: BLE001  (not approved, provider error, no provider): honest failure, volunteer follows up
                with session_scope() as s:
                    d = s.get(Delivery, did)
                    if d:
                        d.escalated = True
                self.update_delivery(did, "failed", error=f"SMS not sent: {str(exc)[:120]}")
                return
            self.update_delivery(did, "delivered", external_id=sid)  # accepted by the provider; the reply menu is in the text
        elif prov == "telegram" and self.telegram is not None and info["chat"]:
            body = messages.chat_text(info["level"], info["lang"], info["text"], v.get("name_kn") if info["lang"] == "kn" else v.get("name", ""))
            mid = await self.telegram.send_alert(info["chat"], body, info["lang"], did, audio_path, with_buttons=info["kind"] == "alert")
            self.update_delivery(did, "delivered", external_id=mid)
        elif prov == "app":
            payload = {
                "type": "app_alert", "delivery_id": did, "alert_id": info["alert_id"], "kind": info["kind"], "level": info["level"],
                "text": info["text"], "lang": info["lang"], "audio_url": audio_url, "village_id": info["village_id"],
            }
            live = self.hub.has_topic(f"app:{info['person_id']}")  # the app is open and connected right now
            await self.hub.publish(f"app:{info['person_id']}", payload)
            pushed = 0
            if info["push"]:
                title = {"watch": "🟠 Lightning watch", "warning": "⚡ Lightning warning", "danger": "🔴 Lightning DANGER", "all_clear": "🟢 All clear"}.get(info["level"], "Minchu")
                pushed = await push.send_push([info["push"]], f"{title} · {v.get('name')}", info["text"][:180], payload)
            if live or pushed:
                self.update_delivery(did, "delivered")
            else:
                # Registered for the app but it is not installed, not connected and has no push address: nobody received this.
                # Say so, and send them to the top of the volunteer's check-on list instead of pretending they were told.
                with session_scope() as s:
                    d = s.get(Delivery, did)
                    if d:
                        d.escalated = True
                self.update_delivery(did, "failed", error="app not installed or not connected: ask them to register on Telegram or open the app")
        elif prov == "webpush":
            await webpush.deliver(self, did, info, v)  # delivered only if a push service answered 2xx; never raises
        else:
            self.update_delivery(did, "failed", error=f"no route for {prov}/{chan}")

    async def process_virtual_timeouts(self, now: datetime) -> None:
        t = time.monotonic()
        for did, deadline in list(self.virtual_deadlines.items()):
            if t >= deadline:
                self.virtual_deadlines.pop(did, None)
                await self.no_answer(did)
                await self.hub.publish("phones", {"type": "missed", "delivery_id": did})

    def village_context(self, vid: int) -> dict | None:
        """What the warning system knows about a village right now (trusted input for Ask Minchu)."""
        v = self.villages.get(vid)
        if not v:
            return None
        st = self.vstate.get(vid)
        return {
            "village": v["name"],
            "level": st.current if st else "clear",
            "eta_min": st.eta if st else None,
            "shelter": v.get("shelter"),
            "drill": self.mode == "sim",  # a simulated storm: answers are labelled as a drill
        }

    # ------------------------------------------------------------------ Twilio webhooks (optional demo call)
    def _is_twilio_delivery(self, did: int) -> bool:
        """Webhooks may only act on deliveries that really are Twilio calls (a signed request cannot touch any other)."""
        with session_scope() as s:
            d = s.get(Delivery, did)
            return bool(d and d.provider == "twilio")

    def twiml_for(self, did: int, repeat: bool = False) -> str:
        with session_scope() as s:
            d = s.get(Delivery, did)
            if d is None or d.provider != "twilio":
                return twilio.say_twiml("Minchu.", "en")
            text, lang, audio, kind = d.text, d.language, d.audio_url, d.kind
        if kind != "alert":
            return twilio.say_twiml(text, lang, self._abs(audio))
        base = settings.public_base_url
        if repeat:
            prompt = messages.TEMPLATES["repeat_prompt"].get(lang, messages.TEMPLATES["repeat_prompt"]["en"])
            return twilio.alert_twiml(prompt, lang, None, f"{base}/twilio/gather/{did}", None)
        return twilio.alert_twiml(text, lang, self._abs(audio), f"{base}/twilio/gather/{did}", f"{base}/twilio/voice/{did}?repeat=1")

    async def twilio_gather(self, did: int, digits: str) -> str:
        if not self._is_twilio_delivery(did):
            return twilio.say_twiml("Minchu.", "en")
        with session_scope() as s:
            d = s.get(Delivery, did)
            lang = d.language if d else "en"
        if digits == "9":
            return self.twiml_for(did)
        reply = await self.respond(did, digits, via="ivr")
        if reply is None:
            return self.twiml_for(did, repeat=True)
        audio, _ = await tts.synthesize(reply, lang)
        return twilio.say_twiml(reply, lang, self._abs(audio))

    async def twilio_status(self, did: int, call_status: str) -> None:
        if not self._is_twilio_delivery(did):
            return
        mapping = {"queued": "queued", "initiated": "ringing", "ringing": "ringing", "in-progress": "answered", "answered": "answered"}
        if call_status in mapping:
            self.update_delivery(did, mapping[call_status])
        elif call_status in {"busy", "no-answer", "failed", "canceled"}:
            await self.no_answer(did)
        elif call_status == "completed":
            with session_scope() as s:
                d = s.get(Delivery, did)
                st = d.status if d else None
            if st in {"ringing", "queued"}:
                await self.no_answer(did)

    async def sms_inbound(self, from_number: str, body: str, message_id: str | None = None) -> str | None:
        """An SMS reply from an approved demo number to the Twilio number: the two-way conversation (minchu/sms_flow.py)."""
        if not twilio.is_approved(from_number):
            return None
        return await sms_flow.handle_inbound(self, from_number, body, message_id)

    def inbound_call_status(self, from_number: str) -> tuple[str, str]:
        """A call to the Twilio number. Only an approved demo number hears village status; anyone else hears a
        fixed polite line and no data."""
        if not twilio.is_approved(from_number):
            return ("This is the Minchu demo line. Minchu sends free lightning alerts on Telegram and in the Minchu app.", "en")
        with session_scope() as s:
            p = s.scalar(select(Person).where(Person.phone == normalize_phone(from_number)).order_by(Person.id.desc()))
            if p is None:
                return ("Welcome to Minchu lightning alerts. Register your number in the Minchu app or on Telegram.", "en")
            vid, lang = p.village_id, p.language
        st = self.vstate.get(vid)
        if not st or st.current == "clear":
            text = messages.render("all_clear", lang).text
        else:
            level = "danger" if st.current == "danger" else "warning"
            text = messages.render(level, lang, eta=st.eta, shelter=self.villages[vid].get("shelter")).text
        return (messages.drill_text(text, lang) if self.mode == "sim" else text, lang)

    # ------------------------------------------------------------------ Telegram helpers
    def search_villages(self, q: str, limit: int = 10) -> list[dict]:
        q = q.strip().lower()
        if not q:
            return []
        scored = []
        for v in self.villages.values():
            n, nk = v["name"].lower(), v.get("name_kn") or ""
            if n.startswith(q) or nk.startswith(q):
                scored.append((0, -v["population"], v))
            elif q in n or (q in nk):
                scored.append((1, -v["population"], v))
        scored.sort(key=lambda x: (x[0], x[1]))
        return [x[2] for x in scored[:limit]]

    def telegram_register(self, chat_id: str, name: str, vid: int, lang: str) -> dict | None:
        v = self.villages.get(vid)
        if not v:
            return None
        with session_scope() as s:
            p = s.scalar(select(Person).where(Person.telegram_chat_id == chat_id))
            if p is None:
                p = Person(name=name, phone="", village_id=vid, language=lang, role="farmer", channels="telegram", keypad_phone=False, telegram_chat_id=chat_id, is_synthetic=False, notes="Self-registered via Telegram")
                s.add(p)
            else:
                p.village_id, p.language, p.name = vid, lang, name
        asyncio.create_task(self.emit("register", f"📲 {name} registered via Telegram · {v['name']} ({v['taluk']})", "info", vid))
        return {"village": f"{v['name']} {('(' + v['name_kn'] + ')') if v.get('name_kn') else ''}", "shelter": messages.shelter_phrase(v.get("shelter"), lang)}

    def telegram_person(self, chat_id: str) -> dict | None:
        """The registered person behind a Telegram chat (village + language), or None."""
        with session_scope() as s:
            p = s.scalar(select(Person).where(Person.telegram_chat_id == chat_id))
            return None if p is None else {"id": p.id, "village_id": p.village_id, "language": p.language}

    def telegram_set_phone(self, chat_id: str, phone: str) -> None:
        with session_scope() as s:
            p = s.scalar(select(Person).where(Person.telegram_chat_id == chat_id))
            if p:
                p.phone = phone if phone.startswith("+") else f"+{phone}"
                if twilio.is_approved(p.phone):
                    p.channels = ",".join(p.channel_list + [c for c in ("voice", "sms") if c not in p.channel_list])  # an approved demo number: the Twilio demo call and text

    def telegram_unsubscribe(self, chat_id: str) -> None:
        with session_scope() as s:
            p = s.scalar(select(Person).where(Person.telegram_chat_id == chat_id))
            if p:
                p.telegram_chat_id = None
                p.channels = ",".join(c for c in p.channel_list if c != "telegram") or "voice"

    def telegram_status(self, chat_id: str, t, level_words) -> str | None:  # noqa: ANN001
        with session_scope() as s:
            p = s.scalar(select(Person).where(Person.telegram_chat_id == chat_id))
            if p is None:
                return None
            vid, lang = p.village_id, p.language
        v = self.villages[vid]
        st = self.vstate.get(vid)
        name = v.get("name_kn") if lang == "kn" and v.get("name_kn") else v["name"]
        if not st or st.current == "clear":
            return t("status_clear", lang).format(village=name)
        w = level_words[st.current]
        return t("status_threat", lang).format(
            village=name, icon=w["icon"], level=w["en"], level_kn=w["kn"], level_hi=w["hi"], level_te=w["te"], eta=messages.round_eta(st.eta)
        )

    # ------------------------------------------------------------------ stats & snapshot
    def stats(self) -> dict:
        levels = Counter(st.current for st in self.vstate.values() if st.current != "clear")
        at_risk = [vid for vid, st in self.vstate.items() if st.current in {"warning", "danger"}]
        pop_at_risk = sum(self.villages[v]["population"] for v in at_risk)
        outs = list(self.outcomes.values())
        safe = sum(1 for o in outs if o.status == "confirmed")
        help_ = sum(1 for o in outs if o.status == "help")
        reached = sum(1 for o in outs if STATUS_RANK.get(o.status, 0) >= STATUS_RANK["delivered"])
        escalated = sum(1 for o in outs if o.escalated and o.status not in FINAL)
        times = [(o.responded_at - o.sent_at).total_seconds() / 60 for o in outs if o.responded_at and o.sent_at and o.status == "confirmed"]
        alerted_villages = {o.village_id for o in outs}
        return {
            "villages": {"watch": levels.get("watch", 0), "warning": levels.get("warning", 0), "danger": levels.get("danger", 0), "alerted": len(alerted_villages)},
            "population_at_risk": pop_at_risk,
            "people": {
                "alerted": len(outs),
                "reached": reached,
                "safe": safe,
                "help": help_,
                "pending": len(outs) - safe - help_,
                "escalated": escalated,
            },
            "median_confirm_min": round(statistics.median(times), 1) if times else None,
            "strikes": {"total": self.sim.total_strikes if self.mode == "sim" else 0, "last_10min": sum(1 for s in self.strikes if (self.clock.now() - s.ts).total_seconds() <= 600)},
            "cells": len(self.cells),
            "queue": self.queue.qsize(),
        }

    def record_timeline(self, now: datetime) -> None:
        if not self.outcomes and not self.cells:
            return
        s = self.stats()
        self.timeline.append({"t": now.isoformat(), "alerted": s["people"]["alerted"], "safe": s["people"]["safe"], "help": s["people"]["help"], "pending": s["people"]["pending"], "villages": s["villages"]["warning"] + s["villages"]["danger"], "strikes": s["strikes"]["last_10min"]})

    def snapshot(self, now: datetime | None = None) -> dict:
        now = now or self.clock.now()
        sc = self.sim.scenario
        levels = []
        for vid, st in self.vstate.items():
            levels.append([vid, LEVEL_CODE[st.current], None if st.eta is None else round(st.eta, 1), LEVEL_CODE[st.alert_level], st.alert_id])
        recent = [s for s in self.strikes if (now - s.ts).total_seconds() <= 900][-600:]
        return {
            "type": "snapshot",
            "t": now.isoformat(),
            "mode": self.mode,
            "speed": self.clock.speed,
            "scenario": None if not sc else {**sc.to_dict(), "running": True, "elapsed_min": round(self.sim.elapsed_min(now), 1)},
            "storm_id": self.storm_id,
            "cells": [c.to_dict() for c in self.cells],
            "strikes": [s.to_dict(now) for s in recent],
            "levels": levels,
            "stats": self.stats(),
            "beacons": [{"id": b["id"], "village_id": b["village_id"], "level": b["level"]} for b in self.beacons.values()],
            "live": None if not self.live else {"updated_at": self.live.updated_at.isoformat() if self.live.updated_at else None, "error": self.live.last_error, "points": self.live.points, "source": self.live.source},
            "clients": self.hub.count,
        }

    def situation_data(self) -> dict:
        """Compact facts for the AI situation brief."""
        s = self.stats()
        top = sorted(
            ((vid, st) for vid, st in self.vstate.items() if st.current in {"warning", "danger"}),
            key=lambda x: (x[1].eta if x[1].eta is not None else 0),
        )[:12]
        pending_by_village = Counter(o.village_id for o in self.outcomes.values() if o.status not in FINAL)
        help_by_village = Counter(o.village_id for o in self.outcomes.values() if o.status == "help")
        return {
            "time": self.clock.now().strftime("%H:%M"),
            "mode": self.mode,
            "cells": [
                {"id": c.id, "near": self._nearest_place(c.lat, c.lon), "moving": compass8(c.heading), "speed_kmh": round(c.speed_kmh), "radius_km": round(c.radius_km), "intensity": round(c.intensity, 2)}
                for c in self.cells
            ],
            "stats": s,
            "villages_at_risk": [{"village": self.villages[v]["name"], "taluk": self.villages[v]["taluk"], "level": st.current, "eta_min": st.eta, "population": self.villages[v]["population"]} for v, st in top],
            "most_unconfirmed": [{"village": self.villages[v]["name"], "taluk": self.villages[v]["taluk"], "people": n} for v, n in pending_by_village.most_common(6)],
            "help_requests": [{"village": self.villages[v]["name"], "taluk": self.villages[v]["taluk"], "people": n} for v, n in help_by_village.most_common(6)],
        }

    def _nearest_place(self, lat: float, lon: float) -> str:
        towns = [v for v in self.villages.values() if v["place"] == "town"] or list(self.villages.values())
        t = min(towns, key=lambda v: haversine_km(v["lat"], v["lon"], lat, lon))
        d = haversine_km(t["lat"], t["lon"], lat, lon)
        return f"{round(d)} km from {t['name']}"

    # ------------------------------------------------------------------ storm report
    def storm_stats(self, storm_id: int) -> dict:
        with session_scope() as s:
            st = s.get(Storm, storm_id)
            alerts = list(s.scalars(select(Alert).where(Alert.storm_id == storm_id)))
            alert_ids = [a.id for a in alerts]
            deliveries = list(s.scalars(select(Delivery).where(Delivery.alert_id.in_(alert_ids)))) if alert_ids else []
            reports = list(s.scalars(select(FieldReport).where(FieldReport.ts >= st.started_at))) if st else []
            started = st.started_at if st else None
            ended = st.ended_at if st else None
            title = st.title if st else ""
        per_person: dict[tuple[int, int], str] = {}
        first_sent: dict[tuple[int, int], datetime] = {}
        responded: dict[tuple[int, int], datetime] = {}
        channels = Counter()
        for d in deliveries:
            if d.kind != "alert":
                continue
            key = (d.alert_id, d.person_id)
            channels[d.channel] += 1
            cur = per_person.get(key, "failed")
            if STATUS_RANK.get(d.status, 0) > STATUS_RANK.get(cur, 0):
                per_person[key] = d.status
            first_sent[key] = min(first_sent.get(key, d.created_at), d.created_at)
            if d.responded_at and d.status == "confirmed":
                responded[key] = min(responded.get(key, d.responded_at), d.responded_at)
        outcome = Counter(per_person.values())
        times = [(responded[k] - first_sent[k]).total_seconds() / 60 for k in responded if k in first_sent]
        lead = [a.eta_min or 0.0 for a in alerts if a.level in {"warning", "danger"}]
        by_village = Counter()
        unconfirmed_village = Counter()
        aid_to_vid = {a.id: a.village_id for a in alerts}
        for (aid, _pid), stt in per_person.items():
            vid = aid_to_vid.get(aid)
            by_village[vid] += 1
            if stt not in FINAL:
                unconfirmed_village[vid] += 1
        help_village = Counter(aid_to_vid.get(aid) for (aid, _), stt in per_person.items() if stt == "help")
        taluks = Counter(self.villages[a.village_id]["taluk"] for a in alerts if a.village_id in self.villages)
        return {
            "title": title,
            "started_at": started.isoformat() if started else None,
            "ended_at": ended.isoformat() if ended else None,
            "duration_min": round((ended - started).total_seconds() / 60) if started and ended else None,
            "villages_alerted": len({a.village_id for a in alerts}),
            "villages_warning_or_danger": len({a.village_id for a in alerts if a.level in {"warning", "danger"}}),
            "villages_danger": len({a.village_id for a in alerts if a.level == "danger"}),
            "taluks": dict(taluks.most_common()),
            "population_covered": sum(self.villages[v]["population"] for v in {a.village_id for a in alerts if a.level in {"warning", "danger"}} if v in self.villages),
            "people_alerted": len(per_person),
            "confirmed_safe": outcome.get("confirmed", 0),
            "help_requests": outcome.get("help", 0),
            "unconfirmed": len(per_person) - outcome.get("confirmed", 0) - outcome.get("help", 0),
            "median_minutes_to_confirm": round(statistics.median(times), 1) if times else None,
            "median_lead_time_min": round(statistics.median(lead), 1) if lead else None,
            "messages_by_channel": dict(channels),
            "strikes": self.sim.total_strikes if self.mode == "sim" else None,
            "field_reports": len(reports),
            "top_unconfirmed_villages": [{"village": self.villages[v]["name"], "taluk": self.villages[v]["taluk"], "unconfirmed": n} for v, n in unconfirmed_village.most_common(8) if v in self.villages],
            "help_villages": [{"village": self.villages[v]["name"], "taluk": self.villages[v]["taluk"], "requests": n} for v, n in help_village.most_common(8) if v in self.villages],
        }

    async def finish_storm(self) -> None:
        if not self.storm_id:
            return
        sid = self.storm_id
        now = self.clock.now()
        with session_scope() as s:
            st = s.get(Storm, sid)
            if st:
                st.ended_at = now
        stats = self.storm_stats(sid)
        summary = await ai.storm_report(stats)
        ai_made = bool(summary)
        if not summary:
            summary = template_report(stats)
        with session_scope() as s:
            st = s.get(Storm, sid)
            if st:
                st.stats, st.summary_md, st.ai_generated = stats, summary, ai_made
        self.storm_id = None
        await self.emit("report", f"📄 Post-storm report ready: {stats['title']}", "info", data={"storm_id": sid})


def template_report(st: dict) -> str:
    pct = (100 * st["confirmed_safe"] / st["people_alerted"]) if st["people_alerted"] else 0
    lines = [
        "## Summary",
        f"{st['title']}. Minchu alerted **{st['villages_alerted']} villages** across {len(st['taluks'])} taluks "
        f"and reached **{st['people_alerted']} registered people**; **{st['confirmed_safe']} ({pct:.0f}%)** confirmed they were safe.",
        "",
        "## Reach and response",
        f"- Villages at warning or danger: {st['villages_warning_or_danger']} (danger: {st['villages_danger']})",
        f"- Population in warned villages: {st['population_covered']:,}",
        f"- Help requests: {st['help_requests']} · Still unconfirmed: {st['unconfirmed']}",
        f"- Median time to confirm safe: {st['median_minutes_to_confirm']} min · Median warning lead time: {st['median_lead_time_min']} min",
        f"- Messages by channel: " + ", ".join(f"{k} {v}" for k, v in st["messages_by_channel"].items()),
        "",
        "## Gaps and follow-ups",
    ]
    if st["help_villages"]:
        lines.append("- Help requested in: " + ", ".join(f"{h['village']} ({h['requests']})" for h in st["help_villages"]))
    if st["top_unconfirmed_villages"]:
        lines.append("- Most unconfirmed: " + ", ".join(f"{u['village']} ({u['unconfirmed']})" for u in st["top_unconfirmed_villages"]))
    lines += ["", "## Recommendations", "- Volunteers to visit every unconfirmed household in the villages listed above.", "- Register more keypad-phone users in villages with low confirmation rates."]
    return "\n".join(lines)
