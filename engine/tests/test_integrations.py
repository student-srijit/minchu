"""Integration paths that need accounts (Twilio, Telegram, Sarvam, Claude, Expo),
exercised against faked HTTP layers that mimic each service's documented API."""

import asyncio
import base64
import json
import time
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from minchu import ai, tts
from minchu.channels import push, twilio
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


# --------------------------------------------------------------------- Twilio
@pytest.fixture()
def twilio_app(seeded, monkeypatch):
    monkeypatch.setattr(settings, "twilio_sid", "ACtest")
    monkeypatch.setattr(settings, "twilio_token", "secret-token")
    monkeypatch.setattr(settings, "twilio_from", "+15550001111")
    monkeypatch.setattr(settings, "public_base_url", "https://minchu.example")
    sent: list[tuple[str, dict]] = []

    async def fake_post(path, data):
        sent.append((path, data))
        return {"sid": f"SID{len(sent)}"}

    monkeypatch.setattr(twilio, "_post", fake_post)
    from minchu.main import create_app

    with TestClient(create_app()) as client:
        yield client, sent


def signed(client, path, params):
    url = settings.public_base_url + path
    sig = twilio.signature(url, params, settings.twilio_token)
    return client.post(path, data=params, headers={"X-Twilio-Signature": sig})


def test_twilio_call_ivr_and_sms_reply(twilio_app):
    client, sent = twilio_app
    p = client.post("/api/people", json={"name": "Real Farmer", "village_id": 5, "phone": "9876543210", "channels": ["voice", "sms"], "language": "kn"}).json()
    assert p["phone"].startswith("+9198")
    r = client.post("/api/test-alert", json={"person_id": p["id"], "level": "warning", "eta": 20})
    assert r.status_code == 200
    assert wait_for(lambda: any(x[0] == "/Calls.json" for x in sent) and any(x[0] == "/Messages.json" for x in sent))
    call = next(d for path, d in sent if path == "/Calls.json")
    sms = next(d for path, d in sent if path == "/Messages.json")
    assert call["To"] == "+919876543210" and call["From"] == "+15550001111"
    assert call["Url"].startswith("https://minchu.example/twilio/voice/") and call["StatusCallback"].startswith("https://minchu.example/twilio/status/")
    assert "ಮಿಂಚು" in sms["Body"] and "1" in sms["Body"]
    did = int(call["Url"].rsplit("/", 1)[1])

    # Twilio fetches TwiML -> Kannada <Say> inside a <Gather> pointing at our webhook
    xml = signed(client, f"/twilio/voice/{did}", {"CallSid": "SID1", "From": "+15550001111"}).text
    assert "<Gather" in xml and 'action="https://minchu.example/twilio/gather/' in xml and "kn-IN" in xml

    # unsigned / forged requests are rejected
    assert client.post(f"/twilio/gather/{did}", data={"Digits": "1"}).status_code == 403

    # keypress 1 -> confirmed, spoken confirmation in Kannada
    xml = signed(client, f"/twilio/gather/{did}", {"CallSid": "SID1", "Digits": "1"}).text
    assert ("ಧನ್ಯವಾದಗಳು" in xml and "kn-IN" in xml) or "/audio/" in xml  # <Say> in Kannada, or <Play> of the generated voice
    with session_scope() as s:
        d = s.get(Delivery, did)
        assert d.status == "confirmed" and d.digit == "1"
        # the SMS delivery for the same alert is resolved too (no double counting)
        others = list(s.scalars(select(Delivery).where(Delivery.alert_id == d.alert_id, Delivery.id != did)))
        assert others and all(o.status == "confirmed" for o in others)

    # status callback for a new call: no-answer -> retry scheduled
    r2 = client.post("/api/test-alert", json={"person_id": p["id"]}).json()
    assert wait_for(lambda: sum(1 for x in sent if x[0] == "/Calls.json") >= 2)
    did2 = next(i for i in r2["deliveries"] if True)
    assert signed(client, f"/twilio/status/{did2}", {"CallSid": "SID9", "CallStatus": "no-answer"}).status_code == 200
    with session_scope() as s:
        assert s.get(Delivery, did2).status in {"no_answer", "ringing", "queued"}

    # SMS reply "2" -> help request recorded
    xml = signed(client, "/twilio/sms", {"From": "+919876543210", "Body": "2"}).text
    assert "<Message>" in xml and "ಸಹಾಯ" in xml

    # helpline: registered caller hears their village status
    xml = signed(client, "/twilio/inbound", {"From": "+919876543210"}).text
    assert "<Say" in xml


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


# --------------------------------------------------------------------- Sarvam
def _mock_httpx(monkeypatch, handler):
    real = httpx.AsyncClient

    def factory(*a, **kw):
        kw.pop("transport", None)
        return real(*a, transport=httpx.MockTransport(handler), **kw)

    monkeypatch.setattr(httpx, "AsyncClient", factory)


