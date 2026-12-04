# Demo script (5 minutes)

**Setup before judges arrive** (10 min). Everything here is live and free: real weather, real registrations, no paid service. (Optional: set up the Twilio free-trial **demo call** in [DEPLOY.md](DEPLOY.md) so your own verified phone rings during the drill; if you skip it, nothing below depends on it.)

- [ ] In Render, check the three free secrets are set (see [DEPLOY.md](DEPLOY.md)): `DATABASE_URL` (Neon), `GROQ_API_KEY`, `TELEGRAM_BOT_TOKEN`. Run **Integrations → Run live check** on the website: the database should say persistent, Telegram `bot @Minchuhelpbot`, Groq the model name. (If Groq is not set, Ask Minchu still works and says "answered from the built-in safety guide; AI is off".)
- [ ] Open `https://minchu-engine.onrender.com/api/health` a minute early so the free server is awake.
- [ ] Website **/dashboard** on the big screen. Under **Settings**, paste the operator token (Render, `minchu-engine`, Environment, `MINCHU_ADMIN_TOKEN`) so the **Drill** controls and the **People** page appear. Second tab on **/reports**, third on **/ask**.
- [ ] Judge phones: scan the QR on the website's **/join** (or open t.me/Minchuhelpbot), send `/start`, pick a village (for example Jawalagera) and a language. They are now real registered people and appear under **People**. Do this **after** the last Render restart: a restart wipes registrations if there is no `DATABASE_URL`.
- [ ] Your phone: the Android app (QR in the README). Register as a **volunteer** in the same village, then **add a second account** as a farmer (so you can show switching).
- [ ] Spare phone or tablet: **/beacon/view?id=BCN-...** (pick one from **/beacon**) full-screen, tap **Enable siren**.
- [ ] Backup: a screen recording of a full drill, in case the Wi-Fi dies.

---

### 0:00 — Hook (20 s)
> "Raise your hand if you know which natural disaster kills the most Indians every year."
> *(pause)* "Lightning. 2,558 people in 2023, more than floods and more than heatwaves."

### 0:20 — The insight (40 s)
> "India can already *see* lightning coming. Karnataka has sensors and an app called Sidilu. IMD has Damini. But they're **apps that show text**. The people who die are farmers like **Basamma**: a keypad phone, reads Kannada slowly, standing in an open field at 2 pm. **The warning exists. It just never reaches her.**"
> "So we didn't build a better forecast. We built the **last mile**, and we built it so it costs nothing to run: free weather, free Telegram, a free AI tier, a free database."

### 1:00 — Live demo (3 min)
1. **The real dashboard (20 s).** "This is live: real weather over Raichur, Yadgir and Koppal, and **1,490 real villages** from OpenStreetMap. Right now there is no thunderstorm, and we say so honestly. Nothing here is pre-recorded."
2. **Real people (20 s).** Open **People**: "These judges registered themselves thirty seconds ago from a QR code on Telegram. They are real records, kept in a free Postgres database, not demo data."
3. **Run a drill (30 s).** Press **Drill**. "No real storm today, so we rehearse one, over the real registered people. Every message says **DRILL**: nobody can mistake it for a real warning." A squall line forms south-west of Sindhanur. Point at the **yellow cones**: "That's where each storm will be in the next hour. Every village gets an ETA."
4. **Watch, then warning (30 s).** Villages turn **amber**: "Only the village volunteer and the beacon at first. We don't alert farmers for storms that might not come." Then **orange/red**.
5. **Demo call (optional, 20 s).** If you set up the Twilio trial and registered your own number: "This is the one place we use a phone call, to a number we have verified." Your phone **rings in Kannada**, the message starts with **DRILL**, you press **1**, and the dashboard shows you **confirmed safe**. (Twilio speaks its own "trial account" line first. Say so; it is honest and judges like it.)
5b. **The judges' phones buzz (40 s).** Telegram: a Kannada voice note, "DRILL... go to Government Hospital Jawalagera, 350 m south-east", with **I'm safe / Need help** buttons. "Please tap one." On screen: **confirmed safe**. Ask one judge **not** to tap.
6. **The app and switching accounts (30 s).** Your phone shows the full-screen alert. Open **Switch account**: "One phone can remember a farmer and a volunteer, or a whole family. One tap, no code to retype, works offline." Switch to the volunteer.
7. **Check-on list (20 s).** In the volunteer account (or on the dashboard): "Not everyone taps. Whoever hasn't confirmed stays on the list, help requests first. The volunteer goes and looks. People we couldn't alert at all land at the top."
8. **Beacon (10 s).** The spare phone turns orange, then red with the siren: "For everyone nearby, with or without a phone."
9. **Ask Minchu (20 s).** On **/ask**, in Kannada: "ಸಿಡಿಲು ಬಂದಾಗ ಮರದ ಕೆಳಗೆ ನಿಲ್ಲಬಹುದೇ?" ("Can I stand under a tree in lightning?"). "Free AI answers in Kannada, Hindi, Telugu or English, only about lightning safety, and it always gives 112. With AI off it falls back to the built-in guide."
10. **Open data (10 s).** On **/data**: "We built an open dataset of thunderstorm indicators for all 20 taluks: 84 thunder days since October 2025, and 63% of thunder hours fall between 14:00 and 18:59, the farm-work window. It is model-derived, not observed strikes, and the page says so."

