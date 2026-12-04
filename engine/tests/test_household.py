"""Households, dependants and individual safety: the scenarios from the product plan, end to end (API, SMS, dashboards)."""

import asyncio
from datetime import datetime, timedelta
from types import SimpleNamespace
from urllib.parse import parse_qs

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from minchu import household, sms_flow
from minchu.channels import push, sms, twilio
from minchu.config import settings
from minchu.db import Alert, AuditLog, Delivery, Dependant, Person, SafetyRecord, SmsInbox, SmsSession, session_scope

OP = {"X-Minchu-Token": "operator-secret"}
_state = {"base": 0, "phone": ""}


def V(k: int = 0) -> int:
    """This test's own village (k = a different one): tests share a database, so each gets fresh villages."""
    return _state["base"] + k


def PHONE() -> str:
    """This test's own approved demo number: the only kind SMS can reach."""
    return _state["phone"]


def run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


def bearer(tok):
    return {"Authorization": f"Bearer {tok}"}


_counter = {"n": 0}


def _purge_villages(ids):
    """Tests share one database and the village counter wraps, so a test starts from villages with nothing in them."""
    from sqlalchemy import delete

    from minchu.db import Delivery, FieldNote, HelpRequest, Household, SafetyRecord
    from minchu.db import Dependant as Dep

    with session_scope() as s:
        s.execute(delete(SafetyRecord).where(SafetyRecord.village_id.in_(ids)))
        s.execute(delete(FieldNote).where(FieldNote.village_id.in_(ids)))
        s.execute(delete(HelpRequest).where(HelpRequest.village_id.in_(ids)))
        s.execute(delete(Dep).where(Dep.village_id.in_(ids)))
        s.execute(delete(Household).where(Household.village_id.in_(ids)))
        s.execute(delete(Delivery).where(Delivery.village_id.in_(ids)))
        s.execute(delete(Alert).where(Alert.village_id.in_(ids)))
        people = [p for p in s.scalars(select(Person).where(Person.village_id.in_(ids))) if not p.is_synthetic and not p.is_demo]
        for p in people:
            s.delete(p)


@pytest.fixture()
def client(seeded, monkeypatch):
    _counter["n"] += 1
    _state["base"] = 11 + (3 * _counter["n"]) % 78  # three villages per test, wrapping inside the 92-village test region
    _purge_villages([_state["base"], _state["base"] + 1, _state["base"] + 2])
    _state["phone"] = f"+91712340{_counter['n']:04d}"
    monkeypatch.setattr(settings, "admin_token", "operator-secret")
    from minchu import api
    from minchu.main import create_app

    api._register_log.clear()
    with TestClient(create_app()) as c:
        # set after startup: on boot the engine gives the seeded demo person the demo number, and a second account on the
        # same phone is (rightly) refused by the SMS flow
        monkeypatch.setattr(settings, "demo_phone", _state["phone"])
        yield c


_phones = {"n": 0}


def reg(client, name, village=None, role="farmer", phone="", channels=None):
    if role in ("volunteer", "officer") and not phone:  # a volunteer must give a number (villagers call it in an emergency)
        _phones["n"] += 1
        phone = f"+91811{_phones['n']:07d}"
    r = client.post("/api/people", json={"name": name, "village_id": V() if village is None else village, "role": role, "phone": phone, "channels": channels or ["app"], "language": "en"})
    assert r.status_code == 200, r.text
    return r.json()


def make_alert(village=None, level="warning", status="active", age_min=0):
    with session_scope() as s:
        a = Alert(village_id=V() if village is None else village, level=level, eta_min=20, ts=datetime.utcnow() - timedelta(minutes=age_min), status=status)
        s.add(a)
        s.flush()
        return a.id


def give_delivery(alert_id, pid, village=None):
    with session_scope() as s:
        d = Delivery(alert_id=alert_id, person_id=pid, village_id=V() if village is None else village, kind="alert", channel="app", provider="app", status="delivered", language="en", text="Lightning warning", created_at=datetime.utcnow(), updated_at=datetime.utcnow())
        s.add(d)


def add_dep(client, tok, name, age=8, rel="child", phone_access="none", **kw):
    r = client.post("/api/me/dependants", json={"name": name, "age_years": age, "relationship": rel, "phone_access": phone_access, **kw}, headers=bearer(tok))
    assert r.status_code == 200, r.text
    return r.json()


