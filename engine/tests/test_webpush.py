"""Web Push: real RFC 8291 encryption + RFC 8292 VAPID against a local stand-in push service, the subscription
API and its access rules, routing and honest delivery results, one-delivery respond tokens, labelling, no leakage."""

import asyncio
import base64
import json
import threading
import time
import uuid
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from fastapi.testclient import TestClient
from sqlalchemy import select

from minchu import messages, routes_webpush, webpush
from minchu.config import settings
from minchu.db import Alert, Delivery, KeyValue, Person, PushSubscription, session_scope

OP = {"X-Minchu-Token": "operator-secret"}
FCM = "https://fcm.googleapis.com/fcm/send/"


def run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


def b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def subscriber():
    """A browser's side of a subscription: its P-256 key pair and 16-byte auth secret."""
    priv = ec.generate_private_key(ec.SECP256R1())
    pub = priv.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    auth = uuid.uuid4().bytes
    return priv, b64(pub), b64(auth), auth


@pytest.fixture()
def client(seeded, monkeypatch):
    monkeypatch.setattr(settings, "admin_token", "operator-secret")
    from minchu import api
    from minchu.main import create_app

    api._register_log.clear()
    routes_webpush._test_limit.reset()
    routes_webpush._subscribe_limit.reset()
    webpush.reset_cache()
    with TestClient(create_app()) as c:
        yield c


def bearer(tok):
    return {"Authorization": f"Bearer {tok}"}


def register(client, name="Web User", village=5, lang="en"):
    r = client.post("/api/people", json={"name": name, "village_id": village, "language": lang})
    assert r.status_code == 200, r.text
    return r.json()


def sub_body(endpoint=None, **extra):
    _, p256dh, auth, _ = subscriber()
    return {"endpoint": endpoint or FCM + uuid.uuid4().hex, "keys": {"p256dh": p256dh, "auth": auth}, **extra}


def _person(channels="webpush", vid=6, lang="en"):
    with session_scope() as s:
        p = Person(name="Push Person", name_kn="", phone="", village_id=vid, language=lang, role="farmer", channels=channels, keypad_phone=False, is_synthetic=False, is_demo=False, notes="")
        s.add(p)
        s.flush()
        return p.id


def _add_sub(pid, endpoint=None, p256dh="p", auth="a"):
    with session_scope() as s:
        row = PushSubscription(person_id=pid, endpoint=endpoint or FCM + uuid.uuid4().hex, p256dh=p256dh, auth=auth)
        s.add(row)
        s.flush()
        return row.endpoint


def _subs(pid):
    with session_scope() as s:
        return list(s.scalars(select(PushSubscription).where(PushSubscription.person_id == pid).order_by(PushSubscription.id)))


def _dispatch_alert(core, pid, vid=6, level="warning"):
    with session_scope() as s:
        a = Alert(village_id=vid, level=level, eta_min=20, ts=datetime(2026, 9, 14, 13, 0, 0), status="active")
        s.add(a)
        s.flush()
        aid = a.id

    async def go():
        await core.fan_out(vid, aid, level, 20)
        while not core.queue.empty():
            await core.dispatch(core.queue.get_nowait())

    run(go())
    with session_scope() as s:
        return list(s.scalars(select(Delivery).where(Delivery.person_id == pid, Delivery.alert_id == aid)))


# ------------------------------------------------------------ (1) real encryption and VAPID against a local push service
class _PushService(BaseHTTPRequestHandler):
    received: list[dict] = []

    def do_POST(self):  # noqa: N802
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        _PushService.received.append({"path": self.path, "headers": {k.lower(): v for k, v in self.headers.items()}, "body": body})
        self.send_response(201)
        self.end_headers()

    def log_message(self, *a):  # noqa: D401
        pass


