# Architecture

Everything in the diagram is free. Solid arrows are the alert path; the Groq box is only used for the officer brief, the post-storm report, speech-to-text and Ask Minchu, never for the wording of an alert.

```mermaid
flowchart LR
  subgraph Sources
    OM[Open-Meteo<br/>weather codes, CAPE, 700 hPa wind]
    MET[MET Norway<br/>automatic fallback]
    SIM[Drill simulator<br/>cells + Poisson strikes]
    OSM[(OpenStreetMap<br/>villages, taluks, shelters)]
  end
  subgraph Engine["Engine (FastAPI, Python)"]
    NC[Nowcaster<br/>per-village ETA]
    AE[Alert engine<br/>watch → warning → danger → all-clear]
    DL[Delivery workers<br/>escalation to the check-on list]
    GQ[Groq free tier<br/>brief · report · speech-to-text · Ask Minchu]
    TTS[gTTS<br/>Kannada, Hindi, Telugu voice notes]
    DB[(Postgres on Neon<br/>or SQLite)]
    WS[WebSocket hub]
  end
  subgraph Channels
    TG[Telegram bot<br/>text + voice note + I'm safe / Need help]
    APP[Minchu app<br/>live connection + Expo push]
    MQ[MQTT / HTTP beacons<br/>siren + light]
    VOL[Volunteer check-on list]
  end
  OM --> NC
  MET -. if Open-Meteo refuses .-> NC
  SIM -. drill only .-> NC
  OSM --> DB
  NC --> AE --> DL
  AE -. officer brief, report .-> GQ
  DL --> TTS
  DL --> TG & APP & MQ
  DL -. unreachable or unconfirmed .-> VOL
  TG -- I'm safe / Need help --> AE
  APP -- I'm safe / Need help --> AE
  VOL -- marked safe / help --> AE
  AE --> DB
  AE --> WS --> WEB[Next.js command centre] & APP & BEACON[Beacons]
```

## Engine loop (every second)
1. **Storm source.** In live mode the Open-Meteo grid refreshes every 15 min (MET Norway is used automatically when Open-Meteo refuses us); each point is scored (thunderstorm WMO codes 95/96/99, CAPE, precipitation), points are grouped into cells by 8-connected components, and each cell is moved by the mean 700 hPa wind, then advected between refreshes. The MET Norway fallback has no CAPE or pressure-level wind, so the steering wind is approximated from the surface wind and tracking is coarser. In a **drill**, cells grow, mature and decay along a scripted track and strikes are drawn by Poisson sampling in proportion to intensity, biased to the leading edge.
2. **Nowcast.** For every cell, project its position minute by minute for 75 minutes. A village is "reached" when it falls inside the projected radius plus an 8 km strike buffer. A strike within 10 km in the last 10 minutes forces **danger**.
3. **Alert engine.** Per village, keep the highest level alerted this episode. Escalations trigger fan-out:
   - **watch:** volunteers (app / Telegram) + beacon amber
   - **warning/danger:** everyone registered + beacon red
   - **danger after warning:** beacon flashing, no second message (avoids fatigue)
   - **all-clear:** once no threat and no strike within 15 km for 30 min, message everyone alerted, beacon green
