// cosmetics.ts — mallet and puck designs you unlock by your best survival score.
// (Placeholder palettes for step 1; each design gets its real look with the theme.)

export interface MalletStyle {
  id: string;
  name: string;
  /** best score needed */
  at: number;
  body: string;
  rim: string;
  knob: string;
  accent: string;
}

export interface PuckStyle {
  id: string;
  name: string;
  at: number;
  body: string;
  rim: string;
  mark: string;
}

export const MALLETS: MalletStyle[] = [
  { id: "classic", name: "Classic", at: 0, body: "#e5343f", rim: "#a81d27", knob: "#ff8a91", accent: "#ffffff" },
  { id: "comet", name: "Comet", at: 5, body: "#ff8a1f", rim: "#c25a06", knob: "#ffd08f", accent: "#fff3c4" },
  { id: "gold", name: "Gold Rush", at: 10, body: "#f4c430", rim: "#b48a0c", knob: "#fff0a8", accent: "#fffbe6" },
  { id: "galaxy", name: "Galaxy", at: 20, body: "#3b2a8f", rim: "#21175a", knob: "#8f7bff", accent: "#ffffff" },
];

export const PUCKS: PuckStyle[] = [
  { id: "classic", name: "Classic", at: 0, body: "#1f2430", rim: "#3a4252", mark: "#e5343f" },
  { id: "neon", name: "Neon", at: 5, body: "#0d2a2a", rim: "#19e0c8", mark: "#19e0c8" },
  { id: "flame", name: "Flame", at: 10, body: "#3a1206", rim: "#ff6a1a", mark: "#ffc04a" },
  { id: "star", name: "Starburst", at: 20, body: "#1c1446", rim: "#ffd54a", mark: "#ffd54a" },
];

export const MILESTONES = [...new Set([...MALLETS, ...PUCKS].map((c) => c.at).filter((n) => n > 0))].sort((a, b) => a - b);

export const mallet = (id: string): MalletStyle => MALLETS.find((m) => m.id === id) ?? MALLETS[0];
export const puck = (id: string): PuckStyle => PUCKS.find((p) => p.id === id) ?? PUCKS[0];

/** The next milestone above a best score, or undefined when everything is unlocked. */
export function nextMilestone(best: number): number | undefined {
  return MILESTONES.find((m) => m > best);
}
