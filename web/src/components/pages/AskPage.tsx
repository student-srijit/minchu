"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlarmClock, Loader2, Phone, Send, Sparkles, Volume2, X } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { cx, LANG_LABEL } from "@/lib/format";
import { useEngine } from "@/lib/store";
import { Button, Panel, Pill } from "@/components/ui";
import VillagePicker from "@/components/VillagePicker";

const MAX_CHARS = 500;
const SPEECH_LANG: Record<string, string> = { kn: "kn-IN", hi: "hi-IN", te: "te-IN", en: "en-IN" };

const STARTERS: Record<string, string[]> = {
  en: ["I am in an open field and I hear thunder. What should I do?", "Is it safe to stand under a tree?", "When can I go back to the field after the storm?"],
  kn: ["ನಾನು ಹೊಲದಲ್ಲಿದ್ದೇನೆ ಮತ್ತು ಗುಡುಗು ಕೇಳಿಸುತ್ತಿದೆ. ನಾನು ಏನು ಮಾಡಬೇಕು?", "ಮರದ ಕೆಳಗೆ ನಿಲ್ಲುವುದು ಸುರಕ್ಷಿತವೇ?", "ಬಿರುಗಾಳಿಯ ನಂತರ ನಾನು ಯಾವಾಗ ಹೊಲಕ್ಕೆ ಹಿಂತಿರುಗಬಹುದು?"],
  hi: ["मैं खुले खेत में हूँ और बादल गरज रहे हैं। मुझे क्या करना चाहिए?", "क्या पेड़ के नीचे खड़े होना सुरक्षित है?", "तूफ़ान के बाद मैं खेत में कब लौट सकता हूँ?"],
  te: ["నేను బహిరంగ పొలంలో ఉన్నాను, ఉరుములు వినిపిస్తున్నాయి. నేను ఏమి చేయాలి?", "చెట్టు కింద నిలబడటం సురక్షితమేనా?", "తుఫాను తర్వాత నేను పొలానికి ఎప్పుడు తిరిగి వెళ్లవచ్చు?"],
};

interface Turn {
  id: number;
  role: "you" | "minchu";
  text: string;
  lang: string;
  /** true when the AI wrote it, false when it came from the built-in safety guide, undefined for errors and questions */
  ai?: boolean;
  error?: boolean;
}

interface AskResponse {
  answer: string;
  lang: string;
  ai: boolean;
}

function friendlyError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 429) return "Too many questions just now. Please wait a minute and try again.";
    if (e.status === 404) return "Ask Minchu is not available on this server yet.";
    if (e.status === 400 || e.status === 422) return "That question could not be read. Please shorten it and try again.";
    return "Minchu could not answer right now. Please try again in a moment.";
  }
  return "Cannot reach the Minchu server. It may be waking up (this takes about a minute on the free plan). Please try again.";
}

function speak(text: string, lang: string): boolean {
  const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
  if (!synth) return false;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = SPEECH_LANG[lang] ?? "en-IN";
  const voice = synth.getVoices().find((v) => v.lang.toLowerCase().startsWith(u.lang.slice(0, 2)));
  if (voice) u.voice = voice;
  synth.speak(u);
  return !!voice;
}

