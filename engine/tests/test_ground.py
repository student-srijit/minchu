"""Citizen ground truth: clustering, duplicate suppression, privacy, the area rule, the hourly cap, storm matching,
the dashboard feed helper, and the public endpoint end to end (through the real, signed-in report API)."""

import asyncio
import json
from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import select

from minchu import ground
from minchu.config import settings
from minchu.db import FieldReport, Person, session_scope

T0 = datetime(2026, 9, 14, 13, 0, 0)  # the FakeClock's "now"
V5 = (15.45, 76.85)  # test-region village 5; village 45 is about 44 km north of it
FORBIDDEN = ("person", "note", "phone", "9876543210", "secret")


def run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


def _wipe():
    with session_scope() as s:
        s.query(FieldReport).delete()


@pytest.fixture(autouse=True)
def clean(seeded):
    _wipe()
    ground.clear_cache()
    ground._announced.clear()
    ground._last_announce_run = 0.0
    yield
    _wipe()


@pytest.fixture()
def pids(seeded):
    with session_scope() as s:
        return list(s.scalars(select(Person.id).order_by(Person.id).limit(8)))


def add(kind, vid, pid, ago_min, lat=None, lon=None, note="", now=T0):
    with session_scope() as s:
        r = FieldReport(person_id=pid, village_id=vid, kind=kind, note=note, lat=lat, lon=lon, ts=now - timedelta(minutes=ago_min))
        s.add(r)
        s.flush()
        return r.id


def fake_core(core, cells=(), mode="live"):
    c = SimpleNamespace(villages=core.villages, clock=core.clock, cells=[SimpleNamespace(lat=a, lon=b) for a, b in cells], mode=mode, emitted=[])

    async def emit(kind, text, severity="info", village_id=None, data=None, persist=True):
        c.emitted.append({"kind": kind, "text": text, "severity": severity, "village_id": village_id, "data": data})

    c.emit = emit
    return c


def near(dlat=0.0, dlon=0.0):
    return V5[0] + dlat, V5[1] + dlon


# ---------------------------------------------------------------------------------------------- empty and shape
def test_empty_layer_has_the_full_shape(core):
    out = ground.build(fake_core(core), 180, now=T0)
    assert out["reports"] == [] and out["clusters"] == []
    assert out["stats"] == {"strike_reports": 0, "people_reporting": 0, "confirmed_clusters": 0}
    assert out["minutes"] == 180 and out["generated_at"] == T0.isoformat() and out["drill"] is False


def test_minutes_is_clamped(core):
    assert ground.build(fake_core(core), 0, now=T0)["minutes"] == 1
    assert ground.build(fake_core(core), 99999, now=T0)["minutes"] == 1440


# ---------------------------------------------------------------------------------------------- clustering
def test_nearby_reports_in_a_short_time_form_one_cluster_and_far_ones_do_not(core, pids):
    for pid, (dl, dn), ago in zip(pids[:3], [(0.01, 0), (0.02, 0.01), (0.015, -0.01)], (0, 4, 8)):
        add("strike", 5, pid, ago, *near(dl, dn))
    add("strike", 45, pids[3], 2, 15.85, 76.85)  # about 44 km away: its own cluster
    out = ground.build(fake_core(core), 180, now=T0)
    big, lone = sorted(out["clusters"], key=lambda c: -c["count"])
    assert (big["count"], big["people"]) == (3, 3) and (lone["count"], lone["people"]) == (1, 1)
    assert big["kind"] == "strike" and big["villages"] == ["Village5"]
    assert abs(big["lat"] - (15.45 + 0.015)) < 0.01 and abs(big["lon"] - 76.85) < 0.01  # centroid
    assert big["first_ts"] == (T0 - timedelta(minutes=8)).isoformat() and big["last_ts"] == T0.isoformat()
    assert out["stats"]["strike_reports"] == 4 and out["stats"]["people_reporting"] == 4


