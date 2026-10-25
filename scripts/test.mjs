// test.mjs — headless end-to-end test of the built Lens (dist/), run before every hand-off.
//   npm run build && npm test            (add --shots to also refresh docs/screens)
// Set CHROME_PATH to use a system Chrome instead of Playwright's own.
// Checks: no console errors, no network beyond the Lens, fonts loaded, home title and buttons
// outside Snapchat's carousel overlay, the Leaderboard lock, the first-game drag hint (once ever),
// the mallet following the finger inside its half, the whole Bitmoji on the mallet, goals only
// through the slot, levelling up, lives, serves to whoever conceded, pause on hide, game over and
// saving, unlocks and Style, and the zip limits.
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs";

const SHOTS = process.argv.includes("--shots");
const PORT = 4191;
const BASE = `http://localhost:${PORT}/`;
const server = spawn("node_modules/.bin/vite", ["preview", "--port", String(PORT), "--strictPort"], { stdio: "pipe" });
process.on("exit", () => server.kill());
await new Promise((res, rej) => {
  server.stdout.on("data", (d) => String(d).includes(String(PORT)) && res());
  server.on("exit", rej);
  setTimeout(() => rej(new Error("preview server did not start")), 15000);
});

let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "  ok " : "FAIL "} ${msg}`);
  if (!cond) failures++;
};

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
const errors = [];
const offsite = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));
page.on("request", (r) => {
  const u = r.url();
  if (!u.startsWith(BASE) && !u.startsWith("data:") && !u.startsWith("blob:")) offsite.push(u);
});
if (SHOTS) fs.mkdirSync("docs/screens", { recursive: true });
const shot = async (name) => SHOTS && page.screenshot({ path: `docs/screens/${name}.png` });
const wait = (ms) => page.waitForTimeout(ms);
const M = () => page.evaluate(() => {
  const m = window.__pr.match, T = m.T;
  return { phase: m.phase, goals: m.goals, lives: m.lives, level: m.level, L: T.L, px: T.puck.x, py: T.puck.y, pvy: T.puck.vy, live: T.puck.live, mx: T.m[0].x, my: T.m[0].y, bx: T.m[1].x, by: T.m[1].y };
});
const state = () => page.evaluate(() => window.__pr.state);
/** Puts the puck just past a rail line inside a slot, moving on: the goal lands next step. */
const score = (who) => page.evaluate((who) => {
  const T = window.__pr.match.T;
  T.puck.live = true;
  T.puck.x = 0.5;
  T.puck.y = who === "me" ? -0.03 : T.L + 0.03;
  T.puck.vx = 0;
  T.puck.vy = who === "me" ? -2 : 2;
}, who);
const waitPhase = (ph, ms = 6000) => page.waitForFunction((ph) => window.__pr.match.phase === ph, ph, { timeout: ms });

await page.goto(BASE + "?fresh&noface");
await page.waitForFunction(() => window.__pr?.ready === true);
await wait(900);

// ---- fonts, release build ----
ok(await page.evaluate(() => document.fonts.check('16px "Russo One"') && document.fonts.check('700 16px "Titillium Web"')), "bundled fonts are loaded");
ok(await page.evaluate(() => document.body.classList.contains("ready")), "the UI shows only once fonts are in");
ok(!(await page.locator("#buildTag").isVisible()), "release build: no build number or debug text");

// ---- safe area: title and buttons outside the carousel overlay ----
const vp = { w: 390, h: 844 };
const inTop = (b) => b.y < vp.h * 0.065;
const inLeft = (b) => b.x < vp.w * 0.13 && b.y < vp.h * 0.33;
const inBottom = (b) => b.y + b.height > vp.h * (1 - 0.155);
for (const sel of [".logo .l1", ".logo .l2", ".tagline", "#playBtn", "#styleBtn", "#boardBtn", "#helpBtn", "#muteBtn"]) {
  const b = await page.locator(sel).boundingBox();
  ok(b && !inTop(b) && !inLeft(b) && !inBottom(b), `${sel} outside carousel overlay (${b && [b.x, b.y, b.width, b.height].map(Math.round)})`);
}
await shot("01-home");
ok(await page.locator("#boardBtn").isDisabled(), "Leaderboard is locked before any score has been sent");

// ---- home: a calm table, your mallet parked, PLAY at centre ice ----
const d0 = await M();
ok(!d0.live, "home: no puck in play");
ok(!(await page.locator("#homeBest").isVisible()), "home: no BEST pill before a first score");
const pb = await page.locator("#playBtn").boundingBox();
const midY = await page.evaluate(() => { const l = window.__pr.lay; return l.oy + (l.L / 2) * l.s; });
ok(Math.abs(pb.y + pb.height / 2 - midY) < 2, "PLAY sits on the centre spot");
const t = await page.evaluate(() => { const l = window.__pr.lay; return { ox: l.ox, w: l.w, L: l.L }; });
ok(t.ox < 30 && t.L >= 1.6 && t.L <= 2.25, `the table fills the screen (side rail ${Math.round(t.ox)} px, length ${t.L.toFixed(2)})`);

// ---- first PLAY ever: How to comes first; its OK starts the game ----
await page.locator("#playBtn").click();
await wait(300);
ok(await state() === "help" && await page.locator("#help").isVisible(), "the very first PLAY opens How to play");
ok((await page.locator(".note .num").allTextContents()).join("") === "4123", "How to: four numbered callouts");
await shot("02-how-to-play");
await page.locator("#helpClose").click();
await wait(400);
ok(await state() === "intro" && await page.locator("#vs").isVisible(), "its OK goes straight into the game: the first opponent's VS entrance");
ok(await page.evaluate(() => window.__pr.save.flags.seenHelp), "How to is remembered");
ok((await page.locator("#vsLv").textContent()) === "LEVEL 1" && (await page.locator("#vsName").textContent()) === "PIP", "VS: LEVEL 1, PIP");
ok((await page.locator("#vsQuota").textContent()).includes("Score 1 goal"), "VS: says how many goals beat this opponent");
ok(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--opp").trim().toLowerCase()) === "#2fe0c8", "the HUD takes the opponent's colour");
await shot("03-vs");
await wait(900);
ok(await state() === "intro", "the VS entrance stays up long enough to read (1.3 s in)");
await page.waitForFunction(() => window.__pr.state === "play", null, { timeout: 1200 }).catch(() => {});
ok(await state() === "play", "the first VS entrance is over by about 2.5 s");
await page.waitForFunction(() => window.__pr.state === "play", null, { timeout: 2000 });
ok(!(await page.locator("#dragHint").isVisible()), "after How to, no separate drag hint: play starts");
let m = await M();
await waitPhase("live");
m = await M();
ok(m.py > m.L / 2, "the first puck is served to you");

// ---- the mallet follows the finger, smoothed, and stays in your half ----
// (the bot is parked and the puck sits still in its half meanwhile, out of your reach)
await page.evaluate(() => { const m = window.__pr.match; const b = m.bot; b._update = b.update; b.update = () => [0.15, 0.12]; const T = m.T; T.puck.x = 0.85; T.puck.y = T.L * 0.3; T.puck.vx = 0; T.puck.vy = 0; });
await page.evaluate(() => window.__pr.finger(0.8, 0.2));
await wait(16);
m = await M();
ok(m.mx < 0.8 - 0.01, "the mallet eases toward the finger (smoothed)");
await wait(500);
m = await M();
ok(Math.abs(m.mx - 0.8) < 0.02 && m.my >= m.L / 2 + 0.085 * 0.5 - 1e-3, `the mallet can't cross into the bot's half (y ${m.my.toFixed(3)}, centre ${(m.L / 2).toFixed(3)})`);
await page.evaluate(() => window.__pr.finger(-1, 99));
await wait(500);
m = await M();
ok(m.mx >= 0.085 - 1e-6 && m.my <= m.L - 0.085 + 1e-6, "the mallet stays on the table");
await page.evaluate(() => window.__pr.finger(0.5, window.__pr.match.T.L * 0.85));

// real touch drag through the page: relative, so the mallet moves with the finger from where it is
await wait(500);
const m0 = await M();
const [sx, sy] = await page.evaluate(() => window.__pr.toScreen(0.2, window.__pr.match.T.L * 0.95));
await page.mouse.move(sx, sy);
await page.mouse.down();
await wait(150);
let mm = await M();
ok(Math.abs(mm.mx - m0.mx) < 0.01 && Math.abs(mm.my - m0.my) < 0.01, "touching far from the mallet doesn't make it jump to the finger");
const s = await page.evaluate(() => window.__pr.lay.s);
await page.mouse.move(sx + 0.2 * s, sy - 0.15 * s, { steps: 6 });
await wait(400);
mm = await M();
ok(Math.abs(mm.mx - (m0.mx + 0.2)) < 0.02 && Math.abs(mm.my - (m0.my - 0.15)) < 0.02, `dragging moves the mallet by the finger's movement (${(mm.mx - m0.mx).toFixed(2)}, ${(mm.my - m0.my).toFixed(2)})`);
// push past the side rail, then come back: it responds at once (the drag re-anchors at the edge)
await page.mouse.move(sx + 2 * s, sy - 0.15 * s, { steps: 6 });
await wait(300);
const atEdge = (await M()).mx;
await page.mouse.move(sx + 2 * s - 0.1 * s, sy - 0.15 * s, { steps: 3 });
await wait(300);
mm = await M();
ok(atEdge > 0.9 && Math.abs(mm.mx - (atEdge - 0.1)) < 0.02, `at the rail, moving back responds at once (${atEdge.toFixed(2)} -> ${mm.mx.toFixed(2)})`);
await page.mouse.up();

