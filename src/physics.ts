// physics.ts — the air-hockey table: one puck, two kinematic mallets, rails with a goal slot at each
// end. World units: the table's inner width is 1; its length L (about 1.6-2.25) follows the
// screen so the table always fills it. y grows downwards: the bot defends y = 0 (top), the player
// defends y = L (bottom).
//
// Fixed steps of 1/120 s, each split into substeps small enough that nothing moves more than a
// quarter of the puck's radius per substep, so the puck can never tunnel through a mallet, a rail
// or a goal post. Mallets are kinematic (infinite mass): their velocity carries into the puck.

export const STEP = 1 / 120;
export const PUCK_R = 0.05;
export const MALLET_R = 0.085;
export const GOAL_W = 0.38; // the slot opening, centre to centre of the posts
export const MAX_PUCK = 4.4; // table widths per second
export const FRICTION = 0.22; // per second (exponential): light, it's an air table
export const RAIL_E = 0.86; // rail restitution
export const POST_E = 0.7;
export const MALLET_E = 0.86; // puck-vs-mallet restitution (relative velocity)
/** air-cushion push out of a corner for a dead puck (widths / s^2) */
export const CORNER_DRIFT = 1.2;
/** a puck centre this close to a side rail and an end rail counts as wedged in the corner */
export const CORNER_ZONE = 0.125;
/** How far a mallet's centre may come past the centre line toward the other half (fraction of R). */
export const CENTRE_REACH = 0.5;

export type Side = 0 | 1; // 0 = player (bottom), 1 = bot (top)

export interface Mallet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** position at the start of the current step (substeps interpolate from here) */
  px: number;
  py: number;
}

export interface Puck {
  x: number;
  y: number;
  vx: number;
  vy: number;
  live: boolean;
}

export type PhysEv =
  | { t: "hit"; side: Side; speed: number; x: number; y: number }
  | { t: "rail"; speed: number; x: number; y: number }
  | { t: "post"; speed: number; x: number; y: number }
  | { t: "goal"; scorer: Side; speed: number; x: number }
  /** the puck was jammed between a mallet and a rail and has been shot back out */
  | { t: "kick"; side: Side; x: number; y: number };

/** jam protection: this many mallet hits against a railed puck within JAM_WINDOW s... */
export const JAM_HITS = 4;
export const JAM_WINDOW = 0.7;
/** ...or the puck held against a rail by a mallet this long (s), and it shoots out */
export const JAM_HOLD = 0.55;
export const KICK_SPEED = 2.4;
/** the mallet that jammed it can't touch it for this long after the kick (s), so it can't re-trap it */
export const KICK_GHOST = 0.28;

export class Table {
  L: number;
  puck: Puck = { x: 0.5, y: 1, vx: 0, vy: 0, live: false };
  m: [Mallet, Mallet];
  /** how many substeps the last step used (tests) */
  lastSub = 1;
  /** the last side that touched the puck (-1 = nobody since the serve) */
  lastTouch: Side | -1 = -1;
  /** seconds since the table was made */
  t = 0;
  private jamHits: [number[], number[]] = [[], []];
  private holdT: [number, number] = [0, 0];
  private ghost: [number, number] = [0, 0];
  /** is this mallet passing through the puck right after a jam kick? */
  ghosting(i: Side): boolean {
    return this.ghost[i] > 0;
  }

  constructor(L: number) {
    this.L = L;
    this.m = [this.newMallet(0.5, L - 0.2), this.newMallet(0.5, 0.2)];
  }

  private newMallet(x: number, y: number): Mallet {
    return { x, y, vx: 0, vy: 0, px: x, py: y };
  }

  /** Bounds for a mallet's centre on its own half. */
  bounds(side: Side): { x0: number; x1: number; y0: number; y1: number } {
    const R = MALLET_R;
    const half = this.L / 2;
    return side === 0
      ? { x0: R, x1: 1 - R, y0: half + R * (1 - CENTRE_REACH), y1: this.L - R }
      : { x0: R, x1: 1 - R, y0: R, y1: half - R * (1 - CENTRE_REACH) };
  }