def household_of(client, tok, **q):
    r = client.get("/api/me/household", params=q, headers=bearer(tok))
    assert r.status_code == 200, r.text
    return r.json()


def labels(view):
    return {view["owner"]["name"]: view["owner"]["status"]["label"], **{d["name"]: d["status"]["label"] for d in view["dependants"]}}


# ------------------------------------------------------------------------------------------ the rules of status
def rec(i, status, verification):
    return SimpleNamespace(id=i, status=status, verification=verification, source="x", reported_by_person_id=1, created_at=datetime.utcnow(), note="")


def test_status_rules_are_safety_first_and_never_blur_who_said_what():
    r = household.resolve
    assert r([])[0] == household.UNCONFIRMED
    assert r([rec(1, "safe", "self_reported")])[0] == household.SELF_SAFE
    assert r([rec(1, "safe", "household_reported")])[0] == household.HOUSEHOLD_SAFE  # a household claim is never "verified"
    assert r([rec(1, "help", "household_reported")])[0] == household.NEED_HELP
    assert r([rec(1, "safe", "household_reported"), rec(2, "safe", "volunteer_verified")])[0] == household.VERIFIED_SAFE
    assert r([rec(1, "help", "household_reported"), rec(2, "safe", "volunteer_verified")])[0] == household.VERIFIED_SAFE  # the volunteer resolved it
    assert r([rec(1, "safe", "volunteer_verified"), rec(2, "help", "household_reported")])[0] == household.NEED_HELP  # a later alarm is not hidden
    assert r([rec(1, "help", "volunteer_verified"), rec(2, "safe", "household_reported")])[0] == household.VERIFIED_HELP  # only a volunteer clears it


# ------------------------------------------------------------------------------------------ dependants: add, edit, remove
def test_adding_editing_and_removing_dependants_keeps_history_and_blocks_duplicates(client):
    ravi = reg(client, "Ravi")
    tok = ravi["token"]
    assert household_of(client, tok)["dependants"] == []  # zero dependants is fine
    a = add_dep(client, tok, "Asha", age=8)
    b = add_dep(client, tok, "Gopal", age=70, rel="grandparent", phone_access="basic", notes="walks slowly, needs a stick")
    assert (a["seq"], b["seq"]) == (1, 2) and b["age"] == 70 and b["phone_access"] == "basic"
    assert client.post("/api/me/dependants", json={"name": " asha ", "age_years": 8, "relationship": "child", "phone_access": "none"}, headers=bearer(tok)).status_code == 409  # same person
    assert client.post("/api/me/dependants", json={"name": "Asha", "age_years": 40, "relationship": "relative", "phone_access": "none"}, headers=bearer(tok)).status_code == 200  # same name, clearly a different person
    for bad in ({"name": "", "age_years": 5}, {"name": "X"}, {"name": "X", "age_years": 200}, {"name": "X", "age_years": 5, "relationship": "robot"}, {"name": "X", "age_years": 5, "phone_access": "satellite"}, {"name": "X", "dob": "2999-01-01"}):
        assert client.post("/api/me/dependants", json=bad, headers=bearer(tok)).status_code in (409, 422), bad
    assert client.patch(f"/api/me/dependants/{a['id']}", json={"age_years": 9, "notes": "asthma"}, headers=bearer(tok)).json()["age"] == 9
    assert client.patch(f"/api/me/dependants/{a['id']}", json={"name": "Gopal", "age_years": 70}, headers=bearer(tok)).status_code == 409  # would collide with another household member
    assert client.delete(f"/api/me/dependants/{b['id']}", headers=bearer(tok)).json() == {"ok": True, "id": b["id"], "history_kept": True}
    assert [d["name"] for d in household_of(client, tok)["dependants"]] == ["Asha", "Asha"]
    with session_scope() as s:
        row = s.get(Dependant, b["id"])
        assert row is not None and row.active is False and row.removed_at is not None  # the row and its id stay
        actions = [x.action for x in s.scalars(select(AuditLog).where(AuditLog.subject_id == b["id"], AuditLog.subject_type == "dependant"))]
        assert actions == ["dependant.create", "dependant.remove"]
    # nothing in the audit log carries a phone number
    with session_scope() as s:
        assert not any("+91" in x.detail for x in s.scalars(select(AuditLog)))