// ---- the rail outside the slot is solid; a goal only counts through the slot ----
// (the bot is parked in a corner meanwhile, so these test only the rails and posts)
await page.evaluate(() => { const T = window.__pr.match.T; T.puck.x = 0.12; T.puck.y = 0.3; T.puck.vx = 0; T.puck.vy = -3; });
await wait(350);
m = await M();
ok(m.goals === 0 && m.phase === "live", `a shot at the rail beside the slot bounces back (no goal)`);
await page.evaluate(() => { const T = window.__pr.match.T; T.puck.x = 0.5 + 0.19 + 0.015; T.puck.y = 0.08; T.puck.vx = 0; T.puck.vy = -2.5; });
await wait(300);
m = await M();
ok(m.goals === 0 && m.phase === "live", "a puck centred just outside the slot hits the post and doesn't count");
await page.evaluate(() => { const b = window.__pr.match.bot; b.update = b._update; });

// a rally in motion, for the README
await page.evaluate(() => { const T = window.__pr.match.T; T.m[0].x = 0.32; T.puck.x = 0.42; T.puck.y = T.L * 0.62; T.puck.vx = 1.2; T.puck.vy = -2.6; });
await wait(170);
await shot("04-play");
await wait(1500);

// ---- you score: PIP needs 1 goal, so the next opponent comes on; serve to the bot ----
ok(await page.locator("#pips i").count() === 1, "PIP's quota: one dot");
await score("me");
await page.waitForFunction(() => window.__pr.match.goals === 1, null, { timeout: 2000 });
await wait(200);
ok((await page.locator("#bannerBig").textContent()) === "GOAL!" && (await page.locator("#bannerSmall").textContent()) === "PIP beaten!", "GOAL! banner: PIP beaten!");
ok((await page.locator("#goalNum").textContent()) === "1", "the HUD counts your goal");
await shot("05-goal");
await page.waitForFunction(() => !document.getElementById("vs").classList.contains("hidden"), null, { timeout: 2500 });
ok((await page.locator("#vsLv").textContent()) === "LEVEL 2" && (await page.locator("#vsName").textContent()) === "DASH", "the next opponent's entrance: LEVEL 2, DASH");
await page.waitForFunction(() => document.getElementById("botName").textContent === "DASH", null, { timeout: 1500 });
ok((await page.locator("#botLv").textContent()) === "2" && await page.evaluate(() => window.__pr.shownLevel) === 2, "during the entrance, the table and HUD change over to DASH, level 2");
await shot("06-level-up");
await waitPhase("live", 6000);
m = await M();
ok(m.py < m.L / 2 && m.level === 2, "the puck is served to the bot (it conceded)");

