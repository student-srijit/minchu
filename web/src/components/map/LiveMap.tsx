"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { getState, useEngine } from "@/lib/store";
import { LEVELS, LEVEL_BY_CODE, compass, etaText } from "@/lib/format";
import type { CellT, GridT, GroundT, LevelRow, Shelter, StrikeT } from "@/lib/types";

export interface LiveMapProps {
  selectedId?: number | null;
  onSelect?: (id: number) => void;
  focus?: [number, number, number] | null;
  shelter?: Shelter | null;
  highlightIds?: number[];
  showGrid?: boolean;
  showVillages?: boolean;
  showStrikes?: boolean;
  showForecast?: boolean;
  /** citizen reports (people who tapped "I saw lightning"): drawn apart from the model's strikes */
  showGround?: boolean;
  ground?: GroundT | null;
  interactive?: boolean;
  className?: string;
}

const VILLAGE_BASE = { radius: 2.1, color: "#2c3a4b", weight: 0, fillColor: "#4a5c72", fillOpacity: 0.55 };
const LEVEL_STYLE: Record<number, { radius: number; fill: string; ring: string }> = {
  1: { radius: 3.6, fill: LEVELS.watch.color, ring: "#3a2a00" },
  2: { radius: 4.6, fill: LEVELS.warning.color, ring: "#3a1606" },
  3: { radius: 5.6, fill: LEVELS.danger.color, ring: "#ffffff" },
};

const esc = (x: string) => x.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const PERSON_SVG = (px: number) => `<svg viewBox="0 0 24 24" width="${px}" height="${px}" aria-hidden="true"><circle cx="12" cy="8" r="4.2" fill="#fff"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8z" fill="#fff"/></svg>`;
const REPORT_STYLE: Record<string, { color: string; word: string }> = {
  strike: { color: "#338ced", word: "saw or heard lightning" },
  damage: { color: "#f18a59", word: "reported damage" },
  injury: { color: "#dc3c3d", word: "reported an injury (position approximate)" },
};
const localTime = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });

function hull(points: [number, number][]): [number, number][] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

function circlePoints(lat: number, lon: number, rKm: number, n = 20): [number, number][] {
  const out: [number, number][] = [];
  const dLat = rKm / 111;
  const dLon = rKm / (111 * Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * Math.PI;
    out.push([lat + dLat * Math.cos(a), lon + dLon * Math.sin(a)]);
  }
  return out;
}

function gridImage(grid: GridT): { url: string; bounds: L.LatLngBoundsExpression } | null {
  const max = Math.max(...grid.values);
  if (max <= 0) return null;
  const c = document.createElement("canvas");
  c.width = grid.cols;
  c.height = grid.rows;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(grid.cols, grid.rows);
  for (let r = 0; r < grid.rows; r++) {
    for (let col = 0; col < grid.cols; col++) {
      const v = grid.values[r * grid.cols + col] / 100;
      const y = grid.rows - 1 - r; // row 0 is the southern edge
      const i = (y * grid.cols + col) * 4;
      // one-hue magnitude ramp: alpha carries the value
      img.data[i] = 241;
      img.data[i + 1] = 110;
      img.data[i + 2] = 64;
      img.data[i + 3] = v <= 0.03 ? 0 : Math.round(255 * Math.min(0.62, Math.pow(v, 0.85) * 0.62));
    }
  }
  ctx.putImageData(img, 0, 0);
  const h = grid.step / 2;
  return {
    url: c.toDataURL(),
    bounds: [
      [grid.lat_min - h, grid.lon_min - h],
      [grid.lat_min + (grid.rows - 1) * grid.step + h, grid.lon_min + (grid.cols - 1) * grid.step + h],
    ],
  };
}

