// record.mjs — records the gameplay video and the Lens preview clip from the preview build,
// frame-exact: 720x1280, 30 fps.
//   npm run preview:single && node scripts/record.mjs
// Writes art/video/puck-rush-gameplay.mp4 (~30 s, for GitHub), art/video/puck-rush-preview.mp4
// (~8 s, the Snapchat Lens preview: starts straight on gameplay), docs/preview.mp4 (a copy of the
// gameplay video) and docs/preview.gif. (README screenshots come from npm test -- --shots.)
//
// The in-page clock: before the game loads, performance.now, Date.now, requestAnimationFrame,
// setTimeout/setInterval and Math.random are replaced. The recorder then advances time by exactly
// 1/30 s per frame: due timers fire, the game's frame runs, every CSS animation and transition is
// paused and set to the clock's time, and the frame is captured. However long a capture takes,
// the video plays at the game's real speed, and the same seed gives the same game every time.
// Set CHROME_PATH to use a system Chrome instead of Playwright's own.
import { chromium } from "playwright";
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const FPS = 30;
const OUT = "art/video";
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync("docs/screens", { recursive: true });
const URL0 = "file://" + path.resolve("dist-preview/index.html");

const CLOCK = `(() => {
  let vt = 0;
  const t0 = 1767225600000;
  const timers = new Map();
  let tid = 1;
  let rafs = [];
  performance.now = () => vt;
  Date.now = () => t0 + vt;
  window.setTimeout = (fn, ms = 0, ...a) => { const id = tid++; timers.set(id, { at: vt + Math.max(0, +ms || 0), fn, a }); return id; };
  window.setInterval = (fn, ms = 0, ...a) => { const id = tid++; timers.set(id, { at: vt + Math.max(1, +ms || 1), fn, a, every: Math.max(1, +ms || 1) }); return id; };
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  window.requestAnimationFrame = (fn) => { const id = tid++; rafs.push({ id, fn }); return id; };
  window.cancelAnimationFrame = (id) => { rafs = rafs.filter((r) => r.id !== id); };
  let seed = 20261025;
  Math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const started = new WeakMap();
  window.__clock = {
    get now() { return vt; },
    step(ms) {
      const end = vt + ms;
      for (;;) {
        let next = null, nid = 0;
        for (const [id, t] of timers) if (t.at <= end && (!next || t.at < next.at)) { next = t; nid = id; }
        if (!next) break;
        vt = Math.max(vt, next.at);
        if (next.every) next.at += next.every; else timers.delete(nid);
        try { next.fn(...next.a); } catch (e) { console.error(e); }
      }
      vt = end;
      const list = rafs; rafs = [];
      for (const r of list) { try { r.fn(vt); } catch (e) { console.error(e); } }
      for (const an of document.getAnimations()) {
        let st = started.get(an);
        if (st === undefined) { st = vt - (an.currentTime || 0); started.set(an, st); an.pause(); }
        an.currentTime = vt - st;
      }
    },
  };
  // a ring where the script taps, so viewers see the touches
  window.__recTap = (x, y) => {
    const d = document.createElement("div");
    d.style.cssText = "position:fixed;z-index:9999;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;pointer-events:none;background:rgba(255,255,255,.45);box-shadow:0 0 0 3px rgba(63,216,255,.9),0 0 18px rgba(63,216,255,.8);left:" + x + "px;top:" + y + "px;animation:rectap .45s ease-out forwards";
    document.body.appendChild(d);
    window.setTimeout(() => d.remove(), 500);
  };
  const css = document.createElement("style");
  css.textContent = "@keyframes rectap{from{transform:scale(.6);opacity:1}to{transform:scale(1.4);opacity:0}}";
  document.addEventListener("DOMContentLoaded", () => document.head.appendChild(css));
})();`;

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });

