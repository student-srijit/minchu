"""Real storm replay: scenarios rebuilt from the project's own storm-history dataset."""

import asyncio
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from minchu import messages, replay
from minchu.config import settings
from minchu.db import Alert, Storm, session_scope
from minchu.simulator import SCENARIOS

HISTORY = Path(__file__).resolve().parents[2] / "data" / "storm-history"


def run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


def taluk(name, lat, lon):
    return {"name": name, "name_kn": "", "district": "Raichur", "lat": lat, "lon": lon}


def row(hour, tid, cape=2000, precip=4.0, gust=35.0):
    return [hour, tid, cape, precip, gust]


# --------------------------------------------------------------------------- the shipped data
def test_shipped_data_is_small_and_loads():
    assert replay.DATA_FILE.stat().st_size < 300 * 1024
    data = replay.load()
    assert data and len(data["taluks"]) == 20 and len(data["days"]) == 84
    assert sum(len(v) for v in data["days"].values()) == 630  # every thunder taluk-hour of the dataset


@pytest.mark.skipif(not (HISTORY / "hourly_thunder.csv").exists(), reason="data/storm-history not present")
def test_shipped_data_is_in_sync_with_the_dataset_it_was_built_from():
    from scripts.build_replay_data import build

    assert build() == json.loads(replay.DATA_FILE.read_text(encoding="utf-8"))


def test_replays_are_registered_next_to_the_hand_written_scenarios():
    assert {"raichur_squall", "yadgir_supercell", "koppal_popcorn"} <= set(SCENARIOS)
    replays = {k: v for k, v in SCENARIOS.items() if k.startswith("replay_")}
    assert len(replays) == 9  # top 8 widespread days + the strongest single-taluk day
    data = replay.load()
    widespread = [s for s in replays.values() if len(s.meta["taluks"]) >= 3]
    single = [s for s in replays.values() if len(s.meta["taluks"]) == 1]
    assert len(widespread) == 8 and len(single) == 1
    for sid, sc in replays.items():
        assert sid == f"replay_{sc.meta['date']}" and sc.meta["date"] in data["days"]


def test_scenario_dicts_carry_the_replay_facts_and_the_honest_note():
    for sid, sc in SCENARIOS.items():
        d = sc.to_dict()
        json.dumps(d)  # JSON friendly, so /api/config and the snapshot can carry it
        if sid.startswith("replay_"):
            assert d["kind"] == "replay" and d["real_data"] is True and d["date"] == sid[7:]
            assert isinstance(d["taluks"], list) and d["taluks"] and len(d["peak_hour"]) == 5 and d["peak_hour"][2] == ":"
            assert d["name"].startswith("Real storm replay: ") and "ಮರುಪ್ರಸಾರ" in d["name_kn"]
            assert "not observed lightning strikes" in d["description"] and "not observed lightning strikes" in d["note"]
            assert d["duration_min"] > 60  # the existing scenario test requires it of every scenario
        else:
            assert d["kind"] == "simulation" and d["real_data"] is False  # the hand-written ones are labelled too


def test_generation_is_deterministic():
    data = replay.load()
    a, b = replay.build_scenarios(data), replay.build_scenarios(data)
    assert [s.to_dict() for s in a] == [s.to_dict() for s in b] and [s.cells for s in a] == [s.cells for s in b]
    assert [s.id for s in a] == [s.id for s in replay.build_scenarios(json.loads(json.dumps(data)))]


def test_every_replayed_cell_is_physically_sensible():
    for sid, sc in SCENARIOS.items():
        if not sid.startswith("replay_"):
            continue
        assert sc.cells
        for c in sc.cells:
            assert 15.0 < c.lat < 17.5 and 75.5 < c.lon < 78.0, (sid, c)  # over Raichur, Yadgir and Koppal
            assert 0.55 <= c.intensity <= 1.0 and 6.0 <= c.radius_km <= 15.0 and 4.0 <= c.flash_rate <= 12.0
            assert 0.0 <= c.speed_kmh <= replay.MAX_SPEED_KMH and c.start_min >= 0 and c.lifetime_min >= 80
        assert sc.duration_min <= replay.WINDOW_HOURS * 60 + 2 * replay.MAX_GAP_HOURS * 60  # a drill never waits half a day


# --------------------------------------------------------------------------- the rules, on small hand-made days
T = {"A": taluk("A", 15.60, 76.60), "B": taluk("B", 15.85, 76.85), "C": taluk("C", 16.10, 77.10), "FAR": taluk("FAR", 16.60, 76.20)}


