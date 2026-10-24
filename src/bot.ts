// bot.ts — the mallet AI. It works in its own frame (its goal at y = 0, its half y < L/2), so the
// same brain drives the bot at the top and, in test builds, an autoplay mallet at the bottom.
//
// It sees the puck as it was `react` seconds ago, reads where the puck will cross its defence line
// with some error, and either defends that line, goes round behind the puck and strikes it at the
// other goal (sometimes off a side rail), or drifts home. Its mallet has a top speed and an
// acceleration limit, so it can be beaten by pace and angles, and less so as it levels up.
import { CORNER_ZONE, GOAL_W, MALLET_R, PUCK_R, STEP, predictX, type PhysEv, type Side, type Table } from "./physics";
import type { BotSkill } from "./bots";

export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A normal-ish random number (sum of three uniforms), mean 0, sd about 1. */
const gauss = (rng: Rng) => (rng() + rng() + rng() - 1.5) * 2;

interface Snap {
  x: number;
  y: number;
  vx: number;
  vy: number;
  live: boolean;
}

export type BotMode = "home" | "defend" | "approach" | "around" | "strike" | "recover" | "wait";

export class Bot {
  skill: BotSkill;
  mode: BotMode = "home";
  private hist: Snap[] = [];
  private vx = 0;
  private vy = 0;
  private readNoise = 0;
  private aimNoise = 0;
  private bankSide = 0; // -1 left rail, +1 right rail, 0 straight
  private brave = false;
  private slamK = 1; // this strike's speed multiplier (a slam hits harder than the mallet's cruising speed) // steps up to a fast puck coming at its goal, instead of blocking
  private strikeT = 0;
  private recoverT = 0;
  private waitT = 0;
  private sdx = 0;
  private sdy = 1;
  private seen: Snap | null = null;
  private stillT = 0;
  private drift = 0;

  constructor(public side: Side, skill: BotSkill, private rng: Rng = Math.random) {
    this.skill = skill;
    this.resample();
  }

  setSkill(s: BotSkill): void {
    this.skill = s;
  }

  /** The puck has just been served to this side: hold off a moment, then play it. */
  served(): void {
    this.waitT = this.skill.serveWait;
    this.hist.length = 0;
    this.resample();
  }

  reset(): void {
    this.hist.length = 0;
    this.vx = this.vy = 0;
    this.strikeT = this.recoverT = this.waitT = 0;
    this.mode = "home";
  }

  /** New read / aim errors whenever the puck's path changes. */
  onEvent(e: PhysEv): void {
    if (e.t === "hit" || e.t === "rail" || e.t === "post") this.resample();
  }

  private resample(): void {
    this.readNoise = gauss(this.rng) * this.skill.readErr;
    this.drift = gauss(this.rng) * this.skill.wander;
    this.aimNoise = gauss(this.rng) * this.skill.aimErr;
    const r = this.rng();
    this.bankSide = r < this.skill.bank ? (this.rng() < 0.5 ? -1 : 1) : 0;
    this.brave = this.rng() < this.skill.attack * 0.6 + 0.2;
    this.slamK = this.rng() < this.skill.slam ? Math.min(1.7, 4.2 / Math.max(0.5, this.skill.speed * this.skill.power)) : 1;
  }

  // ---- frame helpers (own goal at y = 0) ----
  private ly(T: Table, y: number): number {
    return this.side === 1 ? y : T.L - y;
  }
  private lv(vy: number): number {
    return this.side === 1 ? vy : -vy;
  }