def test_a_long_gap_splits_clusters_but_a_chain_of_short_gaps_keeps_one(core, pids):
    add("strike", 5, pids[0], 100, *near(0.01))
    add("strike", 5, pids[1], 98, *near(0.01))
    add("strike", 5, pids[2], 3, *near(0.01))  # 95 minutes later: a new cluster
    assert sorted(c["count"] for c in ground.build(fake_core(core), 180, now=T0)["clusters"]) == [1, 2]
    _wipe()
    for ago, pid in ((50, pids[0]), (25, pids[1]), (0, pids[2])):  # 25-minute steps: each within 30 of the latest
        add("strike", 5, pid, ago, *near(0.01))
    assert [c["count"] for c in ground.build(fake_core(core), 180, now=T0)["clusters"]] == [3]


def test_window_excludes_older_reports(core, pids):
    add("strike", 5, pids[0], 200, *near(0.01))
    add("strike", 5, pids[1], 10, *near(0.01))
    assert ground.build(fake_core(core), 60, now=T0)["stats"]["strike_reports"] == 1
    assert ground.build(fake_core(core), 300, now=T0)["stats"]["strike_reports"] == 2


# ---------------------------------------------------------------------------------------------- duplicates
def test_one_persons_taps_count_once_per_ten_minutes(core, pids):
    for ago in (30, 27, 21, 19):  # kept at 30; 27 and 21 are within 10 minutes of it; 19 is 11 minutes later: kept
        add("strike", 5, pids[0], ago, *near(0.01))
    out = ground.build(fake_core(core), 180, now=T0)
    assert out["stats"]["strike_reports"] == 2 and out["stats"]["people_reporting"] == 1
    assert [c["count"] for c in out["clusters"]] == [2] and out["clusters"][0]["people"] == 1
    assert len([r for r in out["reports"] if r["kind"] == "strike"]) == 2  # taps do not clutter the map either


def test_different_people_are_never_deduplicated(core, pids):
    for pid in pids[:4]:
        add("strike", 5, pid, 1, *near(0.01))
    assert ground.build(fake_core(core), 180, now=T0)["stats"]["strike_reports"] == 4


# ---------------------------------------------------------------------------------------------- privacy
def test_nothing_that_identifies_a_person_is_ever_in_the_layer(core, pids):
    add("strike", 5, pids[0], 1, *near(0.01), note="my phone is 9876543210 secret")
    add("damage", 5, pids[1], 2, *near(0.02), note="phone 9876543210 secret roof")
    add("injury", 5, pids[2], 3, *near(0.03), note="9876543210 secret bleeding")
    add("other", 5, pids[3], 4, *near(0.03), note="should not be public at all")
    add("shelter_full", 5, pids[3], 5, *near(0.03), note="nor this")
    out = ground.build(fake_core(core), 180, now=T0)
    blob = json.dumps(out).lower()
    assert not [w for w in FORBIDDEN if w in blob]
    assert {r["kind"] for r in out["reports"]} == {"strike", "damage", "injury"}  # other kinds are not public
    for r in out["reports"]:
        assert set(r) == {"id", "kind", "lat", "lon", "village_id", "village", "ts"}
    for c in out["clusters"]:
        assert set(c) == {"lat", "lon", "count", "people", "kind", "first_ts", "last_ts", "villages", "matches_cell", "nearest_cell_km"}


def test_injury_positions_are_blurred_to_about_a_kilometre(core, pids):
    add("injury", 5, pids[0], 1, 15.456789, 76.851234, note="x")
    add("damage", 5, pids[1], 1, 15.456789, 76.851234)
    add("strike", 5, pids[2], 1, 15.456789, 76.851234)
    by = {r["kind"]: r for r in ground.build(fake_core(core), 180, now=T0)["reports"]}
    assert (by["injury"]["lat"], by["injury"]["lon"]) == (15.46, 76.85)
    assert (by["damage"]["lat"], by["damage"]["lon"]) == (15.457, 76.851)
    assert (by["strike"]["lat"], by["strike"]["lon"]) == (15.457, 76.851)


