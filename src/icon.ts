// icon.ts — the Lens icon (512 x 512, no text), drawn in code in the game's own look: a close-up of
// the midnight table, your red-ringed mallet striking the ice puck, which streaks toward a glowing
// goal slot. Test builds only (scripts/make_icon.mjs); compiled out of the Lens.

export function drawIcon(cv: HTMLCanvasElement): void {
  const S = 512;
  cv.width = cv.height = S;
  const c = cv.getContext("2d")!;

  // the surface: deep midnight with a soft spotlight
  const bg = c.createRadialGradient(S * 0.45, S * 0.5, 0, S * 0.5, S * 0.5, S * 0.75);
  bg.addColorStop(0, "#1c2870");
  bg.addColorStop(0.6, "#111a4a");
  bg.addColorStop(1, "#080c26");
  c.fillStyle = bg;
  c.fillRect(0, 0, S, S);
  // air holes
  c.fillStyle = "rgba(170,190,255,0.16)";
  const step = 26;
  for (let y = step / 2, row = 0; y < S; y += step, row++) for (let x = step / 2 + (row % 2 ? step / 2 : 0); x < S; x += step) {
    c.beginPath();
    c.arc(x, y, 2.2, 0, Math.PI * 2);
    c.fill();
  }

  const neon = (col: string, w: number, path: () => void) => {
    c.save();
    c.strokeStyle = col;
    c.lineWidth = w * 1.7;
    c.shadowColor = col;
    c.shadowBlur = 26;
    c.globalAlpha = 0.9;
    c.beginPath();
    path();
    c.stroke();
    c.shadowBlur = 0;
    c.globalAlpha = 1;
    c.strokeStyle = "rgba(255,255,255,0.8)";
    c.lineWidth = w * 0.5;
    c.beginPath();
    path();
    c.stroke();
    c.restore();
  };

  // the goal: a glowing crease and slot at the top right
  const gx = S * 0.7;
  neon("#3fd8ff", 7, () => c.arc(gx, -S * 0.02, S * 0.3, 0.05 * Math.PI, 0.95 * Math.PI));
  const slot = c.createLinearGradient(0, 0, 0, S * 0.12);
  slot.addColorStop(0, "#02030a");
  slot.addColorStop(1, "rgba(2,3,10,0)");
  c.fillStyle = slot;
  c.fillRect(gx - S * 0.17, 0, S * 0.34, S * 0.12);
  c.save();
  c.strokeStyle = "#ffd23f";
  c.shadowColor = "#ffd23f";
  c.shadowBlur = 18;
  c.lineWidth = 6;
  c.setLineDash([16, 11]);
  c.beginPath();
  c.moveTo(gx - S * 0.17, 5);
  c.lineTo(gx + S * 0.17, 5);
  c.stroke();
  c.restore();
  // the centre line, low and to the left
  neon("#ff4d7a", 6, () => {
    c.moveTo(-10, S * 0.86);
    c.lineTo(S + 10, S * 0.86);
  });

  // the puck's streak toward the goal
  const px = S * 0.6;
  const py = S * 0.36;
  const tx = S * 0.27;
  const ty = S * 0.66;
  c.save();
  c.globalCompositeOperation = "lighter";
  for (let i = 0; i < 16; i++) {
    const t = i / 15;
    const x = tx + (px - tx) * t;
    const y = ty + (py - ty) * t;
    c.globalAlpha = t * t * 0.5;
    c.fillStyle = "#8fe3ff";
    c.beginPath();
    c.arc(x, y, 18 + 26 * t, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
  // sparks off the strike
  c.save();
  c.globalCompositeOperation = "lighter";
  c.lineCap = "round";
  const sx = S * 0.36;
  const sy = S * 0.58;
  for (let i = 0; i < 9; i++) {
    const a = -0.35 * Math.PI + (i - 4) * 0.2;
    const r0 = 52 + (i % 3) * 8;
    const r1 = r0 + 26 + (i % 2) * 18;
    c.strokeStyle = i % 2 ? "#ffd23f" : "#ffffff";
    c.globalAlpha = 0.85;
    c.lineWidth = 5 - (i % 3);
    c.beginPath();
    c.moveTo(sx + Math.cos(a) * r0, sy + Math.sin(a) * r0);
    c.lineTo(sx + Math.cos(a) * r1, sy + Math.sin(a) * r1);
    c.stroke();
  }
  c.restore();

  // the puck: ice, with a halo
  const pr = 50;
  const halo = c.createRadialGradient(px, py, pr * 0.6, px, py, pr * 2.3);
  halo.addColorStop(0, "rgba(98,216,255,0.6)");
  halo.addColorStop(1, "rgba(98,216,255,0)");
  c.fillStyle = halo;
  c.beginPath();
  c.arc(px, py, pr * 2.3, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#9fe6ff";
  c.beginPath();
  c.arc(px, py, pr, 0, Math.PI * 2);
  c.fill();
  const face = c.createRadialGradient(px - pr * 0.3, py - pr * 0.35, pr * 0.05, px, py, pr * 0.85);
  face.addColorStop(0, "#ffffff");
  face.addColorStop(1, "#e4f4ff");
  c.fillStyle = face;
  c.beginPath();
  c.arc(px, py, pr * 0.8, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = "#62c9ef";
  c.lineWidth = pr * 0.12;
  c.beginPath();
  c.arc(px, py, pr * 0.45, 0, Math.PI * 2);
  c.stroke();

  // your mallet: red neon ring, glossy red body, knob
  const mx = S * 0.27;
  const my = S * 0.7;
  const R = 112;
  const sh = c.createRadialGradient(mx + 16, my + 26, R * 0.3, mx + 16, my + 26, R * 1.3);
  sh.addColorStop(0, "rgba(0,0,10,0.55)");
  sh.addColorStop(1, "rgba(0,0,10,0)");
  c.fillStyle = sh;
  c.beginPath();
  c.arc(mx + 16, my + 26, R * 1.3, 0, Math.PI * 2);
  c.fill();
  c.save();
  c.shadowColor = "#ff3355";
  c.shadowBlur = 48;
  c.fillStyle = "#ff3355";
  c.beginPath();
  c.arc(mx, my, R, 0, Math.PI * 2);
  c.fill();
  c.restore();
  const body = c.createRadialGradient(mx - R * 0.35, my - R * 0.4, R * 0.1, mx, my, R);
  body.addColorStop(0, "#ff5a6e");
  body.addColorStop(0.55, "#c8162f");
  body.addColorStop(1, "#5a0a18");
  c.fillStyle = body;
  c.beginPath();
  c.arc(mx, my, R * 0.9, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = "rgba(255,255,255,0.6)";
  c.lineWidth = 5;
  c.beginPath();
  c.arc(mx, my, R * 0.95, Math.PI * 1.05, Math.PI * 1.65);
  c.stroke();
  c.strokeStyle = "rgba(0,0,0,0.35)";
  c.lineWidth = R * 0.06;
  c.beginPath();
  c.arc(mx, my, R * 0.66, 0, Math.PI * 2);
  c.stroke();
  const knob = c.createRadialGradient(mx - R * 0.2, my - R * 0.25, R * 0.05, mx, my, R * 0.6);
  knob.addColorStop(0, "#ff8a98");
  knob.addColorStop(1, "#8e0f22");
  c.fillStyle = knob;
  c.beginPath();
  c.arc(mx, my, R * 0.6, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "rgba(255,255,255,0.3)";
  c.beginPath();
  c.ellipse(mx - R * 0.18, my - R * 0.28, R * 0.28, R * 0.13, -0.5, 0, Math.PI * 2);
  c.fill();
  // a soft vignette to frame it
  const v = c.createRadialGradient(S / 2, S / 2, S * 0.45, S / 2, S / 2, S * 0.75);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, "rgba(0,0,0,0.35)");
  c.fillStyle = v;
  c.fillRect(0, 0, S, S);
}
