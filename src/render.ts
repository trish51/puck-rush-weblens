// render.ts — the midnight arcade table: a glossy dark surface with air holes, neon markings,
// chunky rails with an LED edge, glowing goal mouths, and glowing mallets and puck. The table
// always fills the screen. Static art (the table) and every mallet / puck design are drawn once
// into offscreen canvases and reused, so a frame is a handful of drawImage calls plus effects.
import { GOAL_W, MALLET_R, PUCK_R, type Table } from "./physics";
import type { BotChar } from "./bots";
import { PLAYER_RING, type MalletStyle, type PuckStyle } from "./cosmetics";
import { drawContain } from "./avatar";

/** the table's length (world units) is kept within these, whatever the screen */
export const L_MIN = 1.6;
export const L_MAX = 2.25;

/** neon colours of the table itself */
export const NEON = {
  line: "#ff4d7a", // centre line and circle
  crease: "#3fd8ff", // goal creases
  you: PLAYER_RING,
};

export interface Layout {
  w: number; // CSS px
  h: number;
  s: number; // px per world unit (the surface is 1 unit wide)
  ox: number; // px of world (0, 0)
  oy: number;
  L: number;
  rail: number; // side rail thickness, px
  top: number; // top rail thickness (incl. safe area), px
  bot: number;
}

export interface DrawState {
  T: Table;
  bot: BotChar;
  mallet: MalletStyle;
  puck: PuckStyle;
  face: HTMLImageElement | null;
  /** 0..1: the puck dropping onto the table after a serve; -1 when not dropping */
  drop: number;
  /** show the puck at all (no puck on the home screen) */
  showPuck: boolean;
  /** show the bot's mallet */
  showBot: boolean;
  /** show your mallet */
  showYou: boolean;
  dt: number;
}

interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; col: string; size: number; kind: "spark" | "ring" | "dot" }

type Sprite = HTMLCanvasElement;

export class Renderer {
  c: CanvasRenderingContext2D;
  lay!: Layout;
  private dpr = 1;
  private bg: Sprite | null = null;
  private sprites = new Map<string, Sprite>();
  private trail: { x: number; y: number }[] = [];
  private parts: Particle[] = [];
  private shakeA = 0;
  private flashA = 0;
  private flashCol = "255,255,255";
  private flashEnd: 0 | 1 = 1;
  private time = 0;
  /** the last avatar rectangle drawn on your mallet (tests: whole image, never cropped) */
  faceRect: { x: number; y: number; w: number; h: number } | null = null;

  constructor(public cv: HTMLCanvasElement) {
    this.c = cv.getContext("2d")!;
  }

  resize(w: number, h: number, safeTop: number, safeBot: number): Layout {
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    this.cv.width = Math.round(w * this.dpr);
    this.cv.height = Math.round(h * this.dpr);
    this.cv.style.width = w + "px";
    this.cv.style.height = h + "px";
    const rail = Math.round(Math.min(26, Math.max(14, w * 0.042)));
    let s = w - 2 * rail;
    let ox = rail;
    const availH = h - safeTop - safeBot - 2 * rail;
    let L = availH / s;
    let top = safeTop + rail;
    let bot = safeBot + rail;
    if (L > L_MAX) {
      // a very tall screen: thicker end rails
      const extra = availH - L_MAX * s;
      L = L_MAX;
      top += extra / 2;
      bot += extra / 2;
    } else if (L < L_MIN) {
      // a wide screen (desktop): a narrower table, centred
      L = L_MIN;
      s = availH / L;
      ox = (w - s) / 2;
    }
    this.lay = { w, h, s, ox, oy: top, L, rail, top, bot };
    this.bg = null;
    this.sprites.clear();
    return this.lay;
  }

  toWorld(x: number, y: number): [number, number] {
    const l = this.lay;
    return [(x - l.ox) / l.s, (y - l.oy) / l.s];
  }

  toScreen(x: number, y: number): [number, number] {
    const l = this.lay;
    return [l.ox + x * l.s, l.oy + y * l.s];
  }

  // ------------------------------------------------------------------ effects (called by main)

