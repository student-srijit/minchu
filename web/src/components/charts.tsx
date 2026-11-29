"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { compact } from "@/lib/format";

export interface Series {
  key: string;
  label: string;
  color: string;
  values: number[];
}

function niceMax(v: number): number {
  if (v <= 0) return 10;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Multi-series line chart: 2px lines, ~10% area wash for the first series, hairline grid,
 *  legend + end labels, crosshair tooltip. One y-axis only. */
export function LineChart({ labels, series, height = 240 }: { labels: string[]; series: Series[]; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: 44, r: 70, t: 12, b: 26 };
  const n = labels.length;
  const max = niceMax(Math.max(1, ...series.flatMap((s) => s.values)));
  const iw = Math.max(10, width - pad.l - pad.r);
  const ih = height - pad.t - pad.b;
  const x = (i: number) => pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const xTicks = useMemo(() => {
    if (n <= 1) return [0];
    const k = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 90))));
    return Array.from({ length: n }, (_, i) => i).filter((i) => i % k === 0);
  }, [n, iw]);

  if (!n) return <div ref={ref} className="grid h-[200px] place-items-center text-sm text-faint">No storm data yet - run a scenario.</div>;

  return (
    <div ref={ref} className="relative">
      <div className="mb-2 flex flex-wrap gap-4 text-[11px] text-muted">
        {series.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded" style={{ background: s.color }} /> {s.label}
          </span>
        ))}
      </div>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={series.map((s) => `${s.label}: latest ${s.values[s.values.length - 1] ?? 0}`).join("; ")}
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = e.clientX - r.left;
          const i = Math.round(((px - pad.l) / iw) * (n - 1));
          setHover(i >= 0 && i < n ? i : null);
        }}
        onMouseLeave={() => setHover(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={pad.l + iw} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth={1} />
            <text x={pad.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-[var(--faint)] text-[10px] tnum">
              {compact(t)}
            </text>
          </g>
        ))}
        {xTicks.map((i) => (
          <text key={i} x={x(i)} y={height - 8} textAnchor="middle" className="fill-[var(--faint)] text-[10px] tnum">
            {labels[i]}
          </text>
        ))}
        {series[0] && (
          <path
            d={`M${x(0)},${y(0)} ` + series[0].values.map((v, i) => `L${x(i)},${y(v)}`).join(" ") + ` L${x(n - 1)},${y(0)} Z`}
            fill={series[0].color}
            opacity={0.1}
          />
        )}
        {series.map((s) => (
          <path key={s.key} d={s.values.map((v, i) => `${i ? "L" : "M"}${x(i)},${y(v)}`).join(" ")} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {series.map((s) => {
          const v = s.values[n - 1] ?? 0;
          return (
            <g key={s.key}>
              <circle cx={x(n - 1)} cy={y(v)} r={4} fill={s.color} stroke="var(--panel)" strokeWidth={2} />
              <text x={x(n - 1) + 8} y={y(v)} dy="0.32em" className="fill-[var(--text)] text-[11px] font-semibold tnum">
                {compact(v)}
              </text>
            </g>
          );
        })}
        {hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} stroke="var(--muted)" strokeWidth={1} />
            {series.map((s) => (
              <circle key={s.key} cx={x(hover)} cy={y(s.values[hover] ?? 0)} r={4} fill={s.color} stroke="var(--panel)" strokeWidth={2} />
            ))}
          </g>
        )}
      </svg>
      {hover !== null && (
        <div
          className="pointer-events-none absolute z-10 rounded-lg border border-line-2 bg-panel-2 px-2.5 py-1.5 text-[11px] shadow-xl"
          style={{ left: Math.min(x(hover) + 12, width - 150), top: 28 }}
        >
          <div className="mb-0.5 font-mono text-faint">{labels[hover]}</div>
          {series.map((s) => (
            <div key={s.key} className="flex items-center gap-1.5">
              <span className="inline-block size-2 rounded-full" style={{ background: s.color }} />
              <span className="text-muted">{s.label}</span>
              <span className="tnum ml-auto pl-3 font-semibold text-text">{(s.values[hover] ?? 0).toLocaleString("en-IN")}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Single-series horizontal bars: <=24px thick, 4px rounded data end, value at the tip. */
export function BarList({ rows, color = "var(--series-1)", format = compact }: { rows: { label: string; value: number; sub?: string }[]; color?: string; format?: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label} className="group" title={`${r.label}: ${r.value.toLocaleString("en-IN")}`}>
          <div className="mb-1 flex justify-between text-[12px]">
            <span className="text-muted">
              {r.label} {r.sub && <span className="text-faint">· {r.sub}</span>}
            </span>
            <span className="tnum font-semibold text-text">{format(r.value)}</span>
          </div>
          <div className="h-2.5 w-full rounded-r bg-panel-3">
            <div className="h-full rounded-r-[4px] transition-[width] duration-500 group-hover:brightness-110" style={{ width: `${(100 * r.value) / max}%`, background: color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
