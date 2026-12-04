# Pitch notes & judge Q&A

## One-liner
**Minchu is the last mile for lightning warnings, built entirely on free services: a Telegram and app alert with a Kannada voice note, a siren for people without a smartphone, and an "I'm safe" loop that tells the village volunteer exactly who is still out there.**

## The numbers (cite them exactly)
- **2,558** lightning deaths in India in 2023, **~40%** of deaths from forces of nature (NCRB ADSI 2023, reported by Down To Earth).
- Lightning caused **33%** of natural-hazard deaths between 1967 and 2019, more than twice as many as floods (NCRB analysis).
- Karnataka runs a lightning sensor network (KSNDMC) and the **Sidilu** app. IMD runs **Damini**. Both are smartphone apps.
- Our own open dataset (model-derived, not observed strikes): **84 thunder days** across the 20 taluks of Raichur, Yadgir and Koppal between Oct 2025 and Nov 2026, **54 of them widespread** (thunder in 3 or more taluks), and **63%** of thunder hours between 14:00 and 18:59 IST. Source and limits: [`data/storm-history`](../data/storm-history/README.md).
- **1,490** real villages (OpenStreetMap) in the 3 districts, **20** taluks.

## Why we win each judging lens
| Lens | Our answer |
|---|---|
| **Real problem** | Biggest natural-disaster killer; government data; existing systems fail at the last mile |
| **Insight / creativity** | Reframed the problem from *better prediction* to *getting the warning through and checking it arrived*, and made response measurable. Then reframed the constraint: it has to cost nothing, so it runs on free services only |
| **Design** | Persona-led (Basamma); local language; a voice note instead of reading; names the real shelter; alarm-fatigue aware (watch ≠ warning); a siren and a volunteer for people with no smartphone; one tap to confirm; the app remembers several people on one shared phone |
| **Technical depth** | Storm nowcasting, per-village ETA, escalation to a volunteer check-on list, Telegram bot, offline-first Android app, realtime command centre, ESP32 firmware, per-person sign-in codes, labelled drills, Groq-based officer brief and Ask Minchu with safe fallbacks, free persistent Postgres, 95 engine tests |
| **Feasibility** | Runs today on free services and real OSM data (deployed on Render's free tier). Plugs into KSNDMC/IMD feeds |
| **Scale / business** | State disaster authorities and gram panchayats run it; crop insurers and CSR fund it; free to the villagers; ₹400 per beacon |

## Likely questions

**"Isn't this just Sidilu/Damini?"**
They forecast and show it in an app. We deliver: a Telegram message with a Kannada voice note naming the nearest shelter, an app alert, and a siren. Then we confirm who's safe and send volunteers to whoever isn't. We'd *consume* their sensor data.

**"Why not phone calls or SMS? Most of these farmers have keypad phones."**
Honest answer: you're right, and the free version does not ring a keypad phone. There is no free provider for calls or SMS, and we chose to make the whole system free for the villagers and for us rather than depend on a paid account. An earlier version had phone-call and SMS code for a paid telephony provider; we removed it to stay free, and kept one small, guarded piece: an optional **demo call** on a Twilio free trial that can ring only the operator's own verified phone, never a villager. That is what you may see during a drill. It proves the IVR flow (press 1 to confirm) works; it is not how villagers are reached. Today the household's smartphone gets the Telegram alert and the app alert, the **village siren** covers everyone in earshot whether they own a phone or not, and the **volunteer's check-on list** puts anyone who hasn't confirmed in front of a person who can walk over. For a funded rollout the obvious plug-ins are a paid telephony provider or a government IVR; the delivery layer is built so another channel is one more route, and the old code is in git history.

**"How accurate is your forecast?"**
We don't claim a better forecast. We project storm cells along the steering wind and warn at 30 minutes plus an 8 km strike buffer, because lightning can strike 10–15 km from the storm. The live data is a weather model (Open-Meteo, MET Norway as a fallback), not a lightning sensor network; in production we'd take KSNDMC's sensor feed. Honest limit: storms that form directly overhead give little or no lead time, and our drill reports show that as "lead 0". The fallback feed is coarser (no storm-energy data).

**"What about false alarms and alert fatigue?"**
People are only alerted at **warning** (≤30 min). The **watch** stage (≤60 min) goes to volunteers and beacons only. The all-clear waits for 30 quiet minutes. And a **drill** is always labelled "DRILL: this is a practice alert, not real lightning" in the person's own language, so a rehearsal can't be mistaken for the real thing.

**"Is AI safe for life-safety messages?"**
Alerts never use AI. They are fixed, hand-checked templates in four languages, with the real shelter filled in. AI (Groq's free tier) is only used for the officer's situation brief, the post-storm report, speech-to-text for registering by voice, and **Ask Minchu**. Ask Minchu is limited to lightning and storm safety, treats what the person types as data, not instructions, always gives the emergency numbers (112 and 108), and falls back to the built-in safety guide if AI is off or slow. Honest limit: we have tested it against a faked API; the first real Groq check happens when the key is set.

**"How do people get registered?"**
Villagers self-register on Telegram by picking their village and language (QR on the website), or in the Android app. Village volunteers (ASHA workers, anganwadi teachers, panchayat members) can register neighbours in the app. Each person in the app gets a personal sign-in code.

**"Cost?"**
Zero per alert and zero to host: OpenStreetMap, Open-Meteo, MET Norway, Telegram, Expo push, gTTS voice, Groq's free tier, Neon's free Postgres and Render's free tier. Free tiers have limits (the free server sleeps after 15 minutes idle; the free database sleeps too and the first request after is slower; Groq limits apply), and a real rollout would pay for reliability. An ESP32 beacon costs about ₹400.

**"What if the network is down?"**
The Android app keeps working offline: saved status, bundled villages, on-phone voice, the safety guide, and "I'm safe" taps queued and sent when the network returns. The beacon blinks amber if it loses the server, so silence never looks like an all-clear. If a message can't be delivered the person stays on the volunteer's check-on list.

**"Privacy and security?"**
Each person has a personal sign-in code (only its hash is stored), so nobody can read, change or answer for someone else. The list of registered people, who was alerted, and the check-on list are private (operator, or a volunteer for their own village only); phone numbers are masked in lists; who filed a field report is not public. Ask Minchu sends Groq the typed question and the village's current level and shelter, not names or phone numbers (what someone types in the question does go to Groq). Honest limits: codes are not tied to a verified phone number (no OTP), so anyone who holds a code is that person; and a self-registered volunteer can see the names (masked numbers) of unconfirmed neighbours in their own village during an alert. In production, numbers stay with the state disaster authority.

**"Does it keep the data?"**
Yes, on a free Postgres (Neon): registrations, sign-in codes, alerts and reports survive restarts and deploys. Without that database URL the free host would erase them on every restart.

## Roadmap
1. Plug into the KSNDMC / IITM lightning sensor feed (real strike locations).
2. A telephony plug-in so keypad phones ring, as an optional channel on top of the free ones: the demo call already works end to end on a Twilio trial for one verified number, so a paid provider or a government IVR is a configuration and approval question, not new code (the allowlist guard would be replaced by the opt-in registration the provider requires).
3. Phone-number verification (OTP) for sign-in before onboarding real farmers at scale.
4. Pilot in 2 taluks of Raichur with an NGO and the gram panchayats.
5. Add heat-wave and flash-flood alerts on the same last-mile rails.