4. **Deliveries.** One row per person × channel, over the two free channels: **Telegram** (text plus a gTTS voice note and inline buttons) and the **app** (a WebSocket message the app turns into a full-screen alert, plus an Expo push when the phone has a token). A Telegram message is marked *delivered* when Telegram accepts it; an app message only when the app was open and connected or Expo accepted the push. Real Telegram and app messages are not retried: anyone who has not tapped **I'm safe** stays on the volunteer check-on list.
   - A registered person with **no free route** (Telegram chosen but never linked, and no app channel) gets a `none` delivery marked *failed*, *escalated*, with the reason "no free channel: register on Telegram or the app", and appears first on the check-on list. A feed event says how many people in the village could not be alerted. The same flag is set for a person registered for the *app* whose phone has no push address and is not connected when the alert is sent (nobody received it, so it is not counted as delivered). A person with a push address that Expo accepted but who never opens the notification cannot be told apart from someone who saw it: they stay on the check-on list until they tap **I'm safe**.
   - **Optional Twilio demo call.** If `TWILIO_*` and `MINCHU_DEMO_PHONE` are set, a person whose phone is on that approved list also gets a voice route (`voice` / `twilio`): Twilio dials them, plays the gTTS message from `/audio` inside a `<Gather>`, and **1** (safe) or **2** (help) goes through the same `respond()` as every other channel. Status callbacks mark answered or no-answer, and a no-answer is retried (up to 3 tries) and then escalated to the check-on list. In a drill the spoken text carries the DRILL prefix; an operator test carries the TEST prefix. The webhooks (`/twilio/voice|gather|status|sms|inbound`) exist only when Twilio is configured, require a valid `X-Twilio-Signature`, are rate- and size-limited, and can only act on deliveries that really are Twilio calls. **Safety rail:** `channels/twilio._post`, the single function that talks to Twilio's API, refuses any recipient that is not in `MINCHU_DEMO_PHONE` ("not an approved demo number", recorded as a failed, escalated delivery), so no code path, now or added later, can call a villager. A call *to* the Twilio number from an unapproved phone gets only a fixed "demo line" message, never village data. The person's `voice` channel is added automatically when, and only when, their number is approved.
   - Simulated villagers (development/drill only, `SIM-` numbers) follow a response model (answer probability per attempt); only they use the retry-every-3-minutes, 3-attempts loop before escalating.
5. **Snapshot** over WebSocket (cells, forecast tracks, recent strikes, village levels, KPIs); the risk grid every 3 s.
6. **Storm end.** After the final all-clear, the post-storm report is compiled (statistics, plus a Groq narrative if a key is present).