  clampMallet(side: Side, x: number, y: number): [number, number] {
    const b = this.bounds(side);
    return [Math.min(b.x1, Math.max(b.x0, x)), Math.min(b.y1, Math.max(b.y0, y))];
  }

  /** Change the table length (screen resize), scaling everything along y. */
  setLength(L: number): void {
    if (Math.abs(L - this.L) < 1e-6) return;
    const k = L / this.L;
    this.L = L;
    this.puck.y *= k;
    for (const m of this.m) {
      m.y *= k;
      m.py *= k;
    }
  }

  /** Put the puck down, still, in the middle of the given side's half. */
  serve(to: Side): void {
    const p = this.puck;
    p.x = 0.5;
    p.y = to === 0 ? this.L * 0.72 : this.L * 0.28;
    p.vx = 0;
    p.vy = 0;
    p.live = true;
    this.lastTouch = -1;
    this.jamHits = [[], []];
    this.holdT = [0, 0];
    this.ghost = [0, 0];
    // never drop it under a mallet: slide it sideways off the mallet that's there
    const m = this.m[to];
    const d = Math.hypot(p.x - m.x, p.y - m.y);
    if (d < PUCK_R + MALLET_R + 0.02) p.x = m.x > 0.5 ? m.x - (PUCK_R + MALLET_R + 0.03) : m.x + (PUCK_R + MALLET_R + 0.03);
  }

  /**
   * One fixed step. `to` holds where each mallet should be at the end of the step (already
   * clamped to its half by the caller, or clamped here). Returns the events of the step.
   */
  step(to: [[number, number], [number, number]], dt = STEP): PhysEv[] {
    const ev: PhysEv[] = [];
    const p = this.puck;
    this.t += dt;
    for (let i = 0; i < 2; i++) {
      if (this.ghost[i] > 0) this.ghost[i] -= dt;
      const m = this.m[i];
      m.px = m.x;
      m.py = m.y;
      const [tx, ty] = this.clampMallet(i as Side, to[i][0], to[i][1]);
      m.vx = (tx - m.x) / dt;
      m.vy = (ty - m.y) / dt;
    }
    // substeps: nothing moves more than a quarter puck radius (relative to anything) per substep
    let move = 0;
    if (p.live) {
      const ps = Math.hypot(p.vx, p.vy) * dt;
      for (const m of this.m) move = Math.max(move, ps + Math.hypot(m.vx, m.vy) * dt);
    }
    const n = Math.min(24, Math.max(1, Math.ceil(move / (PUCK_R * 0.25))));
    this.lastSub = n;
    const h = dt / n;
    const fr = Math.exp(-FRICTION * h);
    for (let s = 1; s <= n; s++) {
      const f = s / n;
      for (let i = 0; i < 2; i++) {
        const m = this.m[i];
        m.x = m.px + m.vx * dt * f;
        m.y = m.py + m.vy * dt * f;
      }
      if (!p.live) continue;
      p.x += p.vx * h;
      p.y += p.vy * h;
      p.vx *= fr;
      p.vy *= fr;
      for (let i = 0; i < 2; i++) if (this.ghost[i] <= 0) this.collideMallet(i as Side, ev);
      this.collideWalls(ev);
      // pinned against a rail by a mallet: the rail wins, the mallet gives way
      for (let i = 0; i < 2; i++) if (this.ghost[i] <= 0) this.unpin(i as Side);
      const g = this.goalCheck();
      if (g !== null) {
        ev.push({ t: "goal", scorer: g, speed: Math.hypot(p.vx, p.vy), x: p.x });
        p.live = false;
        break;
      }
    }
    // air cushion: a dead puck wedged in a corner drifts gently back out (like on a real table)
    if (p.live) this.cornerDrift(dt);
    // jam protection: a puck rattling (or held) between a mallet and a rail shoots back out
    if (p.live) for (let i = 0; i < 2; i++) this.jamCheck(i as Side, ev);
    // the mallets' real velocity this step (after any give-way), for the next step's collisions
    for (const m of this.m) {
      m.vx = (m.x - m.px) / dt;
      m.vy = (m.y - m.py) / dt;
    }
    return ev;
  }

