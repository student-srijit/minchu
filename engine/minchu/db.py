"""Database models. SQLite by default; set DATABASE_URL to a Postgres URL
(e.g. a Supabase connection string) to run on Postgres instead."""

from __future__ import annotations

import json
import logging
import re
import time
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from typing import Any, Iterator

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    create_engine,
    event,
    inspect,
    select,
    text,
)
from sqlalchemy import Date, Index
from sqlalchemy.engine import make_url
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

from .config import ENGINE_DIR, settings

log = logging.getLogger("minchu.db")


class Base(DeclarativeBase):
    pass


class Village(Base):
    __tablename__ = "villages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    osm_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)  # OSM ids exceed 2**31
    name: Mapped[str] = mapped_column(String(120), index=True)
    name_kn: Mapped[str] = mapped_column(String(120), default="")
    place: Mapped[str] = mapped_column(String(20), default="village")
    lat: Mapped[float] = mapped_column(Float)
    lon: Mapped[float] = mapped_column(Float)
    taluk: Mapped[str] = mapped_column(String(80), index=True)
    taluk_kn: Mapped[str] = mapped_column(String(80), default="")
    district: Mapped[str] = mapped_column(String(80), index=True)
    district_kn: Mapped[str] = mapped_column(String(80), default="")
    population: Mapped[int] = mapped_column(Integer, default=0)
    population_estimated: Mapped[bool] = mapped_column(Boolean, default=True)
    shelter: Mapped[dict | None] = mapped_column(JSON, nullable=True)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "name_kn": self.name_kn,
            "place": self.place,
            "lat": self.lat,
            "lon": self.lon,
            "taluk": self.taluk,
            "taluk_kn": self.taluk_kn,
            "district": self.district,
            "district_kn": self.district_kn,
            "population": self.population,
            "population_estimated": self.population_estimated,
            "shelter": self.shelter,
        }


class Person(Base):
    __tablename__ = "people"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    name_kn: Mapped[str] = mapped_column(String(120), default="")
    phone: Mapped[str] = mapped_column(String(32), index=True, default="")
    village_id: Mapped[int] = mapped_column(ForeignKey("villages.id"), index=True)
    language: Mapped[str] = mapped_column(String(4), default="kn")
    role: Mapped[str] = mapped_column(String(20), default="farmer")  # farmer|labourer|shepherd|volunteer|officer
    channels: Mapped[str] = mapped_column(String(80), default="voice")  # comma list
    keypad_phone: Mapped[bool] = mapped_column(Boolean, default=True)
    telegram_chat_id: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)
    push_token: Mapped[str | None] = mapped_column(String(200), nullable=True)
    token_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)  # SHA-256 of the sign-in secret (see auth.py)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False)
    notes: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    # Nullable so a database made before they existed migrates cleanly (see _ADDED_COLUMNS). The GPS fix itself is never kept.
    location_verified: Mapped[bool | None] = mapped_column(Boolean, nullable=True)  # registered within 20 km of the village centre
    reg_distance_km: Mapped[float | None] = mapped_column(Float, nullable=True)  # distance at registration

    @property
    def channel_list(self) -> list[str]:
        return [c for c in (self.channels or "").split(",") if c]

    def to_dict(self, mask_phone: bool = True) -> dict[str, Any]:
        phone = self.phone or ""
        if mask_phone and phone and not self.is_synthetic and len(phone) > 6:
            phone = phone[:5] + "•" * (len(phone) - 8) + phone[-3:]
        return {
            "id": self.id,
            "name": self.name,
            "name_kn": self.name_kn,
            "phone": phone,
            "village_id": self.village_id,
            "language": self.language,
            "role": self.role,
            "channels": self.channel_list,
            "keypad_phone": self.keypad_phone,
            "telegram": bool(self.telegram_chat_id),
            "app": bool(self.push_token),
            "is_synthetic": self.is_synthetic,
            "is_demo": self.is_demo,
            "notes": self.notes,
            "location_verified": self.location_verified,
            "distance_km": self.reg_distance_km,
        }


class Beacon(Base):
    __tablename__ = "beacons"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    village_id: Mapped[int] = mapped_column(ForeignKey("villages.id"), index=True)
    name: Mapped[str] = mapped_column(String(120), default="")
    level: Mapped[str] = mapped_column(String(16), default="clear")
    is_virtual: Mapped[bool] = mapped_column(Boolean, default=True)
    last_seen: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    battery: Mapped[float | None] = mapped_column(Float, nullable=True)
    firmware: Mapped[str] = mapped_column(String(32), default="")

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "village_id": self.village_id,
            "name": self.name,
            "level": self.level,
            "is_virtual": self.is_virtual,
            "last_seen": self.last_seen.isoformat() if self.last_seen else None,
            "battery": self.battery,
            "firmware": self.firmware,
        }


