"""The OPTIONAL Twilio trial demo call: off by default, and when on it can only ever reach approved demo numbers
(MINCHU_DEMO_PHONE). The Twilio REST API is faked at the HTTP layer so the central guard is really exercised."""

import asyncio
import time
from datetime import datetime
from types import SimpleNamespace
from urllib.parse import parse_qs

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from minchu import messages
from minchu.channels import twilio
from minchu.config import normalize_phone, settings
from minchu.db import Alert, Delivery, Person, session_scope

OP = {"X-Minchu-Token": "operator-secret"}
APPROVED = "+919876543210"
OTHER_APPROVED = "+919812345678"
STRANGER = "+919000000001"  # a real villager's number: never to be called


def run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


def wait_for(cond, timeout=10.0):
    t = time.time()
    while time.time() - t < timeout:
        if cond():
            return True
        time.sleep(0.1)
    return False


@pytest.fixture()
def trial(monkeypatch):
    """Twilio configured for one approved demo number, with the REST API faked. Yields the recorded requests."""
    monkeypatch.setattr(settings, "twilio_sid", "ACtest")
    monkeypatch.setattr(settings, "twilio_token", "secret-token")
    monkeypatch.setattr(settings, "twilio_from", "+15550001111")
    monkeypatch.setattr(settings, "twilio_validate", True)
    monkeypatch.setattr(settings, "demo_phone", f"{APPROVED}, 9812345678")  # a bare number is normalised to +91...
    monkeypatch.setattr(settings, "public_base_url", "https://minchu.example")
    monkeypatch.setattr(settings, "admin_token", "operator-secret")
    sent: list[tuple[str, dict]] = []

    def handler(req: httpx.Request) -> httpx.Response:
        form = {k: v[0] for k, v in parse_qs(req.content.decode()).items()}
        sent.append((req.url.path.rsplit("/", 1)[-1], form))
        return httpx.Response(201, json={"sid": f"CA{len(sent)}"})

    real = httpx.AsyncClient

    def factory(*a, **k):
        k["transport"] = httpx.MockTransport(handler)
        return real(*a, **k)

    monkeypatch.setattr(twilio, "httpx", SimpleNamespace(AsyncClient=factory))
    return sent


def _person(name, phone, channels="voice", lang="kn", vid=5, demo=False):
    with session_scope() as s:
        p = Person(name=name, name_kn="", phone=phone, village_id=vid, language=lang, role="farmer", channels=channels, keypad_phone=True, is_synthetic=False, is_demo=demo, notes="")
        s.add(p)
        s.flush()
        return p.id


# ------------------------------------------------------------------ config
def test_twilio_needs_all_three_settings_and_the_allowlist_is_normalised(monkeypatch):
    for sid, token, frm, want in [("", "t", "+1", False), ("a", "", "+1", False), ("a", "t", "", False), ("a", "t", "+1", True)]:
        monkeypatch.setattr(settings, "twilio_sid", sid)
        monkeypatch.setattr(settings, "twilio_token", token)
        monkeypatch.setattr(settings, "twilio_from", frm)
        assert settings.twilio_enabled is want
    monkeypatch.setattr(settings, "demo_phone", "+919876543210, 9812345678 ;+919876543210,12")
    assert settings.demo_phones == [APPROVED, OTHER_APPROVED]  # normalised, de-duplicated, junk ('12') dropped
    monkeypatch.setattr(settings, "demo_phone", "")
    assert settings.demo_phones == []
    assert normalize_phone("98765 43210") == APPROVED


def test_off_by_default_nobody_is_approved_and_integrations_say_so(seeded, monkeypatch):
    monkeypatch.setattr(settings, "demo_phone", "")
    assert twilio.is_approved(APPROVED) is False
    entry = settings.integrations()["twilio"]
    assert entry["enabled"] is False and entry["free"] is False and entry["trial"] is True and "optional" in entry["label"].lower()


# ------------------------------------------------------------------ the central guard
def test_the_guard_refuses_any_number_that_is_not_an_approved_demo_number(trial):
    for number in [STRANGER, "", "+911234", "whatsapp:+919000000001"]:
        with pytest.raises(twilio.NotApprovedNumber, match="not an approved demo number"):
            run(twilio.create_call(number, twiml="<Response/>"))
    assert trial == [], "nothing may reach Twilio for a number outside MINCHU_DEMO_PHONE"
    # approved numbers go through, in any common spelling
    for number in [APPROVED, "9876543210", "+91 98765 43210", OTHER_APPROVED]:
        assert run(twilio.create_call(number, twiml="<Response/>")).startswith("CA")
    assert len(trial) == 4