  shake(a: number): void {
    this.shakeA = Math.max(this.shakeA, a);
  }

  /** a goal: a flash from that end, sparks out of the slot */
  goal(end: 0 | 1, col: string, rgb: string): void {
    this.flashA = 1;
    this.flashCol = rgb;
    this.flashEnd = end;
    const y = end === 1 ? 0 : this.lay.L;
    for (let i = 0; i < 46; i++) {
      const a = (end === 1 ? Math.PI / 2 : -Math.PI / 2) + (Math.random() - 0.5) * 2.6;
      const sp = 0.6 + Math.random() * 2.4;
      this.parts.push({ x: 0.5 + (Math.random() - 0.5) * GOAL_W, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: 0.5 + Math.random() * 0.6, col, size: 0.006 + Math.random() * 0.01, kind: Math.random() < 0.6 ? "spark" : "dot" });
    }
    this.parts.push({ x: 0.5, y, vx: 0, vy: 0, life: 0, max: 0.55, col, size: 0.5, kind: "ring" });
    this.shake(0.022);
  }

  /** sparks where the puck hit a rail or a post */
  sparks(x: number, y: number, k: number, col: string): void {
    const n = Math.round(3 + k * 12);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.3 + Math.random() * 1.6 * (0.4 + k);
      this.parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: 0.18 + Math.random() * 0.25, col, size: 0.004 + k * 0.006, kind: "spark" });
    }
    if (k > 0.55) this.shake(0.006 * k);
  }

  /** a ring burst at a hard mallet hit, or a jam kick */
  burst(x: number, y: number, col: string, size = 0.12): void {
    this.parts.push({ x, y, vx: 0, vy: 0, life: 0, max: 0.3, col, size, kind: "ring" });
  }

  clearFx(): void {
    this.parts = [];
    this.trail = [];
    this.flashA = 0;
    this.shakeA = 0;
  }

  // ------------------------------------------------------------------ frame

  draw(d: DrawState): void {
    const c = this.c;
    const l = this.lay;
    this.time += d.dt;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // shake (decays fast)
    let sx = 0;
    let sy = 0;
    if (this.shakeA > 0.0005) {
      sx = (Math.random() - 0.5) * 2 * this.shakeA * l.s;
      sy = (Math.random() - 0.5) * 2 * this.shakeA * l.s;
      this.shakeA *= Math.exp(-d.dt * 14);
    } else this.shakeA = 0;
    if (!this.bg) this.bg = this.buildTable(d.T.L);
    c.fillStyle = "#05070f";
    c.fillRect(0, 0, l.w, l.h);
    c.drawImage(this.bg, sx, sy, l.w, l.h);
    c.translate(sx, sy);
    this.goalLips(d.bot.color);
    const T = d.T;
    // the puck's trail
    const p = T.puck;
    const speed = Math.hypot(p.vx, p.vy);
    if (p.live && d.showPuck) {
      this.trail.push({ x: p.x, y: p.y });
      if (this.trail.length > 14) this.trail.shift();
    } else this.trail.length = 0;
    if (speed > 0.9 && this.trail.length > 2) this.drawTrail(d.puck, Math.min(1, (speed - 0.9) / 2.5));
    // mallets
    if (d.showBot) this.drawBotMallet(T.m[1].x, T.m[1].y, d.bot, 1);
    if (d.showYou) this.faceRect = this.drawPlayerMallet(T.m[0].x, T.m[0].y, d.mallet, d.face, 1);
    // puck (dropping in after a serve)
    if (d.showPuck && (p.live || d.drop >= 0)) {
      const k = p.live ? 1 : Math.max(0, d.drop);
      this.drawPuck(p.x, p.y, d.puck, 1 + (1 - k) * 0.8, Math.min(1, 0.15 + k));
    }
    this.drawParticles(d.dt);
    // goal flash from the scored end
    if (this.flashA > 0.01) {
      const a = this.flashA * 0.55;
      const g = c.createLinearGradient(0, this.flashEnd === 1 ? 0 : l.h, 0, l.h / 2);
      g.addColorStop(0, `rgba(${this.flashCol},${a})`);
      g.addColorStop(1, `rgba(${this.flashCol},0)`);
      c.fillStyle = g;
      c.fillRect(-20, -20, l.w + 40, l.h + 40);
      this.flashA *= Math.exp(-d.dt * 3.2);
    }
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  /** Darkens the whole table (Style screen: the previews are then drawn on top, at full colour). */
  dim(a: number): void {
    const c = this.c;
    c.save();
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.fillStyle = `rgba(5,7,15,${a})`;
    c.fillRect(0, 0, this.lay.w, this.lay.h);
    c.restore();
  }

  /** Previews for the Style screen: a mallet or puck drawn big at a screen point. */
  preview(kind: "mallet" | "puck", x: number, y: number, scale: number, st: MalletStyle | PuckStyle, face: HTMLImageElement | null, locked: boolean): void {
    const c = this.c;
    c.save();
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // locked designs show faded (canvas filters aren't available everywhere)
    const [wx, wy] = this.toWorld(x, y);
    // draw around the world point, scaled about it
    c.translate(x, y);
    c.scale(scale, scale);
    c.translate(-x, -y);
    if (kind === "mallet") this.drawPlayerMallet(wx, wy, st as MalletStyle, locked ? null : face, locked ? 0.3 : 1);
    else this.drawPuck(wx, wy, st as PuckStyle, 1, locked ? 0.3 : 1);
    c.restore();
  }

  // ------------------------------------------------------------------ the table (static)

  private buildTable(L: number): Sprite {
    const l = this.lay;
    const cv = document.createElement("canvas");
    cv.width = Math.round(l.w * this.dpr);
    cv.height = Math.round(l.h * this.dpr);
    const c = cv.getContext("2d")!;
    c.scale(this.dpr, this.dpr);
    const s = l.s;
    const x0 = l.ox;
    const y0 = l.oy;
    const x1 = x0 + s;
    const y1 = y0 + L * s;
    const cx = x0 + s / 2;
    const cy = (y0 + y1) / 2;
    // cabinet / rails
    const rg = c.createLinearGradient(0, 0, l.w, 0);
    rg.addColorStop(0, "#0b0f22");
    rg.addColorStop(0.5, "#161c38");
    rg.addColorStop(1, "#0b0f22");
    c.fillStyle = rg;
    c.fillRect(x0 - l.rail, 0, s + 2 * l.rail, l.h);
    // rail top bevel: a light edge along the outer frame and a darker groove at the surface
    c.strokeStyle = "rgba(160,175,255,0.18)";
    c.lineWidth = 2;
    c.strokeRect(x0 - l.rail + 1, 1, s + 2 * l.rail - 2, l.h - 2);
    // the surface: deep midnight with a soft overhead spotlight
    const r = Math.min(18, s * 0.05);
    c.save();
    roundRect(c, x0, y0, s, y1 - y0, r);
    c.clip();
    const sg = c.createLinearGradient(0, y0, 0, y1);
    sg.addColorStop(0, "#0d1434");
    sg.addColorStop(0.5, "#16205a");
    sg.addColorStop(1, "#0d1434");
    c.fillStyle = sg;
    c.fillRect(x0, y0, s, y1 - y0);
    const spot = c.createRadialGradient(cx, cy, 0, cx, cy, s * 0.95);
    spot.addColorStop(0, "rgba(120,140,255,0.16)");
    spot.addColorStop(1, "rgba(120,140,255,0)");
    c.fillStyle = spot;
    c.fillRect(x0, y0, s, y1 - y0);
    // air holes
    const step = s * 0.048;
    c.fillStyle = "rgba(170,190,255,0.16)";
    for (let y = y0 + step / 2; y < y1; y += step) {
      const row = Math.round((y - y0) / step);
      for (let x = x0 + step / 2 + (row % 2 ? step / 2 : 0); x < x1; x += step) {
        c.beginPath();
        c.arc(x, y, Math.max(0.7, s * 0.0042), 0, Math.PI * 2);
        c.fill();
      }
    }
    // a diagonal gloss
    const gl = c.createLinearGradient(x0, y0, x1, y0 + s * 0.9);
    gl.addColorStop(0, "rgba(255,255,255,0.06)");
    gl.addColorStop(0.45, "rgba(255,255,255,0)");
    c.fillStyle = gl;
    c.fillRect(x0, y0, s, y1 - y0);
    // neon markings
    const lw = Math.max(2, s * 0.0085);
    const neon = (col: string, path: () => void) => {
      c.save();
      c.strokeStyle = col;
      c.lineWidth = lw * 1.6;
      c.shadowColor = col;
      c.shadowBlur = s * 0.04;
      c.globalAlpha = 0.85;
      c.beginPath();
      path();
      c.stroke();
      c.shadowBlur = 0;
      c.globalAlpha = 1;
      c.strokeStyle = "rgba(255,255,255,0.75)";
      c.lineWidth = Math.max(1, lw * 0.45);
      c.beginPath();
      path();
      c.stroke();
      c.restore();
    };
    neon(NEON.line, () => {
      c.moveTo(x0, cy);
      c.lineTo(x1, cy);
    });
    neon(NEON.line, () => c.arc(cx, cy, s * 0.17, 0, Math.PI * 2));
    neon(NEON.crease, () => c.arc(cx, y0, s * 0.25, 0, Math.PI));
    neon(NEON.crease, () => c.arc(cx, y1, s * 0.25, Math.PI, Math.PI * 2));
    c.fillStyle = NEON.line;
    c.shadowColor = NEON.line;
    c.shadowBlur = s * 0.03;
    c.beginPath();
    c.arc(cx, cy, s * 0.018, 0, Math.PI * 2);
    c.fill();
    c.shadowBlur = 0;
    c.restore();
    // the LED strip along the surface edge
    c.save();
    roundRect(c, x0, y0, s, y1 - y0, r);
    c.strokeStyle = "rgba(140,120,255,0.55)";
    c.lineWidth = 2;
    c.shadowColor = "#7d6bff";
    c.shadowBlur = 10;
    c.stroke();
    c.restore();
    // goal mouths: deep slots through each end rail
    const gw = GOAL_W * s;
    for (const end of [0, 1] as const) {
      const yEdge = end === 1 ? y0 : y1;
      const depth = end === 1 ? l.top : l.bot;
      const ys = end === 1 ? 0 : y1;
      const gg = c.createLinearGradient(0, yEdge, 0, end === 1 ? 0 : l.h);
      gg.addColorStop(0, "#02030a");
      gg.addColorStop(1, "#0a0d1c");
      c.fillStyle = gg;
      c.fillRect(cx - gw / 2, ys, gw, depth + 1);
      // the slot's inner walls
      c.fillStyle = "rgba(255,255,255,0.05)";
      c.fillRect(cx - gw / 2, ys, 3, depth);
      c.fillRect(cx + gw / 2 - 3, ys, 3, depth);
    }
    return cv;
  }

  /** The goal lips glow: yours in red, the opponent's in their colour. */
  private goalLips(botCol: string): void {
    const c = this.c;
    const l = this.lay;
    const s = l.s;
    const gw = GOAL_W * s;
    const cx = l.ox + s / 2;
    const yT = l.oy;
    const yB = l.oy + l.L * s;
    const pulse = 0.75 + 0.25 * Math.sin(this.time * 2.2);
    c.save();
    c.globalCompositeOperation = "lighter";
    for (const [y, col, dir] of [[yT, botCol, -1], [yB, NEON.you, 1]] as const) {
      // a glow spilling out of the mouth onto the surface
      const g = c.createLinearGradient(0, y, 0, y - dir * s * 0.11);
      g.addColorStop(0, hexA(col, 0.5 * pulse));
      g.addColorStop(1, hexA(col, 0));
      c.fillStyle = g;
      c.fillRect(cx - gw / 2, dir < 0 ? y : y - s * 0.11, gw, s * 0.11);
      // the goal line across the mouth: a dashed laser
      c.strokeStyle = hexA(col, 0.9);
      c.lineWidth = Math.max(2, s * 0.007);
      c.setLineDash([s * 0.025, s * 0.018]);
      c.lineDashOffset = -this.time * s * 0.06 * dir;
      c.beginPath();
      c.moveTo(cx - gw / 2, y);
      c.lineTo(cx + gw / 2, y);
      c.stroke();
      c.setLineDash([]);
      // the posts: two bright caps
      c.fillStyle = col;
      for (const px of [cx - gw / 2, cx + gw / 2]) {
        c.beginPath();
        c.arc(px, y, Math.max(3, s * 0.012), 0, Math.PI * 2);
        c.fill();
      }
    }
    c.restore();
  }

  // ------------------------------------------------------------------ mallets and puck

  private spr(key: string, size: number, paint: (c: CanvasRenderingContext2D, r: number) => void): Sprite {
    const k = key + "@" + Math.round(size * this.dpr);
    let sp = this.sprites.get(k);
    if (!sp) {
      sp = document.createElement("canvas");
      const px = Math.ceil(size * 2 * this.dpr);
      sp.width = sp.height = px;
      const c = sp.getContext("2d")!;
      c.scale(this.dpr, this.dpr);
      c.translate(size, size);
      paint(c, size / 1.6);
      this.sprites.set(k, sp);
    }
    return sp;
  }

  private shadow(x: number, y: number, r: number): void {
    const c = this.c;
    const g = c.createRadialGradient(x + r * 0.15, y + r * 0.25, r * 0.3, x + r * 0.15, y + r * 0.25, r * 1.25);
    g.addColorStop(0, "rgba(0,0,10,0.5)");
    g.addColorStop(1, "rgba(0,0,10,0)");
    c.fillStyle = g;
    c.beginPath();
    c.arc(x + r * 0.15, y + r * 0.25, r * 1.25, 0, Math.PI * 2);
    c.fill();
  }

  /** A mallet body seen from above: neon ring, glossy body, groove and knob. */
  private malletBody(c: CanvasRenderingContext2D, R: number, ring: string, body: [string, string, string], knob: [string, string]): void {
    // outer neon glow
    c.save();
    c.shadowColor = ring;
    c.shadowBlur = R * 0.55;
    c.fillStyle = ring;
    c.beginPath();
    c.arc(0, 0, R, 0, Math.PI * 2);
    c.fill();
    c.restore();
    // body
    const g = c.createRadialGradient(-R * 0.35, -R * 0.4, R * 0.1, 0, 0, R);
    g.addColorStop(0, body[2]);
    g.addColorStop(0.55, body[1]);
    g.addColorStop(1, body[0]);
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, R * 0.9, 0, Math.PI * 2);
    c.fill();
    // ring tube highlight
    c.strokeStyle = "rgba(255,255,255,0.55)";
    c.lineWidth = Math.max(1, R * 0.035);
    c.beginPath();
    c.arc(0, 0, R * 0.95, Math.PI * 1.05, Math.PI * 1.65);
    c.stroke();
    // groove
    c.strokeStyle = "rgba(0,0,0,0.35)";
    c.lineWidth = R * 0.06;
    c.beginPath();
    c.arc(0, 0, R * 0.66, 0, Math.PI * 2);
    c.stroke();
    // knob
    const k = c.createRadialGradient(-R * 0.2, -R * 0.25, R * 0.05, 0, 0, R * 0.6);
    k.addColorStop(0, knob[1]);
    k.addColorStop(1, knob[0]);
    c.fillStyle = k;
    c.beginPath();
    c.arc(0, 0, R * 0.6, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "rgba(255,255,255,0.28)";
    c.beginPath();
    c.ellipse(-R * 0.18, -R * 0.28, R * 0.28, R * 0.14, -0.5, 0, Math.PI * 2);
    c.fill();
  }

  private drawPlayerMallet(wx: number, wy: number, st: MalletStyle, face: HTMLImageElement | null, alpha: number): { x: number; y: number; w: number; h: number } | null {
    const c = this.c;
    const [x, y] = this.toScreen(wx, wy);
    const R = MALLET_R * this.lay.s;
    this.shadow(x, y, R);
    const sp = this.spr("you:" + st.id, R * 1.6, (cc, r) => {
      this.malletBody(cc, r, PLAYER_RING, st.body, st.knob);
      this.malletPattern(cc, r, st);
    });
    c.globalAlpha = alpha;
    c.drawImage(sp, x - R * 1.6, y - R * 1.6, R * 3.2, R * 3.2);
    c.globalAlpha = 1;
    if (face && face.complete && face.naturalWidth > 0) {
      // the whole square image, contain-fit (never cropped), sized to read clearly inside the mallet
      return drawContain(c, face, x, y, R * 1.42);
    }
    return null;
  }

  private malletPattern(c: CanvasRenderingContext2D, R: number, st: MalletStyle): void {
    c.save();
    c.strokeStyle = st.ink;
    c.fillStyle = st.ink;
    switch (st.pattern) {
      case "classic":
        c.globalAlpha = 0.5;
        c.lineWidth = R * 0.05;
        c.beginPath();
        c.arc(0, 0, R * 0.78, 0, Math.PI * 2);
        c.stroke();
        break;
      case "comet":
        // three swept streaks around the body
        c.globalAlpha = 0.85;
        c.lineCap = "round";
        for (let i = 0; i < 3; i++) {
          c.rotate((Math.PI * 2) / 3);
          c.lineWidth = R * 0.07;
          c.beginPath();
          c.arc(0, 0, R * 0.78, -0.2, 0.75);
          c.stroke();
        }
        break;
      case "gold":
        // a ring of rivets and two sparkles
        c.globalAlpha = 0.9;
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          c.beginPath();
          c.arc(Math.cos(a) * R * 0.78, Math.sin(a) * R * 0.78, R * 0.035, 0, Math.PI * 2);
          c.fill();
        }
        sparkle(c, R * 0.6, -R * 0.55, R * 0.16);
        sparkle(c, -R * 0.55, R * 0.62, R * 0.11);
        break;
      case "galaxy":
        // a field of stars
        for (let i = 0; i < 22; i++) {
          const a = i * 2.39996;
          const rr = R * (0.68 + ((i * 37) % 19) / 19 * 0.2);
          c.globalAlpha = 0.5 + ((i * 13) % 7) / 14;
          c.beginPath();
          c.arc(Math.cos(a) * rr, Math.sin(a) * rr, R * (0.012 + ((i * 7) % 5) * 0.006), 0, Math.PI * 2);
          c.fill();
        }
        c.globalAlpha = 1;
        sparkle(c, R * 0.7, R * 0.35, R * 0.12);
        break;
    }
    c.restore();
  }

  drawBotMallet(wx: number, wy: number, b: BotChar, alpha: number): void {
    const c = this.c;
    const [x, y] = this.toScreen(wx, wy);
    const R = MALLET_R * this.lay.s;
    this.shadow(x, y, R);
    const sp = this.spr("bot:" + b.name, R * 1.6, (cc, r) => {
      this.malletBody(cc, r, b.color, b.body, [b.body[0], b.body[1]]);
      emblem(cc, r * 0.6, b.face, b.color);
    });
    c.globalAlpha = alpha;
    c.drawImage(sp, x - R * 1.6, y - R * 1.6, R * 3.2, R * 3.2);
    c.globalAlpha = 1;
  }

  /** A bot's mallet as a stand-alone picture (HUD chip, VS screen). */
  botMedallion(b: BotChar, px: number): string {
    const cv = document.createElement("canvas");
    const d = Math.min(3, window.devicePixelRatio || 1);
    cv.width = cv.height = Math.round(px * d);
    const c = cv.getContext("2d")!;
    c.scale(d, d);
    c.translate(px / 2, px / 2);
    const r = px / 2 / 1.25;
    this.malletBody(c, r, b.color, b.body, [b.body[0], b.body[1]]);
    emblem(c, r * 0.6, b.face, b.color);
    return cv.toDataURL();
  }

  private drawPuck(wx: number, wy: number, st: PuckStyle, scale: number, alpha: number): void {
    const c = this.c;
    const [x, y] = this.toScreen(wx, wy);
    const r = PUCK_R * this.lay.s;
    const sp = this.spr("puck:" + st.id, r * 2.4, (cc) => this.puckBody(cc, r, st));
    const z = r * 2.4 * scale;
    c.globalAlpha = alpha;
    this.shadow(x, y, r * scale);
    c.drawImage(sp, x - z, y - z, z * 2, z * 2);
    c.globalAlpha = 1;
  }

  private puckBody(c: CanvasRenderingContext2D, r: number, st: PuckStyle): void {
    // halo
    const h = c.createRadialGradient(0, 0, r * 0.6, 0, 0, r * 2.2);
    h.addColorStop(0, hexA(st.glow, 0.55));
    h.addColorStop(1, hexA(st.glow, 0));
    c.fillStyle = h;
    c.beginPath();
    c.arc(0, 0, r * 2.2, 0, Math.PI * 2);
    c.fill();
    // rim
    c.fillStyle = st.rim;
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.fill();
    // face
    const g = c.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.05, 0, 0, r * 0.85);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(1, st.core);
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, r * 0.8, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = st.rim;
    c.fillStyle = st.rim;
    c.lineWidth = r * 0.12;
    switch (st.pattern) {
      case "ice":
        c.beginPath();
        c.arc(0, 0, r * 0.45, 0, Math.PI * 2);
        c.stroke();
        break;
      case "neon":
        c.lineWidth = r * 0.1;
        for (const k of [0.25, 0.5]) {
          c.beginPath();
          c.arc(0, 0, r * k, 0, Math.PI * 2);
          c.stroke();
        }
        break;
      case "flame":
        c.beginPath();
        c.moveTo(0, -r * 0.55);
        c.quadraticCurveTo(r * 0.45, -r * 0.05, r * 0.25, r * 0.4);
        c.quadraticCurveTo(0, r * 0.6, -r * 0.25, r * 0.4);
        c.quadraticCurveTo(-r * 0.45, -r * 0.05, 0, -r * 0.55);
        c.fill();
        break;
      case "star":
        starPath(c, 5, r * 0.55, r * 0.24);
        c.fill();
        break;
    }
  }

  private drawTrail(st: PuckStyle, k: number): void {
    const c = this.c;
    const r = PUCK_R * this.lay.s;
    c.save();
    c.globalCompositeOperation = "lighter";
    const n = this.trail.length;
    for (let i = 0; i < n - 1; i++) {
      const t = i / (n - 1);
      const [x, y] = this.toScreen(this.trail[i].x, this.trail[i].y);
      c.globalAlpha = t * t * 0.45 * k;
      c.fillStyle = st.trail;
      c.beginPath();
      c.arc(x, y, r * (0.35 + 0.6 * t), 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }

  private drawParticles(dt: number): void {
    const c = this.c;
    const s = this.lay.s;
    c.save();
    c.globalCompositeOperation = "lighter";
    this.parts = this.parts.filter((p) => (p.life += dt) < p.max);
    for (const p of this.parts) {
      const t = p.life / p.max;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.exp(-dt * 3);
      p.vy *= Math.exp(-dt * 3);
      const [x, y] = this.toScreen(p.x, p.y);
      c.globalAlpha = 1 - t;
      if (p.kind === "ring") {
        c.strokeStyle = p.col;
        c.lineWidth = Math.max(1.5, s * 0.012 * (1 - t));
        c.beginPath();
        c.arc(x, y, s * p.size * (0.3 + t), 0, Math.PI * 2);
        c.stroke();
      } else if (p.kind === "spark") {
        c.strokeStyle = p.col;
        c.lineWidth = Math.max(1, s * p.size * 0.6);
        c.lineCap = "round";
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x - p.vx * s * 0.03, y - p.vy * s * 0.03);
        c.stroke();
      } else {
        c.fillStyle = p.col;
        c.beginPath();
        c.arc(x, y, s * p.size * (1 - t * 0.5), 0, Math.PI * 2);
        c.fill();
      }
    }
    c.restore();
  }
}