def _verify_vapid(auth_header: str, expected_origin: str):
    assert auth_header.startswith("vapid "), auth_header[:20]
    parts = dict(p.split("=", 1) for p in auth_header[len("vapid ") :].split(","))
    token, k = parts["t"], parts["k"]
    assert k == webpush.public_key()  # signed by the key we publish at /api/webpush/key
    header_b64, payload_b64, sig_b64 = token.split(".")
    sig = unb64(sig_b64)
    assert len(sig) == 64
    pub = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), unb64(k))
    pub.verify(encode_dss_signature(int.from_bytes(sig[:32], "big"), int.from_bytes(sig[32:], "big")), f"{header_b64}.{payload_b64}".encode(), ec.ECDSA(hashes.SHA256()))  # raises if forged
    claims = json.loads(unb64(payload_b64))
    assert claims["aud"] == expected_origin and claims["sub"] == settings.vapid_subject and claims["exp"] > time.time()
    return claims


def test_a_real_push_is_encrypted_for_the_browser_and_signed_with_vapid(seeded):
    import http_ece

    webpush.reset_cache()
    _PushService.received = []
    server = ThreadingHTTPServer(("127.0.0.1", 0), _PushService)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        priv, p256dh, auth_b64, auth_raw = subscriber()
        origin = f"http://127.0.0.1:{server.server_address[1]}"
        sub = {"id": 0, "endpoint": f"{origin}/push/abc", "p256dh": p256dh, "auth": auth_b64}
        payload = webpush.build_payload(delivery_id=77, kind="alert", level="danger", text="ಸಿಡಿಲು! ತಕ್ಷಣ ಒಳಗೆ ಹೋಗಿ.", lang="kn", village_id=6, village="Village6", drill=False, respond_base="https://engine.example")
        status = webpush._send_blocking(sub, webpush._clip_body(payload), 600, "high", "minchu-v6")
    finally:
        server.shutdown()
    assert status == 201 and len(_PushService.received) == 1
    got = _PushService.received[0]
    assert got["path"] == "/push/abc"
    assert got["headers"]["content-encoding"] == "aes128gcm" and got["headers"]["ttl"] == "600"
    assert got["headers"]["urgency"] == "high" and got["headers"]["topic"] == "minchu-v6"
    _verify_vapid(got["headers"]["authorization"], origin)
    plain = http_ece.decrypt(got["body"], private_key=priv, auth_secret=auth_raw, version="aes128gcm")  # only the browser's key can do this
    msg = json.loads(plain.decode())
    assert msg["title"].startswith("🔴 Lightning DANGER") and msg["body"] == "ಸಿಡಿಲು! ತಕ್ಷಣ ಒಳಗೆ ಹೋಗಿ."
    assert msg["delivery_id"] == 77 and msg["tag"] == "minchu-village-6" and msg["url"] == "/clock/?village=6" and msg["lang"] == "kn"
    assert msg["respond_url"] == "https://engine.example/api/deliveries/77/respond" and webpush.verify_respond_token(77, msg["respond_token"])
    assert [a["action"] for a in msg["actions"]] == ["safe", "help"] and msg["actions"][0]["title"] == webpush.BUTTONS["safe"]["kn"]
    assert len(plain) < 3000
    # a different key cannot read it
    other, _, _, _ = subscriber()
    with pytest.raises(Exception):
        http_ece.decrypt(got["body"], private_key=other, auth_secret=auth_raw, version="aes128gcm")


def test_an_unreachable_push_service_is_reported_as_status_zero_not_an_exception(seeded):
    sub = {"id": 0, "endpoint": "http://127.0.0.1:9/never", "p256dh": subscriber()[1], "auth": subscriber()[2]}
    assert webpush._send_blocking(sub, "{}", 60, "normal") == 0


