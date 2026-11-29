# Pitch notes & judge Q&A

## One-liner
**Minchu is the last mile for lightning warnings: a Kannada voice call to any phone, a siren for people without one, and a "press 1 if safe" loop that tells officers exactly who is still out there.**

## The numbers (cite them exactly)
- **2,558** lightning deaths in India in 2023, **~40%** of deaths from forces of nature (NCRB ADSI 2023, reported by Down To Earth).
- Lightning caused **33%** of natural-hazard deaths between 1967 and 2019, more than twice as many as floods (NCRB analysis).
- Karnataka runs a lightning sensor network (KSNDMC) and the **Sidilu** app. IMD runs **Damini**. Both are smartphone apps.

## Why we win each judging lens
| Lens | Our answer |
|---|---|
| **Real problem** | Biggest natural-disaster killer; government data; existing systems fail at the last mile |
| **Insight / creativity** | Reframed the problem from *better prediction* to *getting the warning through*, and made response measurable |
| **Design** | Persona-led (Basamma); no app, no reading; phone ringing as the interface; local language; names a real shelter; alarm-fatigue aware (watch ≠ call) |
| **Technical depth** | Storm nowcasting, per-village ETA, escalation state machine, IVR with signature validation, multi-channel retries, realtime command centre, mobile app, ESP32 firmware, 28 tests |
| **Feasibility** | Runs today on free services and real OSM data. Plugs into KSNDMC/IMD feeds |
| **Scale / business** | State disaster authorities and gram panchayats run it; crop insurers and CSR fund it; paise per alert; ₹400 per beacon |

## Likely questions

**"Isn't this just Sidilu/Damini?"**
They forecast and show it in an app. We deliver: a voice call to any phone, in Kannada, naming the nearest shelter, plus a siren. Then we confirm who's safe and send volunteers to whoever isn't. We'd *consume* their sensor data.

**"How accurate is your forecast?"**
We don't claim a better forecast. We project storm cells along the steering wind and warn at 30 minutes plus an 8 km strike buffer, because lightning can strike 10–15 km from the storm. In production we'd take KSNDMC's sensor feed. Honest limit: storms that form directly overhead give little or no lead time, and our drill reports show that as "lead 0".

**"What about false alarms and alert fatigue?"**
Farmers are only called at **warning** (≤30 min). The **watch** stage (≤60 min) goes to volunteers and beacons only. The all-clear waits for 30 quiet minutes.

**"Is AI safe for life-safety messages?"**
The hand-checked templates are the baseline. Claude can personalise the wording, but every AI message is checked for the exact minutes, the keypad digits, length and the shelter. If any check fails, the template is sent instead. With no API key, everything still works.

**"How do people get registered?"**
Village volunteers (ASHA workers, anganwadi teachers, panchayat members) register numbers in the Mitra app, or villagers self-register on Telegram by picking their village. Keypad phones only need the number.

**"Cost?"**
OSM, Open-Meteo, Telegram and Expo are free. A voice call or SMS costs paise. An ESP32 beacon costs about ₹400.

**"What if the network is down?"**
Calls retry three times, then the village volunteer goes in person. The beacon blinks amber if it loses the server, so silence never looks like an all-clear.

**"Privacy?"**
Phone numbers are masked in the dashboard, and simulated people can never be dialled. In production, numbers stay with the state disaster authority.

## Roadmap
1. Plug into the KSNDMC / IITM lightning sensor feed (real strike locations).
2. Pilot in 2 taluks of Raichur with an NGO and the gram panchayats.
3. Add heat-wave and flash-flood alerts on the same last-mile rails.
