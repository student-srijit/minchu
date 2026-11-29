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
