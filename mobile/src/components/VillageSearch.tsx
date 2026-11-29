import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { api, type VillageHit } from "@/lib/api";
import { C, R } from "@/lib/theme";
import Icon from "./Icon";
import { Field } from "./ui";

export default function VillageSearch({ selected, onSelect, label = "Village · ಊರು" }: { selected: VillageHit | null; onSelect: (v: VillageHit | null) => void; label?: string }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<VillageHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    let alive = true;
    const t = setTimeout(() => {
      setBusy(true);
      api
        .get<VillageHit[]>(`/api/villages/search?q=${encodeURIComponent(term)}&limit=8`)
        .then((r) => alive && (setHits(r), setErr("")))
        .catch((e: Error) => alive && setErr(e.message))
        .finally(() => alive && setBusy(false));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q]);

  return (
    <View style={{ gap: 8 }}>
      {selected ? (
        <Pressable onPress={() => onSelect(null)} style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: C.panel2, borderRadius: R.md, borderWidth: 1, borderColor: C.bolt, padding: 12 }}>
          <Icon name="pin" color={C.bolt} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: C.text, fontWeight: "700", fontSize: 15 }}>
              {selected.name} {selected.name_kn ? `· ${selected.name_kn}` : ""}
            </Text>
            <Text style={{ color: C.faint, fontSize: 12 }}>
              {selected.taluk} taluk · {selected.district}
            </Text>
          </View>
          <Text style={{ color: C.muted, fontSize: 12 }}>Change</Text>
        </Pressable>
      ) : (
        <>
          <Field label={label} value={q} onChangeText={setQ} placeholder="Type 2+ letters, e.g. Manvi" autoCorrect={false} />
          {busy ? <ActivityIndicator color={C.bolt} /> : null}
          {err ? <Text style={{ color: "#ff8a8b", fontSize: 12 }}>{err}</Text> : null}
          {q.trim().length >= 2 &&
            hits.map((v) => (
              <Pressable key={v.id} onPress={() => onSelect(v)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: R.md, backgroundColor: pressed ? C.panel3 : C.panel2 })}>
                <Icon name="pin" size={16} color={C.faint} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ color: C.text, fontWeight: "600" }}>
                    {v.name} {v.name_kn ? <Text style={{ color: C.muted, fontWeight: "400" }}>· {v.name_kn}</Text> : null}
                  </Text>
                  <Text style={{ color: C.faint, fontSize: 12 }}>
                    {v.taluk} · {v.district}
                  </Text>
                </View>
                <Icon name="chevron" size={16} color={C.faint} />
              </Pressable>
            ))}
        </>
      )}
    </View>
  );
}
