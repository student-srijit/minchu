# ⚡ Minchu · ಮಿಂಚು
### The lightning warning that reaches the field

Lightning killed **2,558 people in India in 2023**, about 40% of all deaths from natural forces and more than any other natural hazard (NCRB, *Accidental Deaths & Suicides in India 2023*). India can already detect lightning: Karnataka has a sensor network and the Sidilu app, and IMD runs Damini. The gap is the **last mile**. Those are smartphone apps that show text. The people who die are farmers, labourers and shepherds in open fields with **keypad phones**. Many can't read, and none of them open apps.

**Minchu** gets the warning to them and **checks that it arrived**:

1. **Detect.** Track thunderstorm cells (live Open-Meteo data or a sensor feed) and project each one 75 minutes ahead along its steering wind.
2. **Decide.** Give every village an ETA. **Watch** (≤60 min) goes to volunteers and lights beacons amber. **Warning** (≤30 min) calls everyone. **Danger** means strikes within 10 km.
3. **Reach.** A **voice call in Kannada** (or Hindi or Telugu) names the village's nearest pucca building and its direction (*"Government Hospital Jawalagera, 350 m south-east"*). SMS, Telegram and WhatsApp go out too, and a **₹400 ESP32 siren** warns people without phones.
4. **Confirm.** **Press 1 if safe, 2 for help.** No answer after 3 tries puts the person on the **village volunteer's check-on list**.
5. **All clear** after 30 quiet minutes (the 30-30 rule), followed by an automatic **post-storm report** for the district office.

> Designed around one person: **Basamma, 46**, a cotton farmer in Jawalagera (Sindhanur taluk) with a ₹1,200 keypad phone.

---

## Download the app (Android)

<p align="center">
  <a href="https://github.com/student-srijit/minchu/releases/latest/download/MinchuMitra.apk">
    <img src="docs/qr-apk-card.png" alt="Scan to install Minchu Mitra for Android" width="300">
  </a>
</p>

