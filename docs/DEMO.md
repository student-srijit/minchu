# Demo script (4 minutes)

**Setup before judges arrive** (10 min). Everything here is live: real weather, real registrations.

- [ ] Add `TELEGRAM_BOT_TOKEN` in Render (free, @BotFather) so judges can register themselves. Open the website's **/join** page: it shows the bot's QR.
- [ ] Website **/dashboard** on the big screen. Under **Settings**, enter the operator token (Render, `minchu-engine`, Environment, `MINCHU_ADMIN_TOKEN`) so the **Drill** controls appear. Second tab on **/reports**.
- [ ] Open `https://minchu-engine.onrender.com/api/health` a minute early so the free server is awake.
- [ ] Judge phones: scan the QR on **/join**, pick a village (for example Jawalagera) and a language. They are now real registered people; they appear under **People**.
- [ ] Your phone: the Android app (QR in the README), signed in as a volunteer in the same village.
- [ ] Spare phone or tablet: **/beacon/view?id=BCN-...** (pick one from **/beacon**) full-screen, tap **Enable siren**.
- [ ] Optional: with Twilio and a verified number in `MINCHU_DEMO_PHONE`, a judge's real SIM rings.
- [ ] Backup: a screen recording of a full drill, in case the Wi-Fi dies.

---

### 0:00 — Hook (20 s)
> "Raise your hand if you know which natural disaster kills the most Indians every year."
> *(pause)* "Lightning. 2,558 people in 2023, more than floods and more than heatwaves."

### 0:20 — The insight (40 s)
> "Here's the thing: India can already *see* lightning coming. Karnataka has sensors and an app called Sidilu. IMD has Damini. But they're **apps**. The people who die are farmers like **Basamma**: a ₹1,200 keypad phone, reads Kannada slowly, standing in an open field at 2 pm. **The warning exists. It just never reaches her.**"
> "So we didn't build a better forecast. We built the **last mile**."

### 1:00 — Live demo (2 min)
1. **The real dashboard.** "This is live: real weather over Raichur, Yadgir and Koppal, and **1,490 real villages** from OpenStreetMap. Right now there is no thunderstorm, and we say so honestly. Nothing here is pre-recorded."
2. **Real people.** Open **People**: "These judges registered themselves thirty seconds ago from a QR code. They are real records, not demo data."
3. **Run a drill.** Press **Drill** (operator token). "No real storm today, so we rehearse one, over the real registered people. Every message says **DRILL**: nobody can mistake it for a real warning." A squall line forms south-west of Sindhanur.
4. Point at the **yellow cones**: "That's where each storm will be in the next hour. Every village gets an ETA."
5. Villages turn **amber**: "Only the village volunteer and the beacon at first. We don't call farmers for storms that might not come."
6. **The judges' phones buzz** (Telegram, or the app): a Kannada voice note, "DRILL... go to Government Hospital Jawalagera, 350 m south-east", with **I'm safe / Need help** buttons. "Please tap one." On screen: **confirmed safe**.
7. **Beacon** turns orange, then red with the siren: "For people with no phone at all."
8. **Check-on list**: "Not everyone answers. After three tries the volunteer gets a list of who to check on, and anyone who pressed **Need help** is at the top."
9. Click a village: **Preview call**, switching between ಕನ್ನಡ / हिंदी / తెలుగు. "Every message names *that village's* shelter."
10. **Situation brief** (with an Anthropic key set): the taluk officer gets the priority actions, written from live data.

### 3:00 — Close (40 s)
- Speed up the drill → **All clear** messages → open **/reports**: "An automatic post-storm report: who we reached, who still needs a visit."
- "It costs paise per alert, runs on free services, and works on any phone. **The warning that reaches the field.**"

---

### If something breaks
| Problem | Fallback |
|---|---|
| A judge's phone gets nothing | Check **People** shows them and that the Telegram bot token is set; the dashboard's **Check-on list** still shows them as pending |
| No internet at the venue | The Android app keeps working offline (saved status, safety guide, queued "I'm safe"); the live dashboard needs the internet |
| Server asleep or slow | Open `/api/health` and wait about a minute; the free tier wakes up on the first request |
| Twilio trial message plays first | Mention "trial account". The keypad still works after it |