async function record(name, query, script) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(CLOCK);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(URL0 + query);
  // boot: step the clock (and give real time for fonts and images) until the game is ready
  for (let i = 0; i < 400; i++) {
    await page.evaluate(() => window.__clock.step(1000 / 30));
    if (await page.evaluate(() => window.__pr?.ready === true && document.body.classList.contains("ready"))) break;
    await page.waitForTimeout(20);
  }
  await page.evaluate(() => document.querySelector(".dev-chip")?.remove());
  await page.evaluate(() => { const f = window.__pr.save.flags; f.seenHelp = true; f.dragHint = true; f.seenStyle = true; });
  await page.waitForTimeout(300);

  const out = path.join(OUT, `puck-rush-${name}.mp4`);
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-",
    "-vf", "scale=720:1280:flags=lanczos,format=yuv420p", "-c:v", "libx264", "-preset", "slow", "-crf", "19", "-r", String(FPS), "-movflags", "+faststart", "-an", out], { stdio: ["pipe", "inherit", "inherit"] });
  let frames = 0;
  let capturing = true;
  const frame = async () => {
    await page.evaluate((ms) => window.__clock.step(ms), 1000 / FPS);
    if (!capturing) return;
    const buf = await page.screenshot({ type: "jpeg", quality: 92 });
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
    frames++;
  };
  const api = {
    page,
    /** advance n seconds of game time, frame by frame */
    run: async (sec) => { for (let i = Math.round(sec * FPS); i > 0; i--) await frame(); },
    /** advance until a condition holds (or a time limit), frame by frame */
    until: async (fn, maxSec, arg) => { for (let i = Math.round(maxSec * FPS); i > 0; i--) { if (await page.evaluate(fn, arg)) return true; await frame(); } return false; },
    /** tap a button: show the ring, then click it */
    tap: async (sel) => {
      const b = await page.locator(sel).first().boundingBox();
      await page.evaluate(([x, y]) => window.__recTap(x, y), [b.x + b.width / 2, b.y + b.height / 2]);
      await page.evaluate((sel) => document.querySelector(sel).click(), sel);
    },
    still: async (file) => page.screenshot({ path: file }),
    setCapturing: (on) => { capturing = on; },
  };
  await script(api);
  ff.stdin.end();
  await new Promise((r) => ff.on("close", r));
  await ctx.close();
  if (errors.length) console.log(`  page errors in ${name}:`, errors.slice(0, 3));
  console.log(`${out}: ${frames} frames, ${(frames / FPS).toFixed(1)} s`);
  return out;
}

const setGoal = (who) => (who === "me"
  ? () => { const T = window.__pr.match.T; T.puck.live = true; T.puck.x = 0.5; T.puck.y = 0.12; T.puck.vx = 0.05; T.puck.vy = -3; }
  : () => { const T = window.__pr.match.T; T.puck.live = true; T.puck.x = 0.5; T.puck.y = T.L - 0.12; T.puck.vx = -0.05; T.puck.vy = 3; });

// ~30 s: home, PLAY, the VS entrance, real rallies (your mallet plays itself), goals, a level-up with
// the next opponent's entrance, a goal against, then the last life and the result screen.
const gameplay = await record("gameplay", "?fresh&autoplay&noface", async ({ page, run, until, tap, still }) => {
  await run(1.6);
  await tap("#playBtn");
  await until(() => window.__pr.state === "play", 4);
  // play: let the rallies run; when a goal comes naturally, good; nudge pacing if it's slow
  const goalBy = async (who, sec) => {
    const before = await page.evaluate(() => window.__pr.match.goals + window.__pr.match.conceded * 100);
    const got = await until((b) => window.__pr.match.goals + window.__pr.match.conceded * 100 !== b, sec, before);
    if (!got) {
      await page.evaluate(setGoal(who));
      await until((b) => window.__pr.match.goals + window.__pr.match.conceded * 100 !== b, 2, before);
    }
  };
  await run(1.2);
  await goalBy("me", 5); // PIP beaten -> DASH's entrance
  await until(() => window.__pr.match.phase === "live", 5);
  await goalBy("me", 6); // DASH beaten -> RIVET
  await until(() => window.__pr.match.phase === "live", 5);
  await run(0.5);
  await page.evaluate(() => { window.__pr.match.auto.setSkill({ ...window.__pr.match.auto.skill, readErr: 0.2, react: 0.35, speed: 1.2 }); }); // you start to tire
  await goalBy("bot", 5);
  await until(() => window.__pr.match.phase === "live", 4);
  await run(2.0);
  await page.evaluate(() => { window.__pr.match.lives = 1; });
  await goalBy("bot", 4);
  await until(() => window.__pr.state === "over", 4);
  await run(3.4);
});

// ~8 s Lens preview: straight into gameplay (the first serve is already down), a goal, the next
// opponent's entrance, and play again.
const preview = await record("preview", "?fresh&autoplay&noface", async ({ page, run, until, setCapturing }) => {
  setCapturing(false);
  await page.evaluate(() => window.__pr.play());
  await until(() => window.__pr.state === "play" && window.__pr.match.phase === "live", 5);
  await run(0.3);
  setCapturing(true);
  await run(1.8);
  const got = await until(() => window.__pr.match.goals > 0, 1.6);
  if (!got) { await page.evaluate(setGoal("me")); await until(() => window.__pr.match.goals > 0, 1); }
  await run(5.0);
});

// README gif: the first ~12 s of the gameplay video, small
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", "1.2", "-t", "12", "-i", gameplay, "-vf",
  "fps=12,scale=240:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer:bayer_scale=4", "docs/preview.gif"]);
fs.copyFileSync(gameplay, "docs/preview.mp4");
console.log("docs/preview.gif, docs/preview.mp4", path.basename(preview));
await browser.close();
process.exit(0);
