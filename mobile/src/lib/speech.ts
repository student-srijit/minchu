import * as Speech from "expo-speech";

const LOCALE: Record<string, string> = { kn: "kn-IN", hi: "hi-IN", te: "te-IN", en: "en-IN" };

/**
 * Read a message aloud with the phone's own text-to-speech, so Kannada voice alerts
 * work with no internet. (Needs the phone's Kannada voice, which most Android
 * phones have; if it is missing the text is still on screen.)
 */
export function speak(text: string, lang = "kn") {
  try {
    Speech.stop();
    Speech.speak(text, { language: LOCALE[lang] ?? "en-IN", rate: 0.9, pitch: 1 });
  } catch {
    /* speech unavailable: the text is always shown */
  }
}

export function stopSpeech() {
  try {
    Speech.stop();
  } catch {
    /* nothing playing */
  }
}
