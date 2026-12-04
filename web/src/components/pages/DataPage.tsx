"use client";

import { Download, ExternalLink, TriangleAlert } from "lucide-react";
import ColumnChart from "@/components/ColumnChart";
import { Panel, Pill, StatTile } from "@/components/ui";
import summary from "@/data/storm-history-summary.json";

const REPO = "https://github.com/student-srijit/minchu/tree/main/data/storm-history";
const RAW = "https://raw.githubusercontent.com/student-srijit/minchu/main/data/storm-history";

const FILES: { file: string; rows: string; what: string }[] = [
  { file: "points.csv", rows: String(summary.points), what: "The 20 taluk points: id, taluk, district, latitude, longitude." },
  { file: "hourly_thunder.csv", rows: summary.thunderHours.toLocaleString("en-IN"), what: "Every hour in which a taluk's model reported a thunderstorm, with CAPE, rain, temperature and gusts." },
  { file: "daily_summary.csv", rows: (summary.points * (summary.hoursPerPoint / 24)).toLocaleString("en-IN"), what: "One row per taluk per day, including quiet days, so rates can be computed." },
  { file: "regional_days.csv", rows: String(summary.thunderDays), what: "One row per day with thunder anywhere: how many taluks, the peak hour, whether it was widespread." },
  { file: "dataset.json", rows: "1", what: "Machine-readable card: period, counts, source, kind." },
];

const LIMITS = [
  "Short and uneven: one monsoon season (2026) plus the end of 2025. A starting point, not a climatology.",
  "It starts on 5 Oct 2025 because before that date this archive never reports a thunderstorm, even in monsoon, although CAPE is present: the weather model changed. Starting earlier would have shown two years of false “no thunder”.",
  "Lightning potential is not included: the archive returns it empty.",
  "Model, not measurement. Thunder in a taluk-centre cell does not mean thunder over every village, and the model can miss or invent storms. It is coarser than what the live system watches.",
  "No personal data: nothing here relates to any person.",
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5)) - 1]} ${ym.slice(2, 4)}`;
const monthTitle = (ym: string) => `${MONTHS[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`;
const hh = (h: number) => String(h).padStart(2, "0");
const pct = (a: number, b: number) => Math.round((100 * a) / b);

export default function DataPage() {
  const s = summary;
  const monthCols = s.byMonth.map((m) => ({ label: monthLabel(m.ym), title: monthTitle(m.ym), value: m.hours }));
  const hourCols = s.byHour.map((h) => ({ label: hh(h.hour), title: `${hh(h.hour)}:00 to ${hh(h.hour)}:59 IST`, value: h.hours }));
  const peakMonth = s.byMonth.reduce((a, m) => (m.hours > a.hours ? m : a));
  const peakHour = s.byHour.reduce((a, h) => (h.hours > a.hours ? h : a));
  const c = s.cape;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex gap-3 rounded-2xl border border-[#ffd06b]/50 bg-[#ffd06b]/5 p-4 text-sm">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[#ffd06b]" />
        <p className="text-muted">
          <b className="text-text">These are model-derived thunderstorm indicators, not observed lightning strikes.</b> The data comes from a weather model&apos;s thunderstorm code and its convective energy (CAPE). No strike-detection network feeds it. Use it to study when and where thunderstorms are likely in this region, not to count real strikes.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Thunder days" value={s.thunderDays} sub="at least one of 20 taluks" accent="var(--series-1)" />
        <StatTile label="Widespread days" value={s.widespreadDays} sub="thunder in 3 or more taluks" accent="var(--series-1)" />
        <StatTile label="Thunder taluk-hours" value={s.thunderHours.toLocaleString("en-IN")} sub="hours × taluks with thunder" accent="var(--series-1)" />
        <StatTile label="Period covered" value={`${Math.round(s.hoursPerPoint / 24)} days`} sub={`${s.period.start} to ${s.period.end}`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel kicker="When in the year" title="Thunder taluk-hours by month">
          <p className="mb-3 text-xs text-muted">
            Busiest month: <b className="text-text">{monthTitle(peakMonth.ym)}</b> ({peakMonth.hours.toLocaleString("en-IN")}). Months with no bar had no thunder.
          </p>
          <ColumnChart columns={monthCols} unit="taluk-hours" ariaLabel="Thunder taluk-hours by month, October 2025 to November 2026" height={240} labelEvery={2} />
        </Panel>
        <Panel kicker="When in the day" title="Thunder taluk-hours by hour of day (IST)">
          <p className="mb-3 text-xs text-muted">
            <b className="text-text">{pct(s.afternoonShare, 1)}%</b> of thunder hours fall between 14:00 and 18:59; the busiest hour is <b className="text-text">{hh(peakHour.hour)}:00</b>. That is the afternoon farm-work window Minchu warns for.
          </p>
          <ColumnChart columns={hourCols} unit="taluk-hours" ariaLabel="Thunder taluk-hours by hour of day in Indian Standard Time" height={240} labelEvery={2} />
        </Panel>
      </div>

      <Panel kicker="Why Minchu tracks storms, not just CAPE" title="High CAPE is not a switch">
        <div className="grid gap-4 md:grid-cols-2">
          <StatTile label={`Taluk-days with CAPE ≥ ${c.threshold.toLocaleString("en-IN")} J/kg that had thunder`} value={`${pct(c.highCapeWithThunder, c.highCapeTalukDays)}%`} sub={`${c.highCapeWithThunder} of ${c.highCapeTalukDays}`} />
          <StatTile label="Taluk-days with thunder that reached that CAPE" value={`${pct(c.thunderWithHighCape, c.thunderTalukDays)}%`} sub={`${c.thunderWithHighCape} of ${c.thunderTalukDays}`} />
        </div>
        <p className="mt-3 text-sm leading-relaxed text-muted">High energy alone over-warns, and many storms form with less. That is why Minchu follows real storm cells and their movement instead of warning on CAPE.</p>
      </Panel>

      <Panel kicker="Get the data" title="Five small files, free to use" action={<a href={REPO} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-bolt hover:underline">On GitHub <ExternalLink className="size-3" /></a>}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-faint">
              <tr>
                <th className="py-1.5 pr-3 font-medium">File</th>
                <th className="py-1.5 pr-3 font-medium">Rows</th>
                <th className="py-1.5 font-medium">What it holds</th>
              </tr>
            </thead>
            <tbody>
              {FILES.map((f) => (
                <tr key={f.file} className="border-t border-line align-top">
                  <td className="py-2 pr-3">
                    <a href={`${RAW}/${f.file}`} className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-bolt hover:underline">
                      <Download className="size-3" /> {f.file}
                    </a>
                  </td>
                  <td className="tnum py-2 pr-3 text-muted">{f.rows}</td>
                  <td className="py-2 text-muted">{f.what}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-faint">
          Times are Indian Standard Time. Weather code 95 is a thunderstorm and 96 a thunderstorm with slight hail (WMO). CAPE is in J/kg. Rebuild or extend it with <code className="rounded bg-panel-3 px-1 font-mono">engine/scripts/build_storm_history.py</code>.
        </p>
      </Panel>

      <Panel kicker="Read before you use it" title={<span className="inline-flex items-center gap-2">Limits <Pill tone="warn">model-derived</Pill></span>}>
        <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted">
          {LIMITS.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-faint">
          Weather data by{" "}
          <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="text-bolt hover:underline">
            Open-Meteo.com
          </a>
          , licensed CC BY 4.0. Please keep this attribution when you share the data.
        </p>
      </Panel>
    </div>
  );
}