// ---- DASH needs 1 too; RIVET needs 2: the dots fill one at a time ----
await score("me");
await page.waitForFunction(() => window.__pr.match.level === 3, null, { timeout: 2000 });
await waitPhase("live", 6000);
ok(await page.locator("#pips i").count() === 2 && await page.locator("#pips i.on").count() === 0, "RIVET's quota: two empty dots");
await score("me");
await page.waitForFunction(() => window.__pr.match.goals === 3, null, { timeout: 2000 });
await wait(200);
m = await M();
ok(m.level === 3 && await page.locator("#pips i.on").count() === 1, "one goal against RIVET fills one dot (still level 3)");
ok((await page.locator("#bannerSmall").textContent()) === "1 more to beat RIVET", "the banner says how many more");
ok((await page.locator("#quotaTxt").textContent()) === "1 to beat", "the HUD says 1 to beat");
await waitPhase("live", 4000);

// ---- the bot scores: a life, served to you ----
await score("bot");
await page.waitForFunction(() => window.__pr.match.lives === 2, null, { timeout: 2000 });
await wait(150);
ok((await page.locator("#bannerBig").textContent()) === "OUCH!", "OUCH! banner when the bot scores");
ok(await page.locator("#lives svg.lost").count() === 1, "one heart goes grey");
await waitPhase("live");
m = await M();
ok(m.py > m.L / 2, "the puck is served to you (you conceded)");

