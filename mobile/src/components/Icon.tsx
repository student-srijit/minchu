import Svg, { Circle, Path } from "react-native-svg";

/** Small stroke icon set (lucide-style geometry) drawn with react-native-svg - no font assets. */
const ICONS: Record<string, string[]> = {
  zap: ["M13 2 3 14h9l-1 8 10-12h-9l1-8z"],
  home: ["M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"],
  users: ["c:9,7,4", "M2 21v-1a6 6 0 0 1 12 0v1", "M16 3.13a4 4 0 0 1 0 7.75", "M22 21v-1a6 6 0 0 0-4-5.65"],
  userPlus: ["c:9,7,4", "M2 21v-1a6 6 0 0 1 12 0v1", "M19 8v6", "M16 11h6"],
  alert: ["M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z", "M12 9v4", "M12 17h.01"],
  sliders: ["M4 21v-7", "M4 10V3", "M12 21v-9", "M12 8V3", "M20 21v-5", "M20 12V3", "M1 14h6", "M9 8h6", "M17 16h6"],
  phone: [
    "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z",
  ],
  check: ["M20 6 9 17l-5-5"],
  x: ["M18 6 6 18", "M6 6l12 12"],
  search: ["c:11,11,8", "m21 21-4.3-4.3"],
  pin: ["M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z", "c:12,10,3"],
  volume: ["M11 5 6 9H2v6h4l5 4z", "M15.5 8.5a5 5 0 0 1 0 7", "M19 5a10 10 0 0 1 0 14"],
  chevron: ["m9 18 6-6-6-6"],
  help: ["c:12,12,10", "c:12,12,4", "m4.9 4.9 4.3 4.3", "m14.8 14.8 4.3 4.3", "m14.8 9.2 4.3-4.3", "m4.9 19.1 4.3-4.3"],
  refresh: ["M21 12a9 9 0 1 1-3-6.7L21 8", "M21 3v5h-5"],
  beacon: ["c:12,12,2", "M16.2 7.8a6 6 0 0 1 0 8.4", "M7.8 16.2a6 6 0 0 1 0-8.4", "M19.1 4.9a10 10 0 0 1 0 14.2", "M4.9 19.1a10 10 0 0 1 0-14.2"],
  storm: ["M6 16.3A5 5 0 0 1 8 7a7 7 0 0 1 13 4.5 4 4 0 0 1-1 7.9", "m13 12-3 5h4l-3 5"],
  shield: ["M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z", "m9 12 2 2 4-4"],
  building: ["M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18z", "M6 12H4a2 2 0 0 0-2 2v8h4", "M18 9h2a2 2 0 0 1 2 2v11h-4", "M10 6h4", "M10 10h4", "M10 14h4", "M10 18h4"],
  mic: ["M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z", "M19 10v2a7 7 0 0 1-14 0v-2", "M12 19v3"],
  stop: ["M6 6h12v12H6z"],
  flag: ["M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z", "M4 22v-7"],
};

export type IconName = keyof typeof ICONS;

export default function Icon({ name, size = 20, color = "#e6edf5", stroke = 2, fill = "none" }: { name: IconName; size?: number; color?: string; stroke?: number; fill?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {ICONS[name].map((d, i) => {
        if (d.startsWith("c:")) {
          const [cx, cy, r] = d.slice(2).split(",").map(Number);
          return <Circle key={i} cx={cx} cy={cy} r={r} stroke={color} strokeWidth={stroke} fill="none" />;
        }
        return <Path key={i} d={d} stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" fill={i === 0 ? fill : "none"} />;
      })}
    </Svg>
  );
}
