# Minchu Mitra · ಮಿಂಚು ಮಿತ್ರ (mobile app)

Expo (SDK 58, expo-router, TypeScript) companion app for the Minchu lightning early-warning engine. It is a **live, offline-first** app: everything it shows comes from the engine (real weather, real villages, real registered people), and it keeps working with no internet using what it has saved. There is no fake data and no demo mode in the app.

## How it connects (no server address to type)

| Situation | What the app does |
|---|---|
| **Online** | Connects to the Minchu cloud by itself (the address is baked in at build time) and shows live alerts. |
| **Offline** | Shows the last saved status, village and check-on list with a clear **OFFLINE** banner (and "last update" time, with the countdown marked "last known"), searches the 1,490 bundled villages (real OpenStreetMap data), reads alerts aloud with the phone's own voice, and **saves "I'm safe", "Need help", field reports and check-on marks on the phone**. They are sent automatically when the network returns. |
| **First run** | Registering with a village needs the server once, so the very first set-up needs a connection (a sleeping free server can take up to a minute to wake). |
| **Safety guide** | Kannada and English lightning safety (30-30 rule, where to shelter, what to do if someone is struck, tap-to-call 108 and 112), always available offline. |

**Drills.** When the engine runs a *drill* (a rehearsal with a simulated storm, started by an operator), alerts carry a clear DRILL prefix. The app just shows what the engine sends.

**Linking a build to your server.** Deploy the engine (see `render.yaml` in the repo root); release builds read `EXPO_PUBLIC_ENGINE_URL` from `.env.production` (see `.env.example`). A different address can also be entered under **Settings → Advanced** (or **Advanced · server address** on the connect screen), which is meant for testing or for a district office running its own server.

The offline layer lives in `src/lib/offline/`: `catalog.ts` + `data.ts` (bundled villages and alert templates, exported from the engine by `engine/scripts/export_offline_data.py`), `bundled.ts` (offline answers built from that real data), `cache.ts` (saved responses and the outbox) and `net.ts` (connection state).

## Build an APK

```bash
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
# -> android/app/build/outputs/apk/release/app-release.apk
```

Needs JDK 17+ and the Android SDK (platform 36, build-tools, NDK/CMake are fetched by Gradle). **On Windows keep the project path very short** (for example `C:\m`): native build paths longer than 260 characters fail. `plugins/withCleartextTraffic.js` allows `http://` for a LAN server; remove it once the server is served over https.

## Run it

Prerequisites: Node **22.13+ or 24.3+** (Expo CLI requirement), Expo Go on the phone, and a Minchu engine to talk to: the deployed one, or your own (`cd engine && uvicorn minchu.main:app --host 0.0.0.0 --port 8000`; note `--host 0.0.0.0`, so phones can reach it).

```bash
cd mobile
npm install          # .npmrc sets legacy-peer-deps (expo-router's web deps have a react-dom peer mismatch)
npx expo start       # scan the QR code with Expo Go
```

- **Same Wi-Fi.** The phone and laptop must be on the same network.
- **Engine URL in development.** On a phone, `localhost` is the phone itself. In development the app guesses the engine at `http://<the IP Expo is serving from>:8000`. If that's wrong, use **Settings → Advanced**, e.g. `http://192.168.1.20:8000`.
- **Firewall.** Windows may block port 8000. Allow Python through the firewall, or run `npx expo start --tunnel` for Expo and expose the engine some other way.

## Screens