def test_a_household_may_have_a_dependant_without_a_phone_a_login_or_an_account(client):
    ravi = reg(client, "Ravi")
    d = add_dep(client, ravi["token"], "Baby", age=1, phone_access="none")
    with session_scope() as s:
        assert s.scalar(select(Person).where(Person.name == "Baby")) is None  # not a fake user
        assert not hasattr(s.get(Dependant, d["id"]), "token_hash")


# ------------------------------------------------------------------------------------------ Scenario A: smartphone household
def test_scenario_a_smartphone_household_each_person_is_tracked_separately(client, monkeypatch):
    ravi = reg(client, "Ravi")
    vol = reg(client, "Volunteer Meena", role="volunteer")
    other_vol = reg(client, "Volunteer Far", village=V(1), role="volunteer")
    with session_scope() as s:
        s.get(Person, vol["id"]).push_token = "ExponentPushToken[meena]"
    pushes = []

    async def fake_push(tokens, title, body, data=None, **kw):
        pushes.append((tokens, body))
        return len(tokens)

    monkeypatch.setattr(push, "send_push", fake_push)
    t = ravi["token"]
    asha, bala, gopal = add_dep(client, t, "Asha", 8), add_dep(client, t, "Bala", 5), add_dep(client, t, "Gopal", 70, "grandparent")
    aid = make_alert()
    give_delivery(aid, ravi["id"])

    # before anyone answers
    assert set(labels(household_of(client, t)).values()) == {household.UNCONFIRMED}

    # Ravi marks himself safe: dependants stay unconfirmed
    r = client.post("/api/me/safety", json={"subject": "self", "status": "safe"}, headers=bearer(t))
    assert r.status_code == 200 and r.json()["status"]["label"] == household.SELF_SAFE
    assert labels(household_of(client, t)) == {"Ravi": household.SELF_SAFE, "Asha": household.UNCONFIRMED, "Bala": household.UNCONFIRMED, "Gopal": household.UNCONFIRMED}

    # one child confirmed safe, the other reported as needing help
    r = client.post("/api/me/safety", json={"subject": asha["id"], "status": "safe"}, headers=bearer(t))
    assert r.json()["status"]["label"] == household.HOUSEHOLD_SAFE and r.json()["status"]["verification"] == "household_reported"
    r = client.post("/api/me/safety", json={"subject": bala["id"], "status": "help"}, headers=bearer(t))
    assert r.json()["status"]["label"] == household.NEED_HELP
    view = household_of(client, t)
    assert labels(view) == {"Ravi": household.SELF_SAFE, "Asha": household.HOUSEHOLD_SAFE, "Bala": household.NEED_HELP, "Gopal": household.UNCONFIRMED}
    assert view["dependants"][1]["status"]["reported_by_person_id"] == ravi["id"]  # who said so is on the record

    # the help request reached the volunteer's phone (and only the volunteer of THIS village)
    assert pushes and "Bala needs help" in pushes[-1][1] and "ExponentPushToken[meena]" in pushes[-1][0][0]
    # the volunteer's household view: every individual
    h = client.get("/api/households", params={"village_id": V()}, headers=bearer(vol["token"])).json()
    mine = next(x for x in h["households"] if x["owner_id"] == ravi["id"])
    assert [(p["name"], p["status"]["label"]) for p in mine["people"]] == [("Ravi", household.SELF_SAFE), ("Asha", household.HOUSEHOLD_SAFE), ("Bala", household.NEED_HELP), ("Gopal", household.UNCONFIRMED)]
    assert mine["unresolved"] is True and h["counts"]["need_help"] >= 1
    assert h["households"][0]["owner_id"] == ravi["id"]  # a household with someone needing help comes first
    # the Boss counts individuals and keeps the four kinds of status apart
    b = client.get("/api/ops/individuals", params={"village_id": V()}, headers=OP).json()
    assert b["totals"]["dependants"] == 3 and b["totals"]["people_covered"] >= 4
    inc = b["incident"]
    assert (inc["self_reported_safe"], inc["reported_safe_by_household"], inc["need_help"], inc["unconfirmed"], inc["verified_safe"], inc["verified_needs_help"]) == (1, 1, 1, 1, 0, 0)
    assert any(x["owner_id"] == ravi["id"] for x in b["unresolved_households"])
    # another village's volunteer sees nothing of this
    assert client.get("/api/households", params={"village_id": V()}, headers=bearer(other_vol["token"])).status_code == 403