export default function AskPage() {
  const [lang, setLang] = useState("kn");
  const [villageId, setVillageId] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [canSpeak, setCanSpeak] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const idRef = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);
  const village = useEngine((s) => (villageId ? s.villages.get(villageId) : null));

  useEffect(() => {
    setCanSpeak(typeof window !== "undefined" && "speechSynthesis" in window);
  }, []);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [turns, busy]);

  async function send(q: string) {
    const question = q.trim().slice(0, MAX_CHARS);
    if (!question || busy) return;
    setText("");
    setVoiceNote(null);
    setTurns((t) => [...t, { id: ++idRef.current, role: "you", text: question, lang }]);
    setBusy(true);
    try {
      const r = await api.post<AskResponse>("/api/ask", { question, language: lang, ...(villageId ? { village_id: villageId } : {}) });
      setTurns((t) => [...t, { id: ++idRef.current, role: "minchu", text: r.answer, lang: r.lang || lang, ai: r.ai }]);
    } catch (e) {
      setTurns((t) => [...t, { id: ++idRef.current, role: "minchu", text: friendlyError(e), lang: "en", error: true }]);
    } finally {
      setBusy(false);
    }
  }

  function readAloud(t: Turn) {
    const hasVoice = speak(t.text, t.lang);
    setVoiceNote(hasVoice ? null : `Your browser has no ${LANG_LABEL[t.lang] ?? t.lang} voice installed, so it may sound wrong or stay silent. The Minchu app and the Telegram voice notes speak Kannada.`);
  }

  return (
    <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-[1fr_320px]">
      <div className="min-w-0 space-y-4">
        <div className="flex items-start gap-3 rounded-2xl border border-danger/50 bg-danger/10 p-4 text-sm">
          <Phone className="mt-0.5 size-4 shrink-0 text-[#ff8a8b]" />
          <p className="text-muted">
            <b className="text-text">Emergency: call 112.</b> If someone has been struck by lightning, call 112 and start first aid straight away. Do not wait for this page. Lightning victims can be touched safely, and many survive with quick help.
          </p>
        </div>

        <Panel bodyClass="p-0">
          <div className="max-h-[56vh] min-h-[260px] space-y-3 overflow-y-auto p-4" aria-live="polite">
            {turns.length === 0 && (
              <div className="space-y-3">
                <p className="text-sm text-muted">Ask a lightning-safety question. You will get a short, practical answer in the language you pick.</p>
                <div className="flex flex-wrap gap-2">
                  {STARTERS[lang].map((s) => (
                    <button key={s} type="button" onClick={() => send(s)} className={cx("rounded-full border border-line-2 px-3 py-1.5 text-left text-xs text-muted hover:border-bolt hover:text-text", lang === "kn" && "font-kn")}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {turns.map((t) => (
              <div key={t.id} className={cx("flex", t.role === "you" ? "justify-end" : "justify-start")}>
                <div className={cx("max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed", t.role === "you" ? "bg-bolt text-bolt-ink" : t.error ? "border border-[#ff8a8b]/40 bg-panel-2 text-[#ff8a8b]" : "bg-panel-2 text-text", t.lang === "kn" && "font-kn")}>
                  <p className="whitespace-pre-wrap">{t.text}</p>
                  {t.role === "minchu" && !t.error && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 font-sans">
                      {canSpeak && (
                        <button type="button" onClick={() => readAloud(t)} className="inline-flex items-center gap-1 rounded-md border border-line-2 px-2 py-1 text-[11px] font-semibold text-muted hover:text-text">
                          <Volume2 className="size-3" /> Read aloud
                        </button>
                      )}
                      {t.ai ? (
                        <Pill tone="bolt">
                          <Sparkles className="size-3" /> AI (Groq, free)
                        </Pill>
                      ) : (
                        <span className="text-[11px] text-faint">Answered from the built-in safety guide; AI is off.</span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {busy && (
              <div className="flex items-center gap-2 text-xs text-muted">
                <Loader2 className="size-3.5 animate-spin" /> Minchu is thinking…
              </div>
            )}
            <div ref={endRef} />
          </div>
          {voiceNote && <p className="border-t border-line px-4 py-2 text-[11px] text-[#ffd06b]">{voiceNote}</p>}
          <form
            className="border-t border-line p-3"
            onSubmit={(e) => {
              e.preventDefault();
              send(text);
            }}
          >
            <div className="flex items-end gap-2">
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value.slice(0, MAX_CHARS))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send(text);
                  }
                }}
                rows={2}
                maxLength={MAX_CHARS}
                aria-label="Your question"
                placeholder={lang === "kn" ? "ನಿಮ್ಮ ಪ್ರಶ್ನೆ ಇಲ್ಲಿ ಬರೆಯಿರಿ" : lang === "hi" ? "अपना सवाल यहाँ लिखें" : lang === "te" ? "మీ ప్రశ్న ఇక్కడ రాయండి" : "Type your question here"}
                className="min-h-12 flex-1 resize-none rounded-lg border border-line-2 bg-panel-2 px-3 py-2 text-sm outline-none focus:border-bolt"
              />
              <Button type="submit" variant="primary" size="lg" disabled={busy || !text.trim()} title="Send">
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                <span className="sr-only">Send</span>
              </Button>
            </div>
            <div className="mt-1.5 flex justify-between text-[11px] text-faint">
              <span>Enter to send, Shift+Enter for a new line</span>
              <span className="tnum">
                {text.length}/{MAX_CHARS}
              </span>
            </div>
          </form>
        </Panel>
      </div>

      <div className="space-y-4">
        <Panel kicker="Answer in" title="Language">
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(LANG_LABEL).map(([k, label]) => (
              <button key={k} type="button" onClick={() => setLang(k)} aria-pressed={lang === k} className={cx("rounded-md border px-2.5 py-1.5 text-sm", lang === k ? "border-bolt bg-bolt/10 text-bolt" : "border-line-2 text-muted hover:text-text")}>
                {label}
              </button>
            ))}
          </div>
        </Panel>
        <Panel kicker="Optional" title="Your village">
          <VillagePicker value={villageId} onChange={setVillageId} />
          {village ? (
            <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted">
              <span>
                Answers can use the nearest shelter and the current alert for <b className="text-text">{village.name}</b>.
              </span>
              <button type="button" onClick={() => setVillageId(null)} className="inline-flex shrink-0 items-center gap-1 font-semibold text-bolt hover:underline">
                <X className="size-3" /> Clear
              </button>
            </div>
          ) : (
            <p className="mt-2 text-xs text-faint">Pick your village so the answer can name your nearest safe building.</p>
          )}
        </Panel>
        <Link href="/clock" className="flex gap-3 rounded-2xl border border-line bg-panel p-4 hover:border-bolt/60">
          <AlarmClock className="size-5 shrink-0 text-bolt" />
          <div>
            <div className="text-sm font-semibold">Plan your day: Field safety clock</div>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">See the next 24 hours of lightning risk for your village and when to be out of the field.</p>
          </div>
        </Link>
        <p className="px-1 text-xs leading-relaxed text-faint">General safety guidance, not medical or emergency advice. Free to use. Please do not share personal details in your question.</p>
      </div>
    </div>
  );
}
