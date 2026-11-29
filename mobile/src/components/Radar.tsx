import { useEffect, useState } from "react";
import { Animated, Easing, Text, View } from "react-native";
import Svg, { Circle, Defs, G, Line, Polygon, RadialGradient, Stop, Text as SvgText } from "react-native-svg";
import type { CellT } from "@/lib/api";
import { bearingDeg, compass, distanceKm } from "@/lib/geo";
import { C } from "@/lib/theme";

const RANGE_KM = 80;

/** Storm radar centred on the village: rings at 20/40/60/80 km, cells placed by bearing and distance,
 *  arrows show where each cell is heading. */
export default function Radar({ lat, lon, cells, size = 300 }: { lat: number; lon: number; cells: CellT[]; size?: number }) {
  const c = size / 2;
  const scale = (c - 14) / RANGE_KM;
  const [sweep] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const loop = Animated.loop(Animated.timing(sweep, { toValue: 1, duration: 4000, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [sweep]);

  const placed = cells.map((cell) => {
    const d = distanceKm(lat, lon, cell.lat, cell.lon);
    const b = bearingDeg(lat, lon, cell.lat, cell.lon);
    const a = (b * Math.PI) / 180;
    const x = c + Math.sin(a) * Math.min(d, RANGE_KM + 10) * scale;
    const y = c - Math.cos(a) * Math.min(d, RANGE_KM + 10) * scale;
    const h = (cell.heading * Math.PI) / 180;
    const len = 18 + cell.speed_kmh * 0.5;
    // approaching if heading points roughly toward the village
    const toVillage = (b + 180) % 360;
    const diff = Math.abs(((cell.heading - toVillage + 540) % 360) - 180);
    return { cell, d, b, x, y, hx: x + Math.sin(h) * len, hy: y - Math.cos(h) * len, h, approaching: diff < 50, r: Math.max(6, cell.radius_km * scale) };
  });

  const best = [...placed].sort((p, q) => p.d - q.d)[0];
  const nearest = best ? { km: Math.round(best.d), dir: compass(best.b), heading: compass(best.cell.heading), speed: Math.round(best.cell.speed_kmh), approaching: best.approaching } : null;

  const rotate = sweep.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });

  return (
    <View style={{ alignItems: "center" }}>
      <View style={{ width: size, height: size }}>
        <Svg width={size} height={size}>
          <Defs>
            <RadialGradient id="cell" cx="50%" cy="50%" r="50%">
              <Stop offset="0%" stopColor={C.danger} stopOpacity="0.85" />
              <Stop offset="60%" stopColor={C.warn} stopOpacity="0.35" />
              <Stop offset="100%" stopColor={C.warn} stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Circle cx={c} cy={c} r={c - 2} fill="#0b1016" stroke={C.line} />
          {[20, 40, 60, 80].map((km) => (
            <G key={km}>
              <Circle cx={c} cy={c} r={km * scale} fill="none" stroke={km === 20 ? "#3a2a12" : C.line} strokeDasharray={km === 20 ? "4 4" : undefined} />
              <SvgText x={c + 4} y={c - km * scale + 12} fill={C.faint} fontSize={9}>
                {km} km
              </SvgText>
            </G>
          ))}
          <Line x1={c} y1={8} x2={c} y2={size - 8} stroke="#16202b" />
          <Line x1={8} y1={c} x2={size - 8} y2={c} stroke="#16202b" />
          <SvgText x={c} y={18} fill={C.muted} fontSize={10} fontWeight="700" textAnchor="middle">
            N
          </SvgText>
          {placed.map((p) => {
            const tipL = { x: p.hx - Math.sin(p.h - 0.5) * 7, y: p.hy + Math.cos(p.h - 0.5) * 7 };
            const tipR = { x: p.hx - Math.sin(p.h + 0.5) * 7, y: p.hy + Math.cos(p.h + 0.5) * 7 };
            return (
              <G key={p.cell.id}>
                <Circle cx={p.x} cy={p.y} r={p.r * 1.8} fill="url(#cell)" opacity={0.4 + 0.6 * p.cell.intensity} />
                <Circle cx={p.x} cy={p.y} r={p.r} fill="none" stroke={C.danger} strokeWidth={1.5} />
                <Line x1={p.x} y1={p.y} x2={p.hx} y2={p.hy} stroke={C.bolt} strokeWidth={2} />
                <Polygon points={`${p.hx},${p.hy} ${tipL.x},${tipL.y} ${tipR.x},${tipR.y}`} fill={C.bolt} />
              </G>
            );
          })}
          <Circle cx={c} cy={c} r={7} fill={C.bolt} stroke="#0b1016" strokeWidth={2.5} />
        </Svg>
        <Animated.View
          pointerEvents="none"
          style={{ position: "absolute", left: 0, top: 0, width: size, height: size, transform: [{ rotate }] }}
        >
          <View style={{ position: "absolute", left: c, top: 6, width: 2, height: c - 6, backgroundColor: "rgba(255,210,63,0.35)" }} />
        </Animated.View>
      </View>
      <Text style={{ color: C.muted, fontSize: 12.5, marginTop: 10, textAlign: "center" }}>
        {nearest
          ? `Nearest storm ${nearest.km} km ${nearest.dir}, moving ${nearest.heading} at ${nearest.speed} km/h${nearest.approaching ? " - heading your way" : ""}`
          : "No storm cells within range · ಹತ್ತಿರದಲ್ಲಿ ಗುಡುಗು ಮೋಡ ಇಲ್ಲ"}
      </Text>
    </View>
  );
}