def test_the_family_button_confirms_several_dependants_one_record_each(client):
    ravi = reg(client, "Ravi")
    t = ravi["token"]
    d1, d2, d3 = add_dep(client, t, "A", 8), add_dep(client, t, "B", 6), add_dep(client, t, "C", 3)
    aid = make_alert()
    r = client.post("/api/me/safety/family", json={"ids": [d1["id"], d3["id"]]}, headers=bearer(t))
    assert [x["id"] for x in r.json()["recorded"]] == [d1["id"], d3["id"]]
    v = labels(household_of(client, t))
    assert (v["A"], v["B"], v["C"]) == (household.HOUSEHOLD_SAFE, household.UNCONFIRMED, household.HOUSEHOLD_SAFE) and v["Ravi"] == household.UNCONFIRMED
    assert client.post("/api/me/safety/family", json={"all": True}, headers=bearer(t)).status_code == 200
    with session_scope() as s:
        assert s.scalar(select(SafetyRecord).where(SafetyRecord.subject_id == d2["id"], SafetyRecord.alert_id == aid)).verification == "household_reported"
    assert client.post("/api/me/safety/family", json={}, headers=bearer(t)).status_code == 422


def test_no_alert_means_no_safety_report(client):
    ravi = reg(client, "Ravi", village=V(2))  # no alert in this village
    add_dep(client, ravi["token"], "A", 8)
    assert client.post("/api/me/safety", json={"subject": "self", "status": "safe"}, headers=bearer(ravi["token"])).status_code == 409
    assert household_of(client, ravi["token"])["incident"] is None


# ------------------------------------------------------------------------------------------ SMS: scenarios B, C, D
def sms_household(client, extra_deps=("Asha", "Bala", "Gopal"), phone=None, village=None):
    ravi = reg(client, "Ravi", village=village, phone=phone or PHONE(), channels=["app"])
    for i, n in enumerate(extra_deps):
        add_dep(client, ravi["token"], n, 8 - i)
    return ravi


def say(core, text, mid=None, phone=None):
    return run(sms_flow.handle_inbound(core, phone or PHONE(), text, mid))


def test_scenario_b_basic_phone_reply_1_marks_only_ravi(client, core):
    ravi = sms_household(client)
    aid = make_alert()
    give_delivery(aid, ravi["id"])
    reply = say(core, "1")
    assert "YOU are safe" in reply and "reply 3" in reply
    v = labels(household_of(client, ravi["token"]))
    assert v == {"Ravi": household.SELF_SAFE, "Asha": household.UNCONFIRMED, "Bala": household.UNCONFIRMED, "Gopal": household.UNCONFIRMED}
    # then the family is confirmed one by one: "3", then the numbers
    menu = say(core, "3")
    assert "1 - Asha" in menu and "2 - Bala" in menu and "3 - Gopal" in menu
    done = say(core, "1 3")
    assert "Asha, Gopal" in done and "Not yet confirmed: Bala" in done
    v = labels(household_of(client, ravi["token"]))
    assert (v["Asha"], v["Bala"], v["Gopal"]) == (household.HOUSEHOLD_SAFE, household.UNCONFIRMED, household.HOUSEHOLD_SAFE)  # reported by Ravi, not verified
    with session_scope() as s:
        r = s.scalar(select(SafetyRecord).where(SafetyRecord.source == "sms", SafetyRecord.verification == "household_reported", SafetyRecord.household_owner_id == ravi["id"]))
        assert r.reported_by_person_id == ravi["id"] and r.household_owner_id == ravi["id"]


def test_family_safe_all_records_each_dependant_individually(client, core):
    ravi = sms_household(client)
    make_alert()
    say(core, "3")
    reply = say(core, "ALL")
    assert "Asha, Bala, Gopal" in reply and "Not yet" not in reply
    with session_scope() as s:
        assert len(list(s.scalars(select(SafetyRecord).where(SafetyRecord.subject_type == "dependant", SafetyRecord.household_owner_id == ravi["id"])))) == 3


def test_scenario_c_reply_4_then_pick_one_dependant_who_needs_help(client, core, monkeypatch):
    ravi = sms_household(client)
    vol = reg(client, "Volunteer Meena", role="volunteer")
    notified = []

    async def fake_notify(core_, village_id, text, data):
        notified.append((village_id, text))
        return 1

    monkeypatch.setattr(household, "notify_volunteers", fake_notify)
    make_alert()
    menu = say(core, "4")
    assert "Which family member needs help" in menu and "2 - Bala" in menu
    reply = say(core, "2")
    assert "Help request recorded for Bala" in reply
    v = labels(household_of(client, ravi["token"]))
    assert v["Bala"] == household.NEED_HELP and v["Asha"] == household.UNCONFIRMED and v["Ravi"] == household.UNCONFIRMED
    assert notified and "Bala needs help" in notified[-1][1] and notified[-1][0] == V()  # the volunteer and the Boss's feed
    assert vol["id"]


