import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from "expo-audio";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Linking, Pressable, View } from "react-native";
import Icon from "@/components/Icon";
import { Btn, Card, Chip, Field, Kicker, Row, Screen, T } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { MAX_QUESTION_CHARS, MAX_RECORD_SECONDS, askMinchu, friendlyError, transcribe, type AskResult } from "@/lib/ask";
import { resetPlaybackMode, stopAudio } from "@/lib/audio";
import { useApp } from "@/lib/store";
import { C, LANGS } from "@/lib/theme";
import { readAloud } from "@/lib/voice";

type Phase = "idle" | "recording" | "transcribing" | "asking";

const MIC_WHY =
  "To ask by voice, Minchu needs your microphone. Your recording is sent over the internet only to be turned into text, and Minchu does not keep it. You can always type instead.";
const MIC_WHY_KN = "ಧ್ವನಿಯಲ್ಲಿ ಕೇಳಲು ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ಬೇಕು. ನಿಮ್ಮ ಧ್ವನಿಯನ್ನು ಪಠ್ಯವಾಗಿ ಪರಿವರ್ತಿಸಲು ಮಾತ್ರ ಬಳಸಲಾಗುತ್ತದೆ; ಉಳಿಸಿಕೊಳ್ಳುವುದಿಲ್ಲ. ಬೇಕಾದರೆ ಟೈಪ್ ಮಾಡಬಹುದು.";

