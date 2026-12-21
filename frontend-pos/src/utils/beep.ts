// Short WebAudio beeps for the cashier counter. No audio files needed.
const SOUND_KEY = "pos.soundEnabled";

let ctx: AudioContext | null = null;

export function isSoundEnabled(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== "0";
  } catch {
    return true;
  }
}

export function setSoundEnabled(on: boolean): void {
  try {
    localStorage.setItem(SOUND_KEY, on ? "1" : "0");
  } catch {
    /* storage unavailable */
  }
}

function getContext(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor: typeof AudioContext | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();
  return ctx;
}

// Browsers only allow audio after a user gesture, so unlock on the first click/key.
export function unlockAudioOnFirstGesture(): void {
  const unlock = () => {
    const c = getContext();
    if (c && c.state === "suspended") void c.resume();
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);
}

function tone(c: AudioContext, freq: number, start: number, duration: number): void {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = "sine";
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain).connect(c.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

export type BeepKind = "order" | "request";

export function playBeep(kind: BeepKind = "order"): void {
  if (!isSoundEnabled()) return;
  const c = getContext();
  if (!c) return;
  if (c.state === "suspended") void c.resume();
  if (c.state !== "running") return; // still locked, stay silent
  const t0 = c.currentTime;
  if (kind === "order") {
    tone(c, 880, t0, 0.14);
    tone(c, 1175, t0 + 0.16, 0.2);
  } else {
    tone(c, 660, t0, 0.12);
    tone(c, 660, t0 + 0.18, 0.12);
    tone(c, 523, t0 + 0.36, 0.18);
  }
}
