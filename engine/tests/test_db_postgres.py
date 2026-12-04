"""Runs only against a real Postgres. Skipped unless MINCHU_TEST_DATABASE_URL is set (the conftest then runs the whole
suite on that database; its name must contain "test"):

    MINCHU_TEST_DATABASE_URL=postgresql://user:pw@host/minchu_test python -m pytest -q
"""

import os
import threading
import time
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, func, insert, inspect, select, text

from minchu import api, db
from minchu.db import Beacon, Person, Village, session_scope

PG_URL = os.environ.get("MINCHU_TEST_DATABASE_URL", "").strip()
pytestmark = pytest.mark.skipif(not PG_URL, reason="set MINCHU_TEST_DATABASE_URL to a Postgres test database to run these")


def _reset_rate_limit():
    log = getattr(api, "_register_log", None)
    if log is not None:
        log.clear()


def _counts():
    with session_scope() as s:
        return tuple(s.scalar(select(func.count()).select_from(m)) for m in (Village, Beacon, Person))


def test_the_suite_really_is_on_postgres(seeded):
    assert db.dialect_name() == "postgresql" and db.is_persistent()
    assert db.server_version()


def test_people_and_sign_in_codes_survive_a_restart(seeded):
    _reset_rate_limit()
    with TestClient(api_app()) as first:
        reg = first.post("/api/people", json={"name": "Survivor", "village_id": 5, "phone": "9876500099", "channels": ["app"], "language": "kn"})
        assert reg.status_code == 200, reg.text
        person = reg.json()
        before = _counts()
    db.engine.dispose()  # a new process starts with no connections
    with TestClient(api_app()) as second:  # lifespan runs again: init_db, seed_if_empty, recovery
        login = second.post("/api/auth/login", json={"token": person["token"]})
        assert login.status_code == 200 and login.json()["id"] == person["id"]
        assert second.get(f"/api/people/{person['id']}").json()["name"] == "Survivor"
        assert _counts() == before  # nothing re-seeded, nothing lost
    with session_scope() as s:
        s.delete(s.get(Person, person["id"]))


def api_app():
    from minchu.main import create_app

    return create_app()


def test_seeding_twice_changes_nothing(seeded):
    from minchu.seed import seed_if_empty, sync_demo_phone

    before = _counts()
    assert all(before)
    seed_if_empty()
    sync_demo_phone()
    seed_if_empty()
    assert _counts() == before


def test_the_startup_lock_makes_a_second_instance_wait(seeded):
    events: list[tuple[str, str, float]] = []

    def hold(name: str, seconds: float) -> None:
        with db.startup_lock(timeout=30):
            events.append((name, "in", time.monotonic()))
            time.sleep(seconds)
            events.append((name, "out", time.monotonic()))

    a, b = threading.Thread(target=hold, args=("a", 1.2)), threading.Thread(target=hold, args=("b", 0.0))
    a.start()
    time.sleep(0.3)
    b.start()
    a.join()
    b.join()
    a_out = next(t for n, k, t in events if (n, k) == ("a", "out"))
    b_in = next(t for n, k, t in events if (n, k) == ("b", "in"))
    assert b_in >= a_out, "the second holder got in while the first still held the lock"


def test_rows_inserted_with_explicit_ids_do_not_collide_with_new_ones(seeded):
    """The demo seed inserts people with ids 1..n. Postgres does not advance its counter for that."""
    with session_scope() as s:
        top = s.scalar(select(func.max(Person.id))) or 0
        s.execute(insert(Person), [{"id": top + 1000, "name": "Explicit Id", "village_id": 5}])
    db.sync_sequences()
    with session_scope() as s:
        p = Person(name="Next Id", village_id=5)
        s.add(p)
        s.flush()
        new_id = p.id
    assert new_id > top + 1000
    with session_scope() as s:
        s.query(Person).filter(Person.id.in_([top + 1000, new_id])).delete(synchronize_session=False)


def test_openstreetmap_ids_above_32_bits_are_stored(seeded):
    with session_scope() as s:
        s.add(Village(id=999_001, osm_id=14_081_373_649, name="BigId", lat=15.5, lon=76.5, taluk="T", district="D"))
    with session_scope() as s:
        assert s.get(Village, 999_001).osm_id == 14_081_373_649
        s.delete(s.get(Village, 999_001))


def test_long_names_and_nul_bytes_do_not_become_server_errors(seeded):
    _reset_rate_limit()
    with TestClient(api_app()) as c:
        r = c.post("/api/people", json={"name": "Long", "name_kn": "ಕ" * 500, "phone": "9" * 100, "village_id": 5, "notes": "a\u0000b", "channels": ["app"]})
        assert r.status_code == 200, r.text
        pid = r.json()["id"]
        push = c.post("/api/push/register", json={"person_id": pid, "token": "T" * 900}, headers={"Authorization": f"Bearer {r.json()['token']}"})
        assert push.status_code == 200, push.text
    with session_scope() as s:
        got = s.get(Person, pid)
        assert len(got.name_kn) == 120 and len(got.phone) <= 32 and len(got.push_token) == 200 and got.notes == "ab"
        s.delete(got)


def test_a_database_from_before_sign_in_gains_token_hash_on_postgres(seeded):
    schema = f"mig_{uuid.uuid4().hex[:8]}"
    with db.engine.begin() as c:
        c.execute(text(f"CREATE SCHEMA {schema}"))
    scratch = db._make_engine(PG_URL)

    @event.listens_for(scratch, "connect")
    def _search_path(dbapi_conn, _):  # noqa: ANN001
        cur = dbapi_conn.cursor()
        cur.execute(f"SET search_path TO {schema}")
        cur.close()
        dbapi_conn.commit()

    with scratch.begin() as c:
        c.execute(text("CREATE TABLE people (id SERIAL PRIMARY KEY, name VARCHAR(120))"))
    real, db.engine = db.engine, scratch
    try:
        db._add_missing_columns()
        assert "token_hash" in {c["name"] for c in inspect(scratch).get_columns("people")}
        db._add_missing_columns()  # idempotent: IF NOT EXISTS, and the inspector sees the column
    finally:
        db.engine = real
        scratch.dispose()
        with db.engine.begin() as c:
            c.execute(text(f"DROP SCHEMA {schema} CASCADE"))
