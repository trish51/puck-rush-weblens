// combos.mjs — every opponent x every mallet x every puck, on phone, tablet and desktop screens.
//   npm run preview:single && node scripts/combos.mjs        (add --sheets DIR for contact sheets)
// Set CHROME_PATH to use a system Chrome instead of Playwright's own.
// Per screen size it checks that nothing overlaps or runs off screen (home, HUD for every opponent,
// the VS screen for every opponent, Style, How to, Pause, Game over), that the Bitmoji is drawn
// whole on every mallet, that the puck and both mallets stand out from the table for every
// combination, and that no opponent's colour can be mixed up with your side's red.
import { chromium } from "playwright";
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const SHEETS = process.argv.includes("--sheets") ? process.argv[process.argv.indexOf("--sheets") + 1] : null;
const PORT = 4193;
const server = spawn("node_modules/.bin/vite", ["preview", "--outDir", "dist-preview", "--port", String(PORT), "--strictPort"], { stdio: "pipe" });
process.on("exit", () => server.kill());
await new Promise((r) => server.stdout.on("data", (d) => String(d).includes(String(PORT)) && r()));

let failures = 0;
const fails = [];
const ok = (cond, msg) => {
  if (!cond) { failures++; fails.push(msg); console.log(`FAIL  ${msg}`); }
  return cond;
};
let passes = 0;
const check = (cond, msg) => { if (ok(cond, msg)) passes++; };

// ---- colours: no opponent ring can be mistaken for your red ----
{
  const bots = fs.readFileSync("src/bots.ts", "utf8");
  const ring = /PLAYER_RING = "(#[0-9a-f]{6})"/i.exec(fs.readFileSync("src/cosmetics.ts", "utf8"))[1];
  const hue = (hex) => {
    const n = parseInt(hex.slice(1), 16), r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: (h * 60 + 360) % 360, s: mx ? d / mx : 0 };
  };
  const you = hue(ring);
  for (const [, name, col] of bots.matchAll(/name: "(\w+)",[^}]*color: "(#[0-9a-f]{6})"/gi)) {
    const o = hue(col);
    const dh = Math.min(Math.abs(o.h - you.h), 360 - Math.abs(o.h - you.h));
    check(dh >= 30 || o.s < 0.3, `${name}'s colour ${col} is clearly different from your red (${dh.toFixed(0)}° apart)`);
  }
}

const VIEWPORTS = [
  { name: "small Android 360x640", w: 360, h: 640, phone: true },
  { name: "iPhone SE 375x667", w: 375, h: 667, phone: true },
  { name: "iPhone 390x844", w: 390, h: 844, phone: true },
  { name: "Pixel 412x915", w: 412, h: 915, phone: true },
  { name: "iPhone Pro Max 430x932", w: 430, h: 932, phone: true },
  { name: "tablet 768x1024", w: 768, h: 1024, phone: false },
  { name: "desktop 1280x800", w: 1280, h: 800, phone: false },
];
const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 12];

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
if (SHEETS) fs.mkdirSync(SHEETS, { recursive: true });

const overlap = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const inside = (b, vp) => b && b.x >= -0.5 && b.y >= -0.5 && b.x + b.width <= vp.w + 0.5 && b.y + b.height <= vp.h + 0.5;

