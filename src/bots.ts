// bots.ts — the opponents (all original). Beat one (score enough goals against it) and the next
// takes over: faster, sharper and quicker to react. After the last one, it keeps climbing as
// "NOVA II", "NOVA III"... with small extra gains.

export interface BotChar {
  name: string;
  tag: string;
  /** neon colour: ring, name glow, VS screen */
  color: string;
  /** body shades: dark edge, mid, highlight */
  body: [string, string, string];
  /** what's drawn on the knob */
  face: "smile" | "grin" | "visor" | "flame" | "flake" | "bolt" | "crown" | "star";
}

export const BOTS: BotChar[] = [
  { name: "PIP", tag: "Just happy to be here", color: "#2fe0c8", body: ["#063a36", "#138a7e", "#6ff2df"], face: "smile" },
  { name: "DASH", tag: "Quick feet", color: "#b6f03a", body: ["#2a3d05", "#6c9a12", "#d6ff7a"], face: "grin" },
  { name: "RIVET", tag: "Built to block", color: "#b9c6dc", body: ["#1e2533", "#5d6b84", "#d7e1f2"], face: "visor" },
  { name: "BLAZE", tag: "Hot shots", color: "#ff8a1f", body: ["#4a1a00", "#c4560a", "#ffb36b"], face: "flame" },
  { name: "FROST", tag: "Ice cold aim", color: "#6fd0ff", body: ["#062a45", "#1f7cb8", "#b5e8ff"], face: "flake" },
  { name: "VOLT", tag: "Lightning reflexes", color: "#b07bff", body: ["#220a4a", "#6a33c9", "#d6bfff"], face: "bolt" },
  { name: "TITAN", tag: "The wall", color: "#3f86ff", body: ["#081a4a", "#1f4fc4", "#9fc0ff"], face: "crown" },
  { name: "NOVA", tag: "The champion", color: "#ffd23f", body: ["#4a3500", "#c99a0a", "#fff0a6"], face: "star" },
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

/**
 * Goals you need against each opponent to move on to the next one: one each against the first two,
 * then more as they get tougher. After the last character, every level needs the last number.
 */
export const GOALS_TO_ADVANCE = [1, 1, 2, 2, 3, 3, 3, 4];
export const goalsNeeded = (level: number): number => GOALS_TO_ADVANCE[Math.min(GOALS_TO_ADVANCE.length, Math.max(1, level)) - 1];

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
  /** chance a strike is a full-power slam instead of a placed shot */
  slam: number;
  /** how far out from its goal it waits (widths): beginners stand off the mouth and leave gaps */
  homeY: number;
  /** how much it shadows the puck sideways while waiting (0 = stays central) */
  track: number;
  /** how far it drifts off its spot (widths): a daydreaming beginner */
  wander: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Skill for a level (1-based). Levels 1-8 ramp across the cast; beyond, small extra gains. */
export function botSkill(level: number): BotSkill {
  const t = Math.min(1, (level - 1) / (BOTS.length - 1));
  const x = Math.min(1, Math.max(0, level - BOTS.length) / 6);
  return {
    speed: lerp(0.7, 3.8, t) + x * 0.8,
    accel: lerp(4, 30, t) + x * 8,
    react: Math.max(0.05, lerp(0.5, 0.09, t) - x * 0.03),
    readErr: Math.max(0.005, lerp(0.3, 0.03, t) - x * 0.02),
    aimErr: Math.max(0.02, lerp(0.5, 0.08, t) - x * 0.05),
    power: lerp(0.7, 1, t),
    bank: lerp(0, 0.45, t),
    attack: lerp(0.05, 0.85, t) + x * 0.1,
    serveWait: lerp(1.3, 0.7, t),
    slam: lerp(0.18, 0.55, t),
    homeY: lerp(0.42, 0.16, t),
    track: lerp(0.85, 0.35, t),
    wander: Math.max(0, lerp(0.2, 0.0, t * 1.4)),
  };
}
