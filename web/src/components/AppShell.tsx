"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { AlarmClock, BellRing, ChartColumn, ClipboardCheck, Database, FileText, LayoutDashboard, MessageCircleQuestion, Phone, QrCode, RadioTower, Settings, Users, Zap, MapPinned, UsersRound, HousePlus, HeartHandshake, LifeBuoy } from "lucide-react";
import { useConfig } from "@/lib/config";
import { useEngine } from "@/lib/store";
import { cx } from "@/lib/format";

const NAV: { href: string; label: string; icon: typeof Phone; demoOnly?: boolean }[] = [
  { href: "/dashboard", label: "Command centre", icon: LayoutDashboard },
  { href: "/phone", label: "Phone simulator (dev)", icon: Phone, demoOnly: true },
  { href: "/beacon", label: "Village beacons", icon: RadioTower },
  { href: "/villages", label: "Villages", icon: MapPinned },
  { href: "/people", label: "People", icon: Users },
  { href: "/individuals", label: "People safety (Boss)", icon: UsersRound },
  { href: "/help-requests", label: "Help requests", icon: LifeBuoy },
  { href: "/households", label: "Village households", icon: HousePlus },
  { href: "/household", label: "My household", icon: HeartHandshake },
  { href: "/analytics", label: "Analytics", icon: ChartColumn },
  { href: "/reports", label: "Storm reports", icon: FileText },
  { href: "/join", label: "Join (QR)", icon: QrCode },
  { href: "/alerts", label: "Browser alerts", icon: BellRing },
  { href: "/clock", label: "Field safety clock", icon: AlarmClock },
  { href: "/ask", label: "Ask Minchu", icon: MessageCircleQuestion },
  { href: "/data", label: "Open data", icon: Database },
  { href: "/judges", label: "For judges", icon: ClipboardCheck },
  { href: "/settings", label: "Integrations", icon: Settings },
];

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-2.5">
      <span className="grid size-8 place-items-center rounded-lg bg-bolt text-bolt-ink shadow-[0_0_24px_rgba(255,210,63,0.35)]">
        <Zap className="size-4.5" fill="currentColor" strokeWidth={0} />
      </span>
      {!compact && (
        <span className="leading-none">
          <span className="font-display text-lg font-bold tracking-tight">Minchu</span>
          <span className="ml-1.5 font-kn text-sm text-muted">ಮಿಂಚು</span>
        </span>
      )}
    </Link>
  );
}

export function ConnectionDot() {
  const connected = useEngine((s) => s.connected);
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-muted" title={connected ? "Connected to engine" : "Engine offline - retrying"}>
      <span className={cx("relative inline-flex size-2 rounded-full", connected ? "bg-good" : "bg-danger")}>
        {connected && <span className="absolute inset-0 animate-ping rounded-full bg-good opacity-60" />}
      </span>
      {connected ? "Live" : "Offline"}
    </span>
  );
}

export default function AppShell({ children, full = false }: { children: ReactNode; full?: boolean }) {
  const path = usePathname();
  const config = useConfig();
  // the phone simulator needs fake demo people, which a live deployment never has
  const nav = NAV.filter((n) => !n.demoOnly || config?.demo_data);
  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-[212px] shrink-0 flex-col border-r border-line bg-[#0c1117] px-3 py-4 lg:flex">
        <div className="px-1.5">
          <Logo />
        </div>
        <nav className="mt-7 flex flex-col gap-0.5">
          {nav.map(({ href, label, icon: Icon }) => {
            const active = path === href || (href !== "/" && path.startsWith(href));
            return (
              <Link
                key={href}
                href={href}
                className={cx(
                  "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
                  active ? "bg-panel-3 text-text" : "text-muted hover:bg-panel-2 hover:text-text",
                )}
              >
                <Icon className={cx("size-4", active ? "text-bolt" : "")} />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto space-y-2 px-1.5">
          <ConnectionDot />
          <p className="text-[10px] leading-relaxed text-faint">Village data © OpenStreetMap contributors. Weather: Open-Meteo, MET Norway.</p>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between border-b border-line px-4 py-2.5 lg:hidden">
          <Logo />
          <ConnectionDot />
        </div>
        <nav className="flex gap-1 overflow-x-auto border-b border-line px-2 py-1.5 lg:hidden">
          {nav.map(({ href, label }) => (
            <Link key={href} href={href} className={cx("shrink-0 rounded-md px-2.5 py-1.5 text-xs", path.startsWith(href) ? "bg-panel-3 text-text" : "text-muted")}>
              {label}
            </Link>
          ))}
        </nav>
        <main className={cx("min-w-0 flex-1", !full && "px-4 py-5 md:px-6 lg:px-8")}>{children}</main>
      </div>
    </div>
  );
}

export function PageHeader({ kicker, title, children, action }: { kicker?: string; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-3xl">
        {kicker && <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-bolt">{kicker}</div>}
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight md:text-3xl">{title}</h1>
        {children && <p className="mt-2 text-sm leading-relaxed text-muted">{children}</p>}
      </div>
      {action}
    </div>
  );
}