def test_the_payload_always_fits_and_keeps_the_label(seeded):
    long_text = "DRILL: ಇದು ಅಭ್ಯಾಸ ಎಚ್ಚರಿಕೆ. " + "ಸಿಡಿಲು ಬರುತ್ತಿದೆ " * 200
    p = webpush.build_payload(delivery_id=1, kind="alert", level="warning", text=long_text, lang="kn", village_id=1, village="V", drill=True, respond_base=None)
    data = webpush._clip_body(p)
    assert len(data.encode()) <= webpush.MAX_PAYLOAD_BYTES
    msg = json.loads(data)
    assert msg["body"].startswith("DRILL") and msg["title"].startswith("DRILL · ") and msg["drill"] is True
    assert msg["respond_url"] == "/api/deliveries/1/respond"  # relative when the engine has no public URL


# ------------------------------------------------------------ (2) subscribe / unsubscribe and who may do it
def test_subscribing_is_for_that_person_or_the_operator(client):
    a, b = register(client, "A"), register(client, "B")
    body = sub_body()
    assert client.post("/api/webpush/subscribe", json=body).status_code == 401  # anonymous
    assert client.post("/api/webpush/subscribe", json={**body, "person_id": b["id"]}, headers=bearer(a["token"])).status_code == 403  # for someone else
    ok = client.post("/api/webpush/subscribe", json=body, headers=bearer(a["token"]))
    assert ok.status_code == 200 and ok.json() == {"ok": True, "count": 1}
    assert client.get("/api/webpush/status", headers=bearer(a["token"])).json() == {"subscribed": True, "count": 1}
    assert client.get("/api/webpush/status", headers=bearer(b["token"])).json() == {"subscribed": False, "count": 0}
    assert client.get("/api/webpush/status").status_code == 401
    assert client.post("/api/webpush/subscribe", json=sub_body(), headers=OP).status_code == 400  # operator must name the person
    assert client.post("/api/webpush/subscribe", json=sub_body(person_id=b["id"]), headers=OP).json()["count"] == 1
    assert client.post("/api/webpush/subscribe", json=sub_body(person_id=99999999), headers=OP).status_code == 404
    with session_scope() as s:
        assert "webpush" in s.get(Person, a["id"]).channel_list  # subscribing adds the channel


def test_only_https_browser_push_services_with_valid_keys_are_accepted(client):
    a = register(client, "Strict")
    h = bearer(a["token"])
    for bad in ["http://fcm.googleapis.com/fcm/send/x", "https://evil.example/collect", "https://127.0.0.1/x", "https://fcm.googleapis.com.evil.example/x", "https://user:pw@fcm.googleapis.com/x", "ftp://fcm.googleapis.com/x", FCM + "x" * 700]:
        r = client.post("/api/webpush/subscribe", json=sub_body(endpoint=bad), headers=h)
        assert r.status_code == 422, bad
    for good in ["https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/abc", "https://web.push.apple.com/abc", "https://wns2-par02p.notify.windows.com/w/?token=abc"]:
        assert client.post("/api/webpush/subscribe", json=sub_body(endpoint=good), headers=h).status_code == 200, good
    broken = sub_body()
    broken["keys"]["p256dh"] = b64(b"short")
    assert client.post("/api/webpush/subscribe", json=broken, headers=h).status_code == 422
    broken = sub_body()
    broken["keys"]["auth"] = b64(b"x" * 5)
    assert client.post("/api/webpush/subscribe", json=broken, headers=h).status_code == 422
    assert client.post("/api/webpush/subscribe", json={"endpoint": FCM + "z"}, headers=h).status_code == 422  # keys missing


def test_a_person_keeps_at_most_five_browsers_and_the_oldest_is_dropped(client):
    a = register(client, "Many")
    h = bearer(a["token"])
    endpoints = [FCM + f"device{i}" for i in range(7)]
    counts = [client.post("/api/webpush/subscribe", json=sub_body(endpoint=e), headers=h).json()["count"] for e in endpoints]
    assert counts == [1, 2, 3, 4, 5, 5, 5]
    assert [r.endpoint for r in _subs(a["id"])] == endpoints[2:]  # device0 and device1 were the oldest
    # subscribing the same browser again is idempotent
    assert client.post("/api/webpush/subscribe", json=sub_body(endpoint=endpoints[6]), headers=h).json()["count"] == 5


