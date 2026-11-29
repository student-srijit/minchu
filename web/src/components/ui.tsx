"use client";

import type { ReactNode } from "react";
import { cx, LEVELS } from "@/lib/format";
import type { Level } from "@/lib/types";

export function Panel({ title, kicker, action, children, className, bodyClass }: { title?: ReactNode; kicker?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={cx("rounded-2xl border border-line bg-panel/90 backdrop-blur-sm", className)}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            {kicker && <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-faint">{kicker}</div>}
            {title && <h2 className="truncate text-sm font-semibold text-text">{title}</h2>}
          </div>
          {action}
        </header>
      )}
      <div className={cx("p-4", bodyClass)}>{children}</div>
    </section>
  );
}

export function LevelBadge({ level, size = "sm", kn = false }: { level: Level; size?: "sm" | "md" | "lg"; kn?: boolean }) {
  const m = LEVELS[level] ?? LEVELS.clear;
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 rounded-full font-semibold whitespace-nowrap",
        size === "sm" && "px-2 py-0.5 text-[11px]",
        size === "md" && "px-2.5 py-1 text-xs",
        size === "lg" && "px-3.5 py-1.5 text-sm",
      )}
      style={{ background: m.color, color: m.ink }}
    >
      <span aria-hidden>{m.icon}</span>
      {m.label}
      {kn && <span className="font-kn font-medium opacity-90">· {m.kn}</span>}
    </span>
  );
}

export function StatTile({ label, value, sub, accent, icon }: { label: string; value: ReactNode; sub?: ReactNode; accent?: string; icon?: ReactNode }) {
  return (
    <div className="relative overflow-hidden rounded-xl border border-line bg-panel-2 px-3.5 py-3">
      {accent && <span className="absolute inset-y-0 left-0 w-[3px]" style={{ background: accent }} />}
      <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
        {icon}
        {label}
      </div>
      <div className="tnum mt-1 font-display text-2xl font-semibold leading-none text-text">{value}</div>
      {sub && <div className="mt-1.5 text-[11px] text-faint">{sub}</div>}
    </div>
  );
}

export function Button({
  children,
  onClick,
  variant = "ghost",
  size = "md",
  disabled,
  className,
  type = "button",
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "ghost" | "danger" | "solid";
  size?: "sm" | "md" | "lg";
  disabled?: boolean;
  className?: string;
  type?: "button" | "submit";
  title?: string;
}) {
  return (
    <button
      type={type}
      title={title}
      onClick={onClick}
      disabled={disabled}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bolt disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" && "h-7 px-2.5 text-xs",
        size === "md" && "h-9 px-3.5 text-sm",
        size === "lg" && "h-12 px-5 text-base",
        variant === "primary" && "bg-bolt text-bolt-ink hover:bg-[#ffe073]",
        variant === "solid" && "bg-panel-3 text-text hover:bg-line-2",
        variant === "ghost" && "border border-line-2 text-text hover:bg-panel-3",
        variant === "danger" && "bg-danger text-white hover:bg-[#e85253]",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Pill({ children, tone = "neutral", className }: { children: ReactNode; tone?: "neutral" | "good" | "bad" | "warn" | "info" | "bolt"; className?: string }) {
  const tones: Record<string, string> = {
    neutral: "bg-panel-3 text-muted",
    good: "bg-[#0aac23]/15 text-[#5fdc72]",
    bad: "bg-[#dc3c3d]/18 text-[#ff8a8b]",
    warn: "bg-[#fbb315]/15 text-[#ffd06b]",
    info: "bg-[#338ced]/15 text-[#8cc2ff]",
    bolt: "bg-bolt/15 text-bolt",
  };
  return <span className={cx("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap", tones[tone], className)}>{children}</span>;
}

/** One whole split into parts (safe / help / pending). Legend always present, 2px surface gaps. */
export function SegmentedBar({ parts, height = 12 }: { parts: { label: string; value: number; color: string }[]; height?: number }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  return (
    <div>
      <div className="flex w-full gap-[2px] overflow-hidden rounded-full bg-panel-3" style={{ height }} role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(", ")}>
        {total > 0 &&
          parts
            .filter((p) => p.value > 0)
            .map((p) => <div key={p.label} title={`${p.label}: ${p.value.toLocaleString("en-IN")}`} style={{ width: `${(100 * p.value) / total}%`, background: p.color }} className="h-full first:rounded-l-full last:rounded-r-full" />)}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted">
        {parts.map((p) => (
          <span key={p.label} className="inline-flex items-center gap-1.5">
            <span className="inline-block size-2 rounded-full" style={{ background: p.color }} />
            {p.label}
            <span className="tnum font-semibold text-text">{p.value.toLocaleString("en-IN")}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-8 text-center">
      {icon && <div className="text-faint">{icon}</div>}
      <div className="text-sm font-medium text-muted">{title}</div>
      {children && <div className="max-w-xs text-xs text-faint">{children}</div>}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-line-2 bg-panel-3 px-1.5 py-0.5 font-mono text-[10px] text-muted">{children}</kbd>;
}