class Alert(Base):
    __tablename__ = "alerts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    village_id: Mapped[int] = mapped_column(ForeignKey("villages.id"), index=True)
    level: Mapped[str] = mapped_column(String(16))  # watch|warning|danger|all_clear
    cell_id: Mapped[str] = mapped_column(String(32), default="")
    eta_min: Mapped[float | None] = mapped_column(Float, nullable=True)
    distance_km: Mapped[float | None] = mapped_column(Float, nullable=True)
    ts: Mapped[datetime] = mapped_column(DateTime, index=True)
    status: Mapped[str] = mapped_column(String(16), default="active", index=True)  # active|cleared
    cleared_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    message_kn: Mapped[str] = mapped_column(Text, default="")
    message_en: Mapped[str] = mapped_column(Text, default="")
    ai_generated: Mapped[bool] = mapped_column(Boolean, default=False)
    storm_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "village_id": self.village_id,
            "level": self.level,
            "cell_id": self.cell_id,
            "eta_min": self.eta_min,
            "distance_km": self.distance_km,
            "ts": self.ts.isoformat(),
            "status": self.status,
            "cleared_at": self.cleared_at.isoformat() if self.cleared_at else None,
            "message_kn": self.message_kn,
            "message_en": self.message_en,
            "ai_generated": self.ai_generated,
            "storm_id": self.storm_id,
        }


class Delivery(Base):
    __tablename__ = "deliveries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    alert_id: Mapped[int] = mapped_column(ForeignKey("alerts.id"), index=True)
    person_id: Mapped[int] = mapped_column(ForeignKey("people.id"), index=True)
    village_id: Mapped[int] = mapped_column(Integer, index=True)
    kind: Mapped[str] = mapped_column(String(16), default="alert")  # alert|all_clear|watch
    channel: Mapped[str] = mapped_column(String(16))  # voice|sms|telegram|whatsapp|app
    provider: Mapped[str] = mapped_column(String(16))  # twilio|telegram|expo|virtual|sim
    status: Mapped[str] = mapped_column(String(16), default="queued", index=True)
    # queued|ringing|delivered|answered|confirmed|help|no_answer|failed
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    digit: Mapped[str | None] = mapped_column(String(4), nullable=True)
    external_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    language: Mapped[str] = mapped_column(String(4), default="kn")
    text: Mapped[str] = mapped_column(Text, default="")
    audio_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    error: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime)
    responded_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    next_attempt_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    escalated: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    resolved_by: Mapped[str | None] = mapped_column(String(64), nullable=True)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "alert_id": self.alert_id,
            "person_id": self.person_id,
            "village_id": self.village_id,
            "kind": self.kind,
            "channel": self.channel,
            "provider": self.provider,
            "status": self.status,
            "attempts": self.attempts,
            "digit": self.digit,
            "language": self.language,
            "text": self.text,
            "audio_url": self.audio_url,
            "error": self.error,
            "created_at": self.created_at.isoformat(),
            "updated_at": self.updated_at.isoformat(),
            "responded_at": self.responded_at.isoformat() if self.responded_at else None,
            "escalated": self.escalated,
            "resolved_by": self.resolved_by,
        }


class FieldReport(Base):
    __tablename__ = "field_reports"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    person_id: Mapped[int | None] = mapped_column(ForeignKey("people.id"), nullable=True)
    village_id: Mapped[int | None] = mapped_column(ForeignKey("villages.id"), nullable=True)
    kind: Mapped[str] = mapped_column(String(20))  # strike|damage|injury|shelter_full|other
    note: Mapped[str] = mapped_column(Text, default="")
    lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    lon: Mapped[float | None] = mapped_column(Float, nullable=True)
    ts: Mapped[datetime] = mapped_column(DateTime, index=True)
    source: Mapped[str] = mapped_column(String(16), default="app")

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "person_id": self.person_id,
            "village_id": self.village_id,
            "kind": self.kind,
            "note": self.note,
            "lat": self.lat,
            "lon": self.lon,
            "ts": self.ts.isoformat(),
            "source": self.source,
        }


