# Architecture

```mermaid
flowchart LR
  subgraph Sources
    OM[Open-Meteo<br/>weather codes, CAPE, 700 hPa wind]
    SIM[Scenario simulator<br/>cells + Poisson strikes]
    OSM[(OpenStreetMap<br/>villages, taluks, shelters)]
  end
  subgraph Engine["Engine (FastAPI, Python)"]
    NC[Nowcaster<br/>per-village ETA]
    AE[Alert engine<br/>watch → warning → danger → all-clear]
    DL[Delivery workers<br/>retries · escalation]
    AI[Claude<br/>personalise · brief · report]
    TTS[Sarvam / gTTS<br/>Kannada voice]
    DB[(SQLite / Postgres)]
    WS[WebSocket hub]
  end
  subgraph Channels
    TW[Twilio voice IVR · SMS · WhatsApp]
    TG[Telegram bot]
    PUSH[Expo push]
    MQ[MQTT / HTTP beacons]
    VP[Phone simulator]
  end
  OM --> NC
  SIM --> NC
  OSM --> DB
  NC --> AE --> DL
  AE --> AI
  DL --> TTS
  DL --> TW & TG & PUSH & MQ & VP
  TW -- keypress 1/2 --> AE
  TG -- I'm safe / help --> AE
  AE --> DB
  AE --> WS --> WEB[Next.js command centre] & APP[Mitra app] & BEACON[Beacons]
```

## Engine loop (every second)
1. **Storm source.** In simulation, cells grow, mature and decay along their track, and strikes are drawn by Poisson sampling in proportion to intensity, biased to the leading edge. In live mode, the Open-Meteo grid refreshes every 15 min; each point is scored (thunderstorm WMO codes 95/96/99, CAPE, precipitation), points are grouped into cells by 8-connected components, and each cell is moved by the mean 700 hPa wind, then advected between refreshes.
2. **Nowcast.** For every cell, project its position minute by minute for 75 minutes. A village is "reached" when it falls inside the projected radius plus an 8 km strike buffer. A strike within 10 km in the last 10 minutes forces **danger**.
3. **Alert engine.** Per village, keep the highest level alerted this episode. Escalations trigger fan-out:
   - **watch:** volunteers (app/Telegram) + beacon amber
   - **warning/danger:** everyone registered + beacon red
   - **danger after warning:** beacon flashing, no second call (avoids fatigue)
   - **all-clear:** once no threat and no strike within 15 km for 30 min, message everyone alerted, beacon green
4. **Deliveries.** One row per person × channel. Synthetic villagers follow a response model (answer probability per attempt, 1/2/no input). Real people go through the async delivery workers (Twilio / Telegram / Expo / phone simulator). No answer → retry every 3 min, 3 attempts → **escalated** to the volunteer check-on list.
5. **Snapshot** over WebSocket (cells, forecast tracks, recent strikes, village levels, KPIs); the risk grid every 3 s.
6. **Storm end.** After the final all-clear, the post-storm report is compiled (statistics, plus a Claude narrative if a key is present).

## Safety rails
- Templates in four languages are the source of truth. Claude output must contain the minutes and the keypad digits, and stay under the length cap, or the template is used.
- Simulated villagers (`SIM-` numbers) can never be routed to a real channel.
- Twilio webhooks are verified with `X-Twilio-Signature` (HMAC-SHA1).
- Optional `MINCHU_ADMIN_TOKEN` protects storm controls.
- A beacon that loses the server blinks amber, never green.

## Data
`scripts/build_dataset.py` queries Overpass for every `place=village|town` inside each taluk boundary of the Raichur, Yadgir and Koppal districts. It then finds each village's nearest pucca shelter (school, clinic, panchayat office and so on) within 3.5 km, and records its distance and bearing for the alert wording.