def test_thunder_that_moves_to_the_next_taluk_is_one_cell_with_the_implied_speed_and_heading():
    sc = replay.scenario_for_day("2026-07-01", [row(14, "A"), row(15, "B"), row(16, "C")], T)
    assert len(sc.cells) == 1
    c = sc.cells[0]
    from minchu.geo import bearing_deg, haversine_km

    dist = haversine_km(T["A"]["lat"], T["A"]["lon"], T["C"]["lat"], T["C"]["lon"])
    assert abs(c.speed_kmh - dist / 2) < 0.2  # two hours from the first taluk to the last
    assert abs(c.heading - bearing_deg(T["A"]["lat"], T["A"]["lon"], T["C"]["lat"], T["C"]["lon"])) <= 1
    assert c.lifetime_min == 3 * 60 + 2 * replay.PAD_MIN and c.start_min == 0

    # the cell is over taluk A in the middle of A's hour and over C in the middle of C's hour
    from minchu.storm import Cell

    cell = Cell(id="t", lat=c.lat, lon=c.lon, heading=c.heading, speed_kmh=c.speed_kmh, radius_max_km=c.radius_km, intensity_max=c.intensity, lifetime_min=c.lifetime_min)
    la, lo = cell.position_at(replay.PAD_MIN + 30)
    assert haversine_km(la, lo, T["A"]["lat"], T["A"]["lon"]) < 2.0
    la, lo = cell.position_at(replay.PAD_MIN + 30 + 120)
    assert haversine_km(la, lo, T["C"]["lat"], T["C"]["lon"]) < 3.0


def test_thunder_in_one_taluk_for_hours_is_a_stationary_cell():
    sc = replay.scenario_for_day("2026-07-02", [row(15, "A"), row(16, "A"), row(17, "A")], T)
    (c,) = sc.cells
    assert c.speed_kmh == 0.0 and (c.lat, c.lon) == (15.6, 76.6) and c.lifetime_min == 200


def test_a_far_taluk_in_the_next_hour_is_a_new_cell_and_links_are_one_to_one():
    sc = replay.scenario_for_day("2026-07-03", [row(14, "A"), row(15, "FAR")], T)
    assert len(sc.cells) == 2  # FAR is more than MAX_LINK_KM from A
    # two cells in the same hour, one taluk in the next hour: only one of them continues
    sc = replay.scenario_for_day("2026-07-04", [row(14, "A"), row(14, "C"), row(15, "B")], T)
    assert len(sc.cells) == 2 and sorted(c.lifetime_min for c in sc.cells) == [80.0, 140.0]


def test_only_the_strongest_window_is_replayed_and_quiet_gaps_are_squeezed():
    rows = [row(2, "A"), row(14, "A"), row(14, "B"), row(15, "A"), row(15, "B"), row(21, "C")]
    sc = replay.scenario_for_day("2026-07-05", rows, T)
    assert sc.meta["window"] == "14:00-16:00 IST" and sc.meta["peak_hour"] in {"14:00", "15:00"}  # 02:00 and 21:00 are dropped
    sc = replay.scenario_for_day("2026-07-06", [row(14, "A"), row(18, "C")], T)  # a four-hour gap inside the window
    assert sorted(c.start_min for c in sc.cells) == [0.0, replay.MAX_GAP_HOURS * 60.0]


def test_strength_comes_from_cape_and_is_clamped():
    weak = replay.scenario_for_day("2026-07-07", [row(14, "A", cape=0, precip=0, gust=0)], T).cells[0]
    strong = replay.scenario_for_day("2026-07-08", [row(14, "A", cape=9000, precip=60, gust=120)], T).cells[0]
    assert (weak.intensity, weak.flash_rate, weak.radius_km) == (0.55, 4.0, 6.0)
    assert (strong.intensity, strong.flash_rate, strong.radius_km) == (1.0, 12.0, 15.0)


def test_pick_days_prefers_wider_then_longer_then_stronger_and_adds_one_single_taluk_day():
    days = {
        "2026-01-01": [row(14, "A"), row(14, "B"), row(14, "C")],  # 3 taluks
        "2026-01-02": [row(14, "A"), row(15, "B"), row(16, "C"), row(16, "FAR")],  # 4 taluks: first
        "2026-01-03": [row(14, "A"), row(15, "A"), row(16, "A")],  # single taluk, 3 hours: the single pick
        "2026-01-04": [row(14, "A")],  # single taluk, 1 hour
        "2026-01-05": [row(14, "A"), row(14, "B")],  # two taluks: neither widespread nor single
    }
    assert replay.pick_days(days) == ["2026-01-02", "2026-01-01", "2026-01-03"]
    assert replay.pick_days(days, top_widespread=1) == ["2026-01-02", "2026-01-03"]


