import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import Icon from "@/components/Icon";
import { Btn, Card, Kicker, Row, T } from "@/components/ui";
import { LEVEL_INFO, bigLine, describeHour, fetchForecast, forecastError, hourOf, isStale, savedAt, sentence, spokenText, upcoming, type BigKind, type Forecast, type RiskLevel } from "@/lib/forecast";
import { useNet } from "@/lib/offline/net";
import { useApp } from "@/lib/store";
import { C, R } from "@/lib/theme";
import { readAloud } from "@/lib/voice";

const REFRESH_MS = 15 * 60 * 1000;
const BAR_AREA = 56;

const BIG_COLOR: Record<BigKind, string> = { indoors: C.danger, leave: C.warn, window: "#7ff08f", calm: "#7ff08f", none: C.text };
const SOURCE: Record<string, string> = { "open-meteo": "Open-Meteo", "met.no": "MET Norway" };

/**
 * Field safety clock: the next 24 hours of lightning risk for this village, with the one line that matters
 * ("Be out of the field by 14:30"), bars that never rely on colour alone, a read-aloud button, and a saved copy
 * that is clearly marked when it is old. It is a weather-model forecast, not observed lightning.
 */
export default function SafetyClock() {
  const { settings } = useApp();
  const net = useNet();
  const lang = settings.language;
  const vid = settings.villageId;
  // the forecast is kept together with the village it is for, so a village change never shows another village's bars
  const [data, setData] = useState<{ vid: number; f: Forecast } | null>(null);
  const [err, setErr] = useState<{ vid: number; text: string } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [pick, setPick] = useState<{ vid: number | null; i: number } | null>(null);
  const [listening, setListening] = useState(false);
  const seq = useRef(0);

  // state is set only in the promise callbacks, never synchronously when this is called from an effect
  const load = useCallback((): Promise<void> => {
    if (!vid) return Promise.resolve();
    const mine = ++seq.current;
    return fetchForecast(vid).then(
      (next) => {
        if (mine !== seq.current) return;
        setData({ vid, f: next });
        setErr(null);
      },
      (e: unknown) => {
        if (mine === seq.current) setErr({ vid, text: forecastError(e) });
      },
    );
  }, [vid]);

  /** The refresh icon and "Try again": shows that something is happening while it loads. */
  async function refresh() {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  // the clock moves on every minute, so past hours drop off and "saved N minutes ago" stays true
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  // when the phone gets back online, refresh at once instead of waiting for the next tick
  const wasOffline = useRef(false);
  useEffect(() => {
    if (net.cloud === "offline") wasOffline.current = true;
    else if (net.cloud === "online" && wasOffline.current) {
      wasOffline.current = false;
      void load();
    }
  }, [net.cloud, load]);

  const f = data && data.vid === vid ? data.f : null;
  const sel = pick && pick.vid === vid ? pick.i : null;
  const error = err && err.vid === vid ? err.text : null;
  const loading = !f && (refreshing || !error);
  const hours = f ? upcoming(f, now) : [];
  const big = f ? bigLine(f, lang, now) : null;
  const stale = f ? isStale(f, now) : false;
  const says = f ? sentence(f, lang) : "";
  const chosen = sel != null && hours[sel] ? hours[sel] : null;

  async function listen() {
    if (!f) return;
    setListening(true);
    try {
      await readAloud(spokenText(f, lang, now), lang);
    } finally {
      setListening(false);
    }
  }

  return (
    <Card style={{ gap: 12 }}>
      <Row style={{ justifyContent: "space-between" }}>
        <Kicker>Field safety clock · ಹೊಲದ ಸುರಕ್ಷತಾ ಗಡಿಯಾರ</Kicker>
        <Pressable onPress={() => void refresh()} hitSlop={10} disabled={refreshing} accessibilityLabel="Refresh the forecast">
          <Icon name="refresh" size={17} color={refreshing ? C.faint : C.muted} />
        </Pressable>
      </Row>

      {loading ? <T color={C.muted}>Loading the forecast… · ಲೋಡ್ ಆಗುತ್ತಿದೆ…</T> : null}

      {!f && !loading && error ? (
        <View style={{ gap: 10 }}>
          <T size={13.5} color={C.muted}>
            {error}
          </T>
          <Btn size="sm" variant="ghost" title="Try again · ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ" onPress={() => void refresh()} />
        </View>
      ) : null}

      {f && big ? (
        <>
          {big.text ? (
            <T kn={lang === "kn"} size={22} weight="800" color={BIG_COLOR[big.kind]} style={{ lineHeight: lang === "kn" ? 34 : 29 }}>
              {big.text}
            </T>
          ) : null}
          {says && says !== big.text ? (
            <T kn={lang === "kn"} size={15} color={C.muted} style={{ lineHeight: lang === "kn" ? 24 : 21 }}>
              {says}
            </T>
          ) : null}

          {hours.length ? (
            <View accessibilityLabel="Lightning risk for the next hours" style={{ gap: 4 }}>
              <View style={{ flexDirection: "row", alignItems: "flex-end", height: BAR_AREA, gap: 2 }}>
                {hours.map((h, i) => {
                  const info = LEVEL_INFO[h.level];
                  const selected = sel === i;
                  return (
                    <Pressable
                      key={h.time_ist}
                      onPress={() => setPick(selected ? null : { vid, i })}
                      accessibilityRole="button"
                      accessibilityLabel={`${hourOf(h.time_ist)}:00, ${info.en} lightning risk`}
                      style={{ flex: 1, height: BAR_AREA, justifyContent: "flex-end" }}
                    >
                      <View
                        style={{
                          height: 6 + Math.max(0, Math.min(1, h.risk)) * (BAR_AREA - 6),
                          borderRadius: 3,
                          backgroundColor: info.color,
                          borderWidth: selected ? 2 : 0,
                          borderColor: "#fff",
                        }}
                      />
                    </Pressable>
                  );
                })}
              </View>
              {/* a symbol under every bar and the hour under every third, so colour is never the only signal */}
              <View style={{ flexDirection: "row", gap: 2 }}>
                {hours.map((h, i) => (
                  <View key={h.time_ist} style={{ flex: 1, alignItems: "center" }}>
                    <Text style={{ color: LEVEL_INFO[h.level].color, fontSize: 9, lineHeight: 11 }}>{h.level === "low" ? "" : LEVEL_INFO[h.level].glyph}</Text>
                    <Text style={{ color: C.faint, fontSize: 9, lineHeight: 11 }} numberOfLines={1}>
                      {i === 0 ? "now" : i % 3 === 0 ? hourOf(h.time_ist) : ""}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ) : (
            <T size={13} color={C.muted}>
              This saved forecast has ended. Connect to the internet to get a new one. ಹೊಸ ಮುನ್ಸೂಚನೆಗೆ ಇಂಟರ್ನೆಟ್ ಬೇಕು.
            </T>
          )}

          <Row style={{ flexWrap: "wrap", gap: 12 }}>
            {(Object.keys(LEVEL_INFO) as RiskLevel[]).map((k) => (
              <Row key={k} gap={5}>
                <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: LEVEL_INFO[k].color }} />
                <Text style={{ color: C.muted, fontSize: 11.5 }}>
                  {LEVEL_INFO[k].glyph} {LEVEL_INFO[k].en} {LEVEL_INFO[k].kn}
                </Text>
              </Row>
            ))}
          </Row>

          {chosen ? (
            <View style={{ backgroundColor: C.panel2, borderRadius: R.md, padding: 10 }}>
              <T size={12.5} color={C.text}>
                {describeHour(chosen)}
              </T>
            </View>
          ) : (
            <T size={11.5} color={C.faint}>
              Tap a bar for that hour. · ಒಂದು ಗಂಟೆಯನ್ನು ಒತ್ತಿ ನೋಡಿ.
            </T>
          )}

          <Btn variant="ghost" title={listening ? "Reading… · ಓದುತ್ತಿದೆ…" : "Listen · ಕೇಳಿ"} icon={<Icon name="volume" size={18} color={C.bolt} />} loading={listening} onPress={() => void listen()} />

          {stale ? (
            <T size={12} color={C.watch}>
              Saved at {savedAt(f)} and may be out of date. ಉಳಿಸಿದ ಸಮಯ {savedAt(f)}; ಹಳೆಯದಾಗಿರಬಹುದು.
            </T>
          ) : (
            <T size={11.5} color={C.faint}>
              Updated {savedAt(f)} · {SOURCE[f.source] ?? f.source} weather forecast. A forecast, not a guarantee. ಮುನ್ಸೂಚನೆ ಮಾತ್ರ; ಖಾತರಿಯಲ್ಲ.
            </T>
          )}
          {error ? (
            <T size={11.5} color={C.faint}>
              Could not refresh just now; showing the last saved forecast.
            </T>
          ) : null}
        </>
      ) : null}
    </Card>
  );
}
