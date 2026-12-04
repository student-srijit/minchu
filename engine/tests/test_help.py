"""Help requests with live location, the volunteer's call options, villagers calling their volunteer, and the registration
location check. Shares fixtures with test_household (each test gets its own villages and phone)."""

from datetime import timedelta

from minchu import helpdesk
from minchu.config import settings
from minchu.db import HelpRequest, Person, session_scope
from test_household import OP, V, add_dep, bearer, client, give_delivery, make_alert, reg, say, sms_household  # noqa: F401


def centre(v):
    from minchu import api

    vv = api.core.villages[v]
    return vv["lat"], vv["lon"]


def vol_of(client, village=None, name="Volunteer Meena"):
    return reg(client, name, village=village, role="volunteer")


# ----------------------------------------------------------------------------------- registration: location check, volunteer phone
def test_registration_checks_the_chosen_village_is_near_without_keeping_the_location(client):
    lat, lon = centre(V())
    near = client.post("/api/people", json={"name": "Near", "village_id": V(), "lat": lat + 0.02, "lon": lon}).json()
    far = client.post("/api/people", json={"name": "Far", "village_id": V(), "lat": 12.91, "lon": 77.57}).json()  # Bengaluru
    none = client.post("/api/people", json={"name": "NoGps", "village_id": V()}).json()
    assert near["location_verified"] is True and near["distance_km"] < 5
    assert far["location_verified"] is False and far["distance_km"] > 200
    assert none["location_verified"] is None and none["distance_km"] is None
    with session_scope() as s:
        row = s.get(Person, far["id"])
        assert not hasattr(row, "lat") and not hasattr(row, "home_lat")  # only the distance and the flag are kept
    assert client.post("/api/people", json={"name": "Bad", "village_id": V(), "lat": 95, "lon": 0}).status_code == 422


def test_a_volunteer_must_give_a_phone_number_but_the_operator_may_create_one_without(client):
    r = client.post("/api/people", json={"name": "No Phone Vol", "village_id": V(), "role": "volunteer"})
    assert r.status_code == 422 and "phone number" in r.json()["detail"]
    assert client.post("/api/people", json={"name": "Short", "village_id": V(), "role": "volunteer", "phone": "12345"}).status_code == 422
    assert client.post("/api/people", json={"name": "Vol", "village_id": V(), "role": "volunteer", "phone": "9811122233"}).status_code == 200
    assert client.post("/api/people", json={"name": "Op Vol", "village_id": V(), "role": "volunteer"}, headers=OP).status_code == 200
    assert client.post("/api/people", json={"name": "Farmer", "village_id": V()}).status_code == 200  # farmers need no phone


# ----------------------------------------------------------------------------------- villagers can call their volunteer
def test_a_villager_sees_their_own_villages_volunteers_with_numbers(client):
    farmer = reg(client, "Ravi")
    mine = vol_of(client, name="Meena")
    other = vol_of(client, village=V(1), name="Elsewhere")
    got = client.get("/api/me/volunteers", headers=bearer(farmer["token"])).json()
    assert [x["name"] for x in got["volunteers"]] == ["Meena"] and got["volunteers"][0]["phone"].startswith("+91")
    assert other["id"] not in [x["id"] for x in got["volunteers"]] and mine["id"] in [x["id"] for x in got["volunteers"]]
    assert client.get("/api/me/volunteers").status_code == 401


# ----------------------------------------------------------------------------------- help + live location
def help_setup(client):
    farmer = reg(client, "Ravi")
    kid = add_dep(client, farmer["token"], "Asha", 8)
    vol = vol_of(client)
    aid = make_alert()
    give_delivery(aid, farmer["id"])
    return farmer, kid, vol, aid


def test_pressing_help_with_a_location_reaches_the_volunteer_who_can_see_where(client):
    farmer, kid, vol, aid = help_setup(client)
    lat, lon = centre(V())
    r = client.post("/api/me/safety", json={"subject": "self", "status": "help", "lat": lat + 0.01, "lon": lon + 0.01, "accuracy_m": 12}, headers=bearer(farmer["token"]))
    assert r.status_code == 200 and r.json()["request_id"]
    inbox = client.get("/api/village/help", headers=bearer(vol["token"])).json()
    assert inbox["counts"]["open"] == 1
    item = inbox["items"][0]
    assert item["person"]["name"] == "Ravi" and item["person"]["phone"] == ""  # this farmer registered without a phone: nothing to call
    assert item["location"]["live"] is True and abs(item["location"]["lat"] - (lat + 0.01)) < 1e-4
    assert item["location"]["maps_url"].startswith("https://www.google.com/maps?q=") and item["location"]["distance_km"] < 5 and item["status"] == "open"
    # pressing again refreshes the same request instead of piling up
    again = client.post("/api/me/safety", json={"subject": "self", "status": "help"}, headers=bearer(farmer["token"])).json()
    assert again["request_id"] == r.json()["request_id"]
    assert client.get("/api/village/help", headers=bearer(vol["token"])).json()["counts"]["open"] == 1


def test_a_dependants_help_request_names_the_dependant_and_the_account_holder_who_can_be_called(client):
    farmer, kid, vol, aid = help_setup(client)
    with session_scope() as s:
        s.get(Person, farmer["id"]).phone = "+917000000009"
    client.post("/api/me/safety", json={"subject": kid["id"], "status": "help", "lat": 15.5, "lon": 76.5}, headers=bearer(farmer["token"]))
    item = client.get("/api/village/help", headers=bearer(vol["token"])).json()["items"][0]
    assert item["dependant"]["name"] == "Asha" and item["person"]["name"] == "Ravi" and item["person"]["phone"] == "+917000000009"  # call Ravi: Asha has no phone