# ---------------------------------------------------------------------------------------------- the area rule
def test_out_of_area_helper():
    v = {"lat": V5[0], "lon": V5[1], "name": "V"}
    assert ground.out_of_area(v, None, None) is False  # no GPS: falls back to the village
    assert ground.out_of_area(v, 15.5, None) is False  # half a fix is no fix
    assert ground.out_of_area(v, 15.46, 76.85) is False
    assert ground.out_of_area(v, 15.85, 76.85) is True  # about 44 km away
    assert ground.out_of_area(v, 999, 76.85) is True and ground.out_of_area(v, float("nan"), 76.85) is True
    assert ground.out_of_area(None, 15.85, 76.85) is False  # unknown village: nothing to judge against
    assert ground.out_of_area(None, 999, 76.85) is True  # but garbage is garbage


def test_reports_far_from_the_reporters_village_are_stored_but_not_shown(core, pids):
    far = add("strike", 5, pids[0], 1, 15.85, 76.85)  # claims a spot 44 km from village 5
    add("strike", 5, pids[1], 1, *near(0.2))  # about 22 km: allowed
    add("strike", 5, pids[2], 1, 999.0, 76.85)  # not a coordinate
    out = ground.build(fake_core(core), 180, now=T0)
    assert out["stats"]["strike_reports"] == 1
    assert far not in [r["id"] for r in out["reports"]]
    with session_scope() as s:
        assert s.get(FieldReport, far) is not None  # still on record for the operator


def test_a_report_without_gps_is_drawn_at_its_village(core, pids):
    add("strike", 5, pids[0], 1)
    add("strike", 5, pids[1], 1, 15.5, None)  # lat without lon
    out = ground.build(fake_core(core), 180, now=T0)
    assert [(r["lat"], r["lon"]) for r in out["reports"]] == [(15.45, 76.85)] * 2
    assert out["reports"][0]["village"] == "Village5"


def test_a_report_with_no_gps_and_no_village_cannot_be_placed(core, pids):
    add("strike", None, pids[0], 1)
    assert ground.build(fake_core(core), 180, now=T0)["reports"] == []


# ---------------------------------------------------------------------------------------------- the hourly cap
def test_hourly_cap_blocks_the_seventh_report_with_retry_after(core, pids):
    for m in range(1, 7):
        add("other", 5, pids[0], m)
    with pytest.raises(HTTPException) as e:
        ground.allow_report(pids[0], now=T0)
    assert e.value.status_code == 429 and e.value.headers["Retry-After"] == str(54 * 60)  # oldest is 6 min old: 54 min to go
    ground.allow_report(pids[1], now=T0)  # someone else is unaffected
    ground.allow_report(None, now=T0)  # the operator is not limited


def test_hourly_cap_allows_five_and_forgets_old_reports(core, pids):
    for m in range(1, 6):
        add("strike", 5, pids[0], m)
    ground.allow_report(pids[0], now=T0)  # five so far: the sixth is fine
    for m in range(1, 7):
        add("strike", 5, pids[1], 61 + m)
    ground.allow_report(pids[1], now=T0)  # all older than an hour


# ---------------------------------------------------------------------------------------------- storm matching
def _three_people(pids):
    for pid, d in zip(pids[:3], (0.01, 0.02, 0.0)):
        add("strike", 5, pid, 2, *near(d))


def test_clusters_match_a_nearby_tracked_cell(core, pids):
    _three_people(pids)
    close = ground.build(fake_core(core, cells=[near(0.18, 0.0)]), 180, now=T0)  # about 20 km away
    c = close["clusters"][0]
    assert c["matches_cell"] is True and 15 < c["nearest_cell_km"] < 25
    assert close["stats"]["confirmed_clusters"] == 1