def test_unsubscribe_removes_the_channel_with_the_last_browser_and_patch_keeps_it(client):
    a = register(client, "Leaver")
    h = bearer(a["token"])
    e1, e2 = FCM + "one", FCM + "two"
    client.post("/api/webpush/subscribe", json=sub_body(endpoint=e1), headers=h)
    client.post("/api/webpush/subscribe", json=sub_body(endpoint=e2), headers=h)
    # editing channels in the app must not silently switch browser alerts off
    patched = client.patch(f"/api/people/{a['id']}", json={"channels": ["telegram"]}, headers=h).json()
    assert "webpush" in patched["channels"]
    assert client.post("/api/webpush/unsubscribe", json={"endpoint": e1}, headers=h).json() == {"ok": True, "count": 1}
    assert client.post("/api/webpush/unsubscribe", json={"endpoint": e2}, headers=h).json() == {"ok": True, "count": 0}
    with session_scope() as s:
        assert "webpush" not in s.get(Person, a["id"]).channel_list
    assert client.post("/api/webpush/unsubscribe", json={"endpoint": e2}).status_code == 401
    other = register(client, "Other")
    client.post("/api/webpush/subscribe", json=sub_body(endpoint=FCM + "keep"), headers=bearer(other["token"]))
    assert client.post("/api/webpush/unsubscribe", json={"endpoint": FCM + "keep"}, headers=h).json()["count"] == 0  # cannot remove someone else's browser
    assert webpush.count(other["id"]) == 1


def test_a_browser_that_switches_person_moves_with_its_subscription(client):
    a, b = register(client, "First"), register(client, "Second")
    body = sub_body(endpoint=FCM + "shared-phone")
    client.post("/api/webpush/subscribe", json=body, headers=bearer(a["token"]))
    client.post("/api/webpush/subscribe", json=body, headers=bearer(b["token"]))
    assert webpush.count(a["id"]) == 0 and webpush.count(b["id"]) == 1
    with session_scope() as s:
        assert "webpush" not in s.get(Person, a["id"]).channel_list and "webpush" in s.get(Person, b["id"]).channel_list


def test_deleting_a_person_removes_their_subscriptions(client):
    a = register(client, "Gone")
    client.post("/api/webpush/subscribe", json=sub_body(), headers=bearer(a["token"]))
    assert client.delete(f"/api/people/{a['id']}", headers=OP).status_code == 200
    assert webpush.count(a["id"]) == 0


def test_the_public_key_is_the_uncompressed_p256_point(client):
    k = client.get("/api/webpush/key").json()["public_key"]
    raw = unb64(k)
    assert len(raw) == 65 and raw[0] == 4 and "=" not in k
    ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), raw)  # a valid curve point


# ------------------------------------------------------------ (3) routing and honest delivery results
def _fake_sender(monkeypatch, by_endpoint, seen=None):
    def fake(sub, data, ttl, urgency, topic=None):
        if seen is not None:
            seen.append({"endpoint": sub["endpoint"], "data": json.loads(data), "ttl": ttl, "urgency": urgency, "topic": topic})
        return by_endpoint.get(sub["endpoint"], 201)

    monkeypatch.setattr(webpush, "_send_blocking", fake)


def test_a_webpush_person_gets_a_webpush_route_without_a_database_lookup(core):
    with session_scope() as s:
        p = Person(name="R", name_kn="", phone="", village_id=6, language="en", role="farmer", channels="webpush", keypad_phone=False, is_synthetic=False, notes="")
        assert core._routes(p, "alert") == [("webpush", "webpush")]
        p.channels = "app,webpush"
        assert core._routes(p, "alert") == [("app", "app"), ("webpush", "webpush")]


