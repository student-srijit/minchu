import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import { stopSpeech } from "./speech";

let player: AudioPlayer | null = null;
let modeSet = false;

/** Play one remote clip at a time (alert voice notes). Safe to call repeatedly. */
export async function playUrl(url: string | null) {
  if (!url) return;
  try {
    if (!modeSet) {
      await setAudioModeAsync({ playsInSilentMode: true, interruptionMode: "doNotMix" });
      modeSet = true;
    }
    stopAudio();
    player = createAudioPlayer(url);
    player.play();
  } catch {
    /* audio unavailable - the text is always on screen */
  }
}

export function stopAudio() {
  stopSpeech();
  if (!player) return;
  try {
    player.pause();
    player.remove();
  } catch {
    /* already released */
  }
  player = null;
}