def test_clusters_far_from_every_cell_do_not_match(core, pids):
    _three_people(pids)
    far = ground.build(fake_core(core, cells=[near(0.36, 0.0), near(-0.5, 0.0)]), 180, now=T0)  # about 40 km and 55 km
    c = far["clusters"][0]
    assert c["matches_cell"] is False and 35 < c["nearest_cell_km"] < 45
    assert far["stats"]["confirmed_clusters"] == 0


def test_no_tracked_storm_means_no_match_and_no_distance(core, pids):
    _three_people(pids)
    c = ground.build(fake_core(core), 180, now=T0)["clusters"][0]
    assert c["matches_cell"] is False and c["nearest_cell_km"] is None


def test_one_person_cannot_confirm_a_storm_alone(core, pids):
    add("strike", 5, pids[0], 2, *near(0.01))
    out = ground.build(fake_core(core, cells=[near(0.05)]), 180, now=T0)
    assert out["clusters"][0]["matches_cell"] is True and out["stats"]["confirmed_clusters"] == 0


def test_the_layer_says_when_it_is_a_drill(core, pids):
    assert ground.build(fake_core(core, mode="sim"), 180, now=T0)["drill"] is True


# ---------------------------------------------------------------------------------------------- feed helper
def test_summary_event_wording():
    base = {"people": 3, "count": 3, "villages": ["Sindhanur"], "matches_cell": True, "nearest_cell_km": 4.0}
    assert ground.summary_event(base) == "⚡ 3 people near Sindhanur report lightning (matches the tracked storm)"
    assert ground.summary_event({**base, "people": 1, "count": 1}).startswith("⚡ 1 person near Sindhanur reports lightning")
    assert "no storm is tracked there yet" in ground.summary_event({**base, "matches_cell": False, "nearest_cell_km": None})
    assert "about 40 km from the nearest tracked storm" in ground.summary_event({**base, "matches_cell": False, "nearest_cell_km": 40.2})
    assert ground.summary_event(base, drill=True).startswith("DRILL · ⚡")
    assert "your area" in ground.summary_event({"people": 2, "villages": [], "matches_cell": False, "nearest_cell_km": None})


def test_maybe_announce_posts_a_confirmed_cluster_once_and_again_when_it_grows(core, pids):
    fc = fake_core(core, cells=[near(0.05)])
    _three_people(pids[:3])
    assert run(ground.maybe_announce(fc, now=T0, force=True)) == 1
    ev = fc.emitted[0]
    assert ev["kind"] == "ground_truth" and "3 people near Village5 report lightning (matches the tracked storm)" in ev["text"]
    assert ev["village_id"] == 5 and ev["severity"] == "medium"
    assert not [w for w in FORBIDDEN if w in json.dumps(ev["data"]).lower()]
    assert run(ground.maybe_announce(fc, now=T0, force=True)) == 0  # nothing new
    add("strike", 5, pids[3], 1, *near(0.01))
    assert run(ground.maybe_announce(fc, now=T0, force=True)) == 0  # 4 people: only 1 more than announced
    add("strike", 5, pids[4], 1, *near(0.01))
    assert run(ground.maybe_announce(fc, now=T0, force=True)) == 1  # 5 people: 2 more
    assert "5 people" in fc.emitted[-1]["text"]


def test_maybe_announce_is_throttled_and_ignores_unconfirmed_clusters(core, pids):
    fc = fake_core(core, cells=[near(0.05)])
    add("strike", 5, pids[0], 1, *near(0.01))  # a single person is not confirmation
    assert run(ground.maybe_announce(fc, now=T0, force=True)) == 0
    _three_people(pids[1:4])
    assert run(ground.maybe_announce(fc, now=T0)) == 0  # the forced run was moments ago: throttled
    assert run(ground.maybe_announce(fc, now=T0, force=True)) == 1
    nocell = fake_core(core)
    ground._announced.clear()
    assert run(ground.maybe_announce(nocell, now=T0, force=True)) == 0  # no tracked storm: not "confirmed"


