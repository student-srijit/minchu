import { ApiError, api, audioUrl } from "./api";

/**
 * "Ask Minchu": a spoken or typed lightning-safety question, answered in the person's language.
 * Voice goes to the engine's /api/stt (Whisper), the answer to /api/ask, and /api/speak makes it audible.
 * No native imports here, so it also runs in Node tests.
 */

export interface AskResult {
  answer: string;
  lang: string;
  /** false: the answer came from the built-in safety guide because the AI is off or unavailable */
  ai: boolean;
}

/** The longest voice note the app records (the engine accepts up to 20 MB; a question is a few seconds). */
export const MAX_RECORD_SECONDS = 30;
export const MAX_QUESTION_CHARS = 500;
export const MAX_SPEAK_CHARS = 600;

export async function askMinchu(question: string, lang: string, villageId?: number | null): Promise<AskResult> {
  const body: Record<string, unknown> = { question: question.trim().slice(0, MAX_QUESTION_CHARS), language: lang };
  if (villageId) body.village_id = villageId;
  const r = await api.post<AskResult>("/api/ask", body);
  if (typeof r?.answer !== "string" || !r.answer.trim()) throw new ApiError(502, "empty answer");
  return { answer: r.answer, lang: r.lang || lang, ai: r.ai === true };
}

/**
 * Turn a recording into text. `uri` is the recorded file on the phone. The part is described the way React
 * Native uploads files ({ uri, name, type }); the field names are the engine's: `file` and `lang`.
 */
export async function transcribe(uri: string, lang: string): Promise<string> {
  const form = new FormData();
  form.append("file", { uri, name: "question.m4a", type: "audio/mp4" } as unknown as Blob);
  form.append("lang", lang);
  const r = await api.post<{ text: string | null }>("/api/stt", form, 45000);
  return (r?.text ?? "").trim();
}

/** Ask the engine to voice `text` (gTTS, cached on the engine). Returns a playable URL, or null. */
export async function speakRemote(text: string, lang: string): Promise<string | null> {
  const r = await api.post<{ audio_url: string | null }>("/api/speak", { text: text.slice(0, MAX_SPEAK_CHARS), language: lang }, 20000);
  return audioUrl(r?.audio_url);
}

/** What went wrong, in words a villager can act on (English first, then Kannada). */
export function friendlyError(e: unknown, what: "voice" | "ask"): string {
  const s = e instanceof ApiError ? e.status : -1;
  if (s === 0) return "No internet. Voice questions need the internet. ಇಂಟರ್ನೆಟ್ ಇಲ್ಲ.";
  if (s === 429) return "Too many questions just now. Please wait a few minutes. ಸ್ವಲ್ಪ ಸಮಯ ಕಾಯಿರಿ.";
  if (s === 503) return what === "voice" ? "Voice questions are switched off right now. Please type your question. ದಯವಿಟ್ಟು ಟೈಪ್ ಮಾಡಿ." : "The answer service is not available. Please try again soon.";
  if (s === 413) return "That recording is too long. Please ask in a few seconds. ಚಿಕ್ಕದಾಗಿ ಕೇಳಿ.";
  if (s === 502) return what === "voice" ? "The speech service could not understand that. Please try again or type. ಮತ್ತೊಮ್ಮೆ ಪ್ರಯತ್ನಿಸಿ." : "The answer service had a problem. Please try again.";
  return e instanceof Error && e.message ? e.message : "Something went wrong. Please try again.";
}