for (const vp of VIEWPORTS) {
  console.log(`\n== ${vp.name}`);
  const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, deviceScaleFactor: 2, hasTouch: vp.phone, isMobile: vp.phone });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`http://localhost:${PORT}/?fresh&standin`);
  await page.waitForFunction(() => window.__pr?.ready === true);
  await page.evaluate(() => document.querySelector(".dev-chip")?.remove());
  await page.waitForTimeout(600);
  const box = (sel) => page.locator(sel).first().boundingBox();
  const shot = async (name) => SHEETS && page.screenshot({ path: path.join(SHEETS, `${vp.w}x${vp.h}-${name}.png`) });

  // ---- home ----
  const home = {};
  for (const sel of [".logo .l1", ".logo .l2", ".tagline", "#playBtn", "#helpBtn", "#styleBtn", "#boardBtn", "#muteBtn"]) home[sel] = await box(sel);
  for (const [sel, b] of Object.entries(home)) {
    check(inside(b, vp), `home ${sel} on screen`);
    if (vp.phone) check(!(b.y < vp.h * 0.065 || (b.x < vp.w * 0.13 && b.y < vp.h * 0.33) || b.y + b.height > vp.h * 0.845), `home ${sel} clear of Snapchat's carousel overlay`);
  }
  check(!overlap(home[".tagline"], home["#playBtn"]) && !overlap(home["#playBtn"], home["#helpBtn"]), "home: title, PLAY and buttons don't overlap");
  await shot("home");

  // ---- every opponent: HUD and VS ----
  await page.evaluate(() => { window.__pr.save.flags.dragHint = true; window.__pr.save.flags.seenHelp = true; window.__pr.play(); });
  await page.waitForFunction(() => window.__pr.state === "play", null, { timeout: 5000 });
  for (const lv of LEVELS) {
    await page.evaluate((lv) => window.__pr.showLevel(lv), lv);
    await page.waitForTimeout(60);
    const chip = await box("#botChip");
    const name = await box("#botName");
    const score = await box("#scoreBox");
    const pause = await box("#pauseBtn");
    const mid = await page.evaluate(() => { const l = window.__pr.lay; return l.oy + (l.L / 2) * l.s; });
    check(inside(chip, vp) && inside(score, vp) && inside(pause, vp), `LV ${lv}: HUD on screen`);
    check(!overlap(chip, score) && !overlap(chip, pause) && !overlap(score, pause), `LV ${lv}: opponent tag, score and pause don't overlap`);
    check(chip.y + chip.height <= mid && score.y >= mid && pause.y >= mid, `LV ${lv}: HUD sits either side of the centre line`);
    check(!(chip.x < 64 && chip.y < 64) && !(pause.x < 64 && pause.y < 64), `LV ${lv}: HUD clear of the Lens close button (top left)`);
    check(name.x + name.width <= vp.w / 2 + 70, `LV ${lv}: opponent name stays on its side (${Math.round(name.x + name.width)} px)`);
    await page.evaluate((lv) => window.__pr.vs(lv), lv);
    await page.waitForTimeout(700);
    const vs = await page.evaluate(() => {
      const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; };
      const n = document.querySelector("#vsName");
      return { name: r("#vsName"), quota: r("#vsQuota"), med: r("#vsMed"), word: r(".vs-word"), you: r(".vs-name.you"), face: r("#vsFace"), fit: n.scrollWidth <= n.clientWidth + 1 };
    });
    check(vs.fit && inside(vs.name, vp) && inside(vs.quota, vp) && inside(vs.med, vp), `LV ${lv}: VS name, quota and medallion fit on screen`);
    check(inside(vs.face, vp) && inside(vs.you, vp), `LV ${lv}: VS "you" side fits on screen`);
    if (lv === 1 || lv === 8 || lv === 12) await shot(`vs-${lv}`);
    await page.waitForTimeout(2400);
  }

  // ---- mallet x puck x opponent on the table ----
  const res = await page.evaluate(async (levels) => {
    const P = window.__pr;
    const out = [];
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const cv = document.getElementById("game");
    const ctx = cv.getContext("2d");
    const dpr = cv.width / window.innerWidth;
    const lum = (x, y) => { const d = ctx.getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1).data; return (0.2126 * d[0] + 0.7152 * d[1] + 0.0722 * d[2]) / 255; };
    P.match.phase = "goal"; P.match.phaseT = 1e9; // freeze play: we set the pieces ourselves
    P.match.finger = null; // and your mallet stays where we put it
    const T = P.match.T;
    const L = T.L;
    for (const lv of levels) {
      P.showLevel(lv);
      for (const m of ["classic", "comet", "gold", "galaxy"]) for (const pk of ["ice", "neon", "flame", "star"]) {
        P.save.selected.mallet = m;
        P.save.selected.puck = pk;
        T.puck.live = true; T.puck.x = 0.5; T.puck.y = L * 0.5 + 0.25; T.puck.vx = 0; T.puck.vy = 0;
        T.m[0].x = 0.25; T.m[0].y = L * 0.78; T.m[1].x = 0.75; T.m[1].y = L * 0.22;
        await frame();
        const [px, py] = P.toScreen(T.puck.x, T.puck.y);
        const [bx, by] = P.toScreen(T.m[1].x, T.m[1].y);
        const [mx, my] = P.toScreen(T.m[0].x, T.m[0].y);
        const s = P.lay.s;
        // bare surface between the air holes, away from every piece and marking
        const [sx, sy] = P.toScreen(0.6, L * 0.64);
        const surface = Math.max(lum(sx, sy), lum(sx + 4, sy + 4));
        const fr = P.faceRect;
        out.push({ lv, m, pk, puck: lum(px, py), botRing: lum(bx + 0.083 * s, by), youRing: lum(mx - 0.083 * s, my), surface, face: fr && { w: fr.w, h: fr.h, cx: fr.x + fr.w / 2 - mx, cy: fr.y + fr.h / 2 - my }, R: 0.085 * s });
      }
    }
    return out;
  }, LEVELS);
  let bad = 0;
  for (const r of res) {
    const tag = `LV ${r.lv} ${r.m} mallet + ${r.pk} puck`;
    if (!ok(r.puck > r.surface + 0.35, `${tag}: puck stands out from the table (${r.puck.toFixed(2)} vs ${r.surface.toFixed(2)})`)) bad++;
    if (!ok(r.botRing > r.surface + 0.15, `${tag}: opponent's mallet ring stands out (${r.botRing.toFixed(2)})`)) bad++;
    if (!ok(r.youRing > r.surface + 0.1, `${tag}: your mallet ring stands out (${r.youRing.toFixed(2)})`)) bad++;
    if (!ok(r.face && Math.abs(r.face.w - r.face.h) < 0.5 && Math.abs(r.face.cx) < 1 && Math.abs(r.face.cy) < 1 && r.face.w * Math.SQRT2 <= r.R * 2 + 1, `${tag}: Bitmoji drawn whole and centred on the mallet`)) bad++;
  }
  if (!bad) passes++;
  console.log(`  ${res.length} table combinations checked${bad ? `, ${bad} problems` : ", all fine"}`);
  if (SHEETS) {
    await page.evaluate(() => { const P = window.__pr; P.save.selected.mallet = "gold"; P.save.selected.puck = "flame"; P.showLevel(5); });
    await page.waitForTimeout(100);
    await shot("table");
  }

  // ---- pause ----
  await page.evaluate(() => { window.__pr.match.phase = "live"; window.__pr.match.phaseT = 0; });
  await page.locator("#pauseBtn").click();
  await page.waitForTimeout(250);
  for (const sel of [".pause .neon-word", "#resumeBtn", "#quitBtn"]) check(inside(await box(sel), vp), `pause ${sel} on screen`);
  check(!overlap(await box(".pause .neon-word"), await box("#resumeBtn")) && !overlap(await box("#resumeBtn"), await box("#quitBtn")), "pause: nothing overlaps");
  await page.locator("#quitBtn").click();
  await page.waitForTimeout(250);

  // ---- how to ----
  await page.locator("#helpBtn").click();
  await page.waitForTimeout(400);
  const notes = [];
  for (const sel of [".n-slot p", ".n-opp p", ".n-lives p", ".n-drag p", "#helpClose"]) notes.push([sel, await box(sel)]);
  for (const [sel, b] of notes) check(inside(b, vp), `how to ${sel} on screen`);
  for (let i = 0; i < notes.length; i++) for (let j = i + 1; j < notes.length; j++) check(!overlap(notes[i][1], notes[j][1]), `how to: ${notes[i][0]} and ${notes[j][0]} don't overlap`);
  // the drag arrow points straight at your mallet: its tip just short of the mallet, level with its centre
  const aim = await page.evaluate(() => {
    const a = document.querySelector(".n-drag .arrow").getBoundingClientRect();
    const T = window.__pr.match.T, l = window.__pr.lay;
    const [mx, my] = window.__pr.toScreen(T.m[0].x, T.m[0].y);
    return { tip: a.right, ay: a.top + a.height / 2, left: mx - 0.085 * l.s, my, r: 0.085 * l.s };
  });
  check(aim.tip <= aim.left + 2 && aim.left - aim.tip < 16 && Math.abs(aim.ay - aim.my) < aim.r * 0.4, `how to: the drag arrow points at your mallet (tip ${Math.round(aim.left - aim.tip)} px short, ${Math.round(aim.ay - aim.my)} px off centre)`);
  // the opponent and lives callouts sit the same distance from what they point at
  const gaps = await page.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    return { opp: r("#botChip").top - r(".n-opp p").bottom, lives: r(".n-lives p").top - r("#lives").bottom };
  });
  check(Math.abs(gaps.opp - gaps.lives) < 14, `how to: callouts 2 and 3 are the same distance from the HUD (${Math.round(gaps.opp)} vs ${Math.round(gaps.lives)} px)`);
  await shot("help");
  await page.locator("#helpClose").click();
  await page.waitForTimeout(250);

  // ---- style ----
  await page.evaluate(() => { const d = window.__pr.dev; d.on = true; d.unlockAll = true; });
  await page.locator("#styleBtn").click();
  await page.waitForTimeout(300);
  for (let i = 0; i < 4; i++) {
    const items = [];
    for (const sel of ["#puckPrev", "#puckNext", "#malletPrev", "#malletNext", ".p-puck .pick-info", ".p-mallet .pick-info", "#styleClose", ".locker-title"]) items.push([sel, await box(sel)]);
    for (const [sel, b] of items) check(inside(b, vp), `style ${sel} on screen (design ${i + 1})`);
    for (let a = 0; a < items.length; a++) for (let b = a + 1; b < items.length; b++) check(!overlap(items[a][1], items[b][1]), `style: ${items[a][0]} and ${items[b][0]} don't overlap`);
    // the big previews stay clear of the arrows and labels
    const geo = await page.evaluate(() => { const l = window.__pr.lay; return { cx: l.ox + l.s / 2, py: l.oy + l.L * 0.64 * l.s, my: l.oy + l.L * 0.36 * l.s, pr: 0.05 * l.s * 1.5 * 1.05, mr: 0.085 * l.s * 1.7 * 1.05 }; });
    const puckBox = { x: geo.cx - geo.pr, y: geo.py - geo.pr, width: geo.pr * 2, height: geo.pr * 2 };
    const malBox = { x: geo.cx - geo.mr, y: geo.my - geo.mr, width: geo.mr * 2, height: geo.mr * 2 };
    for (const [sel, b] of items) {
      check(!overlap(b, puckBox) || sel === ".p-puck .pick-info" && b.y >= puckBox.y + puckBox.height - 1, `style: the puck preview is clear of ${sel}`);
      check(!overlap(b, malBox), `style: the mallet preview is clear of ${sel}`);
    }
    if (i === 0) await shot("style");
    await page.locator("#malletNext").click();
    await page.locator("#puckNext").click();
    await page.waitForTimeout(120);
  }
  await page.evaluate(() => { window.__pr.dev.on = false; });
  await page.locator("#styleClose").click();
  await page.waitForTimeout(250);

  // ---- game over (the longest card: a new record, opponents beaten, an unlock) ----
  await page.evaluate(() => { window.__pr.save.best = 4; window.__pr.save.flags.dragHint = true; window.__pr.save.flags.seenHelp = true; window.__pr.play(); });
  await page.waitForFunction(() => window.__pr.state === "play", null, { timeout: 5000 });
  await page.evaluate(() => { const m = window.__pr.match; m.goals = 12; m.level = 8; m.lives = 1; m.phase = "live"; const T = m.T; T.puck.live = true; T.puck.x = 0.5; T.puck.y = T.L + 0.03; T.puck.vy = 2; });
  await page.waitForFunction(() => window.__pr.state === "over", null, { timeout: 6000 });
  await page.waitForTimeout(900);
  // the result's real extent (its children), not its box
  const card = await page.evaluate(() => {
    const rs = [...document.querySelectorAll(".result > *")].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect());
    const x = Math.min(...rs.map((r) => r.left)), y = Math.min(...rs.map((r) => r.top));
    return { x, y, width: Math.max(...rs.map((r) => r.right)) - x, height: Math.max(...rs.map((r) => r.bottom)) - y };
  });
  const again = await box("#retryBtn");
  check(inside(card, vp), "game over: the result fits on screen");
  for (const sel of ["#retryBtn", "#overHomeBtn", "#overBoardBtn"]) check(inside(await box(sel), vp), `game over ${sel} on screen`);
  check(!overlap(card, { x: again.x - 14, y: again.y - 14, width: again.width + 28, height: again.height + 28 }), `game over: the result clears RETRY and its ring (${Math.round(again.y - 14 - card.y - card.height)} px)`);
  const more = await page.evaluate(() => [...document.querySelectorAll(".result-more > *")].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; }));
  check(more.every((b) => inside(b, vp)), "game over: who you beat, the unlock line and the buttons fit on screen");
  check(more.every((b) => b.y >= again.y + again.height + 14 - 1), `game over: the details sit below RETRY and its ring`);
  for (let i = 1; i < more.length; i++) check(more[i].y >= more[i - 1].y + more[i - 1].height - 0.5, "game over: the details below RETRY don't overlap each other");
  if (vp.phone) check(more.every((b) => b.y + b.height <= vp.h - 8), "game over: the buttons stay clear of the bottom edge");
  const corner = await page.evaluate(() => [...document.querySelectorAll(".result > *, .result > * > *")].filter((e) => e.offsetParent).some((e) => { const r = e.getBoundingClientRect(); return r.left < 64 && r.top < 64 && r.width > 0; }));
  check(!corner, "game over: nothing under the Lens close button (top left)");
  const fits = await page.evaluate(() => [...document.querySelectorAll(".result *")].every((e) => e.scrollWidth <= e.clientWidth + 1 || getComputedStyle(e).display === "inline"));
  check(fits, "game over: no text runs out of its box");
  await shot("over");

  check(errors.length === 0, `no console errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ""}`);
  await ctx.close();
}

await browser.close();
if (SHEETS) {
  // one contact sheet per screen: home, VS 1/8/12, table, how to, style, game over
  for (const vp of VIEWPORTS) {
    const files = ["home", "vs-1", "vs-8", "vs-12", "table", "help", "style", "over"].map((n) => path.join(SHEETS, `${vp.w}x${vp.h}-${n}.png`)).filter((f) => fs.existsSync(f));
    const args = files.flatMap((f) => ["-i", f]);
    const h = 640;
    const filt = files.map((_, i) => `[${i}:v]scale=-2:${h}[v${i}]`).join(";") + ";" + files.map((_, i) => `[v${i}]`).join("") + `hstack=inputs=${files.length}`;
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args, "-filter_complex", filt, path.join(SHEETS, `sheet-${vp.w}x${vp.h}.png`)]);
  }
}
console.log(failures ? `\n${failures} FAILED (${passes} checks passed)` : `\nall ${passes} checks passed`);
process.exit(failures ? 1 : 0);
