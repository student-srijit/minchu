"""Villages near me, changing village, and Twilio numbers verified in the console counting as approved for the alert call."""

import asyncio
from types import SimpleNamespace

import httpx
import pytest
from sqlalchemy import select

from minchu.channels import twilio
from minchu.config import settings
from minchu.db import AuditLog, Dependant, Person, session_scope
from test_household import OP, V, add_dep, bearer, client, make_alert, reg  # noqa: F401


def centre(v):
    from minchu import api

    vv = api.core.villages[v]
    return vv["lat"], vv["lon"]


# ----------------------------------------------------------------------------------- villages near me
def test_villages_near_returns_the_closest_first_with_distance(client):
    lat, lon = centre(V())
    got = client.get("/api/nearby-villages", params={"lat": lat + 0.001, "lon": lon, "limit": 4}).json()
    assert got[0]["id"] == V() and got[0]["distance_km"] < 1 and len(got) == 4
    assert [g["distance_km"] for g in got] == sorted(g["distance_km"] for g in got)
    assert {"name", "name_kn", "taluk", "district"} <= set(got[0])
    assert client.get("/api/nearby-villages", params={"lat": 95, "lon": 0}).status_code == 422
    assert client.get("/api/nearby-villages").status_code == 422


# ----------------------------------------------------------------------------------- changing village
def test_changing_village_moves_the_account_and_its_dependants_and_checks_the_distance(client):
    farmer = reg(client, "Ravi")
    kid = add_dep(client, farmer["token"], "Asha", 8)
    new = V(1)
    nlat, nlon = centre(new)
    f = bearer(farmer["token"])
    # my phone says I am far from the village I picked: refused until I confirm
    far = client.patch("/api/me/village", json={"village_id": new, "lat": 12.91, "lon": 77.57}, headers=f)
    assert far.status_code == 409 and "km from where you are" in far.json()["detail"]
    with session_scope() as s:
        assert s.get(Person, farmer["id"]).village_id == V()  # nothing changed
    ok = client.patch("/api/me/village", json={"village_id": new, "lat": 12.91, "lon": 77.57, "confirm_other": True}, headers=f)
    assert ok.status_code == 200 and ok.json()["village_id"] == new and ok.json()["location_verified"] is False and ok.json()["distance_km"] > 200
    near = client.patch("/api/me/village", json={"village_id": new, "lat": nlat + 0.01, "lon": nlon}, headers=f).json()
    assert near["location_verified"] is True and near["distance_km"] < 5 and near["village"]
    with session_scope() as s:
        assert s.get(Dependant, kid["id"]).village_id == new  # the family stays with the account
        assert any(a.action == "person.move" for a in s.scalars(select(AuditLog).where(AuditLog.subject_id == farmer["id"])))
    # no location given: allowed (the app may be offline of GPS), marked unverified
    nogps = client.patch("/api/me/village", json={"village_id": V()}, headers=f).json()
    assert nogps["location_verified"] is None
    assert client.patch("/api/me/village", json={"village_id": 99999999}, headers=f).status_code == 404
    assert client.patch("/api/me/village", json={"village_id": new}).status_code == 401


def test_after_moving_the_new_villages_volunteer_sees_the_household(client):
    farmer = reg(client, "Ravi")
    add_dep(client, farmer["token"], "Asha", 8)
    old_vol = reg(client, "Old Vol", role="volunteer")
    new_vol = reg(client, "New Vol", village=V(1), role="volunteer")
    make_alert(V(1))
    client.patch("/api/me/village", json={"village_id": V(1)}, headers=bearer(farmer["token"]))
    seen = client.get("/api/households", params={"village_id": V(1)}, headers=bearer(new_vol["token"])).json()
    assert any(h["owner_id"] == farmer["id"] and h["dependants_count"] == 1 for h in seen["households"])
    old = client.get("/api/households", params={"village_id": V()}, headers=bearer(old_vol["token"])).json()
    assert all(h["owner_id"] != farmer["id"] for h in old["households"])


# ----------------------------------------------------------------------------------- Twilio: verified numbers are approved
@pytest.fixture()
def twilio_fake(monkeypatch):
    monkeypatch.setattr(settings, "twilio_sid", "ACtest")
    monkeypatch.setattr(settings, "twilio_token", "tok")
    monkeypatch.setattr(settings, "twilio_from", "+15550001111")
    monkeypatch.setattr(settings, "demo_phone", "")
    monkeypatch.setattr(twilio, "_verified", set())
    state = {"numbers": ["+919876501111", "+919812309999"], "status": 200}

    def handler(req: httpx.Request) -> httpx.Response:
        assert req.url.path.endswith("/OutgoingCallerIds.json")
        if state["status"] != 200:
            return httpx.Response(state["status"], json={"message": "boom"})
        return httpx.Response(200, json={"outgoing_caller_ids": [{"phone_number": n} for n in state["numbers"]]})

    real = httpx.AsyncClient
    monkeypatch.setattr(twilio, "httpx", SimpleNamespace(AsyncClient=lambda *a, **k: real(*a, **{**k, "transport": httpx.MockTransport(handler)})))
    return state


def test_numbers_verified_in_twilio_become_approved_with_no_setting_to_edit(twilio_fake):
    assert twilio.is_approved("+919876501111") is False
    assert asyncio.run(twilio.refresh_verified()) == 2
    assert twilio.is_approved("+919876501111") and twilio.is_approved("9812309999") and not twilio.is_approved("+919000000001")
    assert twilio.approved_numbers() >= {"+919876501111", "+919812309999"}
    # a number un-verified in the console stops being approved at the next refresh
    twilio_fake["numbers"] = ["+919812309999"]
    asyncio.run(twilio.refresh_verified())
    assert not twilio.is_approved("+919876501111") and twilio.is_approved("+919812309999")
    # an outage keeps the last good list instead of wiping it or opening it up
    twilio_fake["status"] = 500
    with pytest.raises(twilio.TwilioError):
        asyncio.run(twilio.refresh_verified())
    assert twilio.is_approved("+919812309999")


def test_the_guard_still_refuses_unapproved_numbers_and_an_approved_phone_gets_the_alert_call_and_text(twilio_fake, core):
    asyncio.run(twilio.refresh_verified())
    with session_scope() as s:
        mine = Person(name="Verified", name_kn="", phone="+919876501111", village_id=5, language="en", role="farmer", channels="app", keypad_phone=True, is_synthetic=False, is_demo=False, notes="")
        stranger = Person(name="Stranger", name_kn="", phone="+919000000001", village_id=5, language="en", role="farmer", channels="voice,sms", keypad_phone=True, is_synthetic=False, is_demo=False, notes="")
        s.add_all([mine, stranger])
        s.flush()
        a = core._routes(mine, "alert")
        b = core._routes(stranger, "alert")
    assert ("voice", "twilio") in a and ("sms", "twilio") in a  # verified in Twilio: rung and texted even though 'voice' was never chosen
    assert not any(p == "twilio" for _, p in b)  # not approved: never
    with pytest.raises(twilio.NotApprovedNumber):
        asyncio.run(twilio.create_call("+919000000001", twiml="<Response/>"))


def test_with_twilio_off_nothing_is_approved_from_the_console(monkeypatch):
    monkeypatch.setattr(settings, "twilio_sid", "")
    monkeypatch.setattr(settings, "demo_phone", "")
    monkeypatch.setattr(twilio, "_verified", {"+919876501111"})
    assert asyncio.run(twilio.refresh_verified()) == 0 and twilio.verified() == set()