def test_missing_or_broken_data_means_no_replays_and_no_crash(tmp_path):
    assert replay.load(tmp_path / "nope.json") is None
    bad = tmp_path / "bad.json"
    bad.write_text("{not json", encoding="utf-8")
    assert replay.load(bad) is None
    bad.write_text('{"days": [], "taluks": {}}', encoding="utf-8")
    assert replay.load(bad) is None
    target: dict = {}
    assert replay.register(target) and all(k.startswith("replay_") for k in target)
    assert replay.register(target) == []  # registering twice adds nothing


# --------------------------------------------------------------------------- the API and the engine
def test_config_lists_the_replays_and_only_the_operator_can_start_one(seeded, monkeypatch):
    from minchu.main import create_app

    monkeypatch.setattr(settings, "admin_token", "operator-secret")
    with TestClient(create_app()) as client:
        listed = client.get("/api/config").json()["scenarios"]
        reps = [s for s in listed if s["kind"] == "replay"]
        assert len(reps) == 9 and all(s["real_data"] and s["id"].startswith("replay_") for s in reps)
        assert [s["id"] for s in listed if s["kind"] == "simulation"] == ["raichur_squall", "yadgir_supercell", "koppal_popcorn"]
        body = {"scenario": reps[0]["id"]}
        assert client.post("/api/sim/start", json=body).status_code == 401  # a visitor cannot start a drill
        assert client.post("/api/sim/start", json={"scenario": "replay_1999-01-01"}, headers={"X-Minchu-Token": "operator-secret"}).status_code == 400


def test_a_replay_never_starts_by_itself_and_never_produces_cells_outside_drill_mode(core):
    async def go():
        for _ in range(5):
            core.clock.advance(1)
            await core.step()

    run(go())
    assert core.sim.scenario is None and core.cells == []  # nothing started on its own
    core.sim.start(next(k for k in SCENARIOS if k.startswith("replay_")), core.clock.now())
    core.mode = "live"  # not a drill: the simulator's cells and strikes are not read
    assert core.cells == [] and core.strikes == []


def test_a_replay_runs_the_whole_pipeline_with_drill_labels_and_a_storm_report(core, monkeypatch):
    # a three-hour storm moving north-east across the test region (Sindhanur -> Manvi -> Raichur)
    test_taluks = {"A": taluk("Alpha", 15.50, 76.55), "B": taluk("Bravo", 15.78, 76.82), "C": taluk("Charlie", 16.05, 77.10)}
    day = [row(14, "A", 2600), row(15, "B", 2900), row(16, "C", 2400)]
    sc = replay.scenario_for_day("2099-01-01", day, test_taluks)
    assert len(sc.cells) == 1 and sc.cells[0].speed_kmh > 20  # one moving cell, so villages ahead of it get a lead time
    monkeypatch.setitem(SCENARIOS, sc.id, sc)

    async def go():
        info = await core.start_scenario(sc.id)
        assert info["kind"] == "replay" and core.mode == "sim"
        seen = set()
        for _ in range(300):
            core.clock.advance(1)
            await core.step()
            for st in core.vstate.values():
                seen.add(st.current)
            while not core.queue.empty():
                await core.dispatch(core.queue.get_nowait())
            for did in list(core.virtual_deadlines):
                await core.respond(did, "1", via="phone-simulator")
        return seen

    seen = run(go())
    assert {"watch", "warning", "danger"} <= seen
    with session_scope() as s:
        storm = s.scalar(select(Storm).order_by(Storm.id.desc()))
        assert storm is not None and storm.scenario == sc.id and storm.ended_at is not None
        assert storm.summary_md.startswith("## Summary")
        alerts = list(s.scalars(select(Alert).where(Alert.storm_id == storm.id)))
        assert len(alerts) >= 10 and all(a.status == "cleared" for a in alerts)
        texts = [a.message_en for a in alerts if a.message_en]
        assert texts and all(t.startswith(messages.DRILL_PREFIX["en"]) for t in texts)  # a drill is labelled, replay or not