def test_a_2xx_from_the_push_service_is_delivered(core, monkeypatch):
    pid = _person()
    e = _add_sub(pid)
    seen = []
    _fake_sender(monkeypatch, {}, seen)
    rows = _dispatch_alert(core, pid)
    assert [(d.channel, d.status, d.escalated) for d in rows] == [("webpush", "delivered", False)]
    assert seen[0]["urgency"] == "high" and seen[0]["ttl"] == 600 and seen[0]["topic"] == "minchu-v6"
    assert seen[0]["data"]["delivery_id"] == rows[0].id and seen[0]["data"]["respond_token"]
    assert _subs(pid)[0].endpoint == e and _subs(pid)[0].last_ok_at is not None


def test_all_410_deletes_the_subscriptions_and_the_person_goes_to_the_checkon_list(core, monkeypatch):
    pid = _person(channels="webpush")
    e1, e2 = _add_sub(pid), _add_sub(pid)
    _fake_sender(monkeypatch, {e1: 410, e2: 404})
    rows = _dispatch_alert(core, pid)
    assert rows and all(d.status == "failed" and d.escalated for d in rows)
    assert "expired" in rows[0].error and "http" not in rows[0].error.lower()
    assert _subs(pid) == []
    with session_scope() as s:
        assert "webpush" not in s.get(Person, pid).channel_list
    from minchu import api, auth

    api.bind(core)
    items = api.checkon(village_id=6, volunteer_id=None, taluk=None, limit=300, c=auth.Caller(operator=True))["items"]
    mine = [i for i in items if i["person"]["id"] == pid]
    assert mine and mine[0]["status"] == "failed" and mine[0]["escalated"] is True


def test_a_429_keeps_the_subscription_and_is_not_delivered(core, monkeypatch):
    pid = _person()
    e = _add_sub(pid)
    _fake_sender(monkeypatch, {e: 429})
    rows = _dispatch_alert(core, pid)
    assert rows[0].status == "failed" and rows[0].escalated and "429" in rows[0].error
    subs = _subs(pid)
    assert len(subs) == 1 and subs[0].fail_count == 1


def test_a_server_error_or_no_connection_keeps_the_subscription(core, monkeypatch):
    pid = _person()
    e1, e2 = _add_sub(pid), _add_sub(pid)
    _fake_sender(monkeypatch, {e1: 503, e2: 0})
    rows = _dispatch_alert(core, pid)
    assert rows[0].status == "failed" and "503" in rows[0].error and "no connection" in rows[0].error
    assert [s.fail_count for s in _subs(pid)] == [1, 1]


def test_mixed_results_deliver_if_any_browser_answered_and_drop_only_the_dead_one(core, monkeypatch):
    pid = _person()
    dead, alive, flaky = _add_sub(pid), _add_sub(pid), _add_sub(pid)
    _fake_sender(monkeypatch, {dead: 410, alive: 201, flaky: 500})
    rows = _dispatch_alert(core, pid)
    assert rows[0].status == "delivered" and not rows[0].escalated
    left = {s.endpoint: s.fail_count for s in _subs(pid)}
    assert dead not in left and left[alive] == 0 and left[flaky] == 1
    with session_scope() as s:
        assert "webpush" in s.get(Person, pid).channel_list


def test_a_webpush_person_with_no_subscription_left_is_unreachable_not_delivered(core, monkeypatch):
    pid = _person()  # the channel is set but nothing is subscribed
    _fake_sender(monkeypatch, {})
    rows = _dispatch_alert(core, pid)
    assert rows[0].status == "failed" and rows[0].escalated and "no web push subscription" in rows[0].error


def test_an_all_clear_uses_a_low_urgency_long_ttl(core, monkeypatch):
    pid = _person()
    _add_sub(pid)
    seen = []
    _fake_sender(monkeypatch, {}, seen)
    _dispatch_alert(core, pid, level="all_clear")
    assert seen and seen[0]["urgency"] == "low" and seen[0]["ttl"] == 3600 and seen[0]["data"]["title"].startswith(("DRILL · 🟢", "🟢"))