class HelpRequest(Base):
    """Someone pressed 'I need help' (or a family member did for a dependant). The volunteer sees it with the latest shared
    location; the location is only kept while the request is open and is wiped when it is resolved."""

    __tablename__ = "help_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    person_id: Mapped[int] = mapped_column(ForeignKey("people.id"), index=True)  # the account holder who is asking (or asking for a dependant)
    dependant_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    village_id: Mapped[int] = mapped_column(ForeignKey("villages.id"), index=True)
    alert_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String(14), default="open", index=True)  # open | acknowledged | resolved
    note: Mapped[str] = mapped_column(String(300), default="")
    lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    lon: Mapped[float | None] = mapped_column(Float, nullable=True)
    accuracy_m: Mapped[float | None] = mapped_column(Float, nullable=True)
    loc_at: Mapped[Any] = mapped_column(DateTime, nullable=True)
    ack_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    ack_at: Mapped[Any] = mapped_column(DateTime, nullable=True)
    resolved_at: Mapped[Any] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, index=True)


class Household(Base):
    """One registered Villager account and the people who depend on it. Created when the first dependant is added."""

    __tablename__ = "households"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    owner_person_id: Mapped[int] = mapped_column(ForeignKey("people.id"), unique=True, index=True)
    village_id: Mapped[int] = mapped_column(ForeignKey("villages.id"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class Dependant(Base):
    """A person in a household who has no account of their own (a child, an older relative, ...). Not a login, not a
    fake user: their own id, linked to the account holder. Removing one keeps the row (active=False) so history stays."""

    __tablename__ = "dependants"
    __table_args__ = (Index("ix_dependants_owner_active", "owner_person_id", "active"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    owner_person_id: Mapped[int] = mapped_column(ForeignKey("people.id"), index=True)  # the account holder (kept in step with the household)
    village_id: Mapped[int] = mapped_column(ForeignKey("villages.id"), index=True)
    name: Mapped[str] = mapped_column(String(80))
    name_key: Mapped[str] = mapped_column(String(80), index=True)  # lower-cased, single-spaced: duplicate detection
    dob: Mapped[Any] = mapped_column(Date, nullable=True)
    age_years: Mapped[int | None] = mapped_column(Integer, nullable=True)  # when only an age is known
    age_recorded_on: Mapped[Any] = mapped_column(Date, nullable=True)
    relationship: Mapped[str] = mapped_column(String(16), default="other")  # child|parent|grandparent|spouse|sibling|relative|other
    phone_access: Mapped[str] = mapped_column(String(12), default="none")  # none|basic|smartphone
    notes: Mapped[str] = mapped_column(String(300), default="")  # only what helps an emergency helper
    active: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    removed_at: Mapped[Any] = mapped_column(DateTime, nullable=True)
    removed_reason: Mapped[str] = mapped_column(String(120), default="")


class SafetyRecord(Base):
    """Append-only: one row per report about one person during one incident (an alert). Nothing is ever overwritten,
    so a household's claim and a volunteer's check both stay on record. The current status is worked out from these."""

    __tablename__ = "safety_records"
    __table_args__ = (Index("ix_safety_subject", "alert_id", "subject_type", "subject_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    alert_id: Mapped[int] = mapped_column(ForeignKey("alerts.id"), index=True)
    village_id: Mapped[int] = mapped_column(ForeignKey("villages.id"), index=True)
    subject_type: Mapped[str] = mapped_column(String(10))  # person (an account holder) | dependant
    subject_id: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(6))  # safe | help
    source: Mapped[str] = mapped_column(String(16))  # app|sms|telegram|webpush|web|ivr|volunteer|operator|...
    verification: Mapped[str] = mapped_column(String(20))  # self_reported | household_reported | volunteer_verified
    reported_by_person_id: Mapped[int | None] = mapped_column(Integer, nullable=True)  # the account holder or volunteer who reported
    household_owner_id: Mapped[int | None] = mapped_column(Integer, nullable=True)  # the account holder at that moment (a dependant can move)
    note: Mapped[str] = mapped_column(String(300), default="")
    external_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, index=True)


class FieldNote(Base):
    """A volunteer's note, a record of help given, or an escalation to the Boss."""

    __tablename__ = "field_notes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    village_id: Mapped[int] = mapped_column(ForeignKey("villages.id"), index=True)
    subject_type: Mapped[str] = mapped_column(String(10))
    subject_id: Mapped[int] = mapped_column(Integer)
    alert_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    kind: Mapped[str] = mapped_column(String(12))  # note | assistance | escalation
    text: Mapped[str] = mapped_column(String(500))
    by_person_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    by_role: Mapped[str] = mapped_column(String(12), default="volunteer")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, index=True)


class AuditLog(Base):
    """Who changed what: dependants added, edited, removed or moved, and every safety status change. No phone numbers."""

    __tablename__ = "audit_log"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, index=True)
    actor_type: Mapped[str] = mapped_column(String(12))  # person | volunteer | operator | sms | system
    actor_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    action: Mapped[str] = mapped_column(String(32), index=True)
    subject_type: Mapped[str] = mapped_column(String(10), default="")
    subject_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    village_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    detail: Mapped[str] = mapped_column(String(300), default="")


class SmsSession(Base):
    """Where a two-way SMS conversation is (for example 'which family member needs help?'). Short-lived."""

    __tablename__ = "sms_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    phone: Mapped[str] = mapped_column(String(32), index=True)
    state: Mapped[str] = mapped_column(String(16))  # family_safe | help_pick
    alert_id: Mapped[int] = mapped_column(Integer)
    owner_person_id: Mapped[int] = mapped_column(Integer)
    mapping: Mapped[str] = mapped_column(Text, default="{}")  # menu number -> dependant id, fixed when the menu was sent
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    closed: Mapped[bool] = mapped_column(Boolean, default=False)


class SmsInbox(Base):
    """Every inbound SMS by provider message id, so a retried webhook is answered but never processed twice."""

    __tablename__ = "sms_inbox"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    message_id: Mapped[str] = mapped_column(String(64), unique=True)
    phone: Mapped[str] = mapped_column(String(32), index=True)
    reply: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class Storm(Base):
    """One storm episode (from first alert to final all-clear) and its report."""

    __tablename__ = "storms"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    scenario: Mapped[str] = mapped_column(String(64), default="")
    mode: Mapped[str] = mapped_column(String(8), default="sim")
    started_at: Mapped[datetime] = mapped_column(DateTime)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    stats: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    summary_md: Mapped[str] = mapped_column(Text, default="")
    ai_generated: Mapped[bool] = mapped_column(Boolean, default=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "title": self.title,
            "scenario": self.scenario,
            "mode": self.mode,
            "started_at": self.started_at.isoformat(),
            "ended_at": self.ended_at.isoformat() if self.ended_at else None,
            "stats": self.stats or {},
            "summary_md": self.summary_md,
            "ai_generated": self.ai_generated,
        }


class EventLog(Base):
    __tablename__ = "event_log"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime, index=True)
    kind: Mapped[str] = mapped_column(String(32))
    severity: Mapped[str] = mapped_column(String(12), default="info")
    text: Mapped[str] = mapped_column(Text)
    village_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    data: Mapped[dict | None] = mapped_column(JSON, nullable=True)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "ts": self.ts.isoformat(),
            "kind": self.kind,
            "severity": self.severity,
            "text": self.text,
            "village_id": self.village_id,
            "data": self.data or {},
        }


