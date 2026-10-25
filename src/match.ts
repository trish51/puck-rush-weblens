// match.ts — one survival game, independent of the screen: the table, the bot, your mallet,
// goals, lives, levels and serves. main.ts feeds it your finger and draws it; the headless
// sims (scripts/sim.mjs) run it flat out.
import { Table, STEP, type PhysEv, type Side } from "./physics";
import { Bot, mulberry32, type Rng } from "./bot";
import { botSkill, goalsNeeded } from "./bots";

export const LIVES = 3;
/** your mallet chases your finger: exponential smoothing rate (1/s) and top speed (widths/s) */
export const FOLLOW_RATE = 38;
export const PLAYER_MAX = 9;
/** pause after a goal before the serve (s) */
export const GOAL_PAUSE = 1.5;
/** the puck drops onto the table this long before it can be hit (s) */
export const SERVE_DROP = 0.45;
/** extra pause after a goal that brings in a new opponent (their intro plays) (s) */
export const LEVEL_INTRO = 2.3;

export type MatchEv =
  | PhysEv
  | { t: "levelup"; level: number }
  /** you scored but stay at this level: have / need goals against this opponent */
  | { t: "progress"; have: number; need: number }
  | { t: "life"; lives: number }
  | { t: "serve"; to: Side }
  | { t: "live" }
  | { t: "over" };

export type Phase = "idle" | "drop" | "live" | "goal" | "over";

export interface MatchOpts {
  level?: number;
  lives?: number;
  seed?: number;
  /** the bot's goals don't cost lives (test builds) */
  god?: boolean;
  /** your mallet plays itself, at this bot level (test builds, attract mode) */
  autoLevel?: number;
}

export class Match {
  T: Table;
  bot: Bot;
  auto: Bot | null;
  level: number;
  goals = 0;
  /** goals scored against the current opponent */
  levelGoals = 0;
  lives: number;
  conceded = 0;
  phase: Phase = "idle";
  phaseT = 0;
  serveTo: Side = 0;
  /** where your finger wants the mallet (world units), or null when not touching */
  finger: [number, number] | null = null;
  god: boolean;
  time = 0;
  /** fastest shot you scored with (widths/s) */
  bestShot = 0;
  /** the last goal: who and how fast (for the banner) */
  lastGoal: { scorer: Side; speed: number } | null = null;
  private acc = 0;
  private rng: Rng;

  constructor(L: number, o: MatchOpts = {}) {
    this.rng = o.seed !== undefined ? mulberry32(o.seed) : Math.random;
    this.T = new Table(L);
    this.level = o.level ?? 1;
    this.lives = o.lives ?? LIVES;
    this.god = !!o.god;
    this.bot = new Bot(1, botSkill(this.level), this.rng);
    this.auto = o.autoLevel ? new Bot(0, botSkill(o.autoLevel), this.rng) : null;
  }

  /** Start play: the first puck goes to you. */
  start(): MatchEv[] {
    return this.serve(0);
  }

  private serve(to: Side): MatchEv[] {
    this.serveTo = to;
    this.T.serve(to);
    this.T.puck.live = false; // dropping
    this.phase = "drop";
    this.phaseT = SERVE_DROP;
    this.bot.reset();
    this.auto?.reset();
    return [{ t: "serve", to }];
  }

  /** Advance by real time dt (s); runs whole fixed steps. */
  tick(dt: number): MatchEv[] {
    const out: MatchEv[] = [];
    this.acc = Math.min(this.acc + dt, STEP * 12);
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.stepOnce(out);
    }
    return out;
  }

  /** One fixed step (also used flat out by the sims). */
  stepOnce(out: MatchEv[] = []): MatchEv[] {
    this.time += STEP;
    const T = this.T;
    // ---- phases ----
    if (this.phase === "drop") {
      this.phaseT -= STEP;
      if (this.phaseT <= 0) {
        this.phase = "live";
        T.puck.live = true;
        if (this.serveTo === 1) this.bot.served();
        else this.auto?.served();
        out.push({ t: "live" });
      }
    } else if (this.phase === "goal") {
      this.phaseT -= STEP;
      if (this.phaseT <= 0) {
        if (this.lives <= 0) {
          this.phase = "over";
          out.push({ t: "over" });
        } else out.push(...this.serve(this.lastGoal?.scorer === 0 ? 1 : 0));
      }
    }
    // ---- mallet targets ----
    const pm = T.m[0];
    let pt: [number, number];
    if (this.auto) pt = this.auto.update(T);
    else if (this.finger && this.phase !== "over") {
      const k = 1 - Math.exp(-FOLLOW_RATE * STEP);
      const [fx, fy] = T.clampMallet(0, this.finger[0], this.finger[1]);
      let dx = (fx - pm.x) * k;
      let dy = (fy - pm.y) * k;
      const d = Math.hypot(dx, dy);
      const max = PLAYER_MAX * STEP;
      if (d > max) {
        dx *= max / d;
        dy *= max / d;
      }
      pt = [pm.x + dx, pm.y + dy];
    } else pt = [pm.x, pm.y];
    const bt = this.phase === "over" ? ([T.m[1].x, T.m[1].y] as [number, number]) : this.bot.update(T);
    // ---- physics ----
    const ev = T.step([pt, bt]);
    for (const e of ev) {
      this.bot.onEvent(e);
      this.auto?.onEvent(e);
      out.push(e);
      if (e.t === "goal") this.goal(e.scorer, e.speed, out);
    }
    return out;
  }

  private goal(scorer: Side, speed: number, out: MatchEv[]): void {
    this.lastGoal = { scorer, speed };
    this.phase = "goal";
    this.phaseT = GOAL_PAUSE;
    if (scorer === 0) {
      this.goals++;
      this.bestShot = Math.max(this.bestShot, speed);
      this.levelGoals++;
      const need = goalsNeeded(this.level);
      if (this.levelGoals >= need) {
        this.level++;
        this.levelGoals = 0;
        this.phaseT = GOAL_PAUSE + LEVEL_INTRO; // room for the next opponent's intro
        this.bot.setSkill(botSkill(this.level));
        out.push({ t: "levelup", level: this.level });
      } else out.push({ t: "progress", have: this.levelGoals, need });
    } else {
      this.conceded++;
      if (!this.god) this.lives--;
      out.push({ t: "life", lives: this.lives });
    }
  }
}