export default function LiveMap({
  selectedId,
  onSelect,
  focus,
  shelter,
  highlightIds,
  showGrid = true,
  showVillages = true,
  showStrikes = true,
  showForecast = true,
  showGround = true,
  ground = null,
  interactive = true,
  className,
}: LiveMapProps) {
  const divRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const villageLayer = useRef<L.LayerGroup | null>(null);
  const markers = useRef(new Map<number, L.CircleMarker>());
  const active = useRef(new Map<number, number>());
  const levelRows = useRef(new Map<number, LevelRow>());
  const cellLayers = useRef(new Map<string, { core: L.Circle; buffer: L.Circle; cone: L.Polygon; track: L.Polyline; label: L.Tooltip }>());
  const gridLayer = useRef<L.ImageOverlay | null>(null);
  const beaconLayer = useRef(new Map<string, L.Marker>());
  const selectLayer = useRef<L.LayerGroup | null>(null);
  const highlightLayer = useRef<L.LayerGroup | null>(null);
  const groundLayer = useRef<L.LayerGroup | null>(null);
  const strikesRef = useRef<StrikeT[]>([]);
  const firstSeen = useRef(new Map<number, number>());
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  const villages = useEngine((s) => s.villages);
  const snapshot = useEngine((s) => s.snapshot);
  const grid = useEngine((s) => s.grid);

  // ---------- init ----------
  useEffect(() => {
    if (!divRef.current || mapRef.current) return;
    const map = L.map(divRef.current, {
      preferCanvas: true,
      zoomControl: false,
      attributionControl: true,
      dragging: interactive,
      scrollWheelZoom: interactive,
      doubleClickZoom: interactive,
      touchZoom: interactive,
      keyboard: interactive,
      zoomSnap: 0.25,
    }).setView([16.0, 76.85], 9);
    // Key-free dark basemap (Esri dark gray + labels); falls back to OSM tiles with a dark filter.
    const esriAttr = 'Tiles &copy; <a href="https://www.esri.com">Esri</a> — Esri, HERE, Garmin, &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
    const base = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", { attribution: esriAttr, maxZoom: 16 }).addTo(map);
    const labelPane = map.createPane("labels");
    labelPane.style.zIndex = "350"; // above base tiles, below villages / storms
    labelPane.style.pointerEvents = "none";
    const labels = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16, pane: "labels", opacity: 0.8 }).addTo(map);
    let tileErrors = 0;
    base.on("tileerror", () => {
      if (++tileErrors !== 6) return;
      base.remove();
      labels.remove();
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 18,
        className: "mc-osm-dark",
      }).addTo(map);
    });
    if (interactive) L.control.zoom({ position: "bottomright" }).addTo(map);
    villageLayer.current = L.layerGroup().addTo(map);
    selectLayer.current = L.layerGroup().addTo(map);
    highlightLayer.current = L.layerGroup().addTo(map);
    groundLayer.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(divRef.current);
    const markerMap = markers.current;
    const cellMap = cellLayers.current;
    const beaconMap = beaconLayer.current;
    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      markerMap.clear();
      cellMap.clear();
      beaconMap.clear();
      gridLayer.current = null;
    };
  }, [interactive]);

  // ---------- villages ----------
  useEffect(() => {
    const layer = villageLayer.current;
    if (!layer || !villages.size || markers.current.size) return;
    villages.forEach((v) => {
      const m = L.circleMarker([v.lat, v.lon], { ...VILLAGE_BASE, radius: v.place === "town" ? 3.2 : VILLAGE_BASE.radius, bubblingMouseEvents: false });
      m.bindTooltip(
        () => {
          const row = levelRows.current.get(v.id);
          const lvl = row ? LEVEL_BY_CODE[row[1]] : "clear";
          const meta = LEVELS[lvl];
          const status = row && row[1] > 0 ? `<div style="margin-top:4px;display:flex;gap:6px;align-items:center"><span style="background:${meta.color};color:${meta.ink};border-radius:999px;padding:1px 7px;font-weight:600;font-size:11px">${meta.icon} ${meta.label}</span><span style="color:#8b9bb0">lightning ${etaText(row[2])}</span></div>` : "";
          return `<div style="font-weight:600">${v.name} ${v.name_kn ? `<span style="font-family:var(--font-kn);color:#8b9bb0;font-weight:500">· ${v.name_kn}</span>` : ""}</div><div style="color:#8b9bb0">${v.taluk}, ${v.district} · pop ${v.population.toLocaleString("en-IN")}</div>${status}`;
        },
        { className: "mc-tip", direction: "top", offset: [0, -4], opacity: 1 },
      );
      m.on("click", () => onSelectRef.current?.(v.id));
      m.addTo(layer);
      markers.current.set(v.id, m);
    });
  }, [villages]);

  useEffect(() => {
    if (!villageLayer.current || !mapRef.current) return;
    if (showVillages) villageLayer.current.addTo(mapRef.current);
    else villageLayer.current.remove();
  }, [showVillages]);

  // ---------- snapshot-driven layers ----------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !snapshot) return;

    // village levels (diffed)
    const next = new Map<number, number>();
    levelRows.current = new Map(snapshot.levels.map((r) => [r[0], r]));
    for (const r of snapshot.levels) if (r[1] > 0) next.set(r[0], r[1]);
    active.current.forEach((_, id) => {
      if (!next.has(id)) {
        const m = markers.current.get(id);
        const v = villages.get(id);
        m?.setStyle({ ...VILLAGE_BASE, radius: v?.place === "town" ? 3.2 : VILLAGE_BASE.radius });
      }
    });
    next.forEach((code, id) => {
      if (active.current.get(id) === code) return;
      const m = markers.current.get(id);
      const st = LEVEL_STYLE[code];
      m?.setStyle({ radius: st.radius, fillColor: st.fill, fillOpacity: 0.95, color: st.ring, weight: code === 3 ? 1.2 : 0.8 });
      m?.bringToFront();
    });
    active.current = next;

    // storm cells
    const seen = new Set<string>();
    for (const c of snapshot.cells) {
      seen.add(c.id);
      drawCell(map, c);
    }
    cellLayers.current.forEach((layers, id) => {
      if (!seen.has(id)) {
        Object.values(layers).forEach((l) => (l instanceof L.Tooltip ? map.closeTooltip(l) : (l as L.Layer).remove()));
        cellLayers.current.delete(id);
      }
    });

    // beacons
    const bSeen = new Set<string>();
    for (const b of snapshot.beacons) {
      const v = villages.get(b.village_id);
      if (!v) continue;
      bSeen.add(b.id);
      const color = b.level === "clear" ? "#5f6f84" : LEVELS[b.level as keyof typeof LEVELS]?.color ?? "#5f6f84";
      const pulse = b.level === "danger" || b.level === "warning";
      const html = `<div style="position:relative;width:14px;height:14px">${pulse ? `<span style="position:absolute;inset:-6px;border-radius:4px;border:2px solid ${color};animation:pulse-ring 1.2s ease-out infinite;transform-origin:center"></span>` : ""}<span style="position:absolute;inset:2px;transform:rotate(45deg);background:${color};border:1.5px solid #0a0e13;box-shadow:0 0 10px ${color}"></span></div>`;
      let mk = beaconLayer.current.get(b.id);
      const key = `${b.level}`;
      if (!mk) {
        mk = L.marker([v.lat, v.lon], { icon: L.divIcon({ html, className: "", iconSize: [14, 14] }), keyboard: false, zIndexOffset: 500 });
        mk.bindTooltip(`<b>Beacon ${b.id}</b><div style="color:#8b9bb0">${v.name}</div>`, { className: "mc-tip", direction: "top" });
        mk.on("click", () => onSelectRef.current?.(b.village_id));
        (mk as L.Marker & { _lvl?: string })._lvl = key;
        mk.addTo(map);
        beaconLayer.current.set(b.id, mk);
      } else if ((mk as L.Marker & { _lvl?: string })._lvl !== key) {
        mk.setIcon(L.divIcon({ html, className: "", iconSize: [14, 14] }));
        (mk as L.Marker & { _lvl?: string })._lvl = key;
      }
    }

    strikesRef.current = showStrikes ? snapshot.strikes : [];
    const now = performance.now();
    for (const s of snapshot.strikes) if (!firstSeen.current.has(s.id)) firstSeen.current.set(s.id, s.age_s < 90 ? now : now - 5000);
    if (firstSeen.current.size > 4000) {
      const keep = new Set(snapshot.strikes.map((s) => s.id));
      firstSeen.current.forEach((_, k) => !keep.has(k) && firstSeen.current.delete(k));
    }

    function drawCell(m: L.Map, c: CellT) {
      const intensity = Math.max(0.15, c.intensity);
      const existing = cellLayers.current.get(c.id);
      const conePts: [number, number][] = [];
      if (showForecast) {
        for (const p of circlePoints(c.lat, c.lon, c.radius_km + 8)) conePts.push(p);
        for (const [la, lo, r] of c.forecast.slice(0, 4)) for (const p of circlePoints(la, lo, Math.max(r, 2) + 8)) conePts.push(p);
      }
      const cone = hull(conePts);
      const label = `${c.id} · ${Math.round(c.speed_kmh)} km/h ${compass(c.heading)}`;
      if (!existing) {
        const coneL = L.polygon(cone, { color: "#ffd23f", weight: 1, dashArray: "4 5", opacity: 0.55, fillColor: "#ffd23f", fillOpacity: 0.05, interactive: false }).addTo(m);
        const buffer = L.circle([c.lat, c.lon], { radius: (c.radius_km + 8) * 1000, color: "#f18a59", weight: 1, opacity: 0.6, dashArray: "2 4", fill: false, interactive: false }).addTo(m);
        const core = L.circle([c.lat, c.lon], { radius: c.radius_km * 1000, color: "#dc3c3d", weight: 1.5, fillColor: "#dc3c3d", fillOpacity: 0.12 + 0.25 * intensity, interactive: false }).addTo(m);
        const track = L.polyline(c.track, { color: "#e6edf5", weight: 1.5, opacity: 0.45, dashArray: "1 5", interactive: false }).addTo(m);
        const tip = L.tooltip({ permanent: true, direction: "center", className: "mc-cell", offset: [0, 0] }).setLatLng([c.lat, c.lon]).setContent(label);
        m.openTooltip(tip);
        cellLayers.current.set(c.id, { core, buffer, cone: coneL, track, label: tip });
      } else {
        existing.core.setLatLng([c.lat, c.lon]).setRadius(Math.max(200, c.radius_km * 1000));
        existing.core.setStyle({ fillOpacity: 0.12 + 0.25 * intensity });
        existing.buffer.setLatLng([c.lat, c.lon]).setRadius((c.radius_km + 8) * 1000);
        existing.cone.setLatLngs(cone);
        existing.track.setLatLngs(c.track);
        existing.label.setLatLng([c.lat, c.lon]).setContent(label);
      }
    }
  }, [snapshot, villages, showStrikes, showForecast]);

  // ---------- risk grid ----------
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!grid || !showGrid) {
      gridLayer.current?.remove();
      gridLayer.current = null;
      return;
    }
    const img = gridImage(grid);
    if (!img) {
      gridLayer.current?.remove();
      gridLayer.current = null;
      return;
    }
    if (!gridLayer.current) {
      gridLayer.current = L.imageOverlay(img.url, img.bounds, { opacity: 1, interactive: false, className: "mc-grid" }).addTo(map);
      gridLayer.current.bringToBack();
      const el = gridLayer.current.getElement();
      if (el) el.style.imageRendering = "auto";
    } else {
      gridLayer.current.setUrl(img.url);
      gridLayer.current.setBounds(L.latLngBounds(img.bounds as L.LatLngBoundsLiteral));
    }
  }, [grid, showGrid]);

  // ---------- focus ----------
  useEffect(() => {
    if (focus && mapRef.current) mapRef.current.flyTo([focus[0], focus[1]], focus[2], { duration: 1.2 });
  }, [focus?.[0], focus?.[1], focus?.[2]]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- selection + shelter ----------
  useEffect(() => {
    const layer = selectLayer.current;
    if (!layer) return;
    layer.clearLayers();
    if (!selectedId) return;
    const v = villages.get(selectedId);
    if (!v) return;
    L.circleMarker([v.lat, v.lon], { radius: 11, color: "#ffd23f", weight: 2, fill: false, interactive: false }).addTo(layer);
    if (shelter) {
      L.polyline(
        [
          [v.lat, v.lon],
          [shelter.lat, shelter.lon],
        ],
        { color: "#0aac23", weight: 2, dashArray: "3 4", interactive: false },
      ).addTo(layer);
      L.circleMarker([shelter.lat, shelter.lon], { radius: 5, color: "#0a0e13", weight: 1.5, fillColor: "#0aac23", fillOpacity: 1, interactive: false })
        .bindTooltip(`Shelter · ${shelter.name}`, { className: "mc-tip", permanent: false })
        .addTo(layer);
    }
  }, [selectedId, shelter, villages]);

  useEffect(() => {
    const layer = highlightLayer.current;
    if (!layer) return;
    layer.clearLayers();
    for (const id of highlightIds ?? []) {
      const v = villages.get(id);
      if (!v) continue;
      L.marker([v.lat, v.lon], {
        icon: L.divIcon({
          className: "",
          html: `<div style="transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center"><div style="background:#ffd23f;color:#1a1400;font-weight:700;font-size:10px;padding:2px 6px;border-radius:6px;white-space:nowrap;box-shadow:0 2px 10px rgba(0,0,0,.5)">📞 Demo phone · ${v.name}</div><div style="width:2px;height:8px;background:#ffd23f"></div></div>`,
          iconSize: [0, 0],
        }),
        interactive: false,
        zIndexOffset: 1000,
      }).addTo(layer);
    }
  }, [highlightIds, villages]);

  // ---------- citizen reports ----------
  useEffect(() => {
    const layer = groundLayer.current;
    const map = mapRef.current;
    if (!layer || !map) return;
    layer.clearLayers();
    if (!showGround || !ground) return;
    for (const r of ground.reports) {
      if (r.lat == null || r.lon == null) continue;
      const st = REPORT_STYLE[r.kind] ?? REPORT_STYLE.strike;
      const icon = L.divIcon({
        className: "",
        iconSize: [18, 18],
        html: `<div style="width:18px;height:18px;border-radius:50%;background:${st.color};border:2px solid #0a0e13;box-shadow:0 0 0 1.5px #fff,0 2px 8px rgba(0,0,0,.55);display:grid;place-items:center">${PERSON_SVG(11)}</div>`,
      });
      L.marker([r.lat, r.lon], { icon, keyboard: false, zIndexOffset: 700 })
        .bindTooltip(`<div style="font-weight:600">A person ${st.word}</div><div style="color:#8b9bb0">${r.village ? esc(r.village) + " · " : ""}${localTime(r.ts)}</div><div style="margin-top:3px;color:#8b9bb0">Reported by a person, not a sensor</div>`, { className: "mc-tip", direction: "top", offset: [0, -8] })
        .addTo(layer);
    }
    for (const c of ground.clusters) {
      const ok = c.matches_cell;
      const ring = ok ? "#0aac23" : "#338ced";
      const icon = L.divIcon({
        className: "",
        iconSize: [30, 30],
        html: `<div style="position:relative;width:30px;height:30px;border-radius:50%;background:rgba(10,14,19,.85);border:3px solid ${ring};box-shadow:0 0 0 1.5px #fff,0 0 14px ${ring};display:grid;place-items:center;color:#fff;font:700 12px var(--font-ui),sans-serif">${c.count}${ok ? '<span style="position:absolute;right:-5px;top:-7px;background:#0aac23;color:#fff;border-radius:50%;width:14px;height:14px;font-size:10px;line-height:14px;text-align:center">✓</span>' : ""}</div>`,
      });
      const where = c.villages.length ? esc(c.villages.slice(0, 3).join(", ")) : "this area";
      const who = `${c.count} ${c.count === 1 ? "person reports" : "people report"} lightning near ${where}`;
      const verdict = ok
        ? `<div style="margin-top:3px;color:#5fdc72;font-weight:600">✓ Confirmed by ${c.count} ${c.count === 1 ? "person" : "people"} near the predicted storm${c.nearest_cell_km != null ? ` (${Math.round(c.nearest_cell_km)} km from the tracked cell)` : ""}</div>`
        : `<div style="margin-top:3px;color:#8b9bb0">No tracked storm cell nearby${c.nearest_cell_km != null ? ` (nearest ${Math.round(c.nearest_cell_km)} km)` : ""}</div>`;
      L.marker([c.lat, c.lon], { icon, keyboard: false, zIndexOffset: 800 })
        .bindTooltip(`<div style="font-weight:600">${who}</div><div style="color:#8b9bb0">${localTime(c.first_ts)}–${localTime(c.last_ts)}</div>${verdict}<div style="margin-top:3px;color:#8b9bb0">Reported by people, not a sensor</div>`, { className: "mc-tip", direction: "top", offset: [0, -12] })
        .addTo(layer);
    }
  }, [ground, showGround]);

  // ---------- strike canvas (animated) ----------
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const map = mapRef.current;
      const canvas = canvasRef.current;
      if (!map || !canvas) return;
      const size = map.getSize();
      const dpr = window.devicePixelRatio || 1;
      if (canvas.width !== size.x * dpr || canvas.height !== size.y * dpr) {
        canvas.width = size.x * dpr;
        canvas.height = size.y * dpr;
        canvas.style.width = `${size.x}px`;
        canvas.style.height = `${size.y}px`;
      }
      const ctx = canvas.getContext("2d")!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size.x, size.y);
      const now = performance.now();
      const strikes = strikesRef.current;
      if (!strikes.length) return;
      const speed = getState().snapshot?.speed ?? 1;
      for (const s of strikes) {
        const p = map.latLngToContainerPoint([s.lat, s.lon]);
        if (p.x < -20 || p.y < -20 || p.x > size.x + 20 || p.y > size.y + 20) continue;
        const ageSim = s.age_s;
        const fade = Math.max(0, 1 - ageSim / 900);
        ctx.fillStyle = `rgba(255,210,63,${0.15 + 0.6 * fade})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, s.pol === "+" ? 2.2 : 1.6, 0, Math.PI * 2);
        ctx.fill();
        const fs = firstSeen.current.get(s.id) ?? 0;
        const t = (now - fs) / 1000;
        if (t < 1.4) {
          const k = 1 - t / 1.4;
          const r = 4 + (1 - k) * 18;
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
          grad.addColorStop(0, `rgba(255,255,240,${0.95 * k})`);
          grad.addColorStop(0.35, `rgba(255,214,90,${0.55 * k})`);
          grad.addColorStop(1, "rgba(255,210,63,0)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fill();
          // bolt glyph
          ctx.strokeStyle = `rgba(255,250,220,${k})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(p.x + 2, p.y - 11);
          ctx.lineTo(p.x - 3, p.y - 2);
          ctx.lineTo(p.x + 2, p.y - 2);
          ctx.lineTo(p.x - 2, p.y + 8);
          ctx.stroke();
        }
      }
      void speed;
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className={className ?? "relative h-full w-full"}>
      <div ref={divRef} className="absolute inset-0" />
      <canvas ref={canvasRef} className="pointer-events-none absolute left-0 top-0 z-[450]" />
    </div>
  );
}