class KeyValue(Base):
    """Tiny persistent settings store (for example the auto-generated Web Push VAPID key)."""

    __tablename__ = "kv"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str] = mapped_column(Text)


class PushSubscription(Base):
    """One browser's Web Push subscription. `endpoint`, `p256dh` and `auth` are secrets: never returned by any API."""

    __tablename__ = "push_subscriptions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    person_id: Mapped[int] = mapped_column(ForeignKey("people.id"), index=True)
    endpoint: Mapped[str] = mapped_column(String(600), unique=True)
    p256dh: Mapped[str] = mapped_column(String(200))
    auth: Mapped[str] = mapped_column(String(100))
    user_agent: Mapped[str] = mapped_column(String(200), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    last_ok_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    fail_count: Mapped[int] = mapped_column(Integer, default=0)


_PG_URL = re.compile(r"postgres(?:ql)?(?:\+\w+)?://[^\s'\"]+", re.I)


def normalise_url(url: str) -> str:
    """Turn whatever a provider shows us into a SQLAlchemy URL.

    Neon / Supabase / Render hand out `postgres://...` or `postgresql://...?sslmode=require&channel_binding=require`
    (and Neon's dashboard even offers a `psql 'postgresql://...'` command). All of those become
    `postgresql+psycopg://...` with the query string kept (libpq understands sslmode and friends).
    An empty value means the local SQLite file. Anything else (sqlite://...) is returned untouched."""
    raw = (url or "").strip().strip("'\"")
    if not raw:
        return f"sqlite:///{(ENGINE_DIR / 'var' / 'minchu.db').as_posix()}"
    m = _PG_URL.search(raw)
    if m:
        return re.sub(r"^postgres(?:ql)?(?:\+\w+)?://", "postgresql+psycopg://", m.group(0), flags=re.I)
    return raw


def safe_url(url: str) -> str:
    """The URL with the password hidden: the only form that may be logged or printed."""
    try:
        return make_url(url).render_as_string(hide_password=True)
    except Exception:  # noqa: BLE001
        return "<unparseable database url>"


def _make_engine(url: str):
    url = normalise_url(url)
    if url.startswith("sqlite"):
        db_path = url.split("sqlite:///", 1)[-1]
        if db_path and db_path != ":memory:":
            Path(db_path).parent.mkdir(parents=True, exist_ok=True)
        eng = create_engine(url, connect_args={"check_same_thread": False}, future=True)

        @event.listens_for(eng, "connect")
        def _pragmas(dbapi_conn, _):  # noqa: ANN001
            cur = dbapi_conn.cursor()
            cur.execute("PRAGMA journal_mode=WAL")
            cur.execute("PRAGMA synchronous=NORMAL")
            cur.execute("PRAGMA foreign_keys=ON")
            cur.close()

        return eng
    if url.startswith("postgresql"):
        # Tuned for a free serverless Postgres (Neon scales to zero and kills idle connections):
        #  - pre_ping + recycle: never hand out a connection the server already dropped
        #  - small pool: free tiers cap connections
        #  - prepare_threshold=None: no server-side prepared statements, so it also works behind PgBouncer
        #    (Neon's "-pooler" host, Supabase's pooler in transaction mode)
        #  - keepalives: notice a dead TCP connection in about a minute instead of hanging
        return create_engine(
            url,
            future=True,
            pool_pre_ping=True,
            pool_recycle=300,
            pool_size=5,
            max_overflow=5,
            pool_timeout=30,
            connect_args={"connect_timeout": 10, "prepare_threshold": None, "keepalives": 1, "keepalives_idle": 30, "keepalives_interval": 10, "keepalives_count": 3},
        )
    return create_engine(url, pool_pre_ping=True, future=True)


engine = _make_engine(settings.database_url)
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False, future=True)