// ---- pause when hidden ----
await page.evaluate(() => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
  document.dispatchEvent(new Event("visibilitychange"));
});
await wait(150);
ok(await state() === "paused", "hiding the Lens pauses the game");
const frozen = await M();
await wait(300);
ok((await M()).px === frozen.px, "nothing moves while paused");
await shot("07-paused");
await page.evaluate(() => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
  document.dispatchEvent(new Event("visibilitychange"));
});
await page.locator("#resumeBtn").click();
ok(await state() === "play", "Resume carries on");

// ---- game over ----
await page.evaluate(() => { window.__pr.match.goals = 5; });
await score("bot");
await page.waitForFunction(() => window.__pr.match.lives === 1, null, { timeout: 2000 });
await waitPhase("live");
await score("bot");
await page.waitForFunction(() => window.__pr.state === "over", null, { timeout: 5000 });
await wait(900);
const sv = await page.evaluate(() => window.__pr.save);
ok(sv.best === 5 && sv.stats.games === 1 && sv.stats.goals === 5 && sv.stats.conceded === 3, `game over saves best ${sv.best}, games ${sv.stats.games}, goals ${sv.stats.goals}`);
ok((await page.locator("#overScore").textContent()) === "5", "the card shows your goals");
ok(sv.unlocked.mallets.includes("comet") && sv.unlocked.pucks.includes("neon"), "5 goals unlocks the Comet mallet and Neon puck");
ok((await page.locator("#overUnlock").textContent()).startsWith("New designs unlocked"), "the result says new designs were unlocked");
ok(await page.locator("#overFace img").count() === 1, "the card shows your face");
ok(await page.evaluate(() => getComputedStyle(document.querySelector("#overFace img")).objectFit) === "contain", "the card's face is contain-fit (whole image)");
const local = await page.evaluate(() => JSON.parse(localStorage.getItem("puckrush.save") || "null"));
ok(local && local.best === 5, "the save is written (local mirror)");
await page.waitForFunction(() => window.__pr.save.boardSent, null, { timeout: 4000 }).catch(() => {});
ok(!(await page.locator("#overBoardBtn").isDisabled()), "the first score sent unlocks the Leaderboard");
const overText = await page.locator("#over").textContent();
ok(!/leaderboard|error|fail|timeout|unsupported|refused/i.test(overText), "no leaderboard lines or error codes on the result");
ok(!(await page.locator("#overStyleBtn").count()), "the result has Home and Leaderboard only (Style is on the home screen)");
const rb = await page.locator("#retryBtn").boundingBox();
ok(Math.abs(rb.y + rb.height / 2 - midY) < 2 && (await page.locator("#retryBtn").textContent()) === "RETRY", "RETRY sits on the centre spot");
const below = await page.evaluate(() => ["#overBeaten", "#overUnlock", "#overHomeBtn", "#overBoardBtn"].map((s) => document.querySelector(s).getBoundingClientRect().top));
ok(below.every((y) => y > rb.y + rb.height), "who you beat, the unlock line and the buttons sit below RETRY; the score above it");
await shot("08-game-over");

// ---- home: best, Style badge, Style select ----
await page.locator("#overHomeBtn").click();
await wait(300);
ok((await page.locator("#homeBestNum").textContent()) === "5" && await page.locator("#homeBest").isVisible(), "home shows BEST 5 in a pill");
ok(await page.locator("#homeFace img").count() === 1 && await page.evaluate(() => getComputedStyle(document.querySelector("#homeFace img")).objectFit) === "contain", "the BEST pill shows your face, whole");
ok(!(await page.locator("#home").textContent()).toLowerCase().includes("leaderboard"), "home shows one best, no separate leaderboard line");
ok(await page.locator("#styleBadge").isVisible(), "Style shows NEW after an unlock");
await page.locator("#styleBtn").click();
await wait(250);
await shot("09-style");
await page.locator("#malletNext").click();
await page.locator("#puckNext").click();
await wait(100);
let sel = await page.evaluate(() => window.__pr.save.selected);
ok(sel.mallet === "comet" && sel.puck === "neon", "Style: browsing to an unlocked design selects it");
await page.locator("#malletNext").click(); // Gold Rush: locked at 5
await wait(100);
sel = await page.evaluate(() => window.__pr.save.selected);
ok(sel.mallet === "comet" && (await page.locator("#malletState").textContent()) === "Score 10 to unlock", "Style: a locked design shows what unlocks it and isn't selected");
await page.locator("#styleClose").click();