def test_sarvam_tts_payload_and_legacy_fallback(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "sarvam_key", "sk-sarvam-test")
    monkeypatch.setattr(settings, "audio_dir", tmp_path)
    seen = []
    wav = b"RIFF" + b"\x00" * 3000

    def handler(req: httpx.Request):
        body = json.loads(req.content)
        seen.append((req.headers.get("api-subscription-key"), body))
        if "text" in body:  # pretend this account only knows the legacy shape
            return httpx.Response(422, json={"detail": "inputs required"})
        return httpx.Response(200, json={"audios": [base64.b64encode(wav).decode()]})

    _mock_httpx(monkeypatch, handler)
    url, provider = run(tts.synthesize("ಮಿಂಚು ಎಚ್ಚರಿಕೆ", "kn"))
    assert provider == "sarvam" and url.endswith(".wav")
    assert (tmp_path / url.rsplit("/", 1)[1]).read_bytes() == wav
    assert seen[0][0] == "sk-sarvam-test" and seen[0][1]["target_language_code"] == "kn-IN"
    assert seen[1][1]["inputs"] == ["ಮಿಂಚು ಎಚ್ಚರಿಕೆ"]
    # cached on second call (no new request)
    url2, provider2 = run(tts.synthesize("ಮಿಂಚು ಎಚ್ಚರಿಕೆ", "kn"))
    assert url2 == url and provider2 == "cache" and len(seen) == 2


# --------------------------------------------------------------------- Claude
class FakeMessages:
    def __init__(self, text):
        self.text = text
        self.kwargs = None

    async def create(self, **kwargs):
        self.kwargs = kwargs
        return SimpleNamespace(stop_reason="end_turn", content=[SimpleNamespace(type="text", text=self.text)])


def _fake_claude(monkeypatch, text):
    msgs = FakeMessages(text)
    monkeypatch.setattr(ai, "_get_client", lambda: SimpleNamespace(beta=SimpleNamespace(messages=msgs)))
    monkeypatch.setattr(settings, "anthropic_key", "sk-ant-test")
    monkeypatch.setitem(ai.status, "ok", True)
    return msgs


def test_claude_personalise_request_shape_and_safety_gate(monkeypatch):
    good = {"message": "ಮಿಂಚು ಬರುತ್ತಿದೆ! 25 ನಿಮಿಷದಲ್ಲಿ ಶಾಲೆಗೆ ಹೋಗಿ. ಮರದ ಕೆಳಗೆ ನಿಲ್ಲಬೇಡಿ. ಸುರಕ್ಷಿತ: 1, ಸಹಾಯ: 2", "english": "Lightning is coming..."}
    msgs = _fake_claude(monkeypatch, json.dumps(good, ensure_ascii=False))
    village = {"name": "Kavital", "name_kn": "ಕವಿತಾಳ", "taluk": "Manvi", "district": "Raichur"}
    res = run(ai.personalise_alert(level="warning", lang="kn", village=village, eta=25, reference_text="ref 25 1 2", reference_en="ref"))
    assert res == (good["message"], good["english"])
    kw = msgs.kwargs
    assert kw["model"] == settings.claude_model == "claude-opus-5-5"
    assert kw["betas"] == ["server-side-fallback-2026-07-01"] and kw["fallbacks"] == "default"
    assert kw["output_config"]["format"]["type"] == "json_schema" and kw["output_config"]["effort"] == "low"
    assert "thinking" not in kw and "temperature" not in kw

    # unsafe AI text (drops the keypad digits / minutes) -> template is used instead
    _fake_claude(monkeypatch, json.dumps({"message": "ಬೇಗ ಮನೆಗೆ ಹೋಗಿ.", "english": "Go home."}, ensure_ascii=False))
    assert run(ai.personalise_alert(level="warning", lang="kn", village=village, eta=25, reference_text="r", reference_en="r")) is None

    # a rejected key disables every Claude feature
    monkeypatch.setitem(ai.status, "ok", False)
    assert not ai.available()
    assert run(ai.situation_brief({"x": 1})) is None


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
        p = client.post("/api/people", json={"name": "Test Person", "village_id": 5, "phone": "9876500001", "channels": ["voice"], "language": "en"}).json()
        body = {"person_id": p["id"], "level": "warning", "eta": 20}
        assert client.post("/api/test-alert", json=body).status_code == 401  # no token
        assert client.post("/api/test-alert", json=body, headers={"X-Minchu-Token": "wrong"}).status_code == 401
        ok = client.post("/api/test-alert", json=body, headers={"X-Minchu-Token": "s3cret"})
        assert ok.status_code == 200
        with session_scope() as s:
            texts = [d.text for d in s.scalars(select(Delivery).where(Delivery.id.in_(ok.json()["deliveries"])))]
        assert texts and all(t.startswith(messages.TEST_PREFIX["en"]) for t in texts)
        assert client.post("/api/brief", json={}).status_code == 401  # the AI brief spends credits: admin only