def test_the_guard_lives_in_the_one_function_that_calls_twilio(trial):
    """Anything built on _post (calls, a future SMS) is covered: the recipient check cannot be skipped by a new caller."""
    with pytest.raises(twilio.NotApprovedNumber):
        run(twilio._post("/Messages.json", {"To": STRANGER, "From": "+15550001111", "Body": "hi"}))
    with pytest.raises(twilio.NotApprovedNumber):
        run(twilio._post("/Messages.json", {"From": "+15550001111", "Body": "no recipient at all"}))
    assert trial == []


# ------------------------------------------------------------------ routing and registration
def test_routing_gives_a_twilio_call_only_to_approved_numbers_when_configured(core, trial):
    ok = _person("Approved", APPROVED)
    stranger = _person("Stranger", STRANGER)
    demo = _person("Sim Demo", "", demo=True)
    with session_scope() as s:
        get = lambda i: s.get(Person, i)  # noqa: E731
        assert core._routes(get(ok), "alert") == [("voice", "twilio"), ("sms", "twilio")]  # an approved number gets the call and the reply-menu text
        assert core._routes(get(ok), "all_clear") == [("voice", "twilio"), ("sms", "twilio")]
        assert core._routes(get(ok), "watch") == []  # a watch is never worth a call
        assert core._routes(get(stranger), "alert") == []  # voice channel, but not an approved number
        assert core._routes(get(demo), "alert") == [("voice", "virtual")]  # the in-browser simulator still works


def test_no_call_when_twilio_is_not_configured(core, monkeypatch):
    monkeypatch.setattr(settings, "twilio_sid", "")
    monkeypatch.setattr(settings, "demo_phone", APPROVED)
    ok = _person("Approved Without Twilio", APPROVED)
    with session_scope() as s:
        assert core._routes(s.get(Person, ok), "alert") == []


def test_registration_adds_the_demo_call_only_for_an_approved_phone(trial):
    from minchu import api
    from minchu.main import create_app

    api._register_log.clear()
    with TestClient(create_app()) as client:
        mine = client.post("/api/people", json={"name": "Me", "village_id": 5, "phone": "9876543210", "channels": ["telegram"]}).json()
        assert mine["phone"].endswith("210") and set(mine["channels"]) == {"telegram", "voice", "sms"}  # (the API masks the number)
        other = client.post("/api/people", json={"name": "Villager", "village_id": 5, "phone": "9000000001", "channels": ["voice", "app"]}).json()
        assert other["channels"] == ["app"]  # 'voice' asked for, but this number is not approved: dropped
        # a later phone change re-evaluates it, and a client cannot smuggle voice in for a stranger
        tok = {"Authorization": f"Bearer {other['token']}"}
        assert client.patch(f"/api/people/{other['id']}", json={"channels": ["voice"]}, headers=tok).json()["channels"] == ["app"]
        moved = client.patch(f"/api/people/{other['id']}", json={"phone": "9812345678"}, headers=tok).json()
        assert set(moved["channels"]) == {"app", "voice", "sms"}
        back = client.patch(f"/api/people/{other['id']}", json={"phone": "9000000002"}, headers=tok).json()
        assert back["channels"] == ["app"]


# ------------------------------------------------------------------ dispatch: drills, tests, bypass attempts
def _alert(vid=5, level="warning"):
    with session_scope() as s:
        a = Alert(village_id=vid, level=level, eta_min=20, ts=datetime(2026, 9, 14, 13, 0, 0), status="active")
        s.add(a)
        s.flush()
        return a.id


def _dispatch_all(core):
    async def go():
        while not core.queue.empty():
            await core.dispatch(core.queue.get_nowait())

    run(go())


def test_a_drill_call_says_drill_in_the_callers_language(core, trial):
    pid = _person("Drill Dina", APPROVED, lang="kn")
    core.mode = "sim"
    try:
        aid = _alert()
        run(core.fan_out(5, aid, "warning", 20))
        _dispatch_all(core)
    finally:
        core.mode = "live"
    with session_scope() as s:
        d = s.scalar(select(Delivery).where(Delivery.person_id == pid, Delivery.alert_id == aid))
    assert d.provider == "twilio" and d.status == "ringing" and d.external_id.startswith("CA")
    assert d.text.startswith(messages.DRILL_PREFIX["kn"])  # what is spoken starts with the DRILL line
    call = next(f for kind, f in trial if kind == "Calls.json" and f["Url"].endswith(f"/{d.id}"))
    assert call["To"] == APPROVED and call["From"] == "+15550001111"
    assert call["Url"] == f"https://minchu.example/twilio/voice/{d.id}" and call["StatusCallback"] == f"https://minchu.example/twilio/status/{d.id}"
    xml = core.twiml_for(d.id)
    assert "<Gather" in xml and f"/twilio/gather/{d.id}" in xml