  /** Where this mallet should be at the end of the next step (world coordinates). */
  update(T: Table, dt = STEP): [number, number] {
    const L = T.L;
    const half = L / 2;
    const p = T.puck;
    this.hist.push({ x: p.x, y: this.ly(T, p.y), vx: p.vx, vy: this.lv(p.vy), live: p.live });
    const lag = Math.max(1, Math.round(this.skill.react / dt));
    while (this.hist.length > lag + 1) this.hist.shift();
    const s = this.hist[0]; // what it "sees"
    this.seen = s;
    const me = T.m[this.side];
    const M = { x: me.x, y: this.ly(T, me.y) };
    const sk = this.skill;
    const homeY = sk.homeY;
    const defY = Math.max(0.2, sk.homeY * 0.9);
    const reach = PUCK_R + MALLET_R;

    let tx = 0.5;
    let ty = homeY;
    let strikeVel: [number, number] | null = null;

    if (this.waitT > 0) this.waitT -= dt;
    if (this.recoverT > 0) this.recoverT -= dt;

    const ownHalf = s.y < half;
    const speed = Math.hypot(s.vx, s.vy);
    // watchdog: a dead puck in its half for too long gets poked, whatever the plan said
    this.stillT = s.live && ownHalf && speed < 0.08 && this.waitT <= 0 ? this.stillT + dt : 0;
    if (this.stillT > 2.2 && this.strikeT <= 0) {
      this.stillT = 0;
      const ddx = s.x - M.x;
      const ddy = s.y - M.y;
      const dd = Math.hypot(ddx, ddy) || 1;
      if (ddy / dd > -0.15) {
        this.sdx = ddx / dd;
        this.sdy = ddy / dd;
        this.strikeT = Math.min(0.35, dd / Math.max(0.5, this.skill.speed) + 0.1);
      }
    }

    if (!s.live) {
      this.mode = "home";
    } else if (this.strikeT > 0) {
      this.strikeT -= dt;
      this.mode = "strike";
      strikeVel = [this.sdx * sk.speed * sk.power * this.slamK, this.sdy * sk.speed * sk.power * this.slamK];
      if (this.strikeT <= 0) this.recoverT = 0.22;
    } else if (this.waitT > 0 && ownHalf) {
      this.mode = "wait";
      tx = 0.5 + (s.x - 0.5) * sk.track + this.drift;
      ty = homeY;
    } else if (this.recoverT > 0) {
      this.mode = "recover";
      tx = M.x + (0.5 - M.x) * 0.3;
      ty = homeY;
    } else if (ownHalf && !(s.vy < -1.4 && s.y > M.y + reach && !this.brave)) {
      // ---- play the puck: get behind it, then strike at the other goal ----
      const tau = Math.min(0.3, Math.hypot(M.x - s.x, M.y - s.y) / Math.max(0.5, sk.speed));
      let px = s.x + s.vx * tau;
      let py = s.y + s.vy * tau;
      px = Math.min(1 - PUCK_R, Math.max(PUCK_R, px));
      py = Math.max(PUCK_R, py);
      if (py > half - 0.02) {
        // it'll be gone before we get there: defend instead
        return this.defend(T, s, M, defY, dt);
      }
      // aim: the middle of the far goal, maybe off a side rail
      let ax = 0.5;
      const ay = L + 0.06;
      if (this.bankSide < 0) ax = 2 * PUCK_R - ax;
      else if (this.bankSide > 0) ax = 2 * (1 - PUCK_R) - ax;
      let dx = ax - px;
      let dy = ay - py;
      const dl = Math.hypot(dx, dy);
      dx /= dl;
      dy /= dl;
      const c = Math.cos(this.aimNoise);
      const sn = Math.sin(this.aimNoise);
      [dx, dy] = [dx * c - dy * sn, dx * sn + dy * c];
      const side = (v: number) => (Math.abs(v) > 1e-3 ? Math.sign(v) : px > 0.5 ? -1 : 1);
      // never aim back at its own goal line
      if (dy < 0.25) {
        dy = 0.25;
        dx = side(dx) * Math.sqrt(1 - dy * dy);
      }
      // the strike spot behind the puck must be on the table: if the puck is close to its own
      // rail, aim at a steeper angle (off a side rail) so the mallet can get behind it
      const back = reach + 0.025;
      const maxDy = (py - MALLET_R - 0.005) / back;
      let tucked = maxDy < 0.3;
      if (!tucked && dy > maxDy) {
        dy = maxDy;
        dx = side(dx) * Math.sqrt(1 - dy * dy);
      }
      const rx = M.x - px;
      const ry = M.y - py;
      const along = rx * dx + ry * dy; // > 0: the mallet is on the wrong side of the puck
      const lat = rx * -dy + ry * dx;
      if (tucked) {
        // tucked against its own rail: sweep it sideways, away from the goal mouth
        this.mode = "around";
        const out = px < 0.5 ? -1 : 1;
        if ((px < CORNER_ZONE || px > 1 - CORNER_ZONE) && py < CORNER_ZONE) {
          // wedged in a corner: pressing it only jams it harder. Hover clear and let it drift out.
          tx = px - out * 0.22;
          ty = py + 0.2;
        } else {
          // against its own rail: sweep it sideways, away from the goal mouth
          // first drop level with it, out wide, then sweep in flat (a push from above would be
          // a push at its own goal, which the guard refuses)
          const level = Math.abs(M.y - Math.max(MALLET_R, py)) < 0.02;
          tx = px - out * (reach + (level ? 0.025 : 0.07));
          ty = py;
          if (level && Math.abs(M.x - tx) < 0.04) tx = px + out * 0.2;
        }
      } else if (along > -reach * 0.55) {
        // wrong side of the puck: go round it in two legs (beside it, then behind it), so the
        // mallet never clips it from the front and knocks it at its own goal
        this.mode = "around";
        let sideSign = lat >= 0 ? 1 : -1;
        const wide = reach + 0.07;
        const sx = (sg: number) => px - dy * sg * wide;
        if (sx(sideSign) < MALLET_R || sx(sideSign) > 1 - MALLET_R) sideSign = -sideSign;
        if (Math.abs(lat) < reach + 0.035) {
          const keep = Math.min(0.1, Math.max(0, along));
          tx = px - dy * sideSign * wide + dx * keep;
          ty = py + dx * sideSign * wide + dy * keep;
        } else {
          tx = px - dx * (reach + 0.04) - dy * sideSign * (reach + 0.05);
          ty = py - dy * (reach + 0.04) + dx * sideSign * (reach + 0.05);
        }
      } else {
        const bx = px - dx * back;
        const by = py - dy * back;
        const off = Math.hypot(M.x - bx, M.y - by);
        const settled = speed < 0.25 ? 0.045 : 0.07;
        if (off < settled || (speed > 0.6 && Math.abs(lat) < reach * 0.5 && -along < reach * 1.8)) {
          this.mode = "strike";
          this.sdx = dx;
          this.sdy = dy;
          this.strikeT = 0.2;
          strikeVel = [dx * sk.speed * sk.power * this.slamK, dy * sk.speed * sk.power * this.slamK];
        } else {
          this.mode = "approach";
          tx = bx;
          ty = by;
        }
      }
    } else if (s.vy < -0.15) {
      return this.defend(T, s, M, defY, dt);
    } else {
      this.mode = "home";
      tx = 0.5 + (s.x - 0.5) * sk.track + this.drift;
      ty = homeY;
    }
    return this.move(T, M, tx, ty, strikeVel, dt);
  }

