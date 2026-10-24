// audio.ts — tiny synthesized arcade sounds (no files). The AudioContext is created / resumed inside
// a user gesture. Every sound goes through one master gain, and every voice is tracked so game over
// (and hiding the Lens) can stop them all at once.

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let muted = false;
const live = new Set<AudioScheduledSourceNode>();

export function unlockAudio(): void {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.9;
      master.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === "suspended" && !document.hidden) void ctx.resume();
  } catch {
    ctx = null;
  }
}

export function suspendAudio(): void {
  stopAll();
  if (ctx && ctx.state === "running") void ctx.suspend();
}

export function resumeAudio(): void {
  if (ctx && ctx.state === "suspended") void ctx.resume();
}

export function setMuted(m: boolean): void {
  muted = m;
  if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 0.9, ctx.currentTime, 0.02);
  if (m) stopAll();
}

export const isMuted = (): boolean => muted;

/** Stop every sound that's playing (game over, Lens hidden). */
export function stopAll(): void {
  for (const n of live) {
    try {
      n.stop();
    } catch {
      /* already stopped */
    }
  }
  live.clear();
}

function track<T extends AudioScheduledSourceNode>(n: T): T {
  live.add(n);
  n.onended = () => live.delete(n);
  return n;
}

const ok = () => !!ctx && !!master && !muted && ctx.state === "running";

function tone(freq: number, dur: number, vol: number, type: OscillatorType = "square", at = 0, slideTo?: number): void {
  if (!ok()) return;
  const c = ctx!;
  const t = c.currentTime + at;
  const o = track(c.createOscillator());
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master!);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function thock(vol: number, freq: number, dur: number, q = 1.2): void {
  if (!ok() || !noise) return;
  const c = ctx!;
  const t = c.currentTime;
  const s = track(c.createBufferSource());
  s.buffer = noise;
  const f = c.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master!);
  s.start(t);
  s.stop(t + dur + 0.02);
}

// rate-limit the physics sounds so a puck rattling in a corner doesn't machine-gun
let lastHit = 0;
let lastRail = 0;
const now = () => (ctx ? ctx.currentTime : 0);

export const sfx = {
  /** mallet on puck; k = 0..1 impact strength */
  hit(k: number): void {
    if (now() - lastHit < 0.05) return;
    lastHit = now();
    const v = 0.12 + 0.4 * k;
    thock(v, 1400 + 1600 * k, 0.07, 2.5);
    tone(220 + 260 * k, 0.06, v * 0.35, "triangle");
  },
  rail(k: number): void {
    if (k < 0.08 || now() - lastRail < 0.04) return;
    lastRail = now();
    thock(0.08 + 0.3 * k, 700 + 500 * k, 0.09, 1.6);
  },
  post(): void {
    tone(1250, 0.12, 0.12, "triangle");
    thock(0.25, 2200, 0.06, 3);
  },
  serve(): void {
    tone(520, 0.08, 0.08, "triangle", 0, 760);
  },
  goalFor(): void {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.16, 0.13, "square", i * 0.075));
    thock(0.3, 900, 0.35, 0.7);
  },
  goalAgainst(): void {
    [392, 330, 262].forEach((f, i) => tone(f, 0.2, 0.12, "sawtooth", i * 0.11));
  },
  levelUp(): void {
    [659, 784, 988, 1319].forEach((f, i) => tone(f, 0.12, 0.09, "square", 0.35 + i * 0.06));
  },
  over(): void {
    [440, 392, 349, 262].forEach((f, i) => tone(f, 0.28, 0.12, "triangle", i * 0.16));
  },
  best(): void {
    [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.14, 0.11, "square", 0.7 + i * 0.07));
  },
  /** a new opponent: a rising whoosh and a stab */
  vs(): void {
    if (!ok() || !noise) return;
    thock(0.25, 900, 0.45, 0.6);
    tone(220, 0.35, 0.07, "sawtooth", 0, 880);
    [392, 523].forEach((f, i) => tone(f, 0.14, 0.1, "square", 0.32 + i * 0.09));
  },
  /** the puck shooting out of a jam */
  kick(): void {
    tone(300, 0.12, 0.09, "triangle", 0, 900);
    thock(0.18, 1800, 0.08, 2);
  },
  click(): void {
    tone(900, 0.04, 0.06, "square");
  },
};

/** Short vibration where the device supports it (no-op elsewhere). */
export function buzz(ms: number | number[], enabled: boolean): void {
  if (!enabled) return;
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* not allowed here */
  }
}
