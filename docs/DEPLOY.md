# Deploy the Minchu engine to Render (free)

> **Status: deployed.** Live at **https://minchu-engine.onrender.com** (Singapore). Health: `/api/health`. The mobile release build (`mobile/.env.production`) is already pointed at it. Pushes to `main` redeploy automatically (put `[skip render]` in a commit message to skip). The sections below are how it was set up and how to redo it.

The repo is ready: `render.yaml` at the root describes the service, `engine/Dockerfile` builds it, dependencies are pinned, and the engine fits in the free tier (about 150 MB of the 512 MB, measured during a full storm).

## 1. Put the code on GitHub (2 minutes)

Render deploys from a Git repo.

1. Create an **empty** repository at https://github.com/new (name it `minchu`; no README, no .gitignore).
2. In a terminal in this folder (`design_hack`):

```bash
git remote add origin https://github.com/<you>/minchu.git
git push -u origin main
```

> This folder has its **own** git repo. The git repo in your home folder belongs to a different project (`MeghDrishti`): do not push from there.

## 2. Create the Render service (3 clicks)

1. https://dashboard.render.com → **New +** → **Blueprint**.
2. Connect GitHub, pick the `minchu` repo, and press **Apply**.
3. Wait for the first build (about 5-8 minutes). The service is `minchu-engine`, in the Singapore region.

When it is live, open `https://minchu-engine.onrender.com/api/health`. It should answer `{"ok":true,"mode":"sim","villages":1490,...}`. (Your address may differ if the name was taken; use the URL shown on the service page.)

The engine finds its own public address (`RENDER_EXTERNAL_URL`), so voice-note links and Twilio webhooks need no extra setting.

## 3. Point the apps at it

| App | How |
|---|---|
| **Mobile (APK)** | Rebuild with `EXPO_PUBLIC_ENGINE_URL=https://<your-service>.onrender.com` (see `mobile/.env.example`), or on an installed app use **Settings → Advanced** (or **Advanced · server address** on the connect screen). |
| **Web dashboard** | `cd web && NEXT_PUBLIC_ENGINE_URL=https://<your-service>.onrender.com npm run dev` (PowerShell: `$env:NEXT_PUBLIC_ENGINE_URL="https://..."; npm run dev`). Or deploy `web/` to Vercel with that variable set. |
| **Storm controls** | Render generates `MINCHU_ADMIN_TOKEN` (Render → service → **Environment**). Enter it once in the dashboard under **Settings → operator token**; without it, anyone could start and stop storms. |

## 4. Free-tier behaviour to plan around

- **It sleeps after 15 minutes without traffic** and takes about 30-60 seconds to wake. **Open `/api/health` a minute before you present**, or add a free uptime pinger (for example UptimeRobot, every 5 minutes) to keep it awake.
- **Its disk is temporary.** Registered people and past storms reset whenever the service restarts. For a demo this is fine (it re-seeds itself). For real use, set `DATABASE_URL` to a hosted Postgres (Supabase free tier works) and add `psycopg[binary]` to `requirements.txt`.
- **Optional integrations** (Twilio, Telegram, Sarvam, Claude): add their keys under **Environment**; see `engine/.env.example`.

## 5. Quick check from any machine

```bash
curl https://<your-service>.onrender.com/api/health
curl https://<your-service>.onrender.com/api/integrations/check   # live status of every free service
```
