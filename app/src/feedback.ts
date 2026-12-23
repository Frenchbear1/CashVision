import { settings } from "./state";
let audio: AudioContext | null = null;
/** Browsers only allow sound after a tap, so this is called from the Start button. */
export function unlockSound() { if (settings.value.sound) { audio ??= new AudioContext(); void audio.resume(); } }
function tone(f: number, ms: number, delay = 0) {
  if (!settings.value.sound || !audio) return;
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + delay;
  o.frequency.value = f; o.type = "sine";
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + ms / 1000);
}
const buzz = (p: number | number[]) => { if (settings.value.haptics) navigator.vibrate?.(p); };
export const counted = (coin: boolean) => { buzz(coin ? 6 : 12); tone(coin ? 1320 : 880, 70); };
export const finished = () => { buzz([14, 50, 22]); tone(660, 90); tone(990, 150, 0.09); };