# ------------------------------------------------------------ (5) the DRILL label
def test_a_drill_is_labelled_in_the_notification_and_a_real_alert_is_not(core, monkeypatch):
    pid = _person(lang="en")
    _add_sub(pid)
    seen = []
    _fake_sender(monkeypatch, {}, seen)
    core.mode = "sim"
    _dispatch_alert(core, pid)
    assert seen[-1]["data"]["drill"] is True
    assert seen[-1]["data"]["body"].startswith(messages.DRILL_PREFIX["en"].strip()[:20]) and seen[-1]["data"]["title"].startswith("DRILL · ")
    core.mode = "live"
    pid2 = _person(lang="en", vid=7)
    _add_sub(pid2)
    _dispatch_alert(core, pid2, vid=7)
    live = seen[-1]["data"]
    assert live["drill"] is False and "DRILL" not in live["body"] and not live["title"].startswith("DRILL")


# ------------------------------------------------------------ (4) per-delivery respond tokens
def _delivery(pid, vid=6, status="delivered"):
    with session_scope() as s:
        a = Alert(village_id=vid, level="warning", eta_min=20, ts=datetime(2026, 9, 14, 13, 0, 0), status="active")
        s.add(a)
        s.flush()
        d = Delivery(alert_id=a.id, person_id=pid, village_id=vid, kind="alert", channel="webpush", provider="webpush", status=status, language="en", text="x", created_at=datetime.utcnow(), updated_at=datetime.utcnow())
        s.add(d)
        s.flush()
        return d.id


def test_a_respond_token_answers_exactly_one_delivery(client):
    pid = _person()
    d1, d2 = _delivery(pid), _delivery(pid)
    tok = webpush.mint_respond_token(d1)
    h = {"X-Minchu-Respond": tok}
    r = client.post(f"/api/deliveries/{d1}/respond", json={"digit": "1", "via": "webpush"}, headers=h)
    assert r.status_code == 200 and r.json()["reply"]
    with session_scope() as s:
        assert s.get(Delivery, d1).status == "confirmed" and s.get(Delivery, d1).resolved_by == "webpush"
    # the same token is for that message only
    assert client.post(f"/api/deliveries/{d2}/respond", json={"digit": "1"}, headers=h).status_code == 403
    with session_scope() as s:
        assert s.get(Delivery, d2).status == "delivered"
    # tapping again (changing your mind to 'need help') still works for the same message: it is idempotent, not single-use
    assert client.post(f"/api/deliveries/{d1}/respond", json={"digit": "2"}, headers=h).status_code == 200


def test_tampered_expired_missing_and_misused_tokens_are_refused(client):
    pid = _person()
    did = _delivery(pid)
    body = {"digit": "1"}
    good = webpush.mint_respond_token(did)
    exp, mac = good.split(".")
    tampered = [f"{exp}.{mac[:-1]}{'0' if mac[-1] != '0' else '1'}", f"{int(exp) + 3600}.{mac}", f"{exp}.", ".abc", "garbage", "9" * 300, f"abc.{mac}"]
    for t in tampered:
        assert client.post(f"/api/deliveries/{did}/respond", json=body, headers={"X-Minchu-Respond": t}).status_code == 403, t
    expired = webpush.mint_respond_token(did, now=time.time() - 13 * 3600)
    assert client.post(f"/api/deliveries/{did}/respond", json=body, headers={"X-Minchu-Respond": expired}).status_code == 403
    assert client.post(f"/api/deliveries/{did}/respond", json=body).status_code == 401  # no token, no sign-in
    # the token is accepted nowhere else
    h = {"X-Minchu-Respond": good}
    assert client.post(f"/api/deliveries/{did}/answer", headers=h).status_code == 401
    assert client.post(f"/api/deliveries/{did}/decline", headers=h).status_code == 401
    assert client.post("/api/checkon/mark", json={"alert_id": 1, "person_id": pid, "outcome": "safe"}, headers=h).status_code == 401
    assert client.get(f"/api/people/{pid}", headers=h).status_code == 401
    with session_scope() as s:
        assert s.get(Delivery, did).status == "delivered"  # nothing above changed it


