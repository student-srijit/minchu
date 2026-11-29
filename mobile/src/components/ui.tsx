import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import NetBanner from "@/components/NetBanner";
import { C, R } from "@/lib/theme";

export function Screen({ children, scroll = true, padded = true, edges = ["top"], banner = true }: { children: ReactNode; scroll?: boolean; padded?: boolean; edges?: ("top" | "bottom")[]; banner?: boolean }) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={edges}>
      {scroll ? (
        <ScrollView contentContainerStyle={[padded && { padding: 16, paddingBottom: 40 }, { gap: 14 }]} keyboardShouldPersistTaps="handled">
          {banner ? <NetBanner /> : null}
          {children}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1 }, padded && { padding: 16 }]}>
          {banner ? <NetBanner /> : null}
          {children}
        </View>
      )}
    </SafeAreaView>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function T({ children, style, kn, size = 14, weight = "400", color = C.text, numberOfLines }: { children: ReactNode; style?: StyleProp<TextStyle>; kn?: boolean; size?: number; weight?: TextStyle["fontWeight"]; color?: string; numberOfLines?: number }) {
  return (
    <Text numberOfLines={numberOfLines} style={[{ fontSize: size, fontWeight: weight, color, lineHeight: Math.round(size * (kn ? 1.55 : 1.35)) }, style]}>
      {children}
    </Text>
  );
}

export function Kicker({ children, color = C.faint }: { children: ReactNode; color?: string }) {
  return <Text style={{ color, fontSize: 10.5, fontWeight: "700", letterSpacing: 1.4, textTransform: "uppercase" }}>{children}</Text>;
}

type Variant = "primary" | "ghost" | "solid" | "danger" | "good" | "help";

export function Btn({ title, sub, onPress, variant = "solid", size = "md", icon, disabled, loading, style }: { title: string; sub?: string; onPress?: () => void; variant?: Variant; size?: "sm" | "md" | "lg" | "xl"; icon?: ReactNode; disabled?: boolean; loading?: boolean; style?: StyleProp<ViewStyle> }) {
  const bg: Record<Variant, string> = { primary: C.bolt, ghost: "transparent", solid: C.panel3, danger: C.danger, good: C.good, help: C.s2 };
  const fg: Record<Variant, string> = { primary: C.boltInk, ghost: C.text, solid: C.text, danger: "#fff", good: "#fff", help: "#fff" };
  const h = { sm: 34, md: 44, lg: 54, xl: 86 }[size];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        { height: h, borderRadius: size === "xl" ? R.xl : R.md, backgroundColor: bg[variant], alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8, paddingHorizontal: size === "sm" ? 12 : 18 },
        variant === "ghost" && { borderWidth: 1, borderColor: C.line2 },
        (disabled || loading) && { opacity: 0.45 },
        pressed && { opacity: 0.8, transform: [{ scale: 0.985 }] },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg[variant]} /> : icon}
      <View style={{ alignItems: "center" }}>
        <Text style={{ color: fg[variant], fontWeight: "700", fontSize: size === "xl" ? 22 : size === "lg" ? 16 : size === "sm" ? 12.5 : 14.5 }}>{title}</Text>
        {sub ? <Text style={{ color: fg[variant], opacity: 0.85, fontSize: size === "xl" ? 15 : 12, fontWeight: "600", marginTop: 2 }}>{sub}</Text> : null}
      </View>
    </Pressable>
  );
}

export function Chip({ label, active, onPress, tone }: { label: string; active?: boolean; onPress?: () => void; tone?: "good" | "bad" | "warn" | "info" }) {
  const toneColor = tone === "good" ? C.good : tone === "bad" ? C.danger : tone === "warn" ? C.watch : tone === "info" ? C.s1 : null;
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={[s.chip, active && { borderColor: C.bolt, backgroundColor: "rgba(255,210,63,0.12)" }, toneColor && { borderColor: "transparent", backgroundColor: toneColor + "26" }]}>
      <Text style={{ color: active ? C.bolt : toneColor ?? C.muted, fontSize: 12, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label?: string }) {
  return (
    <View style={{ gap: 6 }}>
      {label ? <Text style={{ color: C.muted, fontSize: 12, fontWeight: "600" }}>{label}</Text> : null}
      <TextInput placeholderTextColor={C.faint} {...props} style={[s.input, props.style]} />
    </View>
  );
}

export function Segmented<T extends string>({ options, value, onChange }: { options: { key: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={s.segment}>
      {options.map((o) => (
        <Pressable key={o.key} onPress={() => onChange(o.key)} style={[s.segItem, value === o.key && { backgroundColor: C.panel3 }]}>
          <Text style={{ color: value === o.key ? C.bolt : C.muted, fontWeight: "700", fontSize: 12.5 }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Dot({ color, size = 8 }: { color: string; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />;
}

export function Row({ children, gap = 8, style }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: "row", alignItems: "center", gap }, style]}>{children}</View>;
}

export function Empty({ title, sub }: { title: string; sub?: string }) {
  return (
    <View style={{ alignItems: "center", paddingVertical: 28, gap: 6 }}>
      <Text style={{ color: C.muted, fontWeight: "600" }}>{title}</Text>
      {sub ? <Text style={{ color: C.faint, fontSize: 12, textAlign: "center", maxWidth: 280 }}>{sub}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: C.panel, borderColor: C.line, borderWidth: 1, borderRadius: R.lg, padding: 14 },
  chip: { borderWidth: 1, borderColor: C.line2, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  input: { height: 46, borderRadius: R.md, borderWidth: 1, borderColor: C.line2, backgroundColor: C.panel2, color: C.text, paddingHorizontal: 12, fontSize: 15 },
  segment: { flexDirection: "row", backgroundColor: C.panel2, borderRadius: R.md, borderWidth: 1, borderColor: C.line2, padding: 3 },
  segItem: { flex: 1, height: 36, borderRadius: R.sm, alignItems: "center", justifyContent: "center" },
});