def test_reply_2_alone_marks_the_holder_and_alerts_volunteers(client, core, monkeypatch):
    ravi = sms_household(client)
    aid = make_alert()
    give_delivery(aid, ravi["id"])
    notified = []

    async def fake_notify(core_, village_id, text, data):
        notified.append(text)
        return 1

    monkeypatch.setattr(household, "notify_volunteers", fake_notify)
    assert "Help request recorded" in say(core, "2")
    assert labels(household_of(client, ravi["token"]))["Ravi"] == household.NEED_HELP
    assert notified and "Ravi needs help" in notified[-1]


def test_scenario_d_no_response_everyone_stays_unconfirmed_and_the_volunteer_can_find_them(client, core):
    ravi = sms_household(client)
    vol = reg(client, "Volunteer Meena", role="volunteer")
    make_alert()
    v = labels(household_of(client, ravi["token"]))
    assert set(v.values()) == {household.UNCONFIRMED}
    h = client.get("/api/households", params={"village_id": V(), "status": "unconfirmed"}, headers=bearer(vol["token"])).json()
    assert any(x["owner_id"] == ravi["id"] and x["unresolved"] for x in h["households"])
    assert h["counts"]["unconfirmed"] >= 4


def test_sms_safeguards_dedupe_expiry_bad_input_ambiguity_and_other_peoples_dependants(client, core):
    ravi = sms_household(client)
    other = reg(client, "Other", phone="+919812345678", channels=["app"])  # not approved: its SMS never reaches the flow, but a number can be shared
    aid = make_alert()
    # duplicate webhook: answered again, processed once
    say(core, "3", "SM1")
    first = say(core, "1", "SM2")
    again = say(core, "1", "SM2")
    assert first == again
    with session_scope() as s:
        assert len(list(s.scalars(select(SafetyRecord).where(SafetyRecord.subject_type == "dependant", SafetyRecord.household_owner_id == ravi["id"])))) == 1
        assert len(list(s.scalars(select(SmsInbox).where(SmsInbox.message_id == "SM2")))) == 1
    # a number outside the menu is refused and nothing is recorded
    say(core, "4", "SM3")
    assert "not one of the numbers" in say(core, "9", "SM4")
    assert "not one of the numbers" in say(core, "1 2 3 4", "SM5")  # one person only
    with session_scope() as s:
        before = len(list(s.scalars(select(SafetyRecord).where(SafetyRecord.village_id == V()))))
    say(core, "0", "SM6")  # cancel
    with session_scope() as s:
        assert len(list(s.scalars(select(SafetyRecord).where(SafetyRecord.village_id == V())))) == before
    assert "did not understand" in say(core, "0", "SM7")  # no menu is open any more
    # unclear text gets the menu again
    assert "Reply 1" in say(core, "banana", "SM9")
    # an expired menu is not honoured: "1" is then the holder's own answer, not "Asha"
    say(core, "3", "SM10")
    with session_scope() as s:
        for row in s.scalars(select(SmsSession).where(SmsSession.closed.is_(False))):
            row.expires_at = datetime.utcnow() - timedelta(minutes=1)
    give_delivery(aid, ravi["id"])
    assert "YOU are safe" in say(core, "1", "SM11")
    # an unknown number
    assert "not registered" in say(core, "1", "SM12", phone="+919000011111")
    assert other["id"]


def test_two_accounts_on_one_phone_are_never_guessed(client, core):
    sms_household(client)
    reg(client, "Twin", phone=PHONE(), channels=["app"])
    make_alert()
    assert "more than one" in say(core, "1")
    with session_scope() as s:
        assert s.scalar(select(SafetyRecord).where(SafetyRecord.village_id == V())) is None


