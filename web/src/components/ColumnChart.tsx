"use client";

import { useEffect, useRef, useState } from "react";

export interface Column {
  label: string;
  value: number;
  /** longer label for the tooltip and the table */
  title?: string;
}

function niceMax(v: number): number {
  if (v <= 0) return 4;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(640);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/**
 * One series of magnitudes as vertical columns: a single hue, bars anchored on the zero baseline with a
 * 4px rounded data end, a 2px gap between bars, a hairline grid, the peak labelled directly, a hover
 * tooltip, and the same numbers available as a table for screen readers and anyone who prefers one.
 */
export default function ColumnChart({
  columns,
  unit,
  ariaLabel,
  height = 240,
  labelEvery = 1,
  color = "var(--series-1)",
}: {
  columns: Column[];
  /** what one unit of value is, e.g. "taluk-hours" */
  unit: string;
  ariaLabel: string;
  height?: number;
  /** show every n-th x label */
  labelEvery?: number;
  color?: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const pad = { l: 40, r: 8, t: 22, b: 26 };
  const n = columns.length;
  const peak = columns.reduce((best, c, i) => (c.value > columns[best].value ? i : best), 0);
  const max = niceMax(Math.max(...columns.map((c) => c.value), 1));
  const iw = width - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const band = iw / n;
  const bw = Math.min(30, Math.max(3, band - 2));
  const x = (i: number) => pad.l + band * i + (band - bw) / 2;
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const ticks = [0, 0.5, 1].map((f) => f * max);
  const total = columns.reduce((a, c) => a + c.value, 0);

  return (
    <div ref={ref} className="relative">
      <svg width={width} height={height} role="img" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={pad.l + iw} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth={1} />
            <text x={pad.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-[var(--faint)] text-[10px] tnum">
              {t.toLocaleString("en-IN")}
            </text>
          </g>
        ))}
        {columns.map((c, i) => {
          const h = Math.max(0, ih - (y(c.value) - pad.t));
          const r = Math.min(4, bw / 2, h);
          const top = y(c.value);
          // a zero month is drawn as nothing at all, never as a sliver, so empty really reads as empty
          const d = c.value > 0 ? `M${x(i)},${pad.t + ih} V${top + r} Q${x(i)},${top} ${x(i) + r},${top} H${x(i) + bw - r} Q${x(i) + bw},${top} ${x(i) + bw},${top + r} V${pad.t + ih} Z` : "";
          return (
            <g key={c.label + i} onMouseEnter={() => setHover(i)}>
              <rect x={pad.l + band * i} y={pad.t} width={band} height={ih} fill="transparent" />
              {d && <path d={d} fill={color} opacity={hover === null || hover === i ? 1 : 0.55} />}
              {i % labelEvery === 0 && (
                <text x={x(i) + bw / 2} y={height - 8} textAnchor="middle" className="fill-[var(--faint)] text-[10px] tnum">
                  {c.label}
                </text>
              )}
            </g>
          );
        })}
        <line x1={pad.l} x2={pad.l + iw} y1={pad.t + ih} y2={pad.t + ih} stroke="var(--line-2)" strokeWidth={1} />
        {columns[peak].value > 0 && (
          <text x={Math.min(x(peak) + bw / 2, width - 28)} y={y(columns[peak].value) - 6} textAnchor="middle" className="fill-[var(--text)] text-[11px] font-semibold tnum">
            {columns[peak].value.toLocaleString("en-IN")}
          </text>
        )}
      </svg>
      {hover !== null && (
        <div
          className="pointer-events-none absolute z-10 rounded-lg border border-line-2 bg-panel-2 px-2.5 py-1.5 text-[11px] shadow-xl"
          style={{ left: Math.min(Math.max(x(hover) - 40, 0), width - 150), top: 0 }}
        >
          <div className="font-mono text-faint">{columns[hover].title ?? columns[hover].label}</div>
          <div>
            <span className="tnum font-semibold text-text">{columns[hover].value.toLocaleString("en-IN")}</span> <span className="text-muted">{unit}</span>
          </div>
        </div>
      )}
      <div className="mt-1 flex items-center justify-between text-[11px] text-faint">
        <span>
          {total.toLocaleString("en-IN")} {unit} in total
        </span>
        <button type="button" onClick={() => setTable((t) => !t)} className="font-semibold text-bolt hover:underline" aria-expanded={table}>
          {table ? "Hide table" : "Show as table"}
        </button>
      </div>
      {table && (
        <table className="mt-2 w-full text-left text-xs">
          <caption className="sr-only">{ariaLabel}</caption>
          <thead className="text-faint">
            <tr>
              <th className="py-1 pr-3 font-medium">Period</th>
              <th className="py-1 font-medium">{unit}</th>
            </tr>
          </thead>
          <tbody>
            {columns.map((c, i) => (
              <tr key={c.label + i} className="border-t border-line">
                <td className="py-1 pr-3 text-muted">{c.title ?? c.label}</td>
                <td className="tnum py-1 text-text">{c.value.toLocaleString("en-IN")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