def test_a_non_approved_number_is_recorded_as_failed_even_if_routing_is_bypassed(core, trial, monkeypatch):
    """Belt and braces: force the routing check open and the guard at the API call still refuses, honestly recorded."""
    monkeypatch.setattr(type(core), "_twilio_ok", lambda self, p: True)
    pid = _person("Villager Vimala", STRANGER)
    aid = _alert()
    run(core.fan_out(5, aid, "warning", 20))
    _dispatch_all(core)
    with session_scope() as s:
        d = s.scalar(select(Delivery).where(Delivery.person_id == pid, Delivery.alert_id == aid))
    assert d.provider == "twilio" and d.status == "failed" and "not an approved demo number" in d.error and d.escalated is True
    assert not [f for _, f in trial if f.get("To") == STRANGER], "no request may have been sent to Twilio for that number"


# ------------------------------------------------------------------ the full call flow over HTTP
@pytest.fixture()
def app(trial):
    from minchu import api
    from minchu.main import create_app

    api._register_log.clear()
    api._twilio_hits.reset()
    with TestClient(create_app()) as client:
        yield client, trial


def signed(client, path, params):
    sig = twilio.signature(settings.public_base_url + path, params, settings.twilio_token)
    return client.post(path, data=params, headers={"X-Twilio-Signature": sig})


def test_demo_call_flow_press_one_confirms_and_a_test_alert_is_labelled(app):
    client, sent = app
    p = client.post("/api/people", json={"name": "Judge", "village_id": 5, "phone": "9876543210", "language": "kn"}).json()
    assert "voice" in p["channels"]
    r = client.post("/api/test-alert", json={"person_id": p["id"], "level": "warning", "eta": 20}, headers=OP)
    assert r.status_code == 200, r.text
    assert wait_for(lambda: any(k == "Calls.json" for k, _ in sent))
    call = next(f for k, f in sent if k == "Calls.json")
    assert call["To"] == APPROVED
    did = int(call["Url"].rsplit("/", 1)[1])
    with session_scope() as s:
        assert s.get(Delivery, did).text.startswith(messages.TEST_PREFIX["kn"])  # an operator test is labelled as one

    # Twilio fetches the TwiML: the message inside a <Gather> that posts back to us
    xml = signed(client, f"/twilio/voice/{did}", {"CallSid": "CA1", "From": "+15550001111"}).text
    assert "<Gather" in xml and f'action="https://minchu.example/twilio/gather/{did}"' in xml
    assert ("<Play>https://minchu.example/audio/" in xml) or "kn-IN" in xml

    # unsigned, forged, or wrongly signed requests are refused
    assert client.post(f"/twilio/gather/{did}", data={"Digits": "1"}).status_code == 403
    assert client.post(f"/twilio/gather/{did}", data={"Digits": "1"}, headers={"X-Twilio-Signature": "AAAA"}).status_code == 403

    # an unknown key is re-prompted; 1 confirms
    assert "<Gather" in signed(client, f"/twilio/gather/{did}", {"CallSid": "CA1", "Digits": "7"}).text
    xml = signed(client, f"/twilio/gather/{did}", {"CallSid": "CA1", "Digits": "1"}).text
    assert "<Say" in xml or "<Play" in xml
    with session_scope() as s:
        d = s.get(Delivery, did)
        assert d.status == "confirmed" and d.digit == "1"


