// bots.ts — the bot characters (all original). Every goal you score levels the bot up: the next
// character takes over, faster, sharper and quicker to react. After the last one, it keeps
// climbing as "Nova II", "Nova III"... with small extra gains.

export interface BotChar {
  name: string;
  tag: string;
  /** mallet colours: body, rim, knob, accent (placeholder palette; the look comes in step 2) */
  body: string;
  rim: string;
  knob: string;
  accent: string;
  /** what's drawn on the knob */
  face: "smile" | "grin" | "visor" | "flame" | "flake" | "bolt" | "crown" | "star";
}

export const BOTS: BotChar[] = [
  { name: "PIP", tag: "Just happy to be here", body: "#2bb5a8", rim: "#1b8277", knob: "#7fe3d8", accent: "#0f4d47", face: "smile" },
  { name: "DASH", tag: "Quick feet", body: "#f2b627", rim: "#c28a0e", knob: "#ffe08a", accent: "#6b4a00", face: "grin" },
  { name: "RIVET", tag: "Built to block", body: "#8a96a8", rim: "#5d6878", knob: "#c9d1dc", accent: "#ff7b2e", face: "visor" },
  { name: "BLAZE", tag: "Hot shots", body: "#ff7a1a", rim: "#c8520a", knob: "#ffc27a", accent: "#7a2600", face: "flame" },
  { name: "FROST", tag: "Ice cold aim", body: "#59b8ff", rim: "#2f86cc", knob: "#c4e7ff", accent: "#0d4a7a", face: "flake" },
  { name: "VOLT", tag: "Lightning reflexes", body: "#8a5cff", rim: "#6236d6", knob: "#cdb8ff", accent: "#ffe14a", face: "bolt" },
  { name: "TITAN", tag: "The wall", body: "#2f9e5a", rim: "#1e6e3d", knob: "#8fdcab", accent: "#0b3a1d", face: "crown" },
  { name: "NOVA", tag: "The champion", body: "#e8399a", rim: "#a91f6c", knob: "#ffb3dc", accent: "#ffd54a", face: "star" },
];

const ROMAN = ["", "", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

/** The character for a level (1-based). */
export function botChar(level: number): BotChar {
  return BOTS[Math.min(BOTS.length, Math.max(1, level)) - 1];
}

export function botName(level: number): string {
  const c = botChar(level);
  const over = level - BOTS.length + 1; // 2 = the first level past the cast
  return level > BOTS.length ? `${c.name} ${ROMAN[Math.min(over, 10)] || over}` : c.name;
}

export interface BotSkill {
  /** top mallet speed, table widths / s */
  speed: number;
  /** how quickly it gets to that speed (widths / s^2) */
  accel: number;
  /** it reacts to where the puck was this long ago (s) */
  react: number;
  /** spread of its read of where the puck will cross its line (widths) */
  readErr: number;
  /** spread of its aim (radians) */
  aimErr: number;
  /** strike speed as a fraction of its top speed */
  power: number;
  /** chance to try a bank shot off a side rail */
  bank: number;
  /** how readily it comes forward to strike a moving puck (0..1) */
  attack: number;
  /** pause before it plays a puck served to it (s) */
  serveWait: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Skill for a level (1-based). Levels 1-8 ramp across the cast; beyond, small extra gains. */
export function botSkill(level: number): BotSkill {
  const t = Math.min(1, (level - 1) / (BOTS.length - 1));
  const x = Math.min(1, Math.max(0, level - BOTS.length) / 6);
  return {
    speed: lerp(1.1, 4.0, t) + x * 0.8,
    accel: lerp(7, 34, t) + x * 8,
    react: Math.max(0.05, lerp(0.34, 0.085, t) - x * 0.03),
    readErr: Math.max(0.005, lerp(0.2, 0.025, t) - x * 0.015),
    aimErr: Math.max(0.02, lerp(0.45, 0.07, t) - x * 0.04),
    power: lerp(0.55, 1, t),
    bank: lerp(0, 0.45, t),
    attack: lerp(0.1, 0.85, t) + x * 0.1,
    serveWait: lerp(1.1, 0.7, t),
  };
}
