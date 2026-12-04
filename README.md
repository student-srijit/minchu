# ⚡ Minchu · ಮಿಂಚು
### The lightning warning that reaches the field, free by default

Lightning killed **2,558 people in India in 2023**, about 40% of all deaths from natural forces and more than any other natural hazard (NCRB, *Accidental Deaths & Suicides in India 2023*). India can already detect lightning: Karnataka has a sensor network and the Sidilu app, and IMD runs Damini. The gap is the **last mile**. Those are smartphone apps that show text. The people who die are farmers, labourers and shepherds in open fields. Many can't read, and many have only a keypad phone.

**Minchu** gets the warning to the household and the village, and **checks that it arrived**. It is free by default: no paid API, no telephony bill, nothing per alert. (One optional demo call to your own verified phone uses a Twilio free trial; it is off unless you set it up.)

1. **Detect.** Track thunderstorm cells (live Open-Meteo data, with MET Norway as an automatic fallback) and project each one 75 minutes ahead along its steering wind.
2. **Decide.** Give every village an ETA. **Watch** (≤60 min) goes to volunteers and lights beacons amber. **Warning** (≤30 min) alerts everyone registered. **Danger** means strikes within 10 km.
3. **Reach.** A **Telegram message with a Kannada voice note** (or Hindi or Telugu) names the village's nearest pucca building and its direction (*"Government Hospital Jawalagera, 350 m south-east"*). The **Minchu app** gets the same alert as a full-screen takeover. A **₹400 ESP32 siren** at the village warns everyone nearby, phone or not.
4. **Confirm.** One tap on **I'm safe** or **Need help**. Everyone who has not confirmed, and everyone the alert could not reach, goes on the **village volunteer's check-on list**, with help requests first.
5. **All clear** after 30 quiet minutes (the 30-30 rule), followed by an automatic **post-storm report** for the district office.
6. **Ask.** **Ask Minchu** answers lightning-safety questions in Kannada, Hindi, Telugu or English (website, Telegram), using Groq's free AI tier, and falls back to the built-in safety guide when AI is off.

> Designed around one person: **Basamma, 46**, a cotton farmer in Jawalagera (Sindhanur taluk). Her phone is a ₹1,200 keypad phone. Free channels cannot ring a keypad phone, so she is covered the way many households are: the family smartphone gets the Telegram alert, the village siren covers her in the field, and her volunteer has her on the check-on list. A paid telephony provider could be plugged in later; see [the pitch notes](docs/PITCH.md).

---

## Download the app (Android)

<p align="center">
  <a href="https://github.com/student-srijit/minchu/releases/latest/download/MinchuMitra.apk">
    <img src="docs/qr-apk-card.png" alt="Scan to install Minchu Mitra for Android" width="300">
  </a>
</p>

