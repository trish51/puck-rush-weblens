// sim.mjs — headless checks of the physics and the bot ladder (no browser):
//   npm run sim            (add --quick for a shorter run)
// 1. Tunnelling soak: thousands of fast, random puck/mallet situations. The puck must never leave
//    the table except through a goal slot, never sit inside a mallet, and every goal must be
//    scored through a slot.
// 2. Bot ladder: each bot level plays a fixed reference opponent; higher levels must concede less
//    and score more, so the climb feels like a climb.
// 3. Stalls: how often the puck sits still for long in a bot-vs-bot game.
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const QUICK = process.argv.includes("--quick");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "puck-sim-"));
const out = path.join(tmp, "match.mjs");
await build({ entryPoints: ["src/match.ts"], bundle: true, format: "esm", platform: "node", outfile: out, logLevel: "error" });
const { Match } = await import(out);
fs.rmSync(tmp, { recursive: true, force: true });

const PUCK_R = 0.05, MALLET_R = 0.085, GOAL_W = 0.38;
let failures = 0;
const ok = (c, m) => { console.log(`${c ? "  ok " : "FAIL "} ${m}`); if (!c) failures++; };

// ---------- 1. tunnelling soak ----------
{
  let rng = 12345;
  const rnd = () => ((rng = (rng * 1103515245 + 12345) >>> 0) / 4294967296);
  let kicks = 0;
  let escapes = 0, inside = 0, badGoals = 0, goals = 0, steps = 0, maxSub = 0;
  const trials = QUICK ? 1500 : 6000;
  for (let t = 0; t < trials; t++) {
    const L = 1.6 + rnd() * 0.65;
    const m = new Match(L, { level: 1 + Math.floor(rnd() * 10), seed: t });
    m.start();
    const T = m.T;
    m.phase = "live";
    T.puck.live = true;
    T.puck.x = 0.1 + rnd() * 0.8;
    T.puck.y = 0.15 + rnd() * (L - 0.3);
    const a = rnd() * Math.PI * 2, s = 2 + rnd() * 3;
    T.puck.vx = Math.cos(a) * s;
    T.puck.vy = Math.sin(a) * s;
    // the player's "finger" whips around at random, as fast as it likes
    for (let k = 0; k < 240; k++) {
      if (k % 6 === 0) m.finger = [rnd(), L * (0.45 + rnd() * 0.6)];
      const ev = m.stepOnce([]);
      steps++;
      maxSub = Math.max(maxSub, T.lastSub);
      for (const e of ev) if (e.t === "goal") { goals++; if (Math.abs(e.x - 0.5) > GOAL_W / 2) badGoals++; }
      const p = T.puck;
      if (!p.live) break;
      const slot = Math.abs(p.x - 0.5) < GOAL_W / 2;
      if (p.x < PUCK_R - 1e-3 || p.x > 1 - PUCK_R + 1e-3 || (!slot && (p.y < PUCK_R - 1e-3 || p.y > L - PUCK_R + 1e-3))) escapes++;
      T.m.forEach((ml, i) => { if (!T.ghosting(i) && Math.hypot(p.x - ml.x, p.y - ml.y) < PUCK_R + MALLET_R - 0.01) inside++; });
      for (const e of ev) if (e.t === "kick") kicks++;
    }
  }
  ok(escapes === 0, `puck never leaves the table outside a slot (${steps} steps, ${trials} trials)`);
  ok(inside === 0, `puck never ends a step inside a mallet (${inside})`);
  ok(badGoals === 0 && goals > 0, `every goal goes through a slot (${goals} goals)`);
  console.log(`      max substeps in one step: ${maxSub}; jam kicks during the soak: ${kicks}`);
}

// ---------- 1b. jam protection ----------
{
  // you push your mallet into a corner (or against a side rail) with the puck in between: it
  // must shoot back out within a second or two, and the mallet must not catch it again at once
  const cases = [
    ["corner", 0.06, (L) => L - 0.06, 0.0, (L) => L],
    ["far corner", 0.94, (L) => L - 0.06, 1.0, (L) => L],
    ["side rail", 0.06, (L) => L * 0.75, 0.0, (L) => L * 0.75],
  ];
  for (const [name, px, py, fx, fy] of cases) {
    const m = new Match(2.0, { seed: 3 });
    m.start();
    const T = m.T;
    m.phase = "live";
    T.puck.live = true;
    T.puck.x = px; T.puck.y = py(2.0); T.puck.vx = 0; T.puck.vy = 0;
    T.m[0].x = px + 0.2; T.m[0].y = py(2.0) - 0.05;
    let kicked = -1, wiggle = 0, after = null;
    for (let i = 0; i < 3 * 120; i++) {
      // the finger shoves into the rail, wiggling a little (a rattle)
      wiggle = (wiggle + 1) % 20;
      m.finger = [fx + (wiggle < 10 ? 0.03 : -0.03), fy(2.0)];
      const ev = m.stepOnce([]);
      if (kicked < 0 && ev.some((e) => e.t === "kick")) kicked = m.time;
      if (kicked > 0 && !after && m.time > kicked + 0.4) after = { y: T.puck.y, d: Math.hypot(T.puck.x - px, T.puck.y - py(2.0)) };
    }
    const away = after && after.d > 0.4;
    ok(kicked > 0 && kicked < 2.5 && away, `jammed in the ${name}: shoots out (after ${kicked > 0 ? kicked.toFixed(2) : "never"} s)`);
  }
}