/** Ask Minchu: speak or type a lightning-safety question; the answer is shown and read aloud in the same language. */
export default function Ask() {
  const { settings } = useApp();
  const [lang, setLang] = useState(settings.language || "kn");
  const [question, setQuestion] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [answer, setAnswer] = useState<AskResult | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [denied, setDenied] = useState<{ canAskAgain: boolean } | null>(null);
  const [speaking, setSpeaking] = useState(false);

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const rec = useAudioRecorderState(recorder, 250);
  const busy = phase === "transcribing" || phase === "asking";
  const seconds = Math.floor((rec.durationMillis ?? 0) / 1000);
  const phaseRef = useRef<Phase>("idle");
  phaseRef.current = phase;

  // leaving the screen stops the microphone and any voice that is playing
  useEffect(
    () => () => {
      stopAudio();
      if (phaseRef.current === "recording") recorder.stop().catch(() => {});
      void resetPlaybackMode();
    },
    [recorder],
  );

  async function start() {
    if (phase !== "idle") return;
    setNotice(null);
    setOffline(false);
    stopAudio();
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setDenied({ canAskAgain: perm.canAskAgain });
        return;
      }
      setDenied(null);
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setPhase("recording");
    } catch {
      await resetPlaybackMode();
      setNotice("The microphone could not start. Please type your question. ಮೈಕ್ ಆರಂಭವಾಗಲಿಲ್ಲ; ಟೈಪ್ ಮಾಡಿ.");
    }
  }

  async function stop() {
    if (phaseRef.current !== "recording") return;
    setPhase("transcribing");
    let uri: string | null = null;
    try {
      await recorder.stop();
      uri = recorder.uri;
    } catch {
      /* handled below: no file */
    }
    await resetPlaybackMode();
    if (!uri) {
      setPhase("idle");
      setNotice("Nothing was recorded. Please try again or type. ಏನೂ ರೆಕಾರ್ಡ್ ಆಗಲಿಲ್ಲ.");
      return;
    }
    try {
      const text = await transcribe(uri, lang);
      if (text) setQuestion(text.slice(0, MAX_QUESTION_CHARS));
      else setNotice("I could not hear a question. Please try again, closer to the phone, or type. ಕೇಳಿಸಲಿಲ್ಲ; ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.");
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) setOffline(true);
      setNotice(friendlyError(e, "voice"));
    } finally {
      setPhase("idle");
    }
  }

  // a question is a few seconds: never let a recording run on
  useEffect(() => {
    if (phase === "recording" && seconds >= MAX_RECORD_SECONDS) void stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seconds, phase]);

  async function ask() {
    const q = question.trim();
    if (q.length < 2 || busy) return;
    setPhase("asking");
    setNotice(null);
    setOffline(false);
    setAnswer(null);
    try {
      const r = await askMinchu(q, lang, settings.villageId);
      setAnswer(r);
      void listen(r);
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) setOffline(true);
      setNotice(friendlyError(e, "ask"));
    } finally {
      setPhase("idle");
    }
  }

  async function listen(r: AskResult | null = answer) {
    if (!r) return;
    setSpeaking(true);
    try {
      await readAloud(r.answer, r.lang);
    } finally {
      setSpeaking(false);
    }
  }

  const micColor = phase === "recording" ? C.danger : C.bolt;
  const micLabel =
    phase === "recording"
      ? `Listening… ${seconds}s · tap to stop · ನಿಲ್ಲಿಸಲು ಒತ್ತಿ`
      : phase === "transcribing"
        ? "Turning your voice into text… · ಪಠ್ಯವಾಗುತ್ತಿದೆ…"
        : "Tap and ask in your language · ಮಾತನಾಡಿ ಕೇಳಲು ಒತ್ತಿ";

  return (
    <Screen edges={["top", "bottom"]}>
      <Row style={{ justifyContent: "space-between" }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T size={22} weight="800">
            Ask Minchu
          </T>
          <T kn size={16} color={C.muted}>
            ಮಿಂಚುವನ್ನು ಕೇಳಿ
          </T>
        </View>
        <Btn size="sm" variant="ghost" title="Done" onPress={() => router.back()} />
      </Row>

      <Row>
        <Btn style={{ flex: 1 }} variant="danger" title="Call 108" sub="Ambulance" icon={<Icon name="phone" size={16} color="#fff" />} onPress={() => Linking.openURL("tel:108")} />
        <Btn style={{ flex: 1 }} variant="solid" title="Call 112" sub="Emergency" icon={<Icon name="phone" size={16} />} onPress={() => Linking.openURL("tel:112")} />
      </Row>

      <Row style={{ flexWrap: "wrap" }}>
        {LANGS.map((l) => (
          <Chip key={l.key} label={l.label} active={lang === l.key} onPress={() => setLang(l.key)} />
        ))}
      </Row>

      <Card style={{ alignItems: "center", gap: 12, paddingVertical: 20 }}>
        <Pressable
          onPress={() => (phase === "recording" ? void stop() : void start())}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={phase === "recording" ? "Stop recording" : "Start recording your question"}
          style={({ pressed }) => ({ width: 116, height: 116, borderRadius: 58, backgroundColor: micColor, alignItems: "center", justifyContent: "center", opacity: busy ? 0.5 : pressed ? 0.85 : 1 })}
        >
          <Icon name={phase === "recording" ? "stop" : "mic"} size={48} color={C.boltInk} fill={phase === "recording" ? C.boltInk : "none"} stroke={2.4} />
        </Pressable>
        <T size={14} weight="600" style={{ textAlign: "center" }}>
          {micLabel}
        </T>
        <T size={11.5} color={C.faint} style={{ textAlign: "center" }}>
          {MIC_WHY}
        </T>
        <T kn size={11.5} color={C.faint} style={{ textAlign: "center" }}>
          {MIC_WHY_KN}
        </T>
        {denied ? (
          <View style={{ gap: 8, alignSelf: "stretch" }}>
            <T size={13} color="#ffb08a">
              The microphone is switched off for Minchu. Type your question, or allow the microphone. ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ಇಲ್ಲ; ಟೈಪ್ ಮಾಡಿ.
            </T>
            <Btn size="sm" variant="ghost" title={denied.canAskAgain ? "Allow microphone · ಅನುಮತಿಸಿ" : "Open phone settings · ಸೆಟ್ಟಿಂಗ್ಸ್"} onPress={() => (denied.canAskAgain ? void start() : void Linking.openSettings())} />
          </View>
        ) : null}
      </Card>

      <Card style={{ gap: 10 }}>
        <Kicker>Your question · ನಿಮ್ಮ ಪ್ರಶ್ನೆ (type here or use the microphone)</Kicker>
        <Field
          value={question}
          onChangeText={(t) => setQuestion(t.slice(0, MAX_QUESTION_CHARS))}
          placeholder="e.g. Is it safe to stay under a tree? · ಮರದ ಕೆಳಗೆ ನಿಲ್ಲಬಹುದೇ?"
          multiline
          style={{ minHeight: 84, textAlignVertical: "top", paddingTop: 12, fontSize: 17 }}
        />
        <T size={11.5} color={C.faint}>
          Check the words above and fix them if the phone misheard, then press Ask. · ಪದಗಳನ್ನು ಪರಿಶೀಲಿಸಿ, ತಪ್ಪಿದ್ದರೆ ಸರಿಪಡಿಸಿ, ನಂತರ ಕೇಳಿ.
        </T>
        <Btn variant="primary" size="lg" title="Ask · ಕೇಳಿ" loading={phase === "asking"} disabled={question.trim().length < 2 || busy || phase === "recording"} onPress={() => void ask()} />
      </Card>

      {notice ? (
        <T size={13.5} color="#ff8a8b">
          {notice}
        </T>
      ) : null}

      {offline ? (
        <Card style={{ gap: 10, borderColor: C.watch }}>
          <T weight="700">No internet · ಇಂಟರ್ನೆಟ್ ಇಲ್ಲ</T>
          <T size={13.5} color={C.muted}>
            Asking needs the internet. The lightning safety guide is saved on this phone and works without it.
          </T>
          <Btn variant="solid" title="Open the safety guide · ಸುರಕ್ಷತೆ ಮಾರ್ಗದರ್ಶಿ" icon={<Icon name="shield" size={16} color={C.good} />} onPress={() => router.push("/guide")} />
        </Card>
      ) : null}

      {answer ? (
        <Card style={{ gap: 10, borderLeftWidth: 3, borderLeftColor: C.bolt }}>
          <Kicker>Answer · ಉತ್ತರ</Kicker>
          <T kn={answer.lang === "kn"} size={18} style={{ lineHeight: answer.lang === "kn" ? 30 : 26 }}>
            {answer.answer}
          </T>
          {!answer.ai ? (
            <T size={12} color={C.watch}>
              Answered from the built-in safety guide; the AI is off right now. ಅಂತರ್ನಿರ್ಮಿತ ಸುರಕ್ಷತಾ ಮಾರ್ಗದರ್ಶಿಯಿಂದ ಉತ್ತರ.
            </T>
          ) : (
            <T size={11.5} color={C.faint}>
              Written by an AI. For safety advice only; in an emergency call 112 or 108. ಇದು AI ಉತ್ತರ; ತುರ್ತು ಸ್ಥಿತಿಯಲ್ಲಿ 112 / 108 ಗೆ ಕರೆ ಮಾಡಿ.
            </T>
          )}
          <Row>
            <Btn style={{ flex: 1 }} variant="ghost" title={speaking ? "Reading… · ಓದುತ್ತಿದೆ…" : "Read again · ಮತ್ತೆ ಕೇಳಿ"} icon={<Icon name="volume" size={18} color={C.bolt} />} loading={speaking} onPress={() => void listen()} />
            <Btn style={{ flex: 1 }} variant="ghost" title="Stop · ನಿಲ್ಲಿಸಿ" onPress={() => stopAudio()} />
          </Row>
        </Card>
      ) : null}
    </Screen>
  );
}
