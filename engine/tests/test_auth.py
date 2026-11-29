"""Per-person sign-in: a token identifies one person, and nobody can act as, or read, someone else."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from minchu import auth
from minchu.config import settings
from minchu.db import Person, session_scope

OP = {"X-Minchu-Token": "operator-secret"}


@pytest.fixture()
def client(seeded, monkeypatch):
    monkeypatch.setattr(settings, "admin_token", "operator-secret")
    from minchu import api
    from minchu.main import create_app

    api._register_log.clear()
    with TestClient(create_app()) as c:
        yield c


def bearer(tok):
    return {"Authorization": f"Bearer {tok}"}


def register(client, name="Asha", village=5, role="farmer", phone="9876500011"):
    r = client.post("/api/people", json={"name": name, "village_id": village, "role": role, "phone": phone, "channels": ["voice"], "language": "en"})
    assert r.status_code == 200, r.text
    return r.json()


def test_registration_returns_a_token_once_and_stores_only_a_hash(client):
    p = register(client)
    assert p["token"].startswith(f"{p['id']}.") and len(p["token"]) > 30
    assert "token" not in client.get(f"/api/people/{p['id']}", headers=bearer(p["token"])).json()
    with session_scope() as s:
        row = s.get(Person, p["id"])
        assert row.token_hash and row.token_hash != p["token"].split(".", 1)[1]
        assert p["token"].split(".", 1)[1] not in (row.token_hash or "")


def test_a_person_can_read_and_change_only_their_own_record(client):
    a, b = register(client, "A", phone="9876500012"), register(client, "B", phone="9876500013")
    assert client.get(f"/api/people/{a['id']}").status_code == 401  # nobody
    assert client.get(f"/api/people/{a['id']}", headers=bearer(a["token"])).status_code == 200
    assert client.get(f"/api/people/{a['id']}", headers=bearer(b["token"])).status_code == 403  # someone else
    assert client.patch(f"/api/people/{a['id']}", json={"language": "hi"}).status_code == 401
    assert client.patch(f"/api/people/{a['id']}", json={"language": "hi"}, headers=bearer(b["token"])).status_code == 403
    assert client.patch(f"/api/people/{a['id']}", json={"language": "hi"}, headers=bearer(a["token"])).json()["language"] == "hi"
    assert client.get(f"/api/people/{a['id']}", headers=OP).status_code == 200  # the operator can act for anyone


def test_forged_or_malformed_tokens_are_rejected(client):
    a = register(client, phone="9876500014")
    secret = a["token"].split(".", 1)[1]
    for bad in [f"{a['id']}.wrong", f"{a['id'] + 1}.{secret}", "garbage", f".{secret}", f"{a['id']}.", f"abc.{secret}", ""]:
        assert client.get(f"/api/people/{a['id']}", headers=bearer(bad)).status_code in (401, 403), bad
    assert auth.verify(None) is None and auth.verify("1") is None


def test_the_people_list_is_operator_only(client):
    a = register(client, phone="9876500015")
    assert client.get("/api/people?role=volunteer").status_code == 401
    assert client.get("/api/people", headers=bearer(a["token"])).status_code == 401
    assert client.get("/api/people", headers=OP).status_code == 200
    assert client.get("/api/alerts/1").status_code in (401, 404) and client.get("/api/deliveries").status_code == 401


def test_nobody_can_self_register_as_an_officer_or_promote_themselves(client):
    r = client.post("/api/people", json={"name": "Fake Officer", "village_id": 5, "role": "officer"})
    assert r.status_code == 403
    assert client.post("/api/people", json={"name": "Real Officer", "village_id": 5, "role": "officer"}, headers=OP).status_code == 200
    a = register(client, phone="9876500016")
    assert client.patch(f"/api/people/{a['id']}", json={"role": "officer"}, headers=bearer(a["token"])).status_code == 403
    assert client.patch(f"/api/people/{a['id']}", json={"role": "volunteer"}, headers=bearer(a["token"])).status_code == 200


def test_registration_is_rate_limited_but_not_for_the_operator(client, monkeypatch):
    from minchu import api

    monkeypatch.setattr(api, "REGISTER_LIMIT", 3)
    for i in range(3):
        assert client.post("/api/people", json={"name": f"P{i}", "village_id": 5}).status_code == 200
    assert client.post("/api/people", json={"name": "P4", "village_id": 5}).status_code == 429
    assert client.post("/api/people", json={"name": "Op", "village_id": 5}, headers=OP).status_code == 200


def test_login_me_rotate_and_operator_reissue(client):
    a = register(client, phone="9876500017")
    ok = client.post("/api/auth/login", json={"token": a["token"]})
    assert ok.status_code == 200 and ok.json()["id"] == a["id"] and ok.json()["village"]
    assert client.post("/api/auth/login", json={"token": "1.nope"}).status_code == 401
    assert client.get("/api/auth/me", headers=bearer(a["token"])).json()["id"] == a["id"]
    new = client.post("/api/auth/rotate", headers=bearer(a["token"])).json()["token"]
    assert client.post("/api/auth/login", json={"token": a["token"]}).status_code == 401  # the old one is dead
    assert client.post("/api/auth/login", json={"token": new}).status_code == 200
    assert client.post(f"/api/people/{a['id']}/token").status_code == 401
    assert client.post(f"/api/people/{a['id']}/token", headers=bearer(new)).status_code == 401  # people cannot re-issue
    fresh = client.post(f"/api/people/{a['id']}/token", headers=OP).json()["token"]
    assert client.post("/api/auth/login", json={"token": fresh}).status_code == 200
    assert client.post("/api/auth/login", json={"token": new}).status_code == 401


def _alert_for(client, person):
    r = client.post("/api/test-alert", json={"person_id": person["id"], "level": "warning", "eta": 20}, headers=OP)
    assert r.status_code == 200, r.text
    return r.json()


def test_only_the_recipient_can_answer_their_message(client):
    a, b = register(client, "A", phone="9876500018"), register(client, "B", phone="9876500019")
    d = _alert_for(client, a)["deliveries"][0]
    body = {"digit": "1", "via": "app"}
    assert client.post(f"/api/deliveries/{d}/respond", json=body).status_code == 401
    assert client.post(f"/api/deliveries/{d}/respond", json=body, headers=bearer(b["token"])).status_code == 403
    assert client.post(f"/api/deliveries/{d}/answer", headers=bearer(b["token"])).status_code == 403
    assert client.post(f"/api/deliveries/{d}/decline", headers=bearer(b["token"])).status_code == 403
    assert client.post(f"/api/deliveries/{d}/respond", json=body, headers=bearer(a["token"])).status_code == 200
    assert client.post("/api/deliveries/99999999/respond", json=body, headers=bearer(a["token"])).status_code == 404


def test_volunteers_see_only_their_own_village_and_cannot_mark_other_villages(client):
    vol, farmer = register(client, "Vol", 5, "volunteer", "9876500020"), register(client, "Far", 5, "farmer", "9876500021")
    other_vol = register(client, "Vol2", 7, "volunteer", "9876500022")
    victim = register(client, "Victim", 7, "farmer", "9876500023")
    assert client.get("/api/checkon").status_code == 401
    assert client.get("/api/checkon", headers=bearer(farmer["token"])).status_code == 403  # farmers have no check-on list
    mine = client.get("/api/checkon?village_id=7", headers=bearer(vol["token"]))  # asks for another village
    assert mine.status_code == 200 and mine.json()["village_id"] == 5  # ...and gets only their own
    assert client.get("/api/checkon?village_id=7", headers=OP).json()["village_id"] == 7

    alert = _alert_for(client, victim)["alert_id"]  # an alert in village 7
    body = {"alert_id": alert, "person_id": victim["id"], "outcome": "safe"}
    assert client.post("/api/checkon/mark", json=body).status_code == 401
    assert client.post("/api/checkon/mark", json=body, headers=bearer(farmer["token"])).status_code == 403
    assert client.post("/api/checkon/mark", json=body, headers=bearer(vol["token"])).status_code == 403  # wrong village
    ok = client.post("/api/checkon/mark", json={**body, "by": "someone else"}, headers=bearer(other_vol["token"]))
    assert ok.status_code == 200  # their own village
    from minchu.db import Delivery

    with session_scope() as s:
        assert s.scalar(select(Delivery.status).where(Delivery.person_id == victim["id"]).order_by(Delivery.id.desc())) == "confirmed"


def test_reports_need_sign_in_and_use_the_server_side_identity(client):
    a = register(client, "Rep", 5, "farmer", "9876500024")
    body = {"kind": "strike", "note": "tree hit", "person_id": 1, "village_id": 9}  # tries to claim to be someone else
    assert client.post("/api/reports", json=body).status_code == 401
    r = client.post("/api/reports", json=body, headers=bearer(a["token"]))
    assert r.status_code == 200 and r.json()["person_id"] == a["id"] and r.json()["village_id"] == 5
    public = client.get("/api/reports").json()
    assert public and all(x["person_id"] is None for x in public)  # who reported is not public
    assert any(x["person_id"] == a["id"] for x in client.get("/api/reports", headers=OP).json())


def test_push_registration_needs_that_persons_token(client):
    a, b = register(client, "A", phone="9876500025"), register(client, "B", phone="9876500026")
    body = {"person_id": a["id"], "token": "ExponentPushToken[x]"}
    assert client.post("/api/push/register", json=body).status_code == 401
    assert client.post("/api/push/register", json=body, headers=bearer(b["token"])).status_code == 403
    assert client.post("/api/push/register", json=body, headers=bearer(a["token"])).status_code == 200


def test_websocket_person_topics_need_that_persons_token(client):
    a, b = register(client, "A", phone="9876500027"), register(client, "B", phone="9876500028")

    def topics(query):
        with client.websocket_connect(f"/ws?{query}") as ws:
            return ws.receive_json()["topics"]

    assert topics(f"topics=dashboard,app:{a['id']}") == ["dashboard"]  # no token: the person topic is dropped
    assert topics(f"topics=dashboard,app:{a['id']}&token={b['token']}") == ["dashboard"]  # someone else's token
    assert topics(f"topics=app:{a['id']}&token={a['token']}") == [f"app:{a['id']}"]
    assert topics("topics=*") == ["dashboard"]  # the wildcard would receive everyone's alerts
    assert topics(f"topics=phone:{a['id']}&admin=operator-secret") == [f"phone:{a['id']}"]


def test_a_database_from_before_sign_in_gains_the_column():
    """create_all never alters tables, so init_db adds token_hash to an old people table."""
    from sqlalchemy import create_engine, inspect, text

    from minchu import db

    old = create_engine("sqlite://")
    with old.begin() as c:
        c.execute(text("CREATE TABLE people (id INTEGER PRIMARY KEY, name VARCHAR(120))"))
    real, db.engine = db.engine, old
    try:
        db._add_missing_columns()
        assert "token_hash" in {c["name"] for c in inspect(old).get_columns("people")}
        db._add_missing_columns()  # idempotent
    finally:
        db.engine = real