| Route | What it does |
|---|---|
| `onboarding` | If the phone remembers accounts, a **Welcome back** list comes first (one tap to continue as any of them). Then: choose **Mitra (volunteer)** or **Farmer**. The app connects by itself (with Retry and an advanced server address if it cannot). Volunteers **register as a new volunteer** or **sign in with their code**; farmers **register** with their village (name, language). There is no list of other people to claim an identity from. |
| `guide` | The offline lightning safety guide (Kannada + English) with tap-to-call 108 / 112. |
| `(mitra)/home` | Live village status card (watch / warning / danger / all-clear, each with icon, English and Kannada label), ETA countdown, the **field safety clock**, **I saw lightning**, **Ask Minchu**, an SVG **storm radar** (80 km rings, storm cells by bearing and distance, heading arrows), the nearest shelter, and a village event feed. |
| `(mitra)/checkon` | `GET /api/checkon` (the server uses the volunteer's token to pick their village): people who haven't pressed 1. Help requests come first, then people the alert could not reach (no Telegram or app), then everyone else who has not confirmed. Buttons: call (when a real number exists), **Safe**, **Needs help** (`POST /api/checkon/mark`). Polls every 10 s and refreshes on `checkon`/`help` socket events. |
| `(mitra)/register` | Register a villager (`POST /api/people`): name (+ Kannada), optional phone number, village (defaults to yours, searchable), alert language, role, and how alerts reach them (Telegram, the Minchu app). Anyone with neither is not forgotten: they go to the top of your check-on list during a storm. |
| `(mitra)/report` | Field report (`POST /api/reports`): strike / injury / damage / shelter full / other, plus a note and GPS if permitted. |
| `farmer` | Voice-first single screen: huge status, the alert text with a **Listen** button (Kannada voice from the engine, or the phone's own voice when offline), giant **ನಾನು ಸುರಕ್ಷಿತ / I'm safe** and **ಸಹಾಯ ಬೇಕು / Need help** buttons (`POST /api/deliveries/<id>/respond`), the **field safety clock**, **I saw lightning**, **Ask Minchu**, where to go, and lightning safety rules in Kannada. |
| `ask` | **Ask Minchu**: a big microphone button (tap, speak, tap to stop; stops by itself after 30 s), the words appear for you to check and edit, then **Ask**. The answer is shown and read aloud in the same language. Voice goes to `POST /api/stt` (field `file`, plus `lang`), the question to `POST /api/ask`, the voice to `POST /api/speak` (the phone's own voice if that fails or there is no internet). You can always type instead. 112 / 108 are always on screen. |
| `accounts` | **Switch account**: the people remembered on this phone as big cards ("Continue as Basamma · Farmer · Jawalagera"), the one in use marked. Tap to switch (instant, works offline), **Add another account**, **Remove from this phone**, **Sign out of this account**, **Sign out everywhere**. Reached from the avatar chip in every header and from Settings. |
| `settings` | Connection status (live / offline), saved actions waiting to send, check connection, advanced server address, a test notification, **Switch account**, your sign-in code (show it, or get a new one for the active account), about. |

**Alert takeover.** When the engine sends an alert, the app shows a full-screen modal in the level colour, autoplays the voice note and offers 1/2 buttons. It also fires a local notification on the high-importance `lightning-alerts` Android channel, with vibration. Two message types trigger it:
- `app_alert`, on topic `app:<personId>`;
- `village_alert`, at warning or danger, on topic `village:<id>`. This is the fallback when the person has no app delivery.

If the app opens after an alert went out, it recovers the unanswered delivery from `GET /api/people/<id>`.

## Field safety clock, Ask Minchu, I saw lightning (version 1.4.0)

**Field safety clock** (`components/SafetyClock.tsx`, logic in `lib/forecast.ts`). On both home screens: the next 24 hours of lightning risk for the person's village from `GET /api/forecast?village_id=...` (Open-Meteo, MET Norway as fallback; a weather-**model** forecast, never observed lightning). It shows one big line in the person's language ("Be out of the field by 14:30", or "Best time to work: 09:53-19:00", or **"Stay indoors"** when the current hour is already high-risk), the engine's sentence, 24 hour bars (height and a symbol for every non-low hour, plus words in a legend, so colour is never the only signal), tap-a-bar for CAPE / rain / gust, and **Listen**. The last forecast is saved on the phone; when it is more than an hour old the card says "Saved at HH:MM and may be out of date", and hours already past drop off the bars. Times are India time whatever the phone's zone says.

**Ask Minchu** (`app/ask.tsx`, `lib/ask.ts`, `lib/voice.ts`). Recording uses `expo-audio` (`useAudioRecorder`, `RecordingPresets.HIGH_QUALITY`, m4a); the microphone is requested when the person taps the mic, with the reason written on screen first in English and Kannada. If it is refused the screen offers to open settings and keeps typing available. With no internet it says so and opens the saved safety guide. When `ai` is `false` the answer is marked "answered from the built-in safety guide".

**I saw lightning** (`components/SawLightning.tsx`, `lib/lightning.ts`). One big button, a confirm sheet, an optional note. It sends `POST /api/reports {kind: "strike"}` with a location rounded to about 1 km **only if location was already allowed** (it never opens a permission prompt); who and which village come from the sign-in code. Offline it is queued in the outbox under the account that made it. The thank-you names "N people near you" only when the server (or the public `/api/ground` feed) says at least two people reported nearby; otherwise a plain thanks. Repeat taps within a minute are ignored on the phone, and the server rate-limits (the app shows "please wait a little").

Checked with Node scripts that are not part of the repo: a Node run of the real `api.ts` / `forecast.ts` / `ask.ts` / `lightning.ts` against a stub (65 checks) and against a real local engine (19 checks: real weather, real gTTS audio, the Kannada answer, a real report on the public feed). The React screens, the microphone and audio playback are only type-checked and linted.

## Notifications caveat

- **No remote push in Expo Go on Android.** Expo Go on Android does not support **remote** push notifications (removed in SDK 53).
- **What works in Expo Go.** The app gets alerts over its live WebSocket and shows **local** notifications, which do work in Expo Go while the app is open or recently backgrounded.
- **Background push.** For push while the app is closed, make a development build (`npx expo run:android` or `eas build --profile development`) and add an EAS `projectId` to `app.json` (`extra.eas.projectId`). The app then registers its Expo push token with `POST /api/push/register`, and the engine sends alerts through Expo's push service.

## Scripts

```bash
npx tsc --noEmit                     # typecheck
npx expo lint                        # eslint (eslint-config-expo)
npx expo export --platform android   # production JS bundle (sanity check)
```

## Sign-in (per-person tokens)

Registering (`POST /api/people`) returns a personal **sign-in code** (`<id>.<secret>`) exactly once. The server keeps only a hash. The app stores the code in the platform keystore (`expo-secure-store`: Android Keystore, iOS Keychain; plain AsyncStorage only on the web build, which has no keystore) and sends it as `Authorization: Bearer <code>` on every request, including actions saved while offline, and as `&token=` on the WebSocket so the person's own `app:<id>` alerts are delivered.

- The code is shown once after registering, and later under **Settings → Sign-in code**.
- **Sign in with a code** on a new phone (`POST /api/auth/login`). Lost it? The operator issues a new one (`POST /api/people/{id}/token`), or the person rotates it from Settings (`POST /api/auth/rotate`), which kills the old code at once.
- Installs of 1.0/1.1 have no code, so they start over once.

## Saved accounts (switching without typing a code)

A phone remembers every person who signed in on it, so a farmer and a volunteer (or a family sharing a phone) can switch back and forth.

- **Where things live.** The list of accounts (name, role, village, language) is plain data under `minchu.profiles.v1` in AsyncStorage. Each account's **code** is in the keystore under its own key, `minchu.token.v2.<personId>` (SecureStore keys allow only letters, digits, `.`, `-`, `_`). No code is ever written to plain storage.
- **Opening the app** goes straight into the account that was last in use. **Sign out of this account** keeps every account saved; only **Remove from this phone** (one account) or **Sign out everywhere** deletes codes.
- **Switching** is instant and needs no internet: the network layer is pointed at that account's code, the WebSocket reconnects (`&token=`), and saved answers switch to that account's own.
- **Saved answers are per account.** Personal answers (`/api/people`, `/api/checkon`, `/api/reports`, `/api/auth`) are cached under `u<personId>:...`; village information is public and shared. So one person never sees another's data offline.
- **Saved actions belong to whoever made them.** An "I'm safe" or field report queued offline records its `owner`, and is sent later with THAT account's code, even if someone else is signed in by then (it can never go out as another person). If the owner was removed, or its code is dead, the action is dropped instead of being sent.
- **A code the server refuses** (rotated by the operator, or the person was removed) does not erase anything: the account stays on the phone marked **Needs a new code**, with **Enter new code** or **Remove**. If it was the active account, the app opens the accounts screen with an explanation.
- **Upgrading from 1.2.** The single account of 1.2 is carried over as the first saved account and stays signed in. Its code moves to the per-account keystore key, its offline queue is assigned to it, and shared saved answers from 1.2 (which cannot be told apart by person) are dropped.

The logic lives in `src/lib/accounts.ts` (plain TypeScript, no React) with `session.ts` (keystore) and `offline/cache.ts` (per-account cache and outbox); `store.tsx` wires it to the screens.
