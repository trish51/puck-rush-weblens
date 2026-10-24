// cosmetics.ts — mallet and puck designs you unlock by your best survival score.
// Your mallet always keeps a red neon ring (your side's colour) whatever its design, so it never
// gets mixed up with an opponent's.

export type MalletPattern = "classic" | "comet" | "gold" | "galaxy";
export type PuckPattern = "ice" | "neon" | "flame" | "star";

export interface MalletStyle {
  id: string;
  name: string;
  /** best score needed */
  at: number;
  pattern: MalletPattern;
  /** body: dark edge, mid, highlight */
  body: [string, string, string];
  knob: [string, string];
  /** pattern ink */
  ink: string;
}

export interface PuckStyle {
  id: string;
  name: string;
  at: number;
  pattern: PuckPattern;
  core: string;
  rim: string;
  glow: string;
  /** trail and spark colour */
  trail: string;
}

/** your side's neon ring (every design) */
export const PLAYER_RING = "#ff3355";

export const MALLETS: MalletStyle[] = [
  { id: "classic", name: "Classic", at: 0, pattern: "classic", body: ["#5a0a18", "#c8162f", "#ff5a6e"], knob: ["#8e0f22", "#ff6b7d"], ink: "#ffffff" },
  { id: "comet", name: "Comet", at: 5, pattern: "comet", body: ["#0c2a6b", "#2a6cff", "#9cc4ff"], knob: ["#123c8f", "#bfe0ff"], ink: "#e8f6ff" },
  { id: "gold", name: "Gold Rush", at: 10, pattern: "gold", body: ["#6b4a00", "#e0a90f", "#fff0a6"], knob: ["#a87a00", "#fff6c9"], ink: "#fffbe6" },
  { id: "galaxy", name: "Galaxy", at: 20, pattern: "galaxy", body: ["#12082e", "#3a1c86", "#8a6bff"], knob: ["#1d0f4a", "#6f53e8"], ink: "#ffffff" },
];

export const PUCKS: PuckStyle[] = [
  { id: "ice", name: "Ice", at: 0, pattern: "ice", core: "#f2f8ff", rim: "#9fe6ff", glow: "#62d8ff", trail: "#8fe3ff" },
  { id: "neon", name: "Neon", at: 5, pattern: "neon", core: "#d9fff0", rim: "#2dffb0", glow: "#2dffb0", trail: "#2dffb0" },
  { id: "flame", name: "Flame", at: 10, pattern: "flame", core: "#fff1c9", rim: "#ff8a1f", glow: "#ff5a1a", trail: "#ffaa33" },
  { id: "star", name: "Starburst", at: 20, pattern: "star", core: "#fff8d6", rim: "#ffd23f", glow: "#ffc21a", trail: "#ffe066" },
];

export const MILESTONES = [...new Set([...MALLETS, ...PUCKS].map((c) => c.at).filter((n) => n > 0))].sort((a, b) => a - b);

export const mallet = (id: string): MalletStyle => MALLETS.find((m) => m.id === id) ?? MALLETS[0];
export const puck = (id: string): PuckStyle => PUCKS.find((p) => p.id === id) ?? PUCKS[0];

/** The next milestone above a best score, or undefined when everything is unlocked. */
export function nextMilestone(best: number): number | undefined {
  return MILESTONES.find((m) => m > best);
}
