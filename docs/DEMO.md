# Demo script (4 minutes)

**Setup before judges arrive** (5 min):

- [ ] Laptop: `.\dev.ps1`. Big screen on **/dashboard**, second tab on **/reports**.
- [ ] Judge phone: scan the **Basamma** QR on **/join** (same Wi-Fi), or open `http://<laptop-ip>:3000/phone`. Tap **Switch on**, then put it **face up on the judges' table**.
- [ ] Spare phone or tablet: open **/beacon/view?id=BCN-DEMO** full-screen and tap **Enable siren**. This is the village beacon.
- [ ] Optional: the ESP32 beacon on the table, already flashed with `BCN-DEMO`.
- [ ] Optional: with Twilio set up and `MINCHU_DEMO_PHONE` = a judge's verified number, their **real SIM** rings.
- [ ] Press the reset button on the dashboard so the map is clean. Speed 12×.
- [ ] Backup: a screen recording of a full run, in case the Wi-Fi dies.

---

### 0:00 — Hook (20 s)
> "Raise your hand if you know which natural disaster kills the most Indians every year."
> *(pause)* "Lightning. 2,558 people in 2023, more than floods and more than heatwaves."

### 0:20 — The insight (40 s)
> "Here's the thing: India can already *see* lightning coming. Karnataka has sensors and an app called Sidilu. IMD has Damini. But they're **apps**. The people who die are farmers like **Basamma**: a ₹1,200 keypad phone, reads Kannada slowly, standing in an open field at 2 pm. **The warning exists. It just never reaches her.**"
> "So we didn't build a better forecast. We built the **last mile**."

### 1:00 — Live demo (2 min)
1. **Start storm.** "This is a squall line forming south-west of Sindhanur, moving north-east at 38 km/h. Every dot is one of **1,490 real villages** from OpenStreetMap; half have a named school, clinic or hall within walking distance, and the call names it."
2. Point at the **yellow cones**: "That's where each storm will be in the next hour. Every village gets an ETA."
3. Villages turn **amber**: "Watch: only the village volunteer and the beacon. We don't call farmers for storms that might not come, or they'll stop answering."
4. **The judge's phone rings.** "Please answer it." *(It speaks Kannada: lightning in ~25 minutes, go to Government Hospital Jawalagera, 350 m south-east.)* "Press 1." On screen: **✅ Basamma confirmed safe**.
5. **Beacon** turns orange, then red with the siren: "For people with no phone at all: labourers, children."
6. Show the **check-on list**: "Not everyone answers. After three tries, the village volunteer gets a list of exactly who to go and check. Here's someone who pressed **2**: help is on the way."
7. Click a village: **Preview call**, switching between ಕನ್ನಡ / हिंदी / తెలుగు. "Every message names *that village's* shelter."
8. **Situation brief**: "One click, and the taluk officer gets the priority actions, written by Claude from live data."

### 3:00 — Close (40 s)
- Speed to 48× → **All clear** calls → open **/reports**: "An automatic post-storm report: who we reached, who still needs a visit."
- "It costs paise per alert, runs on free services, and works on any phone. **The warning that reaches the field.**"

---

### If something breaks
| Problem | Fallback |
|---|---|
| Phone doesn't ring | Use the laptop's **/phone** tab; the flow is identical |
| No internet | Everything runs offline except map tiles, live weather and gTTS. Calls still show their text |
| Engine crashed | `.\dev.ps1` again (about 5 s). State resets cleanly |
| Twilio trial message plays first | Mention "trial account". The keypad still works after it |
