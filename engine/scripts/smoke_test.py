"""Live smoke test against a running engine: python scripts/smoke_test.py [http://127.0.0.1:8000]
Exercises every API, a full storm, the demo phone call over WebSocket, press-1, beacons, report.
Note: it writes a test person / field report; reset with `rm var/minchu.db` before a demo."""
import asyncio
import json
import sys
import time

import httpx
import websockets

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000"
WS = BASE.replace("http", "ws") + "/ws"
ok = 0
fail = 0


def check(name, cond, extra=""):
    global ok, fail
    if cond:
        ok += 1
        print(f"  PASS {name} {extra}")
    else:
        fail += 1
        print(f"  FAIL {name} {extra}")


async def main():
    async with httpx.AsyncClient(base_url=BASE, timeout=60) as c:
        print("== meta")
        h = (await c.get("/api/health")).json()
        check("health", h["ok"], f"villages={h['villages']}")
        cfg = (await c.get("/api/config")).json()
        check("config scenarios", len(cfg["scenarios"]) == 3)
        check("demo person", cfg["demo_person_id"] is not None)
        vil = (await c.get("/api/villages")).json()
        check("villages list", len(vil["rows"]) == h["villages"])
        reg = (await c.get("/api/region")).json()
        check("region taluks", len(reg["taluks"]) > 0)
        st = (await c.get("/api/state")).json()
        check("state snapshot", st["type"] == "snapshot" and "grid" in st)

        demo_id = cfg["demo_person_id"]
        demo = (await c.get(f"/api/people/{demo_id}")).json()
        vid = demo["village_id"]
        vd = (await c.get(f"/api/villages/{vid}")).json()
        check("village detail", vd["id"] == vid and "shelter_text" in vd, vd["name"])

        print("== preview + TTS (gTTS)")
        pv = (await c.post("/api/preview", json={"village_id": vid, "level": "warning", "eta": 22, "lang": "kn"})).json()
        check("preview kannada text", "ನಿಮಿಷ" in pv["text"], pv["text"][:60])
        check("preview audio", bool(pv["audio_url"]), f"tts={pv['tts']}")
        if pv["audio_url"]:
            a = await c.get(pv["audio_url"])
            check("audio served", a.status_code == 200 and len(a.content) > 2000, f"{len(a.content)} bytes")

        print("== storm + phone call over websocket")
        await c.post("/api/sim/reset")
        async with websockets.connect(f"{WS}?topics=phone:{demo_id},dashboard") as ws:
            r = await c.post("/api/sim/start", json={"scenario": "raichur_squall", "speed": 30})
            check("scenario start", r.status_code == 200)
            call = None
            snaps = 0
            levels_seen = set()
            t0 = time.time()
            while time.time() - t0 < 90:
                msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=30))
                if msg["type"] == "snapshot":
                    snaps += 1
                    for row in msg["levels"]:
                        levels_seen.add(row[1])
                if msg["type"] == "call":
                    call = msg
                    break
            check("snapshots streaming", snaps > 3, f"{snaps} snapshots")
            check("demo phone rang", call is not None, f"after {time.time() - t0:.0f}s")
            if call:
                check("call is kannada", call["lang"] == "kn" and "1" in call["text"], call["text"][:70])
                check("call has audio", bool(call.get("audio_url")))
                await c.post(f"/api/deliveries/{call['delivery_id']}/answer")
                rr = (await c.post(f"/api/deliveries/{call['delivery_id']}/respond", json={"digit": "1", "via": "e2e"})).json()
                check("press 1 reply", rr["reply"] and "ಧನ್ಯವಾದ" in rr["reply"], rr["reply"][:40] if rr["reply"] else "")
                # delivery update arrives on the phone topic
                got = False
                t1 = time.time()
                while time.time() - t1 < 10:
                    m = json.loads(await asyncio.wait_for(ws.recv(), timeout=10))
                    if m["type"] == "delivery" and m["delivery"]["id"] == call["delivery_id"] and m["delivery"]["status"] == "confirmed":
                        got = True
                        break
                check("confirmed pushed over ws", got)

        print("== during storm")
        await asyncio.sleep(4)
        s = (await c.get("/api/stats")).json()
        check("people alerted", s["live"]["people"]["alerted"] > 0, json.dumps(s["live"]["people"]))
        co = (await c.get("/api/checkon")).json()
        check("checkon list", "items" in co, json.dumps(co["counts"]))
        if co["items"]:
            it = co["items"][0]
            m = await c.post("/api/checkon/mark", json={"alert_id": it["alert_id"], "person_id": it["person"]["id"], "outcome": "safe", "by": "e2e-volunteer"})
            check("volunteer mark safe", m.status_code == 200)
        al = (await c.get("/api/alerts?active=true")).json()
        check("active alerts", len(al) > 0, f"{len(al)} active")
        ad = (await c.get(f"/api/alerts/{al[0]['id']}")).json()
        check("alert detail deliveries", len(ad["deliveries"]) > 0)
        b = (await c.get("/api/beacons")).json()
        check("beacons", len(b) > 0)
        bs = (await c.get("/api/beacons/BCN-DEMO/state")).json()
        check("beacon state", bs["level"] in {"clear", "watch", "warning", "danger", "all_clear"}, bs["level"])
        hb = await c.post("/api/beacons/BCN-DEMO/heartbeat", json={"battery": 3.9, "firmware": "e2e"})
        check("beacon heartbeat", hb.status_code == 200)
        br = (await c.post("/api/brief")).json()
        check("situation brief", "**Situation**" in br["brief"] or len(br["brief"]) > 50, f"ai={br['ai']}")
        p = await c.post("/api/people", json={"name": "E2E Tester", "village_id": vid, "phone": "9876543210", "channels": ["voice", "sms"]})
        check("register person", p.status_code == 200 and p.json()["phone"].startswith("+91"))
        fr = await c.post("/api/reports", json={"kind": "strike", "note": "tree hit near school", "person_id": cfg["demo_volunteer_id"]})
        check("field report", fr.status_code == 200)
        ta = await c.post("/api/test-alert", json={"person_id": demo_id})
        check("test alert", ta.status_code == 200)
        bad = await c.post("/api/test-alert", json={"person_id": 1})
        check("synthetic cannot get real alert", bad.status_code == 400)

        print("== fast-forward to all-clear + report")
        await c.post("/api/sim/speed", json={"speed": 120})
        t0 = time.time()
        storm = None
        while time.time() - t0 < 150:
            await asyncio.sleep(5)
            storms = (await c.get("/api/storms")).json()
            if storms and storms[0]["ended_at"] and storms[0]["summary_md"]:
                storm = storms[0]
                break
        check("storm report written", storm is not None)
        if storm:
            stx = storm["stats"]
            check(
                "report stats",
                stx["people_alerted"] > 0 and stx["confirmed_safe"] > 0,
                f"alerted={stx['people_alerted']} safe={stx['confirmed_safe']} help={stx['help_requests']} lead={stx['median_lead_time_min']}",
            )
        st = (await c.get("/api/state")).json()
        check("state cleared after storm", not st["cells"] and not st["scenario"])
        await c.post("/api/sim/speed", json={"speed": 12})
    print(f"\n{ok} passed, {fail} failed")
    sys.exit(1 if fail else 0)


asyncio.run(main())