### 4:00 — Close (60 s)
- Speed up the drill → **All clear** messages → open **/reports**: "An automatic post-storm report: who we reached, who still needs a visit."
- "It costs nothing per alert and nothing to host. It's honest about what it can't do: it doesn't ring villagers' keypad phones, because that needs a paid provider. For them we have the siren and the volunteer; the call you saw today ran on a Twilio free trial for one verified number, and a government IVR or paid provider is the plug-in for a real rollout. **The warning that reaches the field.**"

---

### If something breaks
| Problem | Fallback |
|---|---|
| A judge's phone gets nothing | Check **People** shows them and that the Telegram bot shows `@Minchuhelpbot` in **Integrations**; the dashboard's **Check-on list** still shows them as pending |
| Telegram is slow or blocked at the venue | Use the Android app on your own phone for the alert and the switch-account moment |
| No internet at the venue | The Android app keeps working offline (saved status, safety guide, queued "I'm safe"); the live dashboard needs the internet |
| Server asleep or slow | Open `/api/health` and wait about a minute; the free tier wakes up on the first request. The first request after a quiet spell can also be slower while the free database wakes |
| The drill pauses for several seconds at the start | A drill that reaches many villages writes one alert per village; on a remote database that takes a few seconds. Say "it is computing the whole region" and carry on |
| Ask Minchu says "AI is off" | The Groq key is not set or is over its free limit. The answer is the built-in safety guide, which is still correct; mention it is the fallback |
| Registrations are gone | The engine restarted without `DATABASE_URL`. Register again, and set the database after the demo (see [DB.md](DB.md)) |

---

### Household demo (3 minutes): "every person counted"
1. **Villager.** On the website `/alerts` register as *Ravi* (or in the app). Open **My household**: add three dependants: two children and a grandmother, with *No phone*. They need no login.
2. **Alert.** Run a **Drill** for Ravi's village (operator token). Ravi's page shows the alert banner.
3. **Individually.** Ravi taps **I'm safe**: only Ravi turns safe. Tap **Safe** for one child (it reads *Safe (reported by family)*, not verified) and **Needs help** for the other. The grandmother stays *Not confirmed*.
4. **Volunteer.** Register a volunteer in the same village. Open **Village households** (website) or the **Families** tab (app): the household lists every individual with how each status is known. Use **Check / note** to mark the child **Verified safe**; the family's earlier report stays on record. **Escalate to the Boss** for the other child.
5. **Boss.** `/individuals` (operator token): totals of registered villagers, dependants and people covered; self-reported, family-reported, need-help, not-confirmed and verified counts kept apart; drill from district to taluk to village to household; the **audit trail** shows each step.
6. **SMS (only with the Twilio trial and your verified number).** Register your number, run a drill, and reply `3` then `1 2`, or `4` then a number: the same records appear.

---

### Location and help (3 minutes)
1. **Registration finds your village.** Register in the app or on `/alerts`: allow location and your nearest village is picked and marked *Location verified*. Tap another village (or search) to change it. Pick one that is far from where you are: you get a warning and must tick "I am registering for another place".
2. **Press help with live location.** Run a drill for your village, then press **I need help** on the phone. The volunteer's **Help** tab (app) or `/help-requests` (website) shows *Ravi, WAITING, Live, updated 12 s ago, N km from the village centre* with an Open-in-maps link. Walk a few metres: the point moves.
3. **Call.** The volunteer taps **Call Ravi**: the phone's dialer opens with the number filled in. Ravi's phone has a **Call <volunteer>** button the same way.
4. **I am coming.** The volunteer taps it and Ravi's screen says *Meena has seen your help request and is coming*. **Resolve** closes it and deletes the shared location.
5. **Moved?** Settings, *My village*: *Update from my location* moves the account and the family.

