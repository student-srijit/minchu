import { speakRemote } from "./ask";
import { playUrl, stopAudio } from "./audio";
import { getNet } from "./offline/net";
import { speak } from "./speech";

/**
 * Read a sentence aloud. The engine's voice (a natural Kannada/Hindi/Telugu voice, cached on the server) is used
 * when the cloud is reachable; with no internet, or if that fails, the phone's own text-to-speech takes over,
 * so the safety clock and the answers can always be heard.
 */
export async function readAloud(text: string, lang: string): Promise<void> {
  stopAudio();
  if (!text.trim()) return;
  if (getNet().cloud !== "offline") {
    try {
      const url = await speakRemote(text, lang);
      if (url) {
        await playUrl(url);
        return;
      }
    } catch {
      /* fall through to the phone's own voice */
    }
  }
  speak(text, lang);
}
