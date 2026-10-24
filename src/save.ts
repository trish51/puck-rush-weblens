// save.ts — the player's save, kept with Snapchat's Persistent Storage (snap.ts) and mirrored
// to localStorage. Nothing is written before the first read has answered.
import * as snap from "./snap";
import { MALLETS, PUCKS } from "./cosmetics";

export interface Save {
  v: 1;
  /** best survival score (goals before the 3 lives ran out) */
  best: number;
  /** a score has reached the Snapchat leaderboard (the Leaderboard buttons unlock) */
  boardSent: boolean;
  stats: { games: number; goals: number; conceded: number; topLevel: number };
  unlocked: { mallets: string[]; pucks: string[] };
  selected: { mallet: string; puck: string };
  settings: { muted: boolean; haptics: boolean };
  /** one-time help: the "drag to move" hint has been shown; the how-to panel has been opened */
  flags: { dragHint: boolean; seenHelp: boolean; seenStyle: boolean };
}

export const fresh = (): Save => ({
  v: 1,
  best: 0,
  boardSent: false,
  stats: { games: 0, goals: 0, conceded: 0, topLevel: 1 },
  unlocked: { mallets: ["classic"], pucks: ["classic"] },
  selected: { mallet: "classic", puck: "classic" },
  settings: { muted: false, haptics: true },
  flags: { dragHint: false, seenHelp: false, seenStyle: false },
});

export let save: Save = fresh();
let ready = false;
let dirty = false;

export const saveReady = (): boolean => ready;

/** Reads the save once (call at boot). A missing or older save is merged onto the defaults. */
export async function loadSave(ignore: boolean): Promise<void> {
  const loaded = ignore ? null : await snap.loadSave<Partial<Save>>();
  if (loaded && loaded.v === 1) {
    const f = fresh();
    save = {
      ...f,
      ...loaded,
      stats: { ...f.stats, ...loaded.stats },
      unlocked: {
        mallets: (loaded.unlocked?.mallets ?? f.unlocked.mallets).filter((id) => MALLETS.some((m) => m.id === id)),
        pucks: (loaded.unlocked?.pucks ?? f.unlocked.pucks).filter((id) => PUCKS.some((p) => p.id === id)),
      },
      selected: { ...f.selected, ...loaded.selected },
      settings: { ...f.settings, ...loaded.settings },
      flags: { ...f.flags, ...loaded.flags },
    } as Save;
  }
  unlockByBest();
  if (!save.unlocked.mallets.includes(save.selected.mallet)) save.selected.mallet = "classic";
  if (!save.unlocked.pucks.includes(save.selected.puck)) save.selected.puck = "classic";
  ready = true;
  if (dirty) void persist(); // something changed while the read was in flight
}

/** Unlocks every design the best score has earned. Returns the names of new ones. */
export function unlockByBest(): string[] {
  const got: string[] = [];
  for (const m of MALLETS) if (save.best >= m.at && !save.unlocked.mallets.includes(m.id)) { save.unlocked.mallets.push(m.id); got.push(`${m.name} mallet`); }
  for (const p of PUCKS) if (save.best >= p.at && !save.unlocked.pucks.includes(p.id)) { save.unlocked.pucks.push(p.id); got.push(`${p.name} puck`); }
  return got;
}

/** Save now (on every change, and when the Lens is hidden). */
export function persist(): Promise<boolean> {
  if (!ready) {
    dirty = true;
    return Promise.resolve(false);
  }
  dirty = false;
  return snap.writeSave(save);
}