def test_live_location_updates_only_for_the_owner_while_open_and_are_wiped_on_resolve(client):
    farmer, kid, vol, aid = help_setup(client)
    other = reg(client, "Mala")
    lat, lon = centre(V())
    rid = client.post("/api/me/safety", json={"subject": "self", "status": "help", "lat": lat, "lon": lon}, headers=bearer(farmer["token"])).json()["request_id"]
    f, o = bearer(farmer["token"]), bearer(other["token"])
    assert client.post(f"/api/me/help/{rid}/location", json={"lat": lat + 0.05, "lon": lon}, headers=o).status_code == 404  # not mine
    assert client.post(f"/api/me/help/{rid}/location", json={"lat": lat + 0.05, "lon": lon}).status_code == 401
    assert client.post(f"/api/me/help/{rid}/location", json={"lat": 95, "lon": 0}, headers=f).status_code == 422
    assert client.post(f"/api/me/help/{rid}/location", json={"lat": lat + 0.05, "lon": lon}, headers=f).json()["skipped"] is True  # right after the first point: ignored
    with session_scope() as s:
        s.get(HelpRequest, rid).loc_at = helpdesk.now_utc() - timedelta(seconds=30)
    assert client.post(f"/api/me/help/{rid}/location", json={"lat": lat + 0.06, "lon": lon}, headers=f).json()["skipped"] is False
    item = client.get("/api/village/help", headers=bearer(vol["token"])).json()["items"][0]
    assert abs(item["location"]["lat"] - (lat + 0.06)) < 1e-4  # latest point only, no trail
    mine = client.get("/api/me/help", headers=f).json()["items"][0]
    assert mine["status"] == "open" and mine["sharing_location"] is True and "location" not in mine
    # resolved: location wiped, sharing refused
    assert client.post(f"/api/village/help/{rid}/resolve", json={}, headers=bearer(vol["token"])).json()["status"] == "resolved"
    with session_scope() as s:
        r = s.get(HelpRequest, rid)
        assert r.lat is None and r.lon is None and r.loc_at is None
    assert client.post(f"/api/me/help/{rid}/location", json={"lat": lat, "lon": lon}, headers=f).status_code == 409
    assert client.get("/api/village/help", params={"status": "open"}, headers=bearer(vol["token"])).json()["items"] == []
    resolved = client.get("/api/village/help", params={"status": "resolved"}, headers=bearer(vol["token"])).json()["items"][0]
    assert resolved["location"] is None


def test_the_help_inbox_is_for_that_villages_volunteers_and_the_boss_only(client):
    farmer, kid, vol, aid = help_setup(client)
    far_vol = vol_of(client, village=V(2), name="Far")
    client.post("/api/me/safety", json={"subject": "self", "status": "help", "lat": 15.5, "lon": 76.5}, headers=bearer(farmer["token"]))
    assert client.get("/api/village/help").status_code in (401, 422)
    assert client.get("/api/village/help", headers=bearer(farmer["token"])).status_code == 403  # a farmer cannot read other people's locations
    assert client.get("/api/village/help", params={"village_id": V()}, headers=bearer(far_vol["token"])).status_code == 403
    assert client.get("/api/village/help", params={"village_id": V()}, headers=OP).status_code == 200
    assert client.get("/api/village/help", headers=OP).status_code == 422  # the Boss must say which village
    rid = client.get("/api/village/help", headers=bearer(vol["token"])).json()["items"][0]["id"]
    for path in (f"/api/village/help/{rid}/ack", f"/api/village/help/{rid}/resolve"):
        assert client.post(path, json={}, headers=bearer(far_vol["token"])).status_code == 403
        assert client.post(path, json={}, headers=bearer(farmer["token"])).status_code == 403


def test_acknowledging_tells_the_person_who_is_coming(client, monkeypatch):
    farmer, kid, vol, aid = help_setup(client)
    told = []

    async def fake_notify(core_, person_id, text, data=None):
        told.append((person_id, text))

    monkeypatch.setattr(helpdesk, "notify_person", fake_notify)
    rid = client.post("/api/me/safety", json={"subject": "self", "status": "help"}, headers=bearer(farmer["token"])).json()["request_id"]
    r = client.post(f"/api/village/help/{rid}/ack", json={"note": "on my way"}, headers=bearer(vol["token"])).json()
    assert r["status"] == "acknowledged" and told and told[-1][0] == farmer["id"] and "Volunteer Meena" in told[-1][1] and "coming" in told[-1][1]
    item = client.get("/api/village/help", headers=bearer(vol["token"])).json()["items"][0]
    assert item["ack_by_name"] == "Volunteer Meena" and item["status"] == "acknowledged"
    assert client.get("/api/me/help", headers=bearer(farmer["token"])).json()["items"][0]["ack_by_name"] == "Volunteer Meena"  # the villager sees it too


def test_help_pressed_through_any_channel_opens_a_request(client, core):
    ravi = sms_household(client)
    vol = vol_of(client)
    aid = make_alert()
    give_delivery(aid, ravi["id"])
    say(core, "2")  # SMS: "I need help"
    items = client.get("/api/village/help", headers=bearer(vol["token"])).json()["items"]
    assert len(items) == 1 and items[0]["person"]["name"] == "Ravi" and items[0]["dependant"] is None
    say(core, "4", "H1")
    say(core, "1", "H2")  # the first dependant
    items = client.get("/api/village/help", headers=bearer(vol["token"])).json()["items"]
    assert sorted(i["dependant"]["name"] if i["dependant"] else "-" for i in items) == ["-", "Asha"]