def test_a_token_for_a_delivery_that_does_not_exist_is_a_404_not_a_crash(client):
    did = 987654321
    r = client.post(f"/api/deliveries/{did}/respond", json={"digit": "1"}, headers={"X-Minchu-Respond": webpush.mint_respond_token(did)})
    assert r.status_code == 404


def test_the_respond_secret_comes_from_the_vapid_key_not_the_admin_token(client, monkeypatch):
    tok = webpush.mint_respond_token(5)
    monkeypatch.setattr(settings, "admin_token", "a-different-admin-token")
    assert webpush.verify_respond_token(5, tok)  # unaffected by the admin token
    webpush.reset_cache()
    assert webpush.verify_respond_token(5, tok)  # stable across a restart (the key is stored)
    pem = ec.generate_private_key(ec.SECP256R1()).private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
    monkeypatch.setattr(settings, "vapid_private_key", pem)
    webpush.reset_cache()
    assert not webpush.verify_respond_token(5, tok)  # a different key means different tokens
    monkeypatch.setattr(settings, "vapid_private_key", "")
    webpush.reset_cache()


def test_the_browser_may_send_the_respond_header_cross_origin(client):
    r = client.options(
        "/api/deliveries/1/respond",
        headers={"Origin": "https://minchu-web.onrender.com", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type,x-minchu-respond"},
    )
    assert r.status_code == 200
    assert "x-minchu-respond" in r.headers.get("access-control-allow-headers", "").lower() or r.headers.get("access-control-allow-headers") == "*"


# ------------------------------------------------------------ (6) nothing secret is ever returned
def test_no_endpoint_or_key_leaks_from_any_get(client):
    a = register(client, "Private")
    body = sub_body(endpoint=FCM + "super-secret-endpoint-token")
    client.post("/api/webpush/subscribe", json=body, headers=bearer(a["token"]))
    secrets = [body["endpoint"], "super-secret-endpoint-token", body["keys"]["p256dh"], body["keys"]["auth"]]
    h = bearer(a["token"])
    seen = [
        client.get("/api/webpush/status", headers=h).text,
        client.get("/api/webpush/key").text,
        client.get(f"/api/people/{a['id']}", headers=h).text,
        client.get("/api/auth/me", headers=h).text,
        client.get("/api/people", headers=OP).text,
        client.get("/api/config").text,
        client.get("/api/integrations/check").text,
        client.get("/api/stats").text,
    ]
    for text in seen:
        for secret in secrets:
            assert secret not in text, secret
    with session_scope() as s:
        priv_pem = s.get(KeyValue, "vapid_private_key" if False else "vapid_private_pem").value
    for text in seen:
        assert "PRIVATE KEY" not in text and priv_pem.splitlines()[1] not in text


# ------------------------------------------------------------ (7) VAPID key persistence
def test_the_generated_vapid_key_is_stored_and_stable(seeded, monkeypatch):
    monkeypatch.setattr(settings, "vapid_private_key", "")
    webpush.reset_cache()
    k1 = webpush.public_key()
    assert webpush.key_source() == "database"
    webpush.reset_cache()
    assert webpush.public_key() == k1  # reloaded from the database, not regenerated
    from minchu.main import create_app

    with TestClient(create_app()) as c:  # a rebuilt app (a restart) serves the same key
        assert c.get("/api/webpush/key").json()["public_key"] == k1
    with session_scope() as s:
        assert s.get(KeyValue, "vapid_private_pem") is not None


def test_a_vapid_key_from_the_environment_in_every_accepted_format(seeded, monkeypatch):
    key = ec.generate_private_key(ec.SECP256R1())
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
    raw = b64(key.private_numbers().private_value.to_bytes(32, "big"))
    der = b64(key.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    want = b64(key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint))
    for value in (pem, pem.replace("\n", "\\n"), raw, der):
        monkeypatch.setattr(settings, "vapid_private_key", value)
        webpush.reset_cache()
        assert webpush.public_key() == want and webpush.key_source() == "env"
    monkeypatch.setattr(settings, "vapid_private_key", "this-is-not-a-key-" + raw)
    webpush.reset_cache()
    with pytest.raises(RuntimeError) as exc:
        webpush.public_key()
    assert raw not in str(exc.value)  # the error never repeats the secret
    other_curve = ec.generate_private_key(ec.SECP384R1()).private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
    monkeypatch.setattr(settings, "vapid_private_key", other_curve)
    webpush.reset_cache()
    with pytest.raises(RuntimeError):
        webpush.public_key()
    monkeypatch.setattr(settings, "vapid_private_key", "")
    webpush.reset_cache()


def test_the_key_endpoint_is_503_not_a_crash_when_the_configured_key_is_broken(client, monkeypatch):
    monkeypatch.setattr(settings, "vapid_private_key", "garbage")
    webpush.reset_cache()
    assert client.get("/api/webpush/key").status_code == 503
    monkeypatch.setattr(settings, "vapid_private_key", "")
    webpush.reset_cache()
    assert client.get("/api/webpush/key").status_code == 200


# ------------------------------------------------------------ (8) the test notification and its limit
def test_the_test_notification_is_labelled_and_limited_to_three_an_hour(client, monkeypatch):
    a = register(client, "Tester", lang="en")
    h = bearer(a["token"])
    seen = []
    _fake_sender(monkeypatch, {}, seen)
    assert client.post("/api/webpush/test").status_code == 401
    assert client.post("/api/webpush/test", headers=h).json() == {"sent": 0, "failed": 0}  # nothing subscribed yet (and no budget used? it counts)
    routes_webpush._test_limit.reset()
    client.post("/api/webpush/subscribe", json=sub_body(), headers=h)
    r = client.post("/api/webpush/test", headers=h)
    assert r.status_code == 200 and r.json() == {"sent": 1, "failed": 0}
    msg = seen[0]["data"]
    assert msg["kind"] == "test" and msg["body"].startswith(messages.TEST_PREFIX["en"]) and msg["respond_token"] is None and msg["actions"] == []
    assert client.post("/api/webpush/test", headers=h).status_code == 200
    assert client.post("/api/webpush/test", headers=h).status_code == 200
    blocked = client.post("/api/webpush/test", headers=h)
    assert blocked.status_code == 429 and blocked.headers.get("retry-after")
    other = register(client, "Other Tester")
    assert client.post("/api/webpush/test", headers=bearer(other["token"])).status_code == 200  # the limit is per person


def test_the_test_notification_reports_failures_and_prunes_dead_browsers(client, monkeypatch):
    a = register(client, "Dead Browser")
    h = bearer(a["token"])
    e1, e2 = FCM + "dead", FCM + "alive"
    for e in (e1, e2):
        client.post("/api/webpush/subscribe", json=sub_body(endpoint=e), headers=h)
    _fake_sender(monkeypatch, {e1: 410})
    assert client.post("/api/webpush/test", headers=h).json() == {"sent": 1, "failed": 1}
    assert [s.endpoint for s in _subs(a["id"])] == [e2]


# ------------------------------------------------------------ health
def test_the_webpush_integration_is_listed_free_and_checked(client):
    integ = client.get("/api/config").json()["integrations"]["webpush"]
    assert integ["enabled"] is True and integ["free"] is True and "Web Push" in integ["label"]
    from minchu import health

    ok, detail = run(health.check_webpush())
    assert ok is True and "subscription" in detail and "BEGIN PRIVATE" not in detail and "https://" not in detail