def test_a_menu_is_tied_to_the_alert_it_was_sent_for(client, core):
    ravi = sms_household(client)
    first = make_alert(status="active")
    say(core, "3", "A1")
    with session_scope() as s:
        s.get(Alert, first).status = "cleared"
    second = make_alert(status="active")  # a newer incident starts while the menu is open
    say(core, "1", "A2")
    with session_scope() as s:
        r = s.scalar(select(SafetyRecord).where(SafetyRecord.subject_type == "dependant", SafetyRecord.household_owner_id == ravi["id"]))
        assert r.alert_id == first != second
    assert ravi["id"]


def test_outbound_alert_sms_carries_the_reply_menu_only_when_there_is_family(client, core, monkeypatch):
    monkeypatch.setattr(settings, "twilio_sid", "ACtest")
    monkeypatch.setattr(settings, "twilio_token", "tok")
    monkeypatch.setattr(settings, "twilio_from", "+15550001111")
    sent = []

    def handler(req):
        sent.append({k: v[0] for k, v in parse_qs(req.content.decode()).items()})
        return httpx.Response(201, json={"sid": f"SM{len(sent)}"})

    real = httpx.AsyncClient
    monkeypatch.setattr(twilio, "httpx", SimpleNamespace(AsyncClient=lambda *a, **k: real(*a, **{**k, "transport": httpx.MockTransport(handler)})))
    ravi = reg(client, "Ravi", phone=PHONE(), channels=["app"])
    with session_scope() as s:
        assert "sms" in s.get(Person, ravi["id"]).channel_list
    aid = make_alert()
    for with_family in (False, True):
        if with_family:
            add_dep(client, ravi["token"], "Asha", 8)
        sent.clear()
        run(core.fan_out(V(), aid, "warning", 20))
        while not core.queue.empty():
            run(core.dispatch(core.queue.get_nowait()))
        texts = [m.get("Body", "") for m in sent if m.get("To") == PHONE() and m.get("Body", "").startswith("MINCHU ALERT")]
        assert texts, sent
        t = texts[-1]
        assert "1 - I AM SAFE" in t and "2 - I NEED HELP" in t
        assert ("3 - FAMILY MEMBERS ARE SAFE" in t and "4 - A FAMILY MEMBER NEEDS HELP" in t) is with_family


def test_with_no_provider_nothing_pretends_to_send_an_sms(monkeypatch):
    monkeypatch.setattr(settings, "twilio_sid", "")
    assert sms.provider() is None


def test_the_sms_webhook_checks_the_provider_signature_and_dedupes(client, core, monkeypatch):
    monkeypatch.setattr(settings, "twilio_sid", "ACtest")
    monkeypatch.setattr(settings, "twilio_token", "tok")
    monkeypatch.setattr(settings, "twilio_from", "+15550001111")
    monkeypatch.setattr(settings, "twilio_validate", True)
    monkeypatch.setattr(settings, "public_base_url", "https://minchu.example")
    ravi = sms_household(client)
    from minchu import api

    aid = make_alert()
    give_delivery(aid, ravi["id"])
    params = {"From": PHONE(), "Body": "1", "MessageSid": "SMWEBHOOK1"}
    url = settings.public_base_url + "/twilio/sms"
    assert client.post("/twilio/sms", data=params).status_code == 403  # no signature
    sig = twilio.signature(url, params, settings.twilio_token)
    r1 = client.post("/twilio/sms", data=params, headers={"X-Twilio-Signature": sig})
    r2 = client.post("/twilio/sms", data=params, headers={"X-Twilio-Signature": sig})
    assert r1.status_code == r2.status_code == 200 and "YOU are safe" in r1.text and r1.text == r2.text
    with session_scope() as s:
        assert len(list(s.scalars(select(SafetyRecord).where(SafetyRecord.subject_type == "person", SafetyRecord.subject_id == ravi["id"])))) == 1
    assert api.core is not None