// ---------- 2. bot ladder ----------
function play(level, ref, seconds, seed) {
  const m = new Match(2.0, { level, autoLevel: ref, seed, god: true });
  m.start();
  // keep the bot at this level (a goal by the "player" would level it up)
  const fixed = m.bot.skill;
  let still = 0, stalls = 0, hits = 0;
  const n = Math.round(seconds * 120);
  for (let i = 0; i < n; i++) {
    const ev = m.stepOnce([]);
    m.bot.setSkill(fixed);
    for (const e of ev) if (e.t === "hit") hits++;
    const p = m.T.puck;
    if (m.phase === "live" && Math.hypot(p.vx, p.vy) < 0.05) { still += 1 / 120; if (still > 4) { stalls++; still = -1e9; } } else still = 0;
  }
  return { botGoals: m.conceded, refGoals: m.goals, stalls, hits };
}
{
  const secs = QUICK ? 600 : 2400;
  const REF = 4; // a steady mid-level opponent standing in for a decent player
  console.log(`\n  bot level vs reference (level ${REF}) over ${secs} s of play each:`);
  const rows = [];
  for (const lv of [1, 2, 3, 4, 5, 6, 7, 8, 10, 12]) {
    const a = play(lv, REF, secs / 2, 1000 + lv), b = play(lv, REF, secs / 2, 2000 + lv);
    const r = { botGoals: a.botGoals + b.botGoals, refGoals: a.refGoals + b.refGoals, stalls: a.stalls + b.stalls, hits: a.hits + b.hits };
    const per = (r.refGoals / (secs / 60)).toFixed(1);
    rows.push({ lv, ...r });
    console.log(`  lv ${String(lv).padStart(2)}  bot ${String(r.botGoals).padStart(3)} : ${String(r.refGoals).padStart(3)} ref   ref scores ${per}/min   stalls ${r.stalls}   hits ${r.hits}`);
  }
  const ratio = (r) => (r.botGoals + 1) / (r.refGoals + 1);
  // single levels are noisy over a few minutes: compare groups of levels
  const grp = (lvs) => { const g = rows.filter((r) => lvs.includes(r.lv)); return (g.reduce((n, r) => n + r.botGoals, 0) + 1) / (g.reduce((n, r) => n + r.refGoals, 0) + 1); };
  const groups = [[1, 2, 3], [4, 5, 6], [7, 8], [10, 12]].map(grp);
  console.log(`  bot/ref goal ratio by group (1-3, 4-6, 7-8, 10-12): ${groups.map((g) => g.toFixed(2)).join("  ")}`);
  ok(groups.every((g, i) => i === 0 || g > groups[i - 1]), "each group of levels does better than the one before");
  ok(groups[0] < 0.85, `levels 1-3 are clearly weaker than the reference (${groups[0].toFixed(2)})`);
  ok(groups[2] > 1.5, `levels 7-8 are clearly stronger than the reference (${groups[2].toFixed(2)})`);
  ok(rows.every((r) => r.stalls <= Math.max(2, secs / 120)), "the puck rarely sits dead for long");
}

// ---------- 4. how often each opponent saves a good shot from your half ----------
{
  let seed = 99;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  const rate = {};
  for (const lv of [1, 2, 3, 4, 5, 8]) {
    let saved = 0, n = 0;
    for (const sp of [2.0, 3.0, 4.0]) for (let i = 0; i < (QUICK ? 80 : 200); i++) {
      const m = new Match(2.0, { level: lv, seed: i + lv * 1000 });
      m.start();
      const T = m.T;
      m.phase = "live";
      T.puck.live = true;
      for (let k = 0; k < 120; k++) { T.puck.x = 0.5; T.puck.y = 1.4; T.puck.vx = 0; T.puck.vy = 0; m.stepOnce([]); }
      const sx = 0.2 + rnd() * 0.6, sy = 1.3 + rnd() * 0.3, tx = 0.5 + (rnd() - 0.5) * 0.3;
      const dx = tx - sx, dy = -0.1 - sy, d = Math.hypot(dx, dy);
      T.puck.x = sx; T.puck.y = sy; T.puck.vx = (dx / d) * sp; T.puck.vy = (dy / d) * sp;
      let goal = false;
      for (let k = 0; k < 240; k++) { const ev = m.stepOnce([]); if (ev.some((e) => e.t === "goal" && e.scorer === 0)) { goal = true; break; } if (T.puck.vy > 0.3) break; }
      n++;
      if (!goal) saved++;
    }
    rate[lv] = saved / n;
  }
  console.log("\n  share of good shots each opponent saves: " + Object.entries(rate).map(([lv, r]) => `lv ${lv} ${Math.round(r * 100)}%`).join(", "));
  ok(rate[1] <= 0.5, `PIP lets plenty through (${Math.round(rate[1] * 100)}% saved)`);
  ok(rate[1] < rate[3] && rate[3] < rate[5] && rate[5] < rate[8], "each step up the ladder saves more");
  ok(rate[8] >= 0.9, `NOVA saves almost every straight shot (${Math.round(rate[8] * 100)}%)`);
}

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