## AI (Groq free tier) and voice
- One free key, `GROQ_API_KEY`. The engine calls Groq's OpenAI-compatible API directly (no SDK), with a timeout, one retry on a 429, and automatic model fallback if the configured Llama model is retired.
- **Used for:** the officer situation brief and post-storm report, Kannada/Hindi/Telugu speech-to-text (Whisper) for registering by voice, and **Ask Minchu** (`POST /api/ask`, the website's `/ask`, and typed messages or `/ask` in Telegram). Ask Minchu is scoped to lightning and storm safety, treats the user's text as data rather than instructions, always adds the emergency numbers (112, 108), and is rate-limited (20 questions an hour per address on the website, 15 per chat on Telegram).
- **Never used for:** alert wording. Without a key everything still works: the brief and report use fixed text and Ask Minchu answers from the built-in safety guide for the village's current level (`ai: false`).
- **Voice notes** are made with gTTS (free, no key) and cached under `/audio`.

## Safety rails
- **Templates in four languages are the source of truth.** An alert is always a fixed, hand-checked template naming the village's nearest shelter; AI never writes or rewrites it.
- **Drills can't be mistaken for real warnings.** In drill mode every message to a real person is prefixed "DRILL: this is a practice alert, not real lightning" in the person's language; operator test alerts carry a TEST prefix. Both need the operator token.
- **Per-person sign-in.** Registration returns a private code once (`<id>.<secret>`; only its SHA-256 is stored). The app sends it as a Bearer token. A person can read or change only their own record, answer only their own alerts, and register only their own push token. The people list, the delivery log and alert detail are operator-only; a volunteer sees only the check-on list of their own village; the live feed of one person's alerts (`app:<id>`, `phone:<id>`) needs that person's code. Officer accounts only the operator can create. Registration is limited to 30 an hour per address. Codes are not tied to a verified phone number (no OTP).
- Simulated villagers (`SIM-` numbers) can never be routed to a real channel.
- `MINCHU_ADMIN_TOKEN` (generated by Render) protects drills, test alerts, the AI brief and the operator-only lists.
- A beacon that loses the server blinks amber, never green.

## Households, dependants and individual safety

**Why:** in a village many people have no phone: children, older relatives. Counting accounts would hide them. So Minchu counts *individuals*, and a registered Villager (the account holder) can add dependants who need no login, phone or number.

**What exists, and what was added next to it (nothing duplicated):**
- Existing and unchanged: `people` (accounts and roles; the operator token is the Boss; a person with role `volunteer` or `officer` in a village is that village's volunteer), `deliveries` (one row per person per alert; `confirmed` / `help` is how the *account holder's* own answer is stored) and `core.respond` / `core.mark_person`, which every channel already goes through.
- New tables: `households`, `dependants` (own id, owner, village, name, age or birth date, relationship, phone access, notes, `active`), `safety_records` (append-only: person, alert, status, source, verification, who reported, the account holder at that moment), `field_notes`, `audit_log`, `sms_sessions`, `sms_inbox`. No existing table changed, so no migration is needed on a live database (`create_all` adds them).
- The account holder's own answers still go through `core.respond`; a small hook mirrors them into `safety_records`, so the history is complete without a second system.

**Statuses** (one person, one incident = one alert; safety first):

| Label | Meaning |
|---|---|
| `VOLUNTEER_VERIFIED_NEEDS_HELP` | a volunteer checked in person; stays until a volunteer verifies safe |
| `NEED_HELP` | self or family reported help, no later volunteer check says otherwise |
| `VOLUNTEER_VERIFIED_SAFE` | a volunteer checked in person |
| `SELF_REPORTED_SAFE` | the person said so themselves (account holders only) |
| `REPORTED_SAFE_BY_ACCOUNT_HOLDER` | the account holder said so for them: never shown as verified |
| `UNCONFIRMED` | nobody has said anything |

A later alarm is never hidden by an earlier "safe", and only a volunteer clears a volunteer-verified need for help. Removing a dependant keeps the row and every record; during a live alert removal needs a confirm and is refused for someone currently reported as needing help. An operator can move a dependant to another household; each record keeps the household it was filed under.

**API** (all authorised on the server; a villager can only touch their own household, a volunteer only their own village, the Boss everything; someone else's dependant answers 404):
`GET /api/me/household`, `POST /api/me/dependants`, `PATCH|DELETE /api/me/dependants/{id}`, `POST /api/me/safety` (one person), `POST /api/me/safety/family` (several, one record each); volunteers and the Boss: `GET /api/households?village_id=`, `POST /api/dependants/{id}/verify`, `POST /api/people/{id}/verify`, `POST|GET /api/field-notes` (notes, help given, escalation to the Boss), `GET /api/dependants/{id}/history`; Boss only: `GET /api/ops/individuals?district=&taluk=&village_id=` (counts of individuals with drill-down), `POST /api/dependants/{id}/transfer`, `GET /api/audit`. Every dependant change and every status change is audit-logged (no phone numbers).

**Notifications.** Someone needing help (self, a dependant, or a volunteer's own check) raises a critical event on the Boss's dashboard feed and notifies the village's volunteers on every channel they have (live app connection, Expo push, Telegram). If a village has no volunteer, the event still reaches the Boss.

**Two-way SMS** (`minchu/sms_flow.py`, provider behind `channels/sms.py`): the alert text carries the menu `1 I AM SAFE, 2 I NEED HELP, 3 FAMILY MEMBERS ARE SAFE, 4 A FAMILY MEMBER NEEDS HELP` (3 and 4 only when the account has dependants). `1` and `2` are the holder only. `3` sends a numbered list; the holder replies the numbers (or ALL) and each person gets their own `reported by the account holder` record. `4` sends the list and one number marks only that dependant `NEED_HELP` and notifies the volunteers. Menu numbers are fixed in `sms_sessions` when the menu is sent, so a reply can never mean a different person, and a reply binds to the alert the menu was for. A retried webhook (same provider message id) is answered again but never processed twice; the webhook checks the provider's signature; two accounts on one phone are never guessed; replies expire after 10 minutes. **Honest status:** the conversation is tested end to end with a faked provider and the Twilio signature check. The only real provider is the Twilio free trial, which can reach only approved demo numbers (`MINCHU_DEMO_PHONE`), so no villager receives an SMS. To use it set the Twilio number's "A message comes in" webhook to `https://<your-engine>/twilio/sms`. Another provider (for example a phone running an SMS-gateway app) is one more class with `configured()`, `can_send_to()`, `send()` and its own webhook check.

### Help requests, live location and calling

- **Registration location.** `POST /api/people` takes optional `lat`/`lon`. The engine computes the distance to the village centre and keeps only `reg_distance_km` and `location_verified` (within 20 km). The position itself is never stored. The app and website pick the nearest villages from the phone's location (`GET /api/nearby-villages?lat=&lon=`; the app also has the village list bundled, so it works offline), let the person change the choice, and make them confirm "I am registering for another place" when the village is far. `PATCH /api/me/village` moves an account (its dependants and household move with it) with the same check.
- **Help requests.** Help from any channel (app, website, SMS, Telegram, a dependant's help) opens one `help_requests` row per person (and dependant), refreshed rather than duplicated. `POST /api/me/safety` accepts `lat`/`lon` with a help report and returns `request_id`; `POST /api/me/help/{id}/location` keeps updating it (latest point only; updates closer than 5 s apart are ignored; refused once resolved). The phone sends a fresh reading about every 15 seconds while the app or page is open.
- **Who sees it.** `GET /api/village/help` is for the volunteers of that village and the Boss (`?village_id=`), with the person, the dependant, the latest location (live if under 2 minutes old, distance from the village centre, a maps link) and who is coming. `POST .../ack` tells the person who is coming; `POST .../resolve` closes it and **deletes the location**. A villager sees their own requests at `GET /api/me/help`.
- **Calling.** Volunteers give a phone number when they register (required). `GET /api/me/volunteers` gives a villager their village volunteers' names and numbers. Every Call button is a `tel:` link: the phone's own dialer opens with the number filled in (free, the caller's own SIM). There is no calling through a server.
- **Twilio** is used only for the thunderstorm alert (voice call and the reply-menu text). A trial account can reach only numbers verified in its console, so the engine treats those as approved (listed from Twilio every 10 minutes) in addition to `MINCHU_DEMO_PHONE`; the guard in the one function that calls Twilio still refuses everything else, and an approved phone gets the call and the text even if it never chose those channels.
- **Limits.** Live location needs the app or page to stay open (no background service). The GPS of a phone indoors can be minutes stale or off by hundreds of metres; the volunteer sees how old each point is.

## Persistence
- **Postgres (Neon free) when `DATABASE_URL` is set; SQLite otherwise.** On a free host the SQLite file is erased on every restart, so people, codes, alerts and reports vanish; on Postgres they survive restarts and deploys. [docs/DB.md](DB.md) has the setup.
- First boot loads the 1,490 villages and 20 beacons once; later boots find the data and load nothing. The seed is safe when two copies of the engine start together.
- After a restart on a database that kept its data, the engine closes alerts still marked active (the nowcaster raises a fresh one if the threat is real) and marks messages that were never sent as failed, so the check-on list is honest.
- A drill that reaches many villages writes an alert per village one at a time (over a thousand small calls), which is fast on a local file and slower over a network: keep the database in the same region as the engine.

## Data
`scripts/build_dataset.py` queries Overpass for every `place=village|town` inside each taluk boundary of the Raichur, Yadgir and Koppal districts. It then finds each village's nearest pucca shelter (school, clinic, panchayat office and so on) within 3.5 km, and records its distance and bearing for the alert wording.

`scripts/build_storm_history.py` builds the open storm-history dataset in [`data/storm-history/`](../data/storm-history/) from Open-Meteo's historical forecast archive: hourly thunderstorm indicators for the 20 taluks from 5 Oct 2025. They are model-derived, not observed strikes; see its data card for the limits.
