"""Database models. SQLite by default; set DATABASE_URL to a Postgres URL
(e.g. a Supabase connection string) to run on Postgres instead."""

from __future__ import annotations

import json
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from typing import Any, Iterator

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    create_engine,
    event,
    select,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

from .config import settings


class Base(DeclarativeBase):
    pass


class Village(Base):
    __tablename__ = "villages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    osm_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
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


def _make_engine(url: str):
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
    return create_engine(url, pool_pre_ping=True, future=True)


engine = _make_engine(settings.database_url)
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False, future=True)


def init_db() -> None:
    Base.metadata.create_all(engine)
    _add_missing_columns()


def _add_missing_columns() -> None:
    """create_all never alters an existing table, so a database made before a column existed gets it here."""
    from sqlalchemy import inspect, text

    have = {c["name"] for c in inspect(engine).get_columns("people")}
    if "token_hash" not in have:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE people ADD COLUMN token_hash VARCHAR(64)"))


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
    "Base",
    "Beacon",
    "Delivery",
    "EventLog",
    "FieldReport",
    "Person",
    "SessionLocal",
    "Storm",
    "Village",
    "engine",
    "init_db",
    "select",
    "session_scope",
]