def dialect_name() -> str:
    """'sqlite' or 'postgresql'."""
    return engine.dialect.name


def is_persistent() -> bool:
    """True when data survives a restart of a free host: Postgres yes, the local SQLite file no."""
    return engine.dialect.name != "sqlite"


def server_version() -> str:
    with engine.connect() as c:
        if engine.dialect.name == "postgresql":
            return str(c.execute(text("SHOW server_version")).scalar())
        return str(c.execute(text("select sqlite_version()")).scalar())


def summary() -> dict:
    """What the log line, /api/health and the db_check CLI show. Never contains the password."""
    with engine.connect() as c:
        villages = c.execute(text("SELECT COUNT(*) FROM villages")).scalar()
        people = c.execute(text("SELECT COUNT(*) FROM people")).scalar()
    return {"dialect": dialect_name(), "persistent": is_persistent(), "url": engine.url.render_as_string(hide_password=True), "villages": villages, "people": people}


def _wait_for_database(attempts: int = 6, base_delay: float = 1.0) -> None:
    """Neon wakes from scale-to-zero in a few seconds: retry with backoff instead of crashing the boot."""
    last: Exception | None = None
    for i in range(1, attempts + 1):
        try:
            with engine.connect() as c:
                c.execute(text("SELECT 1"))
            return
        except Exception as exc:  # noqa: BLE001
            last = exc
            if engine.dialect.name == "sqlite":
                raise
            delay = min(10.0, base_delay * 2 ** (i - 1))
            log.warning("database not reachable yet (%d/%d): %s; retrying in %.0fs", i, attempts, type(exc).__name__, delay)
            time.sleep(delay)
    raise RuntimeError(
        f"Cannot connect to the database {engine.url.render_as_string(hide_password=True)} after {attempts} tries "
        f"({type(last).__name__}). Check DATABASE_URL (host, user, password, ?sslmode=require) and that the project is not paused."
    ) from None


_LOCK_KEY = 727_001_001  # arbitrary, fixed: every Minchu instance asks for the same advisory lock