# ------------------------------------------------------------------------------------------ Scenario E: security
def test_scenario_e_nobody_can_reach_another_households_dependants(client):
    ravi, mala = reg(client, "Ravi"), reg(client, "Mala")
    secret = add_dep(client, ravi["token"], "Ravi's Child", 7, notes="asthma")
    mine = add_dep(client, mala["token"], "Mala's Child", 7)
    make_alert()
    m = bearer(mala["token"])
    assert client.patch(f"/api/me/dependants/{secret['id']}", json={"name": "Hacked"}, headers=m).status_code == 404
    assert client.delete(f"/api/me/dependants/{secret['id']}", headers=m).status_code == 404
    assert client.post("/api/me/safety", json={"subject": secret["id"], "status": "safe"}, headers=m).status_code == 404
    assert client.post("/api/me/safety/family", json={"ids": [secret["id"], mine["id"]]}, headers=m).status_code == 404  # all or nothing
    assert client.get(f"/api/dependants/{secret['id']}/history", headers=m).status_code == 403
    assert "Ravi's Child" not in client.get("/api/me/household", headers=m).text
    with session_scope() as s:
        assert s.scalar(select(SafetyRecord).where(SafetyRecord.subject_id == mine["id"])) is None  # the all-or-nothing call recorded nothing
        assert s.get(Dependant, secret["id"]).name == "Ravi's Child"
    # not signed in, a farmer, and the wrong village's volunteer
    assert client.get("/api/me/household").status_code == 401
    assert client.post("/api/me/dependants", json={"name": "X", "age_years": 4}).status_code == 401
    assert client.get("/api/households", params={"village_id": V()}).status_code in (401, 422)
    assert client.get("/api/households", params={"village_id": V()}, headers=m).status_code == 403
    far = reg(client, "Far Volunteer", village=V(2), role="volunteer")
    for url in (f"/api/households?village_id={V()}", f"/api/dependants/{secret['id']}/history"):
        assert client.get(url, headers=bearer(far["token"])).status_code == 403
    assert client.post(f"/api/dependants/{secret['id']}/verify", json={"status": "safe"}, headers=bearer(far["token"])).status_code == 403
    assert client.get("/api/ops/individuals", headers=m).status_code == 401
    assert client.get("/api/audit", headers=bearer(far["token"])).status_code == 401
    assert client.get("/api/ops/individuals", headers=OP).status_code == 200


# ------------------------------------------------------------------------------------------ Scenario F: volunteer verification
def test_scenario_f_volunteer_verification_keeps_the_household_claim_on_record(client):
    ravi = reg(client, "Ravi")
    vol = reg(client, "Volunteer Meena", role="volunteer")
    kid = add_dep(client, ravi["token"], "Asha", 8)
    aid = make_alert()
    client.post("/api/me/safety", json={"subject": kid["id"], "status": "safe"}, headers=bearer(ravi["token"]))
    v = client.post(f"/api/dependants/{kid['id']}/verify", json={"status": "safe", "note": "seen at the school shelter"}, headers=bearer(vol["token"])).json()
    assert v["status"]["label"] == household.VERIFIED_SAFE and v["status"]["verification"] == "volunteer_verified"
    assert v["status"]["reported_label"] == household.HOUSEHOLD_SAFE  # the household's claim is still there
    hist = client.get(f"/api/dependants/{kid['id']}/history", headers=bearer(vol["token"])).json()["records"]
    assert [(r["verification"], r["status"]) for r in hist] == [("volunteer_verified", "safe"), ("household_reported", "safe")]
    # the household later says "help": a later alarm is not hidden
    client.post("/api/me/safety", json={"subject": kid["id"], "status": "help"}, headers=bearer(ravi["token"]))
    assert household_of(client, ravi["token"])["dependants"][0]["status"]["label"] == household.NEED_HELP
    # the volunteer finds a real problem: only a volunteer can clear it
    client.post(f"/api/dependants/{kid['id']}/verify", json={"status": "help"}, headers=bearer(vol["token"]))
    client.post("/api/me/safety", json={"subject": kid["id"], "status": "safe"}, headers=bearer(ravi["token"]))
    assert household_of(client, ravi["token"])["dependants"][0]["status"]["label"] == household.VERIFIED_HELP
    # notes, assistance, escalation to the Boss
    n = client.post("/api/field-notes", json={"subject_type": "dependant", "subject_id": kid["id"], "kind": "assistance", "text": "took her to the health centre"}, headers=bearer(vol["token"]))
    assert n.status_code == 200
    e = client.post("/api/field-notes", json={"subject_type": "dependant", "subject_id": kid["id"], "kind": "escalation", "text": "needs an ambulance"}, headers=bearer(vol["token"]))
    assert e.status_code == 200
    notes = client.get("/api/field-notes", params={"subject_type": "dependant", "subject_id": kid["id"]}, headers=bearer(vol["token"])).json()
    assert [x["kind"] for x in notes] == ["escalation", "assistance"]
    # a volunteer can also verify an account holder
    client.post(f"/api/people/{ravi['id']}/verify", json={"status": "safe"}, headers=bearer(vol["token"]))
    assert household_of(client, ravi["token"])["owner"]["status"]["label"] == household.VERIFIED_SAFE
    # the Boss sees verified figures separately from reported ones, and the audit trail has every step
    inc = client.get("/api/ops/individuals", params={"village_id": V()}, headers=OP).json()["incident"]
    assert inc["verified_needs_help"] == 1 and inc["verified_safe"] == 1 and inc["self_reported_safe"] == 0
    actions = {x["action"] for x in client.get("/api/audit", headers=OP).json()}
    assert {"dependant.create", "safety.record", "note.assistance", "note.escalation"} <= actions
    assert aid


