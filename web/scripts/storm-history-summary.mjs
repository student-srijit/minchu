// Reads the storm-history dataset (../data/storm-history/*.csv) and writes the small summary the /data page
// charts: src/data/storm-history-summary.json. The JSON is committed because the website is built from the
// web/ folder alone (the CSVs live one level up), so the page never reads the CSVs at build time.
//
//   cd web && npm run data:summary
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve("..", "data", "storm-history");
const out = path.resolve("src", "data", "storm-history-summary.json");

function readCsv(name) {
  const text = fs.readFileSync(path.join(dir, name), "utf8").replace(/^﻿/, "").trim();
  const [head, ...lines] = text.split(/\r?\n/);
  const cols = head.split(",");
  return lines.map((l) => {
    const cells = l.split(",");
    return Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? ""]));
  });
}

const card = JSON.parse(fs.readFileSync(path.join(dir, "dataset.json"), "utf8"));
const hourly = readCsv("hourly_thunder.csv");
const daily = readCsv("daily_summary.csv");

// every month in the period, including months with no thunder (a missing bar must mean zero, not "no data")
const byMonthMap = new Map();
const [sy, sm] = card.period.start.split("-").map(Number);
const [ey, em] = card.period.end.split("-").map(Number);
for (let y = sy, m = sm; y < ey || (y === ey && m <= em); m === 12 ? (y++, (m = 1)) : m++) byMonthMap.set(`${y}-${String(m).padStart(2, "0")}`, 0);
for (const r of hourly) {
  const ym = r.time_ist.slice(0, 7);
  byMonthMap.set(ym, (byMonthMap.get(ym) ?? 0) + 1);
}
const byMonth = [...byMonthMap].map(([ym, hours]) => ({ ym, hours }));

const byHour = Array.from({ length: 24 }, (_, h) => ({ hour: h, hours: 0 }));
for (const r of hourly) byHour[Number(r.time_ist.slice(11, 13))].hours++;

// CAPE is not a switch: how often high CAPE meant thunder, and how often thunder had high CAPE
const HIGH = 2000;
const highDays = daily.filter((r) => Number(r.max_cape_jkg) >= HIGH);
const thunderDays = daily.filter((r) => Number(r.thunder_hours) > 0);
const cape = {
  threshold: HIGH,
  highCapeTalukDays: highDays.length,
  highCapeWithThunder: highDays.filter((r) => Number(r.thunder_hours) > 0).length,
  thunderTalukDays: thunderDays.length,
  thunderWithHighCape: thunderDays.filter((r) => Number(r.max_cape_jkg) >= HIGH).length,
};

const afternoon = byHour.filter((h) => h.hour >= 14 && h.hour <= 18).reduce((a, h) => a + h.hours, 0);
const summary = {
  name: card.name,
  period: card.period,
  points: card.points,
  hoursPerPoint: card.hours_per_point,
  thunderHours: card.thunder_hours,
  thunderDays: card.thunder_days_any_taluk,
  widespreadDays: card.widespread_days,
  afternoonShare: afternoon / hourly.length,
  byMonth,
  byHour,
  cape,
  builtFrom: card.built_at_utc,
};
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(summary, null, 2) + "\n");
console.log(`wrote ${path.relative(process.cwd(), out)}: ${byMonth.length} months, ${hourly.length} thunder hours, afternoon share ${(summary.afternoonShare * 100).toFixed(0)}%`);
