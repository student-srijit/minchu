"use client";

import { useMemo } from "react";
import { useEngine } from "@/lib/store";
import { compass, hm, LEVELS } from "@/lib/format";

const W = 520;
const H = 416;
const PAD = 22;

/**
 * A live radar of the pilot region: every real village (from OpenStreetMap), coloured by its current threat
 * level, with the thunderstorm cells and strikes the engine is tracking right now. Nothing here is invented:
 * with no storm it simply shows the quiet map.
 */
export default function HeroVisual() {
  const villages = useEngine((s) => s.villages);
  const snap = useEngine((s) => s.snapshot);
  const connected = useEngine((s) => s.connected);

  // fit the map to the real villages
  const proj = useMemo(() => {
    if (!villages.size) return null;
    let la0 = 90, la1 = -90, lo0 = 180, lo1 = -180;
    for (const v of villages.values()) {
      la0 = Math.min(la0, v.lat);
      la1 = Math.max(la1, v.lat);
      lo0 = Math.min(lo0, v.lon);
      lo1 = Math.max(lo1, v.lon);
    }
    const latMid = (la0 + la1) / 2;
    const cos = Math.cos((latMid * Math.PI) / 180);
    const k = Math.min((W - 2 * PAD) / ((lo1 - lo0) * cos), (H - 2 * PAD) / (la1 - la0));
    const cx = W / 2 - (((lo0 + lo1) / 2) * cos * k);
    const cy = H / 2 + ((la0 + la1) / 2) * k;
    return { k, x: (lon: number) => cx + lon * cos * k, y: (lat: number) => cy - lat * k };
  }, [villages]);

  const pts = useMemo(() => (proj ? [...villages.values()].map((v) => ({ id: v.id, x: proj.x(v.lon), y: proj.y(v.lat) })) : []), [proj, villages]);
  const levelOf = useMemo(() => {
    const m = new Map<number, number>();
    for (const r of snap?.levels ?? []) m.set(r[0], r[1]);
    return m;
  }, [snap?.levels]);

  const cells = snap?.cells ?? [];
  const mode = snap?.mode;
  const colorFor = (code: number) => (code === 3 ? LEVELS.danger.color : code === 2 ? LEVELS.warning.color : code === 1 ? LEVELS.watch.color : "#4a5c72");

  return (
    <div className="relative aspect-[5/4] w-full overflow-hidden rounded-[28px] border border-line bg-[#0b1016] shadow-[0_40px_120px_rgba(0,0,0,0.55)]">
      <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full" aria-label="Live radar of Raichur, Yadgir and Koppal">
        <defs>
          <radialGradient id="storm" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#dc3c3d" stopOpacity="0.75" />
            <stop offset="55%" stopColor="#f18a59" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#f18a59" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="sweep" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#ffd23f" stopOpacity="0" />
            <stop offset="100%" stopColor="#ffd23f" stopOpacity="0.14" />
          </linearGradient>
          <pattern id="grid" width="26" height="26" patternUnits="userSpaceOnUse">
            <path d="M26 0H0V26" fill="none" stroke="#1a2430" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width={W} height={H} fill="url(#grid)" />
        <g style={{ transformOrigin: `${W / 2}px ${H / 2}px` }} className="animate-sweep">
          <path d={`M${W / 2} ${H / 2} L ${W} ${H / 2} A ${W / 2} ${W / 2} 0 0 0 ${W - 44} ${H / 2 - 145} Z`} fill="url(#sweep)" />
        </g>
        <circle cx={W / 2} cy={H / 2} r="120" fill="none" stroke="#1f2b39" />
        <circle cx={W / 2} cy={H / 2} r="200" fill="none" stroke="#1a2430" />

        {/* real villages, coloured by their live threat level */}
        {pts.map((p) => {
          const code = levelOf.get(p.id) ?? 0;
          return <circle key={p.id} cx={p.x} cy={p.y} r={code ? 2.6 : 1.4} fill={colorFor(code)} opacity={code ? 0.95 : 0.7} />;
        })}

        {/* real storm cells */}
        {proj &&
          cells.map((c) => {
            const x = proj.x(c.lon);
            const y = proj.y(c.lat);
            const r = Math.max(10, (c.radius_km / 111) * proj.k);
            const h = (c.heading * Math.PI) / 180;
            return (
              <g key={c.id}>
                <circle cx={x} cy={y} r={r * 1.7} fill="url(#storm)" />
                <circle cx={x} cy={y} r={r} fill="none" stroke="#dc3c3d" strokeWidth="1.5" />
                <line x1={x} y1={y} x2={x + Math.sin(h) * (r + 26)} y2={y - Math.cos(h) * (r + 26)} stroke="#ffd23f" strokeWidth="1.5" strokeDasharray="3 3" />
                <text x={x} y={y + 3} textAnchor="middle" fill="#ffd23f" fontSize="10" fontWeight="700" letterSpacing="0.04em">
                  {Math.round(c.speed_kmh)} km/h {compass(c.heading)}
                </text>
              </g>
            );
          })}

        {/* real lightning strikes */}
        {proj && (snap?.strikes ?? []).slice(0, 60).map((s) => <circle key={s.id} cx={proj.x(s.lon)} cy={proj.y(s.lat)} r={2.2} fill="#ffd23f" />)}
      </svg>

      <div className="absolute left-[5%] top-[6%] flex items-center gap-2 rounded-xl border border-line bg-[#121a24]/90 px-3 py-2 text-[11px] backdrop-blur">
        {mode === "sim" ? (
          <span className="rounded bg-bolt px-1.5 py-0.5 text-[10px] font-extrabold tracking-wider text-bolt-ink">DRILL</span>
        ) : (
          <span className={`size-2 rounded-full ${connected ? "bg-good" : "bg-faint"}`} />
        )}
        <span className="text-muted">
          {!connected || !snap ? "Connecting to the live engine…" : mode === "sim" ? "Simulated storm" : `Live · updated ${snap.live?.updated_at ? hm(snap.live.updated_at) : "…"}`}
        </span>
      </div>

      {connected && snap && cells.length === 0 && mode !== "sim" && (
        <div className="absolute bottom-[6%] left-[5%] right-[5%] rounded-xl border border-line bg-[#121a24]/90 px-3 py-2 text-center text-[12px] text-muted backdrop-blur">
          <b className="text-text">No thunderstorm detected</b> over Raichur, Yadgir and Koppal right now.
        </div>
      )}
    </div>
  );
}
