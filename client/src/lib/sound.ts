// Beeps with WebAudio (no sound files to cache). Browsers only allow sound after the user taps once.
let ctx: AudioContext | null = null;

function ensure() {
  if (!ctx) {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

export function unlockAudioOnFirstTap() {
  const h = () => { ensure(); };
  window.addEventListener('pointerdown', h, { passive: true });
  window.addEventListener('keydown', h);
}

export const soundBlocked = () => !ctx || ctx.state !== 'running';

function tone(c: AudioContext, freq: number, start: number, dur: number, vol = 0.35) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'square';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(vol, start + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  o.connect(g).connect(c.destination);
  o.start(start);
  o.stop(start + dur + 0.05);
}

/** New kitchen order: three rising beeps. */
export function beepNewOrder() {
  const c = ensure();
  if (!c) return;
  const t = c.currentTime;
  tone(c, 880, t, 0.18);
  tone(c, 1175, t + 0.22, 0.18);
  tone(c, 1568, t + 0.44, 0.3);
}

/** Order ready: two-tone chime. */
export function beepReady() {
  const c = ensure();
  if (!c) return;
  const t = c.currentTime;
  tone(c, 1318, t, 0.25, 0.25);
  tone(c, 988, t + 0.28, 0.4, 0.25);
}
