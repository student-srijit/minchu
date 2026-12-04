# Minchu storm history: Raichur, Yadgir, Koppal

Hourly thunderstorm indicators for the 20 taluks Minchu covers, **5 Oct 2025 to 26 Nov 2026** (418 days, 10,032 hours per taluk). Built by [`engine/scripts/build_storm_history.py`](../../engine/scripts/build_storm_history.py) from the free [Open-Meteo Historical Forecast API](https://open-meteo.com/en/docs/historical-forecast-api) (CC BY 4.0). No key needed; re-run the script to rebuild or extend it.

> **What this is not.** These are *model-derived thunderstorm indicators* (the weather model's thunderstorm code and its convective energy), **not observed lightning strikes**. There is no strike-detection network feeding it. Use it to study when and where thunderstorms are likely in this region and to test Minchu's warning logic, not to count real strikes.

## Files

| File | Rows | What it holds |
|---|---|---|
| `points.csv` | 20 | The taluk points used: `point_id`, `taluk`, `district`, `lat`, `lon` (taluk centre, from OpenStreetMap). |
| `hourly_thunder.csv` | 630 | Every hour in which a taluk's model reported a thunderstorm (WMO code 95 or 96). Columns: `time_ist`, `point_id`, `taluk`, `weather_code`, `cape_jkg`, `precip_mm`, `temp_c`, `gust_kmh`. |
| `daily_summary.csv` | 8,360 | One row per taluk per day, **including quiet days** (so rates can be computed): `thunder_hours`, `first_thunder_hour`, `last_thunder_hour` (IST hour), `max_cape_jkg`, `precip_mm`, `max_gust_kmh`. |
| `regional_days.csv` | 84 | One row per day with thunder in at least one taluk: `taluks_with_thunder`, `widespread` (3 or more taluks), `thunder_taluk_hours`, `peak_hour_ist`, `max_cape_jkg`, `max_gust_kmh`, `taluks`. |
| `dataset.json` | 1 | The machine-readable card: period, counts, source, kind. |

Times are Indian Standard Time. `weather_code` 95 = thunderstorm, 96 = thunderstorm with slight hail (WMO). CAPE is convective available potential energy in J/kg (higher means more energy for a storm).

## What the data shows

- **84 thunder days** in the period, **54 of them widespread** (thunder in 3 or more taluks). 630 thunder taluk-hours in total.
- **Season:** almost all of it falls in June to August 2026 (110, 171 and 169 taluk-hours), plus October 2025 (106). November to May is nearly empty (21 taluk-hours in total).
- **Time of day:** 63% of thunder hours fall between 14:00 and 18:59 IST, peaking at 16:00. Widespread days most often peak at 15:00 or 16:00. That is the farm-work window Minchu warns for.
- **Where:** every taluk sees thunder; Koppala (48 hours), Shahapura (42), Shorapur (39) and Sindhanuru (37) the most, Kanakagiri (20) the fewest. The spread between taluks is small, so treat the ranking as weak evidence.
- **CAPE is not a switch.** Thunder hours have a median CAPE of about 1,150 J/kg. Of the 940 taluk-days with CAPE of 2,000 or more, only 113 (12%) had thunder, and of the 438 taluk-days with thunder, only 113 (26%) reached that CAPE. High CAPE alone over-warns and low CAPE can still be a storm, which is why Minchu uses storm cells and movement, not CAPE.

## Limits you should know

1. **Short and uneven.** One monsoon season (2026) plus the end of 2025. It is a starting point, not a climatology.
2. **Why it starts on 5 Oct 2025.** Before that date this archive's weather code **never reports a thunderstorm**, not even in monsoon, although CAPE is present. The underlying model changed on that date. Starting earlier would have produced two years of false "no thunder", so those years are left out. Check the archive again before extending backwards.
3. **`lightning_potential` is not included.** The archive returns it empty.
4. **Model, not measurement.** Thunder in a taluk-centre grid cell does not mean thunder over every village in that taluk, and the model can miss or invent storms. It is also coarser than what the live system watches (81 grid points).
5. **No personal data.** Nothing here relates to any person.

## Rebuild or extend

```bash
cd engine
python -m scripts.build_storm_history                # 2025-10-05 to three days ago
python -m scripts.build_storm_history --end 2027-06-30
```

It makes about 16 requests (about two minutes) and backs off politely if the API answers 429. Please keep the attribution when you share the data: *Weather data by [Open-Meteo.com](https://open-meteo.com/), CC BY 4.0.*

## Using it: replay in the dashboard

The engine ships a compact copy of the thunder hours (`engine/minchu/data/storm_replay.json`, 19 KB) and turns the strongest days into **drill scenarios**, so the operator can run "what Minchu would have done on that day". Open the dashboard as operator, press **Drill**, and pick a scenario named *Real storm replay: ...* (the three hand-written storms are still there, labelled as simulations).

Nine replays are made at startup: the eight widest days (most taluks, then most taluk-hours, then highest CAPE) and the strongest day with thunder in a single taluk.

- `replay_2026-08-03`: 17 taluks, 15:00-20:00 IST, peak 18:00
- `replay_2025-10-23`: 15 taluks, 15:00-20:00 IST, peak 15:00
- `replay_2026-07-28`: 13 taluks, 14:00-18:00 IST, peak 17:00
- `replay_2026-06-28`: 14 taluks, 16:00-21:00 IST, peak 18:00
- `replay_2026-08-06`: 12 taluks, 15:00-20:00 IST, peak 17:00
- `replay_2026-07-29`: 12 taluks, 11:00-16:00 IST, peak 13:00
- `replay_2026-08-05`: 13 taluks, 13:00-18:00 IST, peak 15:00
- `replay_2026-07-19`: 12 taluks, 17:00-22:00 IST, peak 19:00
- `replay_2026-08-01`: 1 taluk, 15:00-17:00 IST, peak 16:00 (the single-taluk case)

How a day becomes a storm (`engine/minchu/replay.py`, deterministic):

1. Only the strongest 5-hour window of the day is replayed, and quiet gaps inside it are squeezed to 2 hours, so a drill never waits half a day.
2. A taluk with thunder in consecutive hours is one cell. Thunder in the *next* hour in a nearby taluk (within 55 km, nearest first, one-to-one) continues the same cell, which then moves from the first taluk centre to the last at the speed that implies. A cell that stayed in one taluk is stationary.
3. Strength comes from CAPE (3,500 J/kg and above is full strength), size from rainfall and gusts (radius 6 to 15 km), strike rate from CAPE (4 to 12 per minute).

What this is, honestly: a **reconstruction from model-derived indicators**, not observed lightning and not radar. Positions are taluk centres, movement between hours is inferred, and a storm that appears over a taluk with no approach gives villages no lead time, exactly like the hand-written "popcorn" scenario. A replay only runs in drill mode, labels every message "DRILL" like any drill, needs no network, and never starts by itself.

To refresh after extending the dataset: `python -m scripts.build_storm_history` then `python -m scripts.build_replay_data` (both in `engine/`).

