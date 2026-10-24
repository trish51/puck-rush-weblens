// render.ts — draws the table, the puck and the mallets on the canvas. Step 1: clean, flat
// placeholder art (the real theme comes once the game plays well). The table always fills the
// screen: rails along the screen edges, the playing surface in between, a goal slot in each end rail.
import { GOAL_W, MALLET_R, PUCK_R, type Table } from "./physics";
import type { BotChar } from "./bots";
import type { MalletStyle, PuckStyle } from "./cosmetics";
import { drawContain } from "./avatar";

/** the table's length (world units) is kept within these, whatever the screen */
export const L_MIN = 1.6;
export const L_MAX = 2.25;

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
  /** 0..1: the puck dropping onto the table after a serve (0 = just appeared) */
  drop: number;
  /** -1 none; else 0..1 progress of a goal flash, and which end */
  flash: number;
  flashEnd: 0 | 1;
  time: number;
}

export class Renderer {
  c: CanvasRenderingContext2D;
  lay!: Layout;
  private dpr = 1;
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
    const rail = Math.round(Math.min(26, Math.max(12, w * 0.04)));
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
    return this.lay;
  }

  /** Screen (CSS px) to world. */
  toWorld(x: number, y: number): [number, number] {
    const l = this.lay;
    return [(x - l.ox) / l.s, (y - l.oy) / l.s];
  }

  /** World to screen (CSS px). */
  toScreen(x: number, y: number): [number, number] {
    const l = this.lay;
    return [l.ox + x * l.s, l.oy + y * l.s];
  }

  draw(d: DrawState): void {
    const c = this.c;
    const l = this.lay;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.fillStyle = "#121722";
    c.fillRect(0, 0, l.w, l.h);
    this.table(d);
    const T = d.T;
    // mallets, then the puck on top (it slides under nothing)
    this.mallet(T.m[1].x, T.m[1].y, { body: d.bot.body, rim: d.bot.rim, knob: d.bot.knob, accent: d.bot.accent }, null, d.bot.face);
    this.faceRect = this.mallet(T.m[0].x, T.m[0].y, d.mallet, d.face, null);
    if (T.puck.live || d.drop >= 0) this.puckDraw(T.puck.x, T.puck.y, d.puck, T.puck.live ? 1 : Math.max(0, d.drop));
    if (d.flash >= 0) {
      const a = (1 - d.flash) * 0.45;
      const g = c.createLinearGradient(0, d.flashEnd === 1 ? 0 : l.h, 0, l.h / 2);
      const col = d.flashEnd === 1 ? "255,214,64" : "255,70,70";
      g.addColorStop(0, `rgba(${col},${a})`);
      g.addColorStop(1, `rgba(${col},0)`);
      c.fillStyle = g;
      c.fillRect(0, 0, l.w, l.h);
    }
  }

  private table(d: DrawState): void {
    const c = this.c;
    const l = this.lay;
    const s = l.s;
    const x0 = l.ox;
    const y0 = l.oy;
    const x1 = l.ox + s;
    const y1 = l.oy + d.T.L * s;
    // rails: the whole frame, then the surface on top
    c.fillStyle = "#2a3446";
    c.fillRect(x0 - l.rail, 0, s + 2 * l.rail, l.h);
    c.fillStyle = "#38455c";
    c.fillRect(x0 - l.rail, y0 - 3, s + 2 * l.rail, 3);
    // the surface
    c.fillStyle = "#eef3f8";
    c.fillRect(x0, y0, s, y1 - y0);
    // markings
    const cx = x0 + s / 2;
    const cy = (y0 + y1) / 2;
    c.lineWidth = Math.max(2, s * 0.008);
    c.strokeStyle = "#e5343f";
    c.beginPath();
    c.moveTo(x0, cy);
    c.lineTo(x1, cy);
    c.stroke();
    c.beginPath();
    c.arc(cx, cy, s * 0.17, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = "#e5343f";
    c.beginPath();
    c.arc(cx, cy, s * 0.02, 0, Math.PI * 2);
    c.fill();
    // goal creases
    c.strokeStyle = "#3d7be0";
    c.beginPath();
    c.arc(cx, y0, s * 0.24, 0, Math.PI);
    c.stroke();
    c.beginPath();
    c.arc(cx, y1, s * 0.24, Math.PI, Math.PI * 2);
    c.stroke();
    // goal slots: a dark gap through each end rail
    const gw = GOAL_W * s;
    for (const [gy, dir, col] of [[y0, -1, "#ffd23f"], [y1, 1, "#e5343f"]] as const) {
      const depth = dir < 0 ? l.top : l.bot;
      c.fillStyle = "#06080d";
      c.fillRect(cx - gw / 2, dir < 0 ? 0 : gy, gw, depth);
      // a coloured lip so the mouth reads at a glance
      c.fillStyle = col;
      c.fillRect(cx - gw / 2 - 4, dir < 0 ? gy - 4 : gy, 4, 4 * 1);
      c.fillRect(cx + gw / 2, dir < 0 ? gy - 4 : gy, 4, 4);
      c.fillRect(cx - gw / 2, dir < 0 ? gy - 3 : gy, gw, 3);
    }
  }

  private shadow(x: number, y: number, r: number): void {
    const c = this.c;
    c.fillStyle = "rgba(20,30,50,.18)";
    c.beginPath();
    c.arc(x + r * 0.12, y + r * 0.18, r, 0, Math.PI * 2);
    c.fill();
  }

  private puckDraw(wx: number, wy: number, st: PuckStyle, k: number): void {
    const c = this.c;
    const [x, y] = this.toScreen(wx, wy);
    const r = PUCK_R * this.lay.s * (1 + (1 - k) * 0.5);
    c.globalAlpha = Math.min(1, 0.2 + k);
    this.shadow(x, y, r);
    c.fillStyle = st.rim;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = st.body;
    c.beginPath();
    c.arc(x, y, r * 0.82, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = st.mark;
    c.lineWidth = r * 0.14;
    c.beginPath();
    c.arc(x, y, r * 0.45, 0, Math.PI * 2);
    c.stroke();
    c.globalAlpha = 1;
  }

  /** A mallet seen from above: body, rim, knob, and on the knob your face or the bot's emblem. */
  private mallet(wx: number, wy: number, st: { body: string; rim: string; knob: string; accent: string }, face: HTMLImageElement | null, emblem: BotChar["face"] | null): { x: number; y: number; w: number; h: number } | null {
    const c = this.c;
    const [x, y] = this.toScreen(wx, wy);
    const R = MALLET_R * this.lay.s;
    this.shadow(x, y, R);
    c.fillStyle = st.rim;
    c.beginPath();
    c.arc(x, y, R, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = st.body;
    c.beginPath();
    c.arc(x, y, R * 0.86, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = st.knob;
    c.beginPath();
    c.arc(x, y, R * 0.6, 0, Math.PI * 2);
    c.fill();
    if (face && face.complete) {
      // the whole square image, contain-fit, over the knob (sized to read clearly but stay inside the mallet)
      return drawContain(c, face, x, y, R * 1.42);
    }
    if (emblem) this.emblem(x, y, R * 0.6, emblem, st.accent);
    return null;
  }

  private emblem(x: number, y: number, r: number, f: BotChar["face"], col: string): void {
    const c = this.c;
    c.save();
    c.translate(x, y);
    c.fillStyle = col;
    c.strokeStyle = col;
    c.lineWidth = r * 0.16;
    c.lineCap = "round";
    c.lineJoin = "round";
    const eyes = (dy = -0.18, rr = 0.13) => {
      c.beginPath();
      c.arc(-r * 0.32, r * dy, r * rr, 0, Math.PI * 2);
      c.arc(r * 0.32, r * dy, r * rr, 0, Math.PI * 2);
      c.fill();
    };
    const star = (n: number, ro: number, ri: number) => {
      c.beginPath();
      for (let i = 0; i < n * 2; i++) {
        const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2;
        const rr = i % 2 ? ri : ro;
        c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      c.closePath();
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
        star(5, r * 0.75, r * 0.32);
        break;
    }
    c.restore();
  }
}