# ------------------------------------------------------------------------------------------ removal and transfer safeguards
def test_removal_is_guarded_during_a_live_alert_and_history_survives(client):
    ravi = reg(client, "Ravi")
    t = ravi["token"]
    kid, nan = add_dep(client, t, "Asha", 8), add_dep(client, t, "Nani", 75, "grandparent")
    aid = make_alert()
    client.post("/api/me/safety", json={"subject": nan["id"], "status": "help"}, headers=bearer(t))
    r = client.delete(f"/api/me/dependants/{nan['id']}", params={"confirm": "true"}, headers=bearer(t))
    assert r.status_code == 409 and "needing help" in r.json()["detail"]  # a live help request cannot be hidden by removing the person
    assert client.delete(f"/api/me/dependants/{kid['id']}", headers=bearer(t)).status_code == 409  # needs an explicit confirm during an alert
    assert client.delete(f"/api/me/dependants/{kid['id']}", params={"confirm": "true", "reason": "moved away"}, headers=bearer(t)).status_code == 200
    with session_scope() as s:
        assert s.get(Dependant, kid["id"]).removed_reason == "moved away"
    assert client.get(f"/api/dependants/{kid['id']}/history", headers=OP).status_code == 200
    assert aid


def test_transfer_between_households_is_boss_only_and_keeps_the_history(client):
    ravi, mala = reg(client, "Ravi"), reg(client, "Mala")
    kid = add_dep(client, ravi["token"], "Asha", 8)
    aid = make_alert()
    client.post("/api/me/safety", json={"subject": kid["id"], "status": "safe"}, headers=bearer(ravi["token"]))
    assert client.post(f"/api/dependants/{kid['id']}/transfer", json={"to_owner_person_id": mala["id"]}, headers=bearer(ravi["token"])).status_code == 401
    assert client.post(f"/api/dependants/{kid['id']}/transfer", json={"to_owner_person_id": mala["id"]}, headers=OP).status_code == 200
    assert [d["name"] for d in household_of(client, mala["token"])["dependants"]] == ["Asha"]
    assert household_of(client, ravi["token"])["dependants"] == []
    client.post("/api/me/safety", json={"subject": kid["id"], "status": "safe"}, headers=bearer(mala["token"]))
    recs = client.get(f"/api/dependants/{kid['id']}/history", headers=OP).json()["records"]
    assert [r["household_owner_id"] for r in recs] == [mala["id"], ravi["id"]]  # each record knows which household it was filed under
    assert client.get(f"/api/dependants/{kid['id']}/history", headers=bearer(ravi["token"])).status_code == 403  # no longer theirs
    assert aid


def test_boss_drill_down_counts_individuals_not_accounts(client):
    a, b = reg(client, "Ravi"), reg(client, "Solo")
    add_dep(client, a["token"], "K1", 4)
    add_dep(client, a["token"], "K2", 6)
    make_alert()
    s = client.get("/api/ops/individuals", headers=OP).json()
    assert s["level"] == "district" and s["totals"]["dependants"] >= 2
    row = next(g for g in s["groups"] if g["name"] == "Raichur")
    assert row["people_covered"] == row["registered_villagers"] + row["dependants"]
    taluk = client.get("/api/ops/individuals", params={"district": "Raichur"}, headers=OP).json()
    assert taluk["level"] == "taluk" and taluk["groups"]
    vill = client.get("/api/ops/individuals", params={"village_id": V()}, headers=OP).json()
    assert vill["level"] == "household" and any(h["owner_id"] == a["id"] and len(h["people"]) == 3 for h in vill["households"])
    inc = vill["incident"]
    assert inc["individuals_in_incident"] == inc["unconfirmed"] + inc["need_help"] + inc["self_reported_safe"] + inc["reported_safe_by_household"] + inc["verified_safe"] + inc["verified_needs_help"]
    assert b["id"]
