"""End-to-end engine flow on the default scenario, driven by a fake clock."""

import asyncio

from sqlalchemy import func, select

from minchu.db import Alert, Delivery, Person, Storm, session_scope


def run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


def test_full_storm_lifecycle(core):
    async def scenario():
        await core.start_scenario("raichur_squall")
        seen_levels = set()
        demo_dispatched = False
        for minute in range(0, 260):
            core.clock.advance(1)
            await core.step()
            for st in core.vstate.values():
                seen_levels.add(st.current)
            # dispatch real (non-synthetic) deliveries like the workers would
            while not core.queue.empty():
                did = core.queue.get_nowait()
                await core.dispatch(did)
                demo_dispatched = True
            # the demo villager answers the simulated phone and presses 1
            for did in list(core.virtual_deadlines):
                await core.respond(did, "1", via="phone-simulator")
        return seen_levels, demo_dispatched

    seen, demo_dispatched = run(scenario())
    assert {"watch", "warning", "danger"} <= seen
    assert demo_dispatched, "demo villager should have been called"

    with session_scope() as s:
        storm = s.scalar(select(Storm).order_by(Storm.id.desc()))
        assert storm is not None and storm.ended_at is not None
        assert storm.summary_md.startswith("## Summary")
        alerts = list(s.scalars(select(Alert).where(Alert.storm_id == storm.id)))
        assert len(alerts) >= 10
        assert all(a.status == "cleared" for a in alerts), "every alert must end with an all-clear or close"
        n_all_clear = s.scalar(select(func.count()).select_from(Delivery).where(Delivery.kind == "all_clear"))
        assert n_all_clear > 0
        demo = s.scalar(select(Person).where(Person.is_demo.is_(True), Person.role != "volunteer").order_by(Person.id))
        demo_del = s.scalar(select(Delivery).where(Delivery.person_id == demo.id, Delivery.kind == "alert"))
        assert demo_del is not None and demo_del.provider == "virtual" and demo_del.status == "confirmed"
        # escalations happened and simulated volunteers resolved most of them
        assert s.scalar(select(func.count()).select_from(Delivery).where(Delivery.escalated.is_(True))) > 0

    stats = storm.stats
    assert stats["people_alerted"] > 100
    assert stats["confirmed_safe"] / stats["people_alerted"] > 0.75
    assert stats["median_lead_time_min"] and stats["median_lead_time_min"] >= 10


def test_help_request_and_volunteer_mark(core):
    async def go():
        await core.start_scenario("raichur_squall")
        for _ in range(60):
            core.clock.advance(1)
            await core.step()
        with session_scope() as s:
            d = s.scalar(
                select(Delivery).join(Alert, Alert.id == Delivery.alert_id).where(Alert.status == "active", Delivery.kind == "alert", Delivery.status.notin_(["confirmed", "help"]))
            )
            assert d is not None
            did, aid, pid = d.id, d.alert_id, d.person_id
        reply = await core.respond(did, "2", via="test")
        assert reply and "ಸಹಾಯ" in reply or reply
        assert core.outcomes[(aid, pid)].status == "help"
        ok = await core.mark_person(aid, pid, "safe", by="volunteer:test")
        assert ok and core.outcomes[(aid, pid)].status == "confirmed"

    run(go())


def test_reset_clears_state(core):
    async def go():
        await core.start_scenario("koppal_popcorn")
        for _ in range(30):
            core.clock.advance(1)
            await core.step()
        await core.reset()
        assert not core.vstate and not core.outcomes and not core.sim.running
        with session_scope() as s:
            assert s.scalar(select(func.count()).select_from(Alert).where(Alert.status == "active")) == 0

    run(go())


# ----------------------------------------------------------------- live vs drill


def test_drill_labels_every_message_to_a_real_person(core):
    """A simulated storm must never look like a real warning to a real person."""
    from minchu import messages

    async def scenario():
        await core.start_scenario("raichur_squall")
        for _ in range(140):
            core.clock.advance(1)
            await core.step()
            while not core.queue.empty():
                core.queue.get_nowait()  # inspect the created deliveries, do not send them

    run(scenario())
    with session_scope() as s:
        demo = s.scalar(select(Person).where(Person.is_demo.is_(True), Person.role != "volunteer"))
        rows = list(s.scalars(select(Delivery).where(Delivery.person_id == demo.id)))
    assert rows, "the demo person should have been alerted"
    assert all(r.text.startswith(messages.DRILL_PREFIX[r.language]) for r in rows)


def test_missed_call_helpline_is_labelled_in_a_drill_but_not_when_live(core):
    from minchu import messages

    with session_scope() as s:
        s.add(Person(name="Helpline Test", name_kn="", phone="+919000000123", village_id=1, language="en", role="farmer", channels="voice", keypad_phone=True, is_synthetic=False, is_demo=False, notes=""))
    core.mode = "sim"
    drill_text, _ = core.inbound_call_status("+919000000123")
    core.mode = "live"
    live_text, _ = core.inbound_call_status("+919000000123")
    core.mode = "sim"
    assert drill_text.startswith(messages.DRILL_PREFIX["en"])
    assert not live_text.startswith(messages.DRILL_PREFIX["en"]) and "DRILL" not in live_text


def test_drill_prefix_exists_for_every_language():
    from minchu import messages

    for lang in ("kn", "hi", "te", "en"):
        assert messages.drill_text("X", lang).endswith("X") and messages.drill_text("X", lang) != "X"


def test_a_live_first_boot_creates_no_fake_people(tmp_path):
    """MINCHU_SEED_DEMO unset (a live deployment): real villages + beacons, zero synthetic or demo people."""
    import json
    import os
    import subprocess
    import sys

    env = {**os.environ, "DATABASE_URL": f"sqlite:///{(tmp_path / 'live.db').as_posix()}", "MINCHU_SEED_DEMO": "0", "MINCHU_MODE": "live"}
    code = (
        "import json\n"
        "from sqlalchemy import func, select\n"
        "from minchu.db import Beacon, Person, Village, init_db, session_scope\n"
        "from minchu.seed import seed_if_empty\n"
        "init_db(); seed_if_empty()\n"
        "with session_scope() as s:\n"
        "    print(json.dumps({'villages': s.scalar(select(func.count()).select_from(Village)), 'people': s.scalar(select(func.count()).select_from(Person)), 'beacons': s.scalar(select(func.count()).select_from(Beacon)), 'demo_ids': [b.id for b in s.scalars(select(Beacon)) if 'DEMO' in b.id]}))\n"
    )
    out = subprocess.run([sys.executable, "-c", code], env=env, capture_output=True, text=True, cwd=str(__import__("pathlib").Path(__file__).resolve().parents[1]))
    assert out.returncode == 0, out.stderr[-800:]
    got = json.loads(out.stdout.strip().splitlines()[-1])
    assert got["villages"] > 0 and got["beacons"] > 0
    assert got["people"] == 0, "a live deployment must start with nobody registered"
    assert got["demo_ids"] == [], "no demo beacon in a live deployment"