def test_maybe_announce_labels_a_drill(core, pids):
    fc = fake_core(core, cells=[near(0.05)], mode="sim")
    _three_people(pids)
    run(ground.maybe_announce(fc, now=T0, force=True))
    assert fc.emitted[0]["text"].startswith("DRILL · ")


# ---------------------------------------------------------------------------------------------- the endpoint
@pytest.fixture()
def client(seeded, monkeypatch):
    monkeypatch.setattr(settings, "admin_token", "operator-secret")
    from minchu import api
    from minchu.main import create_app

    api._register_log.clear()
    with TestClient(create_app()) as c:
        yield c


def test_endpoint_is_public_clamps_minutes_and_is_documented(client):
    r = client.get("/api/ground")  # no token, no sign-in
    assert r.status_code == 200 and r.json()["minutes"] == 180
    assert client.get("/api/ground?minutes=0").json()["minutes"] == 1
    ground.clear_cache()
    assert client.get("/api/ground?minutes=99999").json()["minutes"] == 1440
    assert client.get("/api/ground?minutes=abc").status_code == 422
    assert "/api/ground" in client.get("/openapi.json").json()["paths"]


def test_a_signed_in_persons_report_reaches_the_public_layer_without_identifying_them(client):
    p = client.post("/api/people", json={"name": "Reporter Rita", "village_id": 5, "phone": "9876543210", "channels": ["app"], "language": "en"}).json()
    h = {"Authorization": f"Bearer {p['token']}"}
    body = {"kind": "strike", "note": "secret tree burning near my phone 9876543210", "lat": 15.46, "lon": 76.85}
    assert client.post("/api/reports", json=body).status_code == 401  # anonymous reports are still refused
    assert client.post("/api/reports", json=body, headers=h).status_code == 200
    ground.clear_cache()
    out = client.get("/api/ground?minutes=5").json()
    assert out["stats"]["strike_reports"] == 1 and out["stats"]["people_reporting"] == 1
    assert out["reports"][0]["village"] == "Village5" and out["clusters"][0]["people"] == 1
    assert not [w for w in FORBIDDEN if w in json.dumps(out).lower()]
    assert "Reporter Rita" not in json.dumps(out)


def test_a_duplicate_tap_does_not_inflate_the_public_count(client):
    p = client.post("/api/people", json={"name": "Tapper", "village_id": 5, "channels": ["app"]}).json()
    h = {"Authorization": f"Bearer {p['token']}"}
    for _ in range(4):
        assert client.post("/api/reports", json={"kind": "strike", "lat": 15.46, "lon": 76.85}, headers=h).status_code == 200
    ground.clear_cache()
    out = client.get("/api/ground?minutes=5").json()
    assert out["stats"]["strike_reports"] == 1 and out["clusters"][0]["count"] == 1


def test_the_report_endpoint_caps_one_person_at_six_reports_an_hour(seeded, monkeypatch):
    """The cap is enforced by the real endpoint (checked before anything is stored), and the operator is exempt."""
    from fastapi.testclient import TestClient

    from minchu import api
    from minchu.config import settings as cfg
    from minchu.main import create_app

    monkeypatch.setattr(cfg, "admin_token", "operator-secret")
    api._register_log.clear()
    with TestClient(create_app()) as client:
        p = client.post("/api/people", json={"name": "Reporter Cap", "village_id": 5}).json()
        auth = {"Authorization": f"Bearer {p['token']}"}
        codes = [client.post("/api/reports", json={"kind": "strike"}, headers=auth).status_code for _ in range(8)]
        assert codes[:6] == [200] * 6 and codes[6:] == [429, 429], codes
        # nothing was stored for the refused ones
        mine = [r for r in client.get("/api/reports", headers={"X-Minchu-Token": "operator-secret"}).json() if r["person_id"] == p["id"]]
        assert len(mine) == 6
        op = client.post("/api/reports", json={"kind": "strike"}, headers={"X-Minchu-Token": "operator-secret"})
        assert op.status_code == 200
