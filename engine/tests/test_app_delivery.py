"""The app channel must not claim a delivery nobody received: delivered means the app is open and connected,
or a push address was accepted. Otherwise the person is marked unreachable and goes to the volunteer's list."""

import asyncio
from datetime import datetime

from sqlalchemy import select

from minchu.db import Alert, Delivery, Person, session_scope


def run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


class FakeSocket:
    def __init__(self):
        self.sent = []

    async def send_text(self, data):
        self.sent.append(data)


def _app_person(name, push=None, vid=6):
    with session_scope() as s:
        p = Person(name=name, name_kn="", phone="", village_id=vid, language="en", role="farmer", channels="app", keypad_phone=False, push_token=push, is_synthetic=False, is_demo=False, notes="")
        s.add(p)
        s.flush()
        return p.id


def _alert_and_dispatch(core, pid, vid=6):
    with session_scope() as s:
        a = Alert(village_id=vid, level="warning", eta_min=20, ts=datetime(2026, 9, 14, 13, 0, 0), status="active")
        s.add(a)
        s.flush()
        aid = a.id

    async def go():
        await core.fan_out(vid, aid, "warning", 20)
        while not core.queue.empty():
            await core.dispatch(core.queue.get_nowait())

    run(go())
    with session_scope() as s:
        return list(s.scalars(select(Delivery).where(Delivery.person_id == pid, Delivery.alert_id == aid)))


def test_an_app_user_with_no_app_connected_and_no_push_address_is_unreachable(core):
    pid = _app_person("Never Installed")
    rows = _alert_and_dispatch(core, pid)
    assert rows and all(d.status == "failed" and d.escalated for d in rows)
    assert "not installed or not connected" in rows[0].error


def test_an_app_user_who_is_connected_right_now_is_delivered(core):
    pid = _app_person("Connected Now")
    ws = FakeSocket()
    core.hub.clients[ws] = {f"app:{pid}"}
    try:
        rows = _alert_and_dispatch(core, pid)
    finally:
        core.hub.clients.pop(ws, None)
    assert rows and all(d.status == "delivered" for d in rows)
    assert ws.sent, "the live connection must receive the alert"


def test_a_push_address_that_expo_accepts_counts_as_delivered(core, monkeypatch):
    from minchu.channels import push

    async def accepted(tokens, *a, **k):
        return len(tokens)

    monkeypatch.setattr(push, "send_push", accepted)
    pid = _app_person("Has Push", push="ExponentPushToken[abc]")
    rows = _alert_and_dispatch(core, pid)
    assert rows and all(d.status == "delivered" for d in rows)


def test_a_push_address_that_expo_rejects_is_not_delivered(core, monkeypatch):
    from minchu.channels import push

    async def rejected(tokens, *a, **k):
        return 0

    monkeypatch.setattr(push, "send_push", rejected)
    pid = _app_person("Dead Push", push="ExponentPushToken[dead]")
    rows = _alert_and_dispatch(core, pid)
    assert rows and all(d.status == "failed" and d.escalated for d in rows)