@contextmanager
def startup_lock(timeout: float = 90.0) -> Iterator[None]:
    """Serialise first-boot work (create tables, migrate, seed) between instances.

    Render keeps the old instance alive while the new one boots, so two engines can start together against one
    database. A Postgres advisory lock makes the second wait, then see the first one's finished work. No-op on SQLite.

    It is a *transaction-level* lock (`pg_advisory_xact_lock`) held by one open transaction, not a session-level one:
    Neon's default connection string goes through PgBouncer in transaction mode, where a session lock could be taken on
    one server connection and "released" on another, leaking it. A transaction stays on one connection, so this is safe
    behind a pooler too, and the lock is released by ending the transaction, even if this process dies."""
    if engine.dialect.name != "postgresql":
        yield
        return
    conn = engine.connect()
    got = False
    try:
        deadline = time.monotonic() + timeout
        while True:
            got = bool(conn.execute(text("SELECT pg_try_advisory_xact_lock(:k)"), {"k": _LOCK_KEY}).scalar())
            if got or time.monotonic() > deadline:
                break
            time.sleep(0.5)
        if not got:
            log.warning("startup lock not acquired after %.0fs; continuing anyway", timeout)
        yield
    finally:
        try:
            conn.rollback()  # ends the transaction, which releases the lock
        finally:
            conn.close()


def init_db() -> None:
    _wait_for_database()
    with startup_lock():
        Base.metadata.create_all(engine)
        _add_missing_columns()


# (table, column, DDL type). create_all never alters an existing table, so a database made before a column
# existed gets it here. Add a line when a model gains a nullable column.
_ADDED_COLUMNS = [
    ("people", "token_hash", "VARCHAR(64)"),
    ("people", "location_verified", "BOOLEAN"),
    ("people", "reg_distance_km", "FLOAT"),
]


def _add_missing_columns() -> None:
    insp = inspect(engine)
    pg = engine.dialect.name == "postgresql"
    for table, column, ddl in _ADDED_COLUMNS:
        if not insp.has_table(table):
            continue
        if column in {c["name"] for c in insp.get_columns(table)}:
            continue
        with engine.begin() as conn:
            conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {'IF NOT EXISTS ' if pg else ''}{column} {ddl}"))
        log.info("migrated: added %s.%s", table, column)


def sync_sequences(tables: tuple[str, ...] = ("villages", "people"), session: Session | None = None) -> None:
    """After rows were inserted with explicit ids, move Postgres' id counter past them.

    SQLite does this by itself; Postgres does not, and the next `INSERT` without an id would collide with row 1.
    Pass `session` to do it inside a transaction that is still open (the seed needs that: it inserts rows with ids
    and then more rows without, before committing)."""
    if engine.dialect.name != "postgresql":
        return

    def run(conn) -> None:  # noqa: ANN001
        for t in tables:  # constants, never user input
            conn.execute(text(f"SELECT setval(pg_get_serial_sequence('{t}', 'id'), COALESCE((SELECT MAX(id) FROM {t}), 0) + 1, false)"))

    if session is not None:
        run(session)
    else:
        with engine.begin() as conn:
            run(conn)


def _sanitise_strings(mapper, connection, target) -> None:  # noqa: ANN001
    """SQLite ignores VARCHAR(n) and accepts NUL bytes; Postgres rejects both with a 500. Make them behave alike:
    clip over-long text to the column's length and drop NULs, for everything users can type (names, notes, tokens)."""
    for attr in mapper.column_attrs:
        col = attr.columns[0]
        if not isinstance(col.type, String):
            continue
        val = target.__dict__.get(attr.key)
        if not isinstance(val, str):
            continue
        clean = val.replace("\x00", "")
        if col.type.length and len(clean) > col.type.length:
            clean = clean[: col.type.length]
        if clean != val:
            setattr(target, attr.key, clean)


event.listen(Base, "before_insert", _sanitise_strings, propagate=True)
event.listen(Base, "before_update", _sanitise_strings, propagate=True)


@contextmanager
def session_scope() -> Iterator[Session]:
    s = SessionLocal()
    try:
        yield s
        s.commit()
    except Exception:
        s.rollback()
        raise
    finally:
        s.close()


def dumps(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False, default=str)


__all__ = [
    "Alert",
    "AuditLog",
    "Base",
    "Beacon",
    "Delivery",
    "Dependant",
    "FieldNote",
    "HelpRequest",
    "Household",
    "SafetyRecord",
    "SmsInbox",
    "SmsSession",
    "EventLog",
    "FieldReport",
    "Person",
    "SessionLocal",
    "Storm",
    "Village",
    "dialect_name",
    "engine",
    "init_db",
    "is_persistent",
    "normalise_url",
    "safe_url",
    "select",
    "server_version",
    "session_scope",
    "startup_lock",
    "summary",
    "sync_sequences",
]