// ------------------------------------------------------------------ helpers

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/** "#rrggbb" + alpha -> rgba() */
export function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a.toFixed(3)})`;
}

export function hexRgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}

function starPath(c: CanvasRenderingContext2D, n: number, ro: number, ri: number): void {
  c.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2;
    const rr = i % 2 ? ri : ro;
    c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  c.closePath();
}

function sparkle(c: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  c.beginPath();
  c.moveTo(x, y - r);
  c.quadraticCurveTo(x, y, x + r, y);
  c.quadraticCurveTo(x, y, x, y + r);
  c.quadraticCurveTo(x, y, x - r, y);
  c.quadraticCurveTo(x, y, x, y - r);
  c.fill();
}

/** The opponent's emblem on its knob (radius r), in its neon colour with a dark outline. */
function emblem(c: CanvasRenderingContext2D, r: number, f: BotChar["face"], col: string): void {
  c.save();
  c.fillStyle = col;
  c.strokeStyle = col;
  c.lineWidth = r * 0.16;
  c.lineCap = "round";
  c.lineJoin = "round";
  c.shadowColor = col;
  c.shadowBlur = r * 0.35;
  const eyes = (dy = -0.18, rr = 0.13) => {
    c.beginPath();
    c.arc(-r * 0.32, r * dy, r * rr, 0, Math.PI * 2);
    c.arc(r * 0.32, r * dy, r * rr, 0, Math.PI * 2);
    c.fill();
  };
  switch (f) {
    case "smile":
      eyes();
      c.beginPath();
      c.arc(0, r * 0.05, r * 0.42, 0.2 * Math.PI, 0.8 * Math.PI);
      c.stroke();
      break;
    case "grin":
      eyes(-0.22);
      c.beginPath();
      c.moveTo(-r * 0.45, r * 0.12);
      c.quadraticCurveTo(0, r * 0.75, r * 0.45, r * 0.12);
      c.closePath();
      c.fill();
      break;
    case "visor":
      c.fillRect(-r * 0.62, -r * 0.3, r * 1.24, r * 0.34);
      c.fillStyle = "#ff7b2e";
      c.shadowColor = "#ff7b2e";
      c.fillRect(-r * 0.4, -r * 0.22, r * 0.25, r * 0.18);
      c.fillRect(r * 0.15, -r * 0.22, r * 0.25, r * 0.18);
      c.fillStyle = col;
      c.fillRect(-r * 0.3, r * 0.3, r * 0.6, r * 0.12);
      break;
    case "flame":
      c.beginPath();
      c.moveTo(0, -r * 0.75);
      c.quadraticCurveTo(r * 0.6, -r * 0.1, r * 0.35, r * 0.45);
      c.quadraticCurveTo(0, r * 0.75, -r * 0.35, r * 0.45);
      c.quadraticCurveTo(-r * 0.6, -r * 0.1, 0, -r * 0.75);
      c.fill();
      break;
    case "flake":
      for (let i = 0; i < 3; i++) {
        c.rotate(Math.PI / 3);
        c.beginPath();
        c.moveTo(0, -r * 0.7);
        c.lineTo(0, r * 0.7);
        c.stroke();
      }
      break;
    case "bolt":
      c.beginPath();
      c.moveTo(r * 0.15, -r * 0.75);
      c.lineTo(-r * 0.4, r * 0.08);
      c.lineTo(-r * 0.02, r * 0.08);
      c.lineTo(-r * 0.18, r * 0.75);
      c.lineTo(r * 0.42, -r * 0.12);
      c.lineTo(r * 0.04, -r * 0.12);
      c.closePath();
      c.fill();
      break;
    case "crown":
      c.beginPath();
      c.moveTo(-r * 0.6, r * 0.4);
      c.lineTo(-r * 0.6, -r * 0.35);
      c.lineTo(-r * 0.3, -r * 0.02);
      c.lineTo(0, -r * 0.5);
      c.lineTo(r * 0.3, -r * 0.02);
      c.lineTo(r * 0.6, -r * 0.35);
      c.lineTo(r * 0.6, r * 0.4);
      c.closePath();
      c.fill();
      break;
    case "star":
      starPath(c, 5, r * 0.75, r * 0.32);
      c.fill();
      break;
  }
  c.restore();
}
