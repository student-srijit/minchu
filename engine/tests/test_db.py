"""Database layer that must hold on every backend: URL handling, Postgres-compatibility of the schema, text
clipping, and what a restart does to in-flight work. The tests that need a live Postgres are in test_db_postgres.py."""

from datetime import datetime

import pytest
from sqlalchemy import create_engine, func, select
from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateTable

from minchu import db
from minchu.db import Alert, Base, Delivery, Person, session_scope


@pytest.mark.parametrize(
    "given, expected",
    [
        ("postgres://u:p@h/db", "postgresql+psycopg://u:p@h/db"),
        ("postgresql://u:p@h/db", "postgresql+psycopg://u:p@h/db"),
        ("postgresql+psycopg2://u:p@h/db", "postgresql+psycopg://u:p@h/db"),
        # Neon: the pooled host plus its query string is kept as is
        (
            "postgresql://neondb_owner:pw@ep-cool-123-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require",
            "postgresql+psycopg://neondb_owner:pw@ep-cool-123-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require",
        ),
        # Neon's dashboard offers a psql command: paste it whole and it still works
        ("psql 'postgresql://u:p@h/db?sslmode=require'", "postgresql+psycopg://u:p@h/db?sslmode=require"),
        ('  "postgres://u:p@h/db"  ', "postgresql+psycopg://u:p@h/db"),
        ("sqlite:///some/file.db", "sqlite:///some/file.db"),
    ],
)
def test_database_url_normalisation(given, expected):
    assert db.normalise_url(given) == expected


def test_an_empty_database_url_means_the_local_sqlite_file():
    assert db.normalise_url("").startswith("sqlite:///") and db.normalise_url("   ").endswith("minchu.db")


def test_passwords_never_appear_in_anything_printable():
    url = "postgresql+psycopg://neondb_owner:S3cr3t-pw@host.neon.tech/neondb?sslmode=require"
    assert "S3cr3t-pw" not in db.safe_url(url) and "neondb_owner" in db.safe_url(url)
    assert "S3cr3t-pw" not in db.safe_url("postgresql://u:S3cr3t-pw@")  # even a broken one
    eng = create_engine(url)
    assert "S3cr3t-pw" not in eng.url.render_as_string(hide_password=True)


def test_the_postgres_engine_is_tuned_for_a_serverless_database():
    eng = db._make_engine("postgresql://u:p@localhost:1/db?sslmode=disable")  # lazy: nothing connects
    assert eng.dialect.name == "postgresql" and eng.dialect.driver == "psycopg"
    assert eng.pool._pre_ping and eng.pool._recycle == 300 and eng.pool.size() == 5


def test_unreachable_database_fails_with_a_clear_message_and_no_password(monkeypatch):
    from sqlalchemy.exc import OperationalError

    bad = db._make_engine("postgresql://user:Hunter2pw@127.0.0.1:1/db")

    def refuse():
        raise OperationalError("SELECT 1", {}, Exception("connection refused for user:Hunter2pw"))

    monkeypatch.setattr(bad, "connect", refuse)  # fail at once: a real refused connect is slow on Windows
    monkeypatch.setattr(db, "engine", bad)
    monkeypatch.setattr(db.time, "sleep", lambda s: None)
    with pytest.raises(RuntimeError) as exc:
        db._wait_for_database(attempts=2)
    assert "Cannot connect to the database" in str(exc.value) and "Hunter2pw" not in str(exc.value) and "DATABASE_URL" in str(exc.value)
    assert exc.value.__cause__ is None  # the original error text is not chained in either


def test_every_table_compiles_for_postgres_and_osm_ids_get_64_bits():
    """No live server needed: catches types Postgres would reject. 1,146 of our 1,490 OSM ids are above 2**31."""
    pg = postgresql.dialect()
    ddl = {t.name: str(CreateTable(t).compile(dialect=pg)) for t in Base.metadata.sorted_tables}
    assert {"villages", "people", "alerts", "deliveries", "field_reports", "storms", "event_log", "beacons"} <= set(ddl)
    assert "osm_id BIGINT" in ddl["villages"]
    assert "token_hash VARCHAR(64)" in ddl["people"] and "JSON" in ddl["villages"]