Scan the code with your phone camera, or [**download MinchuMitra.apk**](https://github.com/student-srijit/minchu/releases/latest/download/MinchuMitra.apk) (about 29 MB, Android 7.0+, 64-bit ARM), then open it and allow "Install unknown apps". It connects to the live engine by itself and keeps working offline. Each person gets a personal sign-in code; one phone can remember several people (a farmer and a volunteer, or a family) and switch between them with one tap. All releases: [Releases](https://github.com/student-srijit/minchu/releases).

**Telegram:** open [t.me/Minchuhelpbot](https://t.me/Minchuhelpbot), send `/start`, pick your village and language. The website's [Join page](https://minchu-web.onrender.com/join) shows the QR.

---

## What's in this repo

| Path | What |
|---|---|
| [`engine/`](engine/) | **FastAPI engine** (Python): storm tracking, nowcasting, the alert decisions, delivery over Telegram and the app with escalation to the volunteer check-on list, the Telegram bot, Groq AI (officer brief, post-storm report, speech-to-text, Ask Minchu), WebSocket realtime, and a SQLite or Postgres database. 258 tests pass (8 more need a Postgres URL). |
| [`web/`](web/) | **Next.js 16 command centre**: live map (1,490 real villages, storm cells, 60-minute threat cones, animated lightning), KPIs, AI situation brief, live feed, check-on list, village drawer with an alert preview in four languages, beacon pages, analytics, storm reports, QR join page, **Ask Minchu** (`/ask`), the open-data page (`/data`), integration status, and a development-only phone simulator. |
| [`mobile/`](mobile/) | **Expo app "Minchu Mitra" 1.6.0** (offline-first, builds to an APK): volunteer mode (village status, storm radar, check-on list, register villagers, field reports) and farmer mode (big voice-first "I'm safe" screen). Keeps working with no internet (saved data, bundled villages, on-phone voice, actions queued and sent later), personal sign-in codes, saved accounts with one-tap switching, **My family** (add dependants, report each person's safety), a volunteer **Families** tab, and an offline Kannada safety guide. |
| [`firmware/`](firmware/) | **ESP32 village beacon**: siren plus red/amber/green light, HTTP polling or MQTT. |
| [`data/storm-history/`](data/storm-history/) | **Open dataset:** hourly thunderstorm indicators for the 20 taluks of Raichur, Yadgir and Koppal (Oct 2025 to Nov 2026, from Open-Meteo): 84 thunder days, 54 of them widespread. Model-derived, not observed strikes; the [data card](data/storm-history/README.md) lists the limits. Rebuild with `engine/scripts/build_storm_history.py`; charted on the website's `/data` page. |
| [`docs/`](docs/) | [Demo script](docs/DEMO.md) · [Pitch & judge Q&A](docs/PITCH.md) · [Architecture](docs/ARCHITECTURE.md) · [**Deploy to Render**](docs/DEPLOY.md) · [**Free database (Neon)**](docs/DB.md) |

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

With no keys at all the engine still runs **live**, the way it is deployed:

- **Real weather** over Raichur, Yadgir and Koppal (Open-Meteo, with MET Norway as an automatic fallback), real OpenStreetMap villages and shelters, and **only people who actually register** (the Telegram bot, the Android app, volunteers). Nothing is pre-filled.
- The dashboard honestly shows "no thunderstorm" until one is detected.
- The operator can run a **Drill** (needs the admin token): a simulated storm over the real registered people. Every message it sends is prefixed *"DRILL: this is a practice alert, not real lightning"* (in Kannada, Hindi, Telugu or English), so a drill can never be mistaken for a real warning.
- Without `DATABASE_URL` the data lives in a SQLite file. On a free host that file is erased on every restart; see [docs/DB.md](docs/DB.md) to keep it on a free Postgres.

**Full simulation for development** (never in production): `MINCHU_SEED_DEMO=1 MINCHU_MODE=sim` also creates about 14k fake villagers and demo people, so you can run a whole storm on one laptop:

1. Open **http://localhost:3000/dashboard** and press **Start storm** (Sindhanur–Manvi–Raichur squall line).
2. Open **http://localhost:3000/phone**, the development phone simulator, and tap **Switch on**. When the storm is about 30 minutes from the demo village, the simulated alert arrives. Press **1**.
3. Watch villages turn amber → orange → red, lightning flash, people confirm safe, help requests appear, and volunteers get check-on lists. The all-clear and the post-storm report follow.

The first boot seeds the database from `engine/minchu/data/region.json`: the OpenStreetMap villages and shelters (and one beacon page per taluk). With `MINCHU_SEED_DEMO=1` it also adds about 14k **simulated** registered villagers. Simulated people have `SIM-` numbers and are never contacted. To rebuild the village dataset: `cd engine && python -m scripts.build_dataset`.

## Free services and keys

Every service is free by default and **every key is optional**. The only exception is the optional Twilio free-trial demo call (last row), which you can ignore. Copy `engine/.env.example` to `engine/.env`; **Integrations** in the web app (and `/api/integrations/check`) shows what is live.

| Service | Key | What it adds |
|---|---|---|
| **OpenStreetMap** (Overpass) | – | Real villages, taluks and named shelters (bundled) |
| **Open-Meteo** | – | Live thunderstorm detection and the weather strip |
| **MET Norway** | – | Automatic weather fallback when Open-Meteo refuses us (it does on some cloud hosts) |
| **Telegram** | `TELEGRAM_BOT_TOKEN` (free, from @BotFather) | The alert channel: self-registration, text plus a Kannada voice note with **I'm safe / Need help** buttons, `/status`, `/ask` |
| **Groq** (free tier) | `GROQ_API_KEY` (console.groq.com) | The AI situation brief for officers, the post-storm report, Kannada/Hindi/Telugu speech-to-text, **Ask Minchu**. Alerts never depend on it: they are fixed, hand-checked templates |
| **gTTS** (Google Translate voice) | – | The Kannada/Hindi/Telugu voice notes |
| **Expo push** | – | Mitra app notifications |
| **MQTT** (public HiveMQ) | `MQTT_ENABLED=1` | Push to ESP32 beacons (they can also just poll over HTTP) |
| **Twilio trial** (optional, demo only, **not free forever**) | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, `MINCHU_DEMO_PHONE` | One verified phone (yours) rings in Kannada during a drill and you press 1 to confirm. The engine only ever calls the numbers listed in `MINCHU_DEMO_PHONE`, never a villager. Steps: [docs/DEPLOY.md](docs/DEPLOY.md) |
| **Neon Postgres** (free) | `DATABASE_URL` | Keeps people, sign-in codes, alerts and reports across restarts. Setup in [docs/DB.md](docs/DB.md) |

**What was removed.** Earlier versions used Anthropic, Sarvam and Twilio (voice calls, SMS, WhatsApp). None of them is free. Anthropic and Sarvam are gone (Groq replaced them), and so are SMS and WhatsApp. Twilio survives only as the optional trial demo call above, limited to your own approved numbers; the original full Twilio code is in git history (commit `52469cb`).

## Before you present: is every service up?

Open **Integrations → Run live check** in the web app, or run `cd engine && .venv/Scripts/python -m scripts.check_services`. Each check makes a real request: Open-Meteo, MET Norway, the map tiles, OSM Overpass, Kannada TTS, Expo push, a publish/subscribe round trip on the HiveMQ broker, Telegram, Groq and the database. Each shows ✅ working, ❌ failed, or ⚪ not configured.

## Tests

```bash
cd engine && .venv/Scripts/python -m pytest -q        # 99 passed, 8 skipped: nowcast, scenarios, templates, full storm lifecycle,
                                                      # drill labelling, sign-in and access rules, Telegram bot flow, Groq (faked API),
                                                      # Expo push, MQTT, database. The 8 skipped need a Postgres URL: see docs/DB.md
                                                      # (an earlier run of the suite on a real local Postgres 17 passed: 102 passed, 1 skipped, before the last four tests were added)
cd engine && .venv/Scripts/python scripts/smoke_test.py   # live checks against a running engine (then delete var/minchu.db before the demo)
cd web && npx tsc --noEmit && npx eslint src && npx next build
cd mobile && npx tsc --noEmit && npx expo lint && npx expo export --platform android   # also: npx expo start --web
```

The mobile app's multi-account and sign-in logic was also checked end to end against a local engine with throwaway scripts that are **not in the repo**. The app's screens themselves have only been type-checked and linted, not run on a device in an automated test.

## Honest limits

- **No phone calls to villagers, no SMS, no WhatsApp.** There is no free provider for them, so Minchu does not call or text anyone. The one exception is the optional **demo call**: with a Twilio free trial set up, a drill rings *your own verified phone(s)* (the numbers in `MINCHU_DEMO_PHONE`) and nobody else; the guard is in the one function that talks to Twilio, so a villager's number can never be dialled. It reaches people on **Telegram** and in the **Minchu app**. Someone with neither is not reached directly. The engine marks them "could not reach" and puts them **first on the village volunteer's check-on list**. This covers someone with no linked Telegram and no app channel, and also someone registered for the app whose phone has no push address and is not connected when the alert goes out (the app counts as delivered only if it was open or a push was accepted). The village **siren beacon** covers everyone nearby, and volunteers go and look. A paid telephony provider, or a government IVR, is the obvious plug-in for a real rollout.
- **Households and dependants: every person counted, not every account.** An account holder can add dependants (children, older relatives, anyone without a phone, a login or a number). Each dependant has their own id and their own safety record for every alert. An account holder saying "I am safe" never marks a dependant: each person is reported separately, and a family's report is shown as **reported by the account holder**, never as verified. A volunteer's own check is a separate **verified** record, and both are kept. The Boss sees counts of individuals by district, taluk, village and household, with reported and verified kept apart. Two-way SMS (reply 1 safe, 2 help, 3 family safe, 4 a family member needs help) is built behind a provider interface and tested with a faked provider; the only provider wired in is the Twilio trial, which reaches approved demo numbers only, so **no villager receives an SMS today**. Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#households-dependants-and-individual-safety).
- **Location, help and calling.** Registration picks your village from the phone's location (the engine keeps only the distance, never the position), lets you change it, and warns if the village you picked is more than 20 km from where you are. When someone presses **I need help** on a smartphone, the volunteer of that village sees the request with the phone's **live location** (a fresh reading about every 15 seconds while the app or page is open; only the latest point is kept, only that village's volunteers and the Boss can see it, and it is deleted when the volunteer resolves the request). **Call** is the phone's own dialer with the number already filled in; villagers can call their village volunteer the same way (volunteers must give a phone number when they register). Live sharing stops when the phone is locked or the app is closed: that needs a native background service, which is not built. The Twilio trial is used only for the thunderstorm alert call and text, to approved numbers (`MINCHU_DEMO_PHONE` plus any number you verify in Twilio's console).
- **Telegram and app messages are not retried.** A Telegram message is marked delivered when Telegram accepts it. Anyone who has not tapped **I'm safe** stays on the check-on list until they do. (The "3 tries" retry loop exists only for the development simulator.)
- **AI has not been tested live.** Groq is covered by tests against a faked API. The first real check happens when `GROQ_API_KEY` is set in Render. Every AI feature has a built-in fallback, and alert wording is never AI-generated.
- **The weather data is a model, not a sensor network.** Storm scenarios are **simulations** modelled on typical north-Karnataka storm behaviour, not replays of recorded storms. Live mode uses model data (Open-Meteo thunderstorm codes, CAPE and wind), not lightning detectors. Production would plug into KSNDMC/IITM lightning sensor feeds. The [storm-history dataset](data/storm-history/README.md) is also model-derived (one monsoon season, not observed strikes).
- Villages where a storm **forms directly overhead** get little or no lead time. The drill reports show this honestly as "lead 0 min".
- The MET Norway fallback has no storm-energy (CAPE) or pressure-level wind data, so tracking is coarser while Open-Meteo is unavailable (steering wind is approximated from surface wind).
- The mobile app's offline voice uses the phone's own text-to-speech, so it needs a Kannada voice installed on the phone (most Android phones have one). Offline, the app shows the **last saved** status, clearly marked as possibly out of date; it cannot know about a storm it has not been told about. Android remote push is not configured (no Firebase project), so alerts reach the app over its live connection while it is open.
- Population figures are OSM values where present, otherwise estimates. In a live deployment nobody is pre-registered: the people in the database are real registrations.
- **Free-tier behaviour.** The Render engine sleeps after 15 minutes idle (30 to 60 seconds to wake). Neon's free database also sleeps when idle, so the first request after a quiet period is a second or two slower. A big drill that reaches many villages writes an alert per village one at a time (over a thousand small database calls: about 3 s on SQLite and 9 s on a local Postgres when measured), so on a remote database the first drill step can pause the API for several seconds. A Neon project in Singapore, next to the engine, keeps that tolerable.
- **Per-person sign-in codes.** Registering gives each person a private code (`<id>.<secret>`, shown once; the engine keeps only its SHA-256). The app sends it with every request, so nobody can read, change or answer for someone else, and a lost phone is fixed by getting a new code (in the app, or from the operator). The list of registered people, who was contacted, and the volunteers' check-on list are private (operator, or a volunteer for their own village only); who filed a field report is not public; the live feed of one person's alerts needs that person's code.
- **What sign-in does not do.** Registration is still open: a self-registered *volunteer* sees the names, with masked numbers, of unconfirmed neighbours in their own village during an active alert (officer accounts can only be created by the operator), and registration is limited to 30 an hour per address. Anyone who has someone's code is that person, so treat codes like passwords. Codes are **not tied to a verified phone number (no OTP)**: add that before onboarding real farmers at scale. Telegram users are identified by Telegram itself, not by a code.

Data © OpenStreetMap contributors (ODbL) · Weather: Open-Meteo (CC BY 4.0), MET Norway (CC BY 4.0).