Scan the code with your phone camera, or [**download MinchuMitra.apk**](https://github.com/student-srijit/minchu/releases/latest/download/MinchuMitra.apk) (29 MB, Android 7.0+, 64-bit ARM), then open it and allow "Install unknown apps". It connects to the live engine by itself, keeps working offline, and has an on-device **demo mode** for trying it with no internet. All releases: [Releases](https://github.com/student-srijit/minchu/releases).

---

## What's in this repo

| Path | What |
|---|---|
| [`engine/`](engine/) | **FastAPI engine** (Python): storm tracking, nowcasting, the alert decisions, delivery to every channel with retries and escalation, the Twilio IVR, the Telegram bot, Claude and Sarvam integration, WebSocket realtime, and a SQLite or Postgres database. 56 tests. |
| [`web/`](web/) | **Next.js 16 command centre**: live map (1,490 real villages, storm cells, 60-minute threat cones, animated lightning), KPIs, AI situation brief, live feed, check-on list, village drawer with a Kannada call preview, **phone simulator**, beacon pages, analytics, storm reports, QR join page, integration status. |
| [`mobile/`](mobile/) | **Expo app "Minchu Mitra"** (offline-first, builds to an APK): volunteer mode (village status, storm radar, check-on list, register villagers, field reports) and farmer mode (big voice-first "I'm safe" screen). Connects to the cloud by itself, keeps working with no internet (saved data, bundled villages, on-phone voice, actions queued and sent later), signs people in with a personal code, and has an offline Kannada safety guide. |
| [`firmware/`](firmware/) | **ESP32 village beacon**: siren plus red/amber/green light, HTTP polling or MQTT. |
| [`data/storm-history/`](data/storm-history/) | **Dataset:** hourly thunderstorm indicators for the 20 taluks of Raichur, Yadgir and Koppal (Oct 2025 to Nov 2026, from Open-Meteo). Model-derived, not observed strikes; the [data card](data/storm-history/README.md) lists the limits. Rebuild with `engine/scripts/build_storm_history.py`. |
| [`docs/`](docs/) | [Demo script](docs/DEMO.md) · [Pitch & judge Q&A](docs/PITCH.md) · [Architecture](docs/ARCHITECTURE.md) · [**Deploy to Render**](docs/DEPLOY.md) |

**Live website:** https://minchu-web.onrender.com (static, always instant). **Engine (API behind it):** https://minchu-engine.onrender.com (free tier: it sleeps when idle, so open `/api/health` a minute before a demo). Deploy notes in [docs/DEPLOY.md](docs/DEPLOY.md).

## Quick start (no keys needed)

**Prerequisites:** Python 3.11+, Node 20.9+.

```powershell
# Windows, from the repo root - installs deps on first run, starts both servers
.\dev.ps1
```
```bash
# macOS / Linux / Git Bash
./dev.sh
```

Or run each server by hand:

```bash
cd engine && python -m venv .venv && .venv/Scripts/pip install -r requirements.txt   # (bin/pip on mac/linux)
.venv/Scripts/python -m uvicorn minchu.main:app --host 0.0.0.0 --port 8000
cd web && npm install && npm run dev            # http://localhost:3000
```

By default the engine runs **live**, the way it is deployed:

- **Real weather** over Raichur, Yadgir and Koppal (Open-Meteo, with MET Norway as an automatic fallback), real OpenStreetMap villages and shelters, and **only people who actually register** (the Telegram bot, the Android app, volunteers). Nothing is pre-filled.
- The dashboard honestly shows "no thunderstorm" until one is detected.
- The operator can run a **Drill** (needs the admin token): a simulated storm over the real registered people. Every message it sends is prefixed *"DRILL: this is a practice alert, not real lightning"* (in Kannada, Hindi, Telugu or English), so a drill can never be mistaken for a real warning.

**Full simulation for development** (never in production): `MINCHU_SEED_DEMO=1 MINCHU_MODE=sim` also creates about 14k fake villagers and demo people, so you can run a whole storm on one laptop:

1. Open **http://localhost:3000/dashboard** and press **Start storm** (Sindhanur–Manvi–Raichur squall line).
2. Open **http://localhost:3000/phone** and tap **Switch on**. When the storm is about 30 minutes from the demo village, the phone **rings in Kannada**. Press **1**.
3. Watch villages turn amber → orange → red, lightning flash, people confirm safe, help requests appear, and volunteers get check-on lists. The all-clear and the post-storm report follow.

The first boot seeds the database from `engine/minchu/data/region.json`: the OpenStreetMap villages and shelters (and one beacon page per taluk). With `MINCHU_SEED_DEMO=1` it also adds about 14k **simulated** registered villagers. Simulated people have `SIM-` numbers and are never actually dialled. To rebuild the dataset: `cd engine && python -m scripts.build_dataset`.

## Turn on real channels (all optional, all free or free-trial)

Copy `engine/.env.example` to `engine/.env`. Each key switches on one integration, and **Integrations** in the web app shows what's live.

| Service | Key | What it adds |
|---|---|---|
| **OpenStreetMap** (Overpass) | – | Real villages, taluks and named shelters (bundled) |
| **Open-Meteo** | – | Live thunderstorm detection (`Go live`) and the weather strip |
| **Claude** | `ANTHROPIC_API_KEY` | Personalised alert wording (checked against the safety template), situation briefs, post-storm reports |
| **Sarvam AI** | `SARVAM_API_KEY` | Natural Kannada/Hindi/Telugu voice; speech-to-text. **gTTS** is the free fallback voice |
| **Twilio** | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` (+ `PUBLIC_BASE_URL`) | Real voice calls with keypress capture, SMS (reply 1/2), helpline |
| **WhatsApp** (Twilio sandbox) | `TWILIO_WHATSAPP_FROM` | WhatsApp alerts with the voice note |
| **Telegram** | `TELEGRAM_BOT_TOKEN` | Free self-registration bot: pick a village, get text and a voice note with **I'm safe / Need help** buttons |
| **Expo push** | – | Mitra app notifications |
| **MQTT** (HiveMQ) | `MQTT_ENABLED=1` | Push to ESP32 beacons |
| **Supabase / Postgres** | `DATABASE_URL` (+ `pip install "psycopg[binary]"`) | Hosted database instead of SQLite |

**Real call to a judge's phone:** set `MINCHU_DEMO_PHONE=+91…` (verify the number in your Twilio trial console) and `PUBLIC_BASE_URL` (e.g. `cloudflared tunnel --url http://localhost:8000`). Basamma's call then rings that phone.

## Before you present: is every service up?

Open **Integrations → Run live check** in the web app, or run `cd engine && .venv/Scripts/python -m scripts.check_services`. Each check makes a real request: Open-Meteo, the map tiles, OSM Overpass, Kannada TTS, Expo push, a publish/subscribe round trip on the HiveMQ broker, Telegram, Twilio, Sarvam and Claude. Each shows ✅ working, ❌ failed, or ⚪ not configured.

## Tests

```bash
cd engine && .venv/Scripts/python -m pytest -q        # 34 tests: nowcast, scenarios, templates, full storm lifecycle,
                                                      # + Twilio IVR/SMS webhooks, Telegram bot flow, Sarvam, Claude, Expo push, MQTT (faked APIs)
cd engine && .venv/Scripts/python scripts/smoke_test.py   # 33 live checks against a running engine (then delete var/minchu.db before the demo)
cd web && npx tsc --noEmit && npx eslint src && npx next build
cd mobile && npx tsc --noEmit && npx expo lint && npx expo export --platform android   # also: npx expo start --web
```

## Honest limits

- Storm scenarios are **simulations** modelled on typical north-Karnataka storm behaviour, not replays of recorded storms. Live mode uses model data (Open-Meteo thunderstorm codes, CAPE and wind), not a lightning sensor network. Production would plug into KSNDMC/IITM lightning sensor feeds.
- Villages where a storm **forms directly overhead** get little or no lead time. The drill reports show this honestly as "lead 0 min".
- The mobile app's offline voice uses the phone's own text-to-speech, so it needs a Kannada voice installed on the phone (most Android phones have one). Offline, the app shows the **last saved** status, clearly marked as possibly out of date; it cannot know about a storm it has not been told about. Android remote push is not configured (no Firebase project), so alerts reach the app over its live connection while it is open.
- Population figures are OSM values where present, otherwise estimates.
- In a live deployment nobody is pre-registered: the people in the database are real registrations. (Only `MINCHU_SEED_DEMO=1`, for development, adds simulated villagers.)
- The MET Norway fallback has no storm-energy (CAPE) or pressure-level wind data, so tracking is coarser while Open-Meteo is unavailable (steering wind is approximated from surface wind).
- **Per-person sign-in codes.** Registering gives each person a private code (`<id>.<secret>`, shown once; the engine keeps only its SHA-256). The app sends it with every request, so nobody can read, change or answer for someone else: your record, your alerts, your "I'm safe" are yours alone, and a lost phone is fixed by getting a new code (in the app, or from the operator). The list of registered people, who was contacted, and the volunteers' check-on list are private (operator, or a volunteer for their own village only); who filed a field report is not public; the live feed of one person's alerts needs that person's code.
- **What sign-in does not do.** Registration is still open (a self-registered *volunteer* sees the names, with masked numbers, of unconfirmed neighbours in their own village during an active alert; officer accounts only the operator can create), limited to 30 registrations an hour per address. Anyone who has someone's code is that person, so codes should be treated like passwords. Codes are not tied to a verified phone number (no OTP): add that before onboarding real farmers at scale. Telegram users are identified by Telegram itself, not by a code.

Data © OpenStreetMap contributors (ODbL) · Weather: Open-Meteo (CC BY 4.0).