def test_the_queries_the_api_relies_on_compile_for_postgres():
    pg = postgresql.dialect()
    queries = [
        select(Person).where(Person.name.ilike("%ಬಸ%"), Person.is_synthetic.is_(False)).order_by(Person.is_synthetic, Person.id.desc()).limit(5),
        select(Delivery.alert_id, Delivery.status, func.count(func.distinct(Delivery.person_id))).group_by(Delivery.alert_id, Delivery.status),
        select(func.count()).select_from(select(Person).subquery()),
    ]
    for q in queries:
        assert str(q.compile(dialect=pg))


def test_over_long_text_and_nul_bytes_are_cleaned_like_sqlite_would_tolerate(seeded):
    """VARCHAR(n) and NUL are enforced by Postgres only, so a long name or a stray NUL would be a 500 there."""
    with session_scope() as s:
        p = Person(name="Clip Test", name_kn="ಕ" * 500, phone="9" * 100, village_id=5, language="kn", notes="a\x00b" * 3, is_synthetic=False, push_token="T" * 900)
        s.add(p)
        s.flush()
        pid = p.id
    try:
        with session_scope() as s:
            got = s.get(Person, pid)
            assert len(got.name_kn) == 120 and len(got.phone) == 32 and len(got.push_token) == 200
            assert "\x00" not in got.notes and got.notes == "ababab"  # Text is never clipped, only cleaned
            got.name = "N" * 400  # updates are cleaned too
        with session_scope() as s:
            assert len(s.get(Person, pid).name) == 120
    finally:
        with session_scope() as s:
            s.delete(s.get(Person, pid))


@pytest.mark.skipif(db.dialect_name() != "sqlite", reason="the no-op path only exists on sqlite")
def test_the_startup_lock_does_nothing_on_sqlite():
    assert db.dialect_name() == "sqlite" and not db.is_persistent()
    with db.startup_lock():
        pass
    db.sync_sequences()  # a no-op, must not raise


def test_restart_recovery_closes_stale_alerts_and_fails_unsent_messages(seeded):
    from minchu.recovery import recover_after_restart

    now = datetime(2026, 9, 14, 13, 0, 0)
    with session_scope() as s:
        p = Person(name="Recovery Test", village_id=5, is_synthetic=False, channels="app")
        a = Alert(village_id=5, level="warning", ts=now, status="active")
        s.add_all([p, a])
        s.flush()
        ids = []
        for st in ("queued", "ringing", "delivered", "confirmed"):
            d = Delivery(alert_id=a.id, person_id=p.id, village_id=5, channel="app", provider="expo", status=st, created_at=now, updated_at=now)
            s.add(d)
            s.flush()
            ids.append(d.id)
        pid, aid = p.id, a.id
    try:
        out = recover_after_restart(datetime(2026, 9, 14, 13, 5, 0))
        assert out["alerts_closed"] >= 1 and out["deliveries_failed"] >= 2
        with session_scope() as s:
            alert = s.get(Alert, aid)
            assert alert.status == "cleared" and alert.cleared_at == datetime(2026, 9, 14, 13, 5, 0)
            got = {d.status: d for d in s.scalars(select(Delivery).where(Delivery.id.in_(ids)))}
            assert set(got) == {"failed", "delivered", "confirmed"}  # delivered and confirmed are history: untouched
            assert sum(1 for d in s.scalars(select(Delivery).where(Delivery.id.in_(ids))) if d.status == "failed") == 2
            assert all("restarted" in d.error for d in s.scalars(select(Delivery).where(Delivery.id.in_(ids), Delivery.status == "failed")))
    finally:
        with session_scope() as s:
            s.query(Delivery).filter(Delivery.id.in_(ids)).delete(synchronize_session=False)
            s.delete(s.get(Alert, aid))
            s.delete(s.get(Person, pid))