  private defend(T: Table, s: Snap, M: { x: number; y: number }, defY: number, dt: number): [number, number] {
    this.mode = "defend";
    const sk = this.skill;
    const pr = predictX(s.x, s.y, s.vx, s.vy, defY);
    let tx = 0.5;
    let ty = defY;
    if (pr) {
      tx = pr.x + this.readNoise;
      // braver bots step forward to meet a slow puck
      if (pr.t > 0.5) ty = defY + sk.attack * 0.1;
    } else {
      tx = 0.5 + (s.x - 0.5) * 0.5;
    }
    // stay roughly in front of the goal mouth
    const g = GOAL_W / 2 + 0.1;
    tx = Math.min(0.5 + g, Math.max(0.5 - g, tx));
    return this.move(T, M, tx, ty, null, dt);
  }

  /**
   * Never push the puck at its own goal: if the next move would touch the puck (where it thinks the
   * puck is now) with a push that points back at its own goal line, slide round it instead.
   */
  private guard(M: { x: number; y: number }, dt: number): void {
    const s = this.seen;
    if (!s || !s.live) return;
    const lag = this.skill.react;
    const px = s.x + s.vx * lag;
    const py = s.y + s.vy * lag;
    const nx0 = M.x + this.vx * dt;
    const ny0 = M.y + this.vy * dt;
    let dx = px - nx0;
    let dy = py - ny0;
    const d = Math.hypot(dx, dy);
    const reach = PUCK_R + MALLET_R;
    if (d > reach + 0.012 || d < 1e-6) return;
    dx /= d;
    dy /= d;
    if (dy > -0.15) return; // the push would send it up the table: fine
    const rv = (this.vx - s.vx) * dx + (this.vy - s.vy) * dy; // closing speed toward the puck
    if (rv <= 0) return;
    this.vx -= rv * dx;
    this.vy -= rv * dy;
  }

  private move(T: Table, M: { x: number; y: number }, tx: number, ty: number, vel: [number, number] | null, dt: number): [number, number] {
    const sk = this.skill;
    let dvx: number;
    let dvy: number;
    if (vel) {
      [dvx, dvy] = vel;
    } else {
      // seek: proportional, capped at top speed
      dvx = (tx - M.x) * 9;
      dvy = (ty - M.y) * 9;
      const sp = Math.hypot(dvx, dvy);
      if (sp > sk.speed) {
        dvx *= sk.speed / sp;
        dvy *= sk.speed / sp;
      }
    }
    // acceleration limit
    let ax = dvx - this.vx;
    let ay = dvy - this.vy;
    const a = Math.hypot(ax, ay);
    const amax = sk.accel * (vel ? 2.2 : 1) * dt;
    if (a > amax) {
      ax *= amax / a;
      ay *= amax / a;
    }
    this.vx += ax;
    this.vy += ay;
    this.guard(M, dt);
    let nx = M.x + this.vx * dt;
    let ny = M.y + this.vy * dt;
    // world coordinates, clamped to its half (and stop dead against the bounds)
    const wy = this.side === 1 ? ny : T.L - ny;
    const [cx, cy] = T.clampMallet(this.side, nx, wy);
    if (cx !== nx) this.vx = 0;
    if (cy !== wy) this.vy = 0;
    nx = cx;
    ny = cy;
    return [nx, ny];
  }
}
