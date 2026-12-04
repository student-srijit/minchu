# Deploy Minchu to Render (free)

> **Status: deployed.** Two services from one Blueprint (`render.yaml`): the public **website** `minchu-web` (https://minchu-web.onrender.com; static files: instant, never sleeps) and the **engine** `minchu-engine` (the API, https://minchu-engine.onrender.com, Singapore). Visitors use the website; the engine is the backend for the app, the dashboard and demos. The engine runs in **live mode** (`MINCHU_MODE=live`): real weather and only people who actually register. There is no fake data and no auto-started storm; the operator can run a clearly labelled **Drill** with the admin token. Health: `/api/health`. The mobile release build (`mobile/.env.production`) is already pointed at it. Pushes to `main` redeploy automatically (put `[skip render]` in a commit message to skip). The sections below are how it was set up and how to redo it.

**Free by default.** There are exactly three secrets to set in the Render dashboard, all free, and nothing else needs a key. (The optional Twilio free-trial demo call is the one extra, covered in its own section below; skip it and everything stays free.)

| Secret | Where it comes from | What it gives you |
|---|---|---|
| `DATABASE_URL` | A free Postgres on **Neon** (neon.tech), region **Singapore**. Step by step in [DB.md](DB.md) | Registrations, sign-in codes, alerts and reports survive restarts and deploys |
| `GROQ_API_KEY` | **console.groq.com** → API Keys (free tier) | The AI situation brief, post-storm report, speech-to-text and **Ask Minchu** |
| `TELEGRAM_BOT_TOKEN` | Telegram, chat with **@BotFather**: `/newbot` (or `/mybots` → your bot → **API Token**) | The alert channel: self-registration, text plus a Kannada voice note, **I'm safe / Need help** buttons |

`MINCHU_ADMIN_TOKEN` is **not** one you create: Render generates it. See "The operator token" below. Maps (Esri / OpenStreetMap), weather (Open-Meteo, MET Norway), voice (gTTS) and the app's push service (Expo) need no key.

Earlier versions also took Anthropic and Sarvam keys (removed: Groq replaced them) and Twilio keys for calls, SMS and WhatsApp. Calls, SMS and WhatsApp to villagers are gone because none of that is free. Twilio is back only as the **optional demo call** described below; the original full Twilio code is in git history (commit `52469cb`).

The repo is ready: `render.yaml` at the root describes both services, `engine/Dockerfile` builds the engine, dependencies are pinned, and the engine fits in the free tier (about 150 MB of the 512 MB, measured during a full storm).

## 1. Put the code on GitHub (2 minutes)

Render deploys from a Git repo.

1. Create an **empty** repository at https://github.com/new (name it `minchu`; no README, no .gitignore).
2. In a terminal in this folder (`design_hack`):

```bash
git remote add origin https://github.com/<you>/minchu.git
git push -u origin main
```

> This folder has its **own** git repo. The git repo in your home folder belongs to a different project (`MeghDrishti`): do not push from there.

## 2. Create the Render services (3 clicks)

1. https://dashboard.render.com → **New +** → **Blueprint**.
2. Connect GitHub, pick the `minchu` repo, and press **Apply**.
3. Wait for the first build (about 5-8 minutes). You get `minchu-engine` (Singapore) and `minchu-web`.

When the engine is live, open `https://minchu-engine.onrender.com/api/health`. It should answer `{"ok":true,"mode":"live","villages":1490,...}`. (Your address may differ if the name was taken; use the URL shown on the service page. If it does differ, change `NEXT_PUBLIC_ENGINE_URL` for `minchu-web` in `render.yaml` and redeploy the website.)

The engine finds its own public address (`RENDER_EXTERNAL_URL`), so voice-note links need no extra setting.

## 3. Add the three free secrets

Render dashboard → **minchu-engine** → **Environment** → **Add Environment Variable**, once per secret in the table above. The Blueprint already lists all three with no value (`sync: false`), so they are never stored in the repository. **Each save restarts the engine** (2 to 3 minutes).

- **Add `DATABASE_URL` first.** Without it the engine keeps data in a SQLite file that is erased on every restart, so each later restart would wipe registrations. Paste the connection string exactly as Neon shows it. Details and checks in [DB.md](DB.md).
- After the restarts, check each one at `https://<your-engine>/api/integrations/check` (or **Integrations → Run live check** on the website). The `database` entry says whether data is persistent, `telegram` shows `bot @<your bot>`, and `groq` confirms the key and the model.
- **Never paste these secrets into the repository, a chat or a screenshot.** If one leaks, regenerate it at its source (BotFather `/revoke`, Groq console, Neon role password) and update Render.

## 4. The operator token

Drills, test alerts, the AI brief, the registered-people list and the check-on controls are operator-only. Render generates the token for you:

1. Render dashboard → **minchu-engine** → **Environment**.
2. Find `MINCHU_ADMIN_TOKEN` and click the eye icon to reveal it.
3. On the website open **Settings** and paste it under the operator token. It is stored in your browser only. The **Drill** controls and the **People** page then appear.

Anyone with the token can run drills and read the people list, so share it only with your team, and change it in Render after a public demo.

## 5. Point the apps at it

| App | How |
|---|---|
| **Mobile (APK)** | The release build already points at `https://minchu-engine.onrender.com` (`mobile/.env.production`). To use another engine, rebuild with `EXPO_PUBLIC_ENGINE_URL=https://<your-service>.onrender.com` (see `mobile/.env.example`), or on an installed app use **Settings → Advanced** (or **Advanced · server address** on the connect screen). |
| **Web dashboard** | `minchu-web` is built with the engine address from `render.yaml`. For local development: `cd web && NEXT_PUBLIC_ENGINE_URL=https://<your-service>.onrender.com npm run dev` (PowerShell: `$env:NEXT_PUBLIC_ENGINE_URL="https://..."; npm run dev`). |

## 6. Free-tier behaviour to plan around

- **The engine sleeps after 15 minutes without traffic** and takes about 30-60 seconds to wake. **Open `/api/health` a minute before you present**, or add a free uptime pinger (for example UptimeRobot, every 5 minutes) to keep it awake.
- **Neon's free database also sleeps when idle** (after about 5 minutes). The first request after a quiet period waits a second or two; the engine reconnects and retries by itself.
- **Without `DATABASE_URL` the disk is temporary.** People, sign-in codes and past storms reset whenever the engine restarts or redeploys. With it they are kept.
- **A big drill can pause the API briefly on a remote database.** When a storm reaches many villages in the same minute the engine writes an alert per village one at a time (over a thousand small database calls). That is about 3 s on SQLite and 9 s on a local Postgres when measured; across a network it is longer. Create the Neon project in **Singapore**, the same region as the engine, to keep it tolerable.
- **Groq's free tier has rate limits.** The engine limits Ask Minchu to 20 questions an hour per address on the website and 15 per Telegram chat, and every AI feature falls back to built-in text if Groq is slow, over its limit or off. Alerts never depend on it.
- **Restarts and Telegram.** The bot reconnects by itself after a restart. On SQLite, people who registered before the restart must register again.

## 7. Quick check from any machine

```bash
curl https://<your-service>.onrender.com/api/health
curl https://<your-service>.onrender.com/api/config                  # database, groq, telegram: on or off
curl https://<your-service>.onrender.com/api/integrations/check      # a real request to every free service
```

## Optional: a demo call to your own phone (Twilio free trial)

Skip this and nothing changes: Minchu stays free and alerts go out on Telegram and the app. Do it only if you want a judge to watch **your phone ring in Kannada** during a drill.

**What it is, honestly.** A Twilio *trial* gives about US$15 of credit. It is not free forever, it can only call numbers you have verified yourself, and Twilio speaks a short "this is a trial account" message before ours. Minchu adds its own rule on top: it will only ever call the numbers in `MINCHU_DEMO_PHONE`. A villager's number can never be dialled, even if their record asked for it (the check is in the one function that talks to Twilio, and a test proves it).

**Steps (about 10 minutes):**
1. Sign up at **twilio.com** (free trial). Verify your own phone number when asked.
2. In the console, get your trial phone number (**Phone Numbers → Manage → Buy a number**; the trial credit pays for it). Note it in international form, like `+1XXXXXXXXXX`.
3. Check your own phone is listed under **Phone Numbers → Manage → Verified Caller IDs**. Add every phone you want to ring here. Trial accounts cannot call anything else.
4. From the console home page copy the **Account SID** and **Auth Token**.
5. You do **not** set up webhooks in Twilio for the demo call: the engine tells Twilio where to call back (it uses `RENDER_EXTERNAL_URL` by itself).
6. In the Render dashboard (`minchu-engine` → Environment) add four variables:
   - `TWILIO_ACCOUNT_SID` = the Account SID (starts with `AC`)
   - `TWILIO_AUTH_TOKEN` = the Auth Token
   - `TWILIO_FROM_NUMBER` = your trial number, for example `+1XXXXXXXXXX`
   - `MINCHU_DEMO_PHONE` = your verified phone(s) with country code, comma-separated, for example `+919876543210,+919812345678`

   Save; Render restarts the engine (this also empties an SQLite database, so do it before you register).
7. Check **Integrations → Run live check**: the Twilio row should say *trial account, from +1…, N approved demo number(s)*. Settings shows it as "trial, optional".
8. **Register your own phone** with the same number in `MINCHU_DEMO_PHONE`: in the Android app (volunteer registration, "Mobile number"), on the website People page (operator), or by sharing your number with the Telegram bot. Minchu adds the demo-call channel to a person automatically when, and only when, their number is on the approved list.
9. Run a **Drill**: your phone rings, the message starts with "DRILL…" in your language, press **1** and the dashboard shows you confirmed safe.

**If it does not ring:** the Twilio row says what is wrong (rejected keys; `MINCHU_DEMO_PHONE` empty; number not verified in Twilio). Optional extra: to let an approved phone *call the Twilio number* and hear its village's status, set that number's **A call comes in** webhook (HTTP POST) to `https://<your-engine>/twilio/inbound` in the Twilio console. From any other phone it only says "This is the Minchu demo line". The demo drill call does not need this. The same goes for replying to a text with 1 or 2: set **A message comes in** to `https://<your-engine>/twilio/sms`; the engine only answers approved numbers.

**More phones for the alert call:** a trial account can call only numbers it has verified. Verify a phone in the Twilio console (Phone Numbers, Verified Caller IDs) and Minchu treats it as approved within about 10 minutes, with no setting to edit: that phone gets the thunderstorm alert call and the reply-menu text. `MINCHU_DEMO_PHONE` still works and is the quickest way to approve your own number.

## Environment variables, in full

| Key | Set by | What |
|---|---|---|
| `MINCHU_MODE` | `render.yaml` (`live`) | `live` = real weather only; `sim` = a labelled drill |
| `MINCHU_ADMIN_TOKEN` | Render (generated) | The operator token |
| `DATABASE_URL` | You (Neon) | Persistent Postgres |
| `GROQ_API_KEY` | You (Groq) | AI features |
| `TELEGRAM_BOT_TOKEN` | You (BotFather) | The Telegram bot |
| `GROQ_MODEL`, `GROQ_STT_MODEL` | Optional | Override the AI models (defaults are in `engine/.env.example`; if a model is retired the engine picks an available Llama model itself) |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | Optional, **demo call only** (Twilio free trial, not free forever) | See "Optional: a demo call to your own phone" |
| `MINCHU_DEMO_PHONE` | Optional, demo call only | Your approved numbers, comma-separated, with country code: `+919876543210,+919812345678`. The engine calls **only** these, never anyone else |
| `MQTT_ENABLED=1` | Optional | Push to ESP32 beacons over the public HiveMQ broker (beacons can also poll over HTTP) |

`engine/.env.example` lists every setting with its default.