  /** How far the puck's edge is from the nearest rail (slot openings don't count as rail). */
  private railGap(): number {
    const p = this.puck;
    const inSlot = Math.abs(p.x - 0.5) < GOAL_W / 2;
    const side = Math.min(p.x - PUCK_R, 1 - PUCK_R - p.x);
    const end = inSlot ? Infinity : Math.min(p.y - PUCK_R, this.L - PUCK_R - p.y);
    return Math.min(side, end);
  }

  private jamCheck(i: Side, ev: PhysEv[]): void {
    const p = this.puck;
    const m = this.m[i];
    const hits = this.jamHits[i];
    while (hits.length && this.t - hits[0] > JAM_WINDOW) hits.shift();
    const touching = Math.hypot(p.x - m.x, p.y - m.y) < PUCK_R + MALLET_R + 0.006;
    const railed = this.railGap() < 0.03;
    this.holdT[i] = touching && railed ? this.holdT[i] + STEP : 0;
    if (hits.length < JAM_HITS && this.holdT[i] < JAM_HOLD) return;
    // shoot it out toward the middle of the other half
    const tx = 0.5;
    const ty = i === 0 ? this.L * 0.3 : this.L * 0.7;
    let dx = tx - p.x;
    let dy = ty - p.y;
    const d = Math.hypot(dx, dy) || 1;
    dx /= d;
    dy /= d;
    p.vx = dx * KICK_SPEED;
    p.vy = dy * KICK_SPEED;
    this.ghost[i] = KICK_GHOST;
    this.jamHits[i] = [];
    this.holdT[i] = 0;
    ev.push({ t: "kick", side: i, x: p.x, y: p.y });
  }

  private cornerDrift(dt: number): void {
    const p = this.puck;
    if (Math.hypot(p.vx, p.vy) > 0.2) return;
    const e = CORNER_ZONE;
    const sideX = p.x < e ? 1 : p.x > 1 - e ? -1 : 0;
    const endY = p.y < e ? 1 : p.y > this.L - e ? -1 : 0;
    if (!sideX || !endY) return;
    p.vx += sideX * CORNER_DRIFT * dt;
    p.vy += endY * CORNER_DRIFT * dt;
  }

  private collideMallet(i: Side, ev: PhysEv[]): void {
    const p = this.puck;
    const m = this.m[i];
    let dx = p.x - m.x;
    let dy = p.y - m.y;
    const min = PUCK_R + MALLET_R;
    const d2 = dx * dx + dy * dy;
    if (d2 >= min * min) return;
    let d = Math.sqrt(d2);
    if (d < 1e-6) {
      // dead centre: push out along the mallet's motion (or away from its own goal)
      const ms = Math.hypot(m.vx, m.vy);
      dx = ms > 1e-6 ? m.vx / ms : 0;
      dy = ms > 1e-6 ? m.vy / ms : i === 0 ? -1 : 1;
      d = 1;
    }
    const nx = dx / d;
    const ny = dy / d;
    p.x = m.x + nx * min;
    p.y = m.y + ny * min;
    const rvx = p.vx - m.vx;
    const rvy = p.vy - m.vy;
    const vn = rvx * nx + rvy * ny;
    if (vn < 0) {
      p.vx -= (1 + MALLET_E) * vn * nx;
      p.vy -= (1 + MALLET_E) * vn * ny;
      this.cap();
      this.lastTouch = i;
      ev.push({ t: "hit", side: i, speed: -vn, x: m.x + nx * MALLET_R, y: m.y + ny * MALLET_R });
      if (this.railGap() < 0.04) this.jamHits[i].push(this.t);
    }
  }

  private cap(): void {
    const p = this.puck;
    const s = Math.hypot(p.vx, p.vy);
    if (s > MAX_PUCK) {
      p.vx *= MAX_PUCK / s;
      p.vy *= MAX_PUCK / s;
    }
  }

