"""Integration paths (Telegram, Expo push, MQTT, the engine's own pages), exercised against faked HTTP
layers that mimic each service's documented API. Groq has its own file: test_groq.py."""

import asyncio
import json
import time
from types import SimpleNamespace

import httpx
from fastapi.testclient import TestClient
from sqlalchemy import select

from minchu.channels import push
from minchu.config import settings
from minchu.db import Delivery, Person, session_scope


def run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


def wait_for(cond, timeout=10.0):
    t = time.time()
    while time.time() - t < timeout:
        if cond():
            return True
        time.sleep(0.1)
    return False


# --------------------------------------------------------------------- Telegram
def test_telegram_registration_alert_and_safe_button(core):
    from minchu.channels.telegram import TelegramBot

    bot = TelegramBot(core)
    calls: list[tuple[str, dict]] = []

    async def fake_call(method, **kw):
        calls.append((method, kw.get("json") or kw.get("data") or {}))
        return {"message_id": len(calls)} if method.startswith("send") else True

    bot._call = fake_call
    core.telegram = bot
    chat = "777001"

    async def flow():
        await bot.handle({"update_id": 1, "message": {"chat": {"id": chat}, "text": "/start"}})
        await bot.handle({"update_id": 2, "callback_query": {"id": "q1", "data": "lang:kn", "message": {"chat": {"id": chat}, "message_id": 1}, "from": {}}})
        await bot.handle({"update_id": 3, "message": {"chat": {"id": chat}, "text": "Village4"}})
        pick = calls[-1][1]["reply_markup"]["inline_keyboard"][0][0]["callback_data"]
        await bot.handle({"update_id": 4, "callback_query": {"id": "q2", "data": pick, "message": {"chat": {"id": chat}, "message_id": 2}, "from": {"first_name": "Lakshmi"}}})

    run(flow())
    texts = [c[1].get("text", "") for c in calls if c[0] == "sendMessage"]
    assert any("Minchu" in t for t in texts) and any("ನೋಂದಣಿ ಆಯಿತು" in t for t in texts)
    with session_scope() as s:
        p = s.scalar(select(Person).where(Person.telegram_chat_id == chat))
        assert p is not None and p.name == "Lakshmi" and p.language == "kn" and not p.is_synthetic
        pid = p.id

    # an alert to this person goes out on Telegram with I'm safe / Need help buttons
    async def alert():
        from minchu.db import Alert

        now = core.clock.now()
        with session_scope() as s:
            a = Alert(village_id=4, level="warning", eta_min=20, ts=now)
            s.add(a)
            s.flush()
            d = Delivery(alert_id=a.id, person_id=pid, village_id=4, kind="alert", channel="telegram", provider="telegram", status="queued", language="kn", text="ಮಿಂಚು ಎಚ್ಚರಿಕೆ ಪರೀಕ್ಷೆ 1 2", created_at=now, updated_at=now)
            s.add(d)
            s.flush()
            did = d.id
        await core.dispatch(did)
        buttons = calls[-1][1]["reply_markup"]["inline_keyboard"][0]
        assert buttons[0]["callback_data"] == f"safe:{did}" and "ಸುರಕ್ಷಿತ" in buttons[0]["text"]
        await bot.handle({"update_id": 5, "callback_query": {"id": "q3", "data": f"safe:{did}", "message": {"chat": {"id": chat}, "message_id": 9}, "from": {}}})
        return did

    did = run(alert())
    with session_scope() as s:
        assert s.get(Delivery, did).status == "confirmed"
    assert any(c[0] == "editMessageReplyMarkup" for c in calls)
    status = core.telegram_status(chat, __import__("minchu.channels.telegram", fromlist=["t"]).t, __import__("minchu.channels.telegram", fromlist=["LEVEL_WORDS"]).LEVEL_WORDS)
    assert status and "Village4" in status or "ಗ್ರಾಮ4" in status


# --------------------------------------------------------------------- helpers
def _mock_httpx(monkeypatch, handler):
    real = httpx.AsyncClient

    def factory(*a, **kw):
        kw.pop("transport", None)
        return real(*a, transport=httpx.MockTransport(handler), **kw)

    monkeypatch.setattr(httpx, "AsyncClient", factory)


# --------------------------------------------------------------------- Expo push
def test_expo_push_payload(monkeypatch):
    seen = []

    def handler(req: httpx.Request):
        seen.append(json.loads(req.content))
        return httpx.Response(200, json={"data": [{"status": "ok", "id": "t1"}]})

    _mock_httpx(monkeypatch, handler)
    n = run(push.send_push(["ExponentPushToken[abc]", "not-a-token"], "⚡ Lightning warning", "body", {"delivery_id": 5}))
    assert n == 1
    msg = seen[0][0]
    assert msg["to"] == "ExponentPushToken[abc]" and msg["channelId"] == "lightning-alerts" and msg["priority"] == "high"


# --------------------------------------------------------------------- MQTT publisher
def test_mqtt_publish_topic_and_payload(monkeypatch):
    from minchu.channels.mqtt import BeaconMqtt, broker_address

    published = []
    m = BeaconMqtt()  # disabled in tests -> no network
    m.client = SimpleNamespace(publish=lambda topic, payload, qos, retain: published.append((topic, json.loads(payload), qos, retain)))
    m.publish("BCN-DEMO", {"level": "danger", "siren": True})
    assert published == [(f"{settings.mqtt_prefix}/beacon/BCN-DEMO", {"level": "danger", "siren": True}, 1, True)]
    assert broker_address("localhost", 1883) in {"127.0.0.1", "localhost"}


def test_root_serves_a_landing_page_instead_of_not_found(tmp_path):
    from minchu.main import create_app

    with TestClient(create_app()) as client:
        r = client.get("/")
        assert r.status_code == 200 and r.headers["content-type"].startswith("text/html")
        assert "Minchu" in r.text and "/api/health" in r.text and "MinchuMitra.apk" in r.text and "minchu-web.onrender.com" in r.text
        assert "__MODE__" not in r.text and "__VILLAGES__" not in r.text  # placeholders were filled in
        assert client.get("/api/health").json()["ok"] is True  # the API itself is unaffected
        assert client.get("/docs").status_code == 200


def test_test_alert_is_admin_only_and_labelled_as_a_test(monkeypatch):
    """A public visitor must not be able to push a real-looking warning to a registered person."""
    from minchu import messages
    from minchu.main import create_app

    monkeypatch.setattr(settings, "admin_token", "s3cret")
    with TestClient(create_app()) as client:
        p = client.post("/api/people", json={"name": "Test Person", "village_id": 5, "phone": "9876500001", "channels": ["app"], "language": "en"}).json()
        body = {"person_id": p["id"], "level": "warning", "eta": 20}
        assert client.post("/api/test-alert", json=body).status_code == 401  # no token
        assert client.post("/api/test-alert", json=body, headers={"X-Minchu-Token": "wrong"}).status_code == 401
        ok = client.post("/api/test-alert", json=body, headers={"X-Minchu-Token": "s3cret"})
        assert ok.status_code == 200
        with session_scope() as s:
            texts = [d.text for d in s.scalars(select(Delivery).where(Delivery.id.in_(ok.json()["deliveries"])))]
        assert texts and all(t.startswith(messages.TEST_PREFIX["en"]) for t in texts)
        assert client.post("/api/brief", json={}).status_code == 401  # the AI brief spends credits: admin only
