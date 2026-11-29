# Minchu Mitra · ಮಿಂಚು ಮಿತ್ರ (mobile app)

Expo (SDK 58, expo-router, TypeScript) companion app for the Minchu lightning early-warning engine. It is an **offline-first** app: it takes live data from the Minchu cloud, keeps working with no internet, and has a built-in demo mode that needs no server at all.

## How it connects (no server address to type)

| Situation | What the app does |
|---|---|
| **Online** | Connects to the Minchu cloud by itself (the address is baked in at build time) and shows live alerts. |
| **Offline** | Shows the last saved status, village and check-on list with a clear **OFFLINE** banner (and "last update" time), searches the 1,490 bundled villages, reads alerts aloud with the phone's own voice, and **saves "I'm safe", "Need help", field reports and check-on marks on the phone**. They are sent automatically when the network returns. |
| **Demo mode** | A storm simulator runs **on the phone** (watch, warning, danger, all clear), with presenter controls to jump between stages. Works with no internet and no server, so anyone who installs the APK can try the whole app. |
| **Safety guide** | Kannada and English lightning safety (30-30 rule, where to shelter, what to do if someone is struck, tap-to-call 108 and 112), always available offline. |

**Linking a build to your server.** Deploy the engine (see `render.yaml` in the repo root), then build with `EXPO_PUBLIC_ENGINE_URL=https://your-engine.onrender.com` (see `.env.example`). Without it the app opens in offline demo mode. A different address can also be entered under **Settings → Advanced** (or **Advanced · server address** on the connect screen), which is meant for testing or for a district office running its own server.

The offline layer lives in `src/lib/offline/`: `sim.ts` (storm simulator), `demo.ts` (an in-memory engine answering the same REST calls), `catalog.ts` + `data.ts` (bundled villages and alert templates, exported from the engine by `engine/scripts/export_offline_data.py`), `cache.ts` (saved responses and the outbox) and `net.ts` (connection state).

## Build an APK

```bash
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
# -> android/app/build/outputs/apk/release/app-release.apk
```

Needs JDK 17+ and the Android SDK (platform 36, build-tools, NDK/CMake are fetched by Gradle). **On Windows keep the project path very short** (for example `C:\m`): native build paths longer than 260 characters fail. `plugins/withCleartextTraffic.js` allows `http://` for a LAN server; remove it once the server is served over https.

## Run it

Prerequisites: Node **22.13+ or 24.3+** (Expo CLI requirement) and Expo Go on the phone. The app works on its own (demo mode); to see live data also run the Minchu engine on your laptop (`cd engine && uvicorn minchu.main:app --host 0.0.0.0 --port 8000`; note `--host 0.0.0.0`, so phones can reach it).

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
| `onboarding` | Choose **Mitra (volunteer)** or **Farmer**. The app connects by itself; if it cannot, it offers the offline demo. Then pick yourself from the volunteers (demo: *Ravi Kumar*) or register as a farmer in your village. |
| `guide` | The offline lightning safety guide (Kannada + English) with tap-to-call 108 / 112. |
| `(mitra)/home` | Live village status card (watch / warning / danger / all-clear, each with icon, English and Kannada label), ETA countdown, an SVG **storm radar** (80 km rings, storm cells by bearing and distance, heading arrows), the nearest shelter, and a village event feed. |
| `(mitra)/checkon` | `GET /api/checkon?volunteer_id=…`: people who haven't pressed 1. Help requests come first, then the unreachable (3 missed calls). Buttons: call (when a real number exists), **Safe**, **Needs help** (`POST /api/checkon/mark`). Polls every 10 s and refreshes on `checkon`/`help` socket events. |
| `(mitra)/register` | Register a villager (`POST /api/people`): name (+ Kannada), keypad phone number, village (defaults to yours, searchable), call language, role, channels. |
| `(mitra)/report` | Field report (`POST /api/reports`): strike / injury / damage / shelter full / other, plus a note and GPS if permitted. |
| `farmer` | Voice-first single screen: huge status, the alert text with a **Listen** button (Kannada voice from the engine, or the phone's own voice when offline), giant **ನಾನು ಸುರಕ್ಷಿತ / I'm safe** and **ಸಹಾಯ ಬೇಕು / Need help** buttons (`POST /api/deliveries/<id>/respond`), where to go, and lightning safety rules in Kannada. |
| `settings` | Connection status (live / offline / demo), saved actions waiting to send, switch between live and demo, advanced server address, a test notification, switch mode, about. |

**Alert takeover.** When the engine sends an alert, the app shows a full-screen modal in the level colour, autoplays the voice note and offers 1/2 buttons. It also fires a local notification on the high-importance `lightning-alerts` Android channel, with vibration. Two message types trigger it:
- `app_alert`, on topic `app:<personId>`;
- `village_alert`, at warning or danger, on topic `village:<id>`. This is the fallback when the person has no app delivery.

If the app opens after an alert went out, it recovers the unanswered delivery from `GET /api/people/<id>`.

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
