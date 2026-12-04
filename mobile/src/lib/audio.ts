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

/** The microphone needs a different audio mode. Call this when a recording ends so playback works again. */
export async function resetPlaybackMode() {
  try {
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, interruptionMode: "doNotMix" });
    modeSet = true;
  } catch {
    /* the next playUrl() sets the mode again */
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