def test_press_two_asks_for_help_and_status_callbacks_drive_retry(app):
    client, sent = app
    p = client.post("/api/people", json={"name": "Help Hari", "village_id": 6, "phone": "9812345678", "language": "en"}).json()
    client.post("/api/test-alert", json={"person_id": p["id"], "level": "warning", "eta": 15}, headers=OP)
    assert wait_for(lambda: any(k == "Calls.json" for k, _ in sent))
    did = int(next(f for k, f in sent if k == "Calls.json")["Url"].rsplit("/", 1)[1])
    signed(client, f"/twilio/gather/{did}", {"CallSid": "CA1", "Digits": "2"})
    with session_scope() as s:
        assert s.get(Delivery, did).status == "help"

    client.post("/api/test-alert", json={"person_id": p["id"]}, headers=OP)
    assert wait_for(lambda: sum(1 for k, _ in sent if k == "Calls.json") >= 2)
    with session_scope() as s:
        did2 = s.scalar(select(Delivery.id).where(Delivery.person_id == p["id"]).order_by(Delivery.id.desc()))
    assert signed(client, f"/twilio/status/{did2}", {"CallSid": "CA2", "CallStatus": "in-progress"}).status_code == 200
    with session_scope() as s:
        assert s.get(Delivery, did2).status == "answered"
    assert signed(client, f"/twilio/status/{did2}", {"CallSid": "CA2", "CallStatus": "no-answer"}).status_code == 200
    with session_scope() as s:
        assert s.get(Delivery, did2).status in {"no_answer", "ringing", "queued"}


def test_webhooks_cannot_act_on_deliveries_that_are_not_twilio_calls(app):
    client, _ = app
    pid = _person("Telegram Tara", "", channels="telegram")
    aid = _alert()
    with session_scope() as s:
        now = datetime(2026, 9, 14, 13, 0, 0)
        d = Delivery(alert_id=aid, person_id=pid, village_id=5, kind="alert", channel="telegram", provider="telegram", status="delivered", language="en", text="x", created_at=now, updated_at=now)
        s.add(d)
        s.flush()
        did = d.id
    signed(client, f"/twilio/gather/{did}", {"Digits": "1"})  # validly signed, but this is not a Twilio call
    signed(client, f"/twilio/status/{did}", {"CallStatus": "no-answer"})
    with session_scope() as s:
        d = s.get(Delivery, did)
        assert d.status == "delivered" and d.digit is None


def test_inbound_helpline_serves_approved_numbers_and_leaks_nothing_to_anyone_else(app):
    client, _ = app
    p = client.post("/api/people", json={"name": "Caller", "village_id": 5, "phone": "9876543210", "language": "en"}).json()
    assert p["id"]
    mine = signed(client, "/twilio/inbound", {"From": APPROVED}).text
    assert "<Say" in mine or "<Play" in mine
    stranger = signed(client, "/twilio/inbound", {"From": STRANGER}).text
    assert "demo line" in stranger and "Gangavathi" not in stranger and "Village" not in stranger
    unknown = signed(client, "/twilio/inbound", {"From": ""}).text
    assert "demo line" in unknown


def test_sms_reply_works_only_for_approved_numbers(app):
    client, sent = app
    p = client.post("/api/people", json={"name": "Texter", "village_id": 5, "phone": "9876543210", "language": "en"}).json()
    client.post("/api/test-alert", json={"person_id": p["id"], "level": "warning", "eta": 20}, headers=OP)
    assert wait_for(lambda: any(k == "Calls.json" for k, _ in sent))
    xml = signed(client, "/twilio/sms", {"From": APPROVED, "Body": "2"}).text
    assert "<Message>" in xml
    xml = signed(client, "/twilio/sms", {"From": STRANGER, "Body": "2"}).text
    assert "<Message>" not in xml  # ignored: not an approved number


def test_webhooks_are_rate_limited_and_size_limited(app):
    from minchu import api

    client, _ = app
    big = client.post("/twilio/inbound", data={"From": APPROVED}, headers={"X-Twilio-Signature": "x", "content-length": "50000"})
    assert big.status_code in (413, 403)
    api._twilio_hits.limit = 3
    codes = [client.post("/twilio/inbound", data={"From": APPROVED}).status_code for _ in range(6)]
    assert 429 in codes
    api._twilio_hits.limit = 120


def test_the_twilio_check_reports_the_account_and_the_approved_numbers(trial, monkeypatch):
    from minchu import health

    def handler(req):
        return httpx.Response(200, json={"type": "Trial", "friendly_name": "x"})

    real = httpx.AsyncClient
    monkeypatch.setattr(health, "httpx", SimpleNamespace(AsyncClient=lambda *a, **k: real(*a, **{**k, "transport": httpx.MockTransport(handler)})))
    ok, detail = run(health.check_twilio())
    assert ok is True and "2 approved number(s)" in detail and "+15550001111" in detail
    monkeypatch.setattr(settings, "demo_phone", "")
    ok, detail = run(health.check_twilio())
    assert ok is False and "MINCHU_DEMO_PHONE" in detail
    monkeypatch.setattr(settings, "twilio_sid", "")
    ok, detail = run(health.check_twilio())
    assert ok is None and "optional" in detail