// ---- second game: no How to; How to from the home screen goes back home ----
await page.locator("#playBtn").click();
await wait(300);
ok(await state() === "intro", "later games skip How to");
await page.waitForFunction(() => window.__pr.state === "play", null, { timeout: 4000 });
await page.locator("#pauseBtn").click();
await page.locator("#quitBtn").click();
await wait(200);
await page.locator("#helpBtn").click();
await wait(250);
await page.locator("#helpClose").click();
await wait(250);
ok(await state() === "home", "How to opened from home: OK goes back home");
await wait(200);

// ---- Bitmoji on the mallet: the whole square image, sized inside the mallet ----
const p2 = await ctx.newPage();
p2.on("pageerror", (e) => errors.push(String(e)));
await p2.goto(BASE + "?fresh");
await p2.waitForFunction(() => window.__pr?.ready === true);
await p2.evaluate(() => { window.__pr.save.flags.dragHint = true; window.__pr.save.flags.seenHelp = true; window.__pr.play(); });
await p2.waitForFunction(() => window.__pr.state === "play", null, { timeout: 6000 });
await wait(300);
const fr = await p2.evaluate(() => { const r = window.__pr.faceRect; const l = window.__pr.lay; return r && { w: r.w, h: r.h, R: 0.085 * l.s }; });
ok(fr && Math.abs(fr.w - fr.h) < 0.5, "the avatar on the mallet is drawn whole (square in, square out, nothing cropped)");
ok(fr && fr.w > fr.R * 1.2 && fr.w * Math.SQRT2 <= fr.R * 2 + 1, `the avatar reads clearly but stays inside the mallet (${fr && Math.round(fr.w)} px on a ${fr && Math.round(fr.R * 2)} px mallet)`);
await p2.close();

ok(errors.length === 0, `no console errors ${errors.length ? JSON.stringify(errors) : ""}`);
ok(offsite.length === 0, `no network beyond the Lens ${offsite.length ? JSON.stringify(offsite) : ""}`);

// ---- the Lens build has no dev mode at all ----
ok(await page.locator(".dev-chip, .dev-panel").count() === 0, "no DEV switch or dev panel in the Lens build");
ok(await page.evaluate(() => window.__pr.dev === undefined && window.__pr.showLevel === undefined && window.__pr.icon === undefined), "no dev hooks in the Lens build");
await page.goto(BASE + "?debug&god&autoplay&bot=8&lives=9&standin");
await page.waitForFunction(() => window.__pr?.ready === true);
await wait(400);
ok(await page.locator(".dev-chip, .dev-panel").count() === 0 && !(await page.locator("#buildTag").isVisible()), "dev URL flags do nothing in the Lens build (no switch, no debug text)");
await page.evaluate(() => { window.__pr.save.flags.seenHelp = true; window.__pr.play(); });
await page.waitForFunction(() => window.__pr.state === "play", null, { timeout: 5000 });
ok(await page.evaluate(() => window.__pr.match.level === 1 && window.__pr.match.lives === 3 && !window.__pr.match.god && !window.__pr.match.auto), "?bot, ?lives, ?god and ?autoplay are ignored in the Lens build");

// ---- the build itself ----
const html = fs.readFileSync("dist/index.html", "utf8");
ok(!/(src|href)="\//.test(html), "index.html uses relative paths only");
ok(/viewport-fit=cover/.test(html), "viewport-fit=cover (safe-area insets)");
ok(fs.statSync("dist/index.html").size < 1024 * 1024, "index.html under 1 MB");
const total = (function du(d) { return fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? du(`${d}/${e.name}`) : fs.statSync(`${d}/${e.name}`).size), 0); })("dist");
ok(total < 8 * 1024 * 1024, `dist under 8 MB (${(total / 1024).toFixed(0)} KB)`);
const js = fs.readdirSync("dist/assets").filter((f) => f.endsWith(".js")).map((f) => fs.readFileSync(`dist/assets/${f}`, "utf8")).join("");
ok(!/"(autoplay|standin|god)"/.test(js) && !js.includes("dev-chip") && !js.includes("Endless lives"), "dev tools and the dev-mode switch are compiled out of the Lens build");

await browser.close();
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