  private collideWalls(ev: PhysEv[]): void {
    const p = this.puck;
    const r = PUCK_R;
    const L = this.L;
    const g0 = 0.5 - GOAL_W / 2;
    const g1 = 0.5 + GOAL_W / 2;
    const inSlot = p.x > g0 && p.x < g1;
    const beyond = p.y < 0 || p.y > L; // centre past a rail line: inside a slot
    // side rails (inside a slot, the slot's own walls)
    const xl = beyond ? g0 + r : r;
    const xr = beyond ? g1 - r : 1 - r;
    if (p.x < xl) {
      p.x = xl;
      if (p.vx < 0) {
        ev.push({ t: "rail", speed: -p.vx, x: p.x - r, y: p.y });
        p.vx = -p.vx * RAIL_E;
      }
    } else if (p.x > xr) {
      p.x = xr;
      if (p.vx > 0) {
        ev.push({ t: "rail", speed: p.vx, x: p.x + r, y: p.y });
        p.vx = -p.vx * RAIL_E;
      }
    }
    // end rails, except across the slot opening
    if (!inSlot) {
      if (p.y < r) {
        p.y = r;
        if (p.vy < 0) {
          ev.push({ t: "rail", speed: -p.vy, x: p.x, y: 0 });
          p.vy = -p.vy * RAIL_E;
        }
      } else if (p.y > L - r) {
        p.y = L - r;
        if (p.vy > 0) {
          ev.push({ t: "rail", speed: p.vy, x: p.x, y: L });
          p.vy = -p.vy * RAIL_E;
        }
      }
    }
    // the four goal posts (the slot's corners), as points
    for (const [qx, qy] of [[g0, 0], [g1, 0], [g0, L], [g1, L]]) {
      const dx = p.x - qx;
      const dy = p.y - qy;
      const d2 = dx * dx + dy * dy;
      if (d2 >= r * r || d2 < 1e-12) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d;
      const ny = dy / d;
      p.x = qx + nx * r;
      p.y = qy + ny * r;
      const vn = p.vx * nx + p.vy * ny;
      if (vn < 0) {
        p.vx -= (1 + POST_E) * vn * nx;
        p.vy -= (1 + POST_E) * vn * ny;
        ev.push({ t: "post", speed: -vn, x: qx, y: qy });
      }
    }
  }

  /** If the puck still overlaps a mallet after the rails pushed it back, move the mallet away. */
  private unpin(i: Side): void {
    const p = this.puck;
    const m = this.m[i];
    const dx = m.x - p.x;
    const dy = m.y - p.y;
    const min = PUCK_R + MALLET_R;
    const d = Math.hypot(dx, dy);
    if (d >= min - 1e-4) return;
    const nx = d > 1e-6 ? dx / d : 0;
    const ny = d > 1e-6 ? dy / d : i === 0 ? 1 : -1;
    const [cx, cy] = this.clampMallet(i, p.x + nx * min, p.y + ny * min);
    m.x = cx;
    m.y = cy;
  }

  /** A goal only counts once the whole puck has gone through a slot. */
  private goalCheck(): Side | null {
    const p = this.puck;
    if (p.y < -PUCK_R) return 0; // into the bot's goal (top): the player scores
    if (p.y > this.L + PUCK_R) return 1;
    return null;
  }
}

/**
 * Where a puck moving in a straight line will cross y = yLine, folding in side-rail bounces
 * (friction ignored). Returns null if it never gets there (moving away or nearly still).
 */
export function predictX(x: number, y: number, vx: number, vy: number, yLine: number): { x: number; t: number } | null {
  if (Math.abs(vy) < 0.02) return null;
  const t = (yLine - y) / vy;
  if (t < 0) return null;
  const w = 1 - 2 * PUCK_R;
  let u = (x - PUCK_R + vx * t) % (2 * w);
  if (u < 0) u += 2 * w;
  if (u > w) u = 2 * w - u;
  return { x: PUCK_R + u, t };
}
