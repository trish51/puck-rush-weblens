// main.ts — game flow, input, HUD, screens and the frame loop.
// fonts (latin only, bundled, loaded before anything shows)
import "@fontsource/bungee/latin-400.css";
import "@fontsource/saira/latin-600.css";
import "@fontsource/saira/latin-700.css";
import "@fontsource/saira/latin-800.css";
import "./style.css";
import { Match, SERVE_DROP, LIVES, type MatchEv } from "./match";
import { MAX_PUCK, Table } from "./physics";
import { Renderer, hexRgb, type Layout } from "./render";
import { BOTS, botChar, botName, goalsNeeded } from "./bots";
import { MALLETS, PUCKS, mallet as malletStyle, puck as puckStyle, nextMilestone } from "./cosmetics";
import { dev, debugOn, BUILD, DEV_TOOLS } from "./config";
import { unlockAudio, suspendAudio, resumeAudio, setMuted, isMuted, stopAll, sfx, buzz } from "./audio";
import * as snap from "./snap";
import { save, loadSave, persist, saveReady, unlockByBest } from "./save";
import { rookieSvg, standInSvg, svgImage } from "./avatar";

const $ = (id: string) => document.getElementById(id)!;
if (dev.inset) document.documentElement.style.setProperty("--dev-inset", dev.inset + "px");
if (dev.carousel) $("carouselOverlay").classList.remove("hidden");

type State = "home" | "help" | "style" | "intro" | "ready" | "play" | "paused" | "over";
let state: State = "home";
const SCREENS: Record<State, string[]> = {
  home: ["home"], help: ["hud", "help"], style: ["style"], intro: ["hud"], ready: ["hud"], play: ["hud"], paused: ["hud", "pause"], over: ["over"],
};

const R = new Renderer($("game") as HTMLCanvasElement);
let lay: Layout;
/** the game on the table (on the menus: an idle table with your mallet parked) */
let match: Match;
let inGame = false;
/** bumps on every new game: stale timers check it */
let gameId = 0;
let face: HTMLImageElement | null = null;
let hintT = 0;
let introT = 0;
let introThen: (() => void) | null = null;
let pausedFrom: State = "play";
const HINT_SHOW = 2.6;
const HINT_FADE = 0.45;
const VS_TIME = 2.1;
/** where your mallet waits on the menus */
const PARK = 0.3;

// ------------------------------------------------------------------ dev mode (test builds only)
// A switch in the corner of the test build: unlock every design, start at any level, endless lives,
// and buttons to score or concede on demand. DEV_TOOLS is false in the Lens build, so none of this
// (not even the switch) exists there.
interface DevState { on: boolean; unlockAll: boolean; level: number; infinite: boolean }
const devState: DevState = { on: false, unlockAll: true, level: 1, infinite: false };
const devOn = () => DEV_TOOLS && devState.on;
/** do you own this design? (dev mode can unlock everything without touching the save) */
const owns = (kind: "mallet" | "puck", id: string) => (devOn() && devState.unlockAll) || (kind === "mallet" ? save.unlocked.mallets : save.unlocked.pucks).includes(id);

// ------------------------------------------------------------------ layout

function resize(): void {
  const st = $("safeTop").getBoundingClientRect().height;
  const sb = $("safeBot").getBoundingClientRect().height;
  lay = R.resize(window.innerWidth, window.innerHeight, st, sb);
  match?.T.setLength(lay.L);
  const y = (wy: number) => `${lay.oy + wy * lay.s}px`;
  const root = document.documentElement.style;
  root.setProperty("--mid", y(lay.L / 2));
  root.setProperty("--oy", `${lay.oy}px`);
  root.setProperty("--rail", `${lay.ox}px`);
  root.setProperty("--s", `${lay.s}px`);
  root.setProperty("--hint-y", y(lay.L * 0.8));
  root.setProperty("--park", y(lay.L - PARK));
  root.setProperty("--py", y(lay.L * 0.33));
  root.setProperty("--my", y(lay.L * 0.6));
}
window.addEventListener("resize", resize);

// ------------------------------------------------------------------ screens

function setState(s: State): void {
  state = s;
  for (const id of ["home", "help", "style", "hud", "pause", "over"]) $(id).classList.toggle("hidden", !SCREENS[s].includes(id));
  document.body.dataset.state = s;
}

/** An idle table for the menus: your mallet parked in your half, no puck. */
function idleTable(): void {
  inGame = false;
  match = new Match(lay.L, { level: 1 });
  match.T.m[0].x = 0.5;
  match.T.m[0].y = lay.L - PARK;
  match.T.m[1].y = 0.22;
}

function goHome(): void {
  gameId++;
  stopAll();
  R.clearFx();
  $("vs").classList.add("hidden");
  idleTable();
  renderHome();
  setState("home");
}

function renderHome(): void {
  $("homeBestNum").textContent = String(save.best);
  $("homeBest").classList.toggle("hidden", save.best <= 0);
  $("muteBtn").classList.toggle("off", isMuted());
  $("styleBadge").classList.toggle("hidden", save.flags.seenStyle || (save.unlocked.mallets.length <= 1 && save.unlocked.pucks.length <= 1));
  boardButtons();
}

// ------------------------------------------------------------------ the opponent's look

const medals = new Map<string, string>();
function medal(level: number, px = 96): string {
  const b = botChar(level);
  const k = b.name + px;
  if (!medals.has(k)) medals.set(k, R.botMedallion(b, px));
  return medals.get(k)!;
}

/** Colours the HUD (and the VS screen) for the opponent at this level. */
function setOpp(level: number): void {
  const b = botChar(level);
  const root = document.documentElement.style;
  root.setProperty("--opp", b.color);
  root.setProperty("--opp-rgb", hexRgb(b.color));
  ($("botMed") as HTMLImageElement).src = medal(level, 72);
}

// ------------------------------------------------------------------ a game

let starting = false;
async function play(): Promise<void> {
  unlockAudio();
  if (!saveReady()) {
    // the first storage read hasn't answered yet: wait for it (never play on a save we might overwrite)
    if (starting) return;
    starting = true;
    $("playBtn").classList.add("busy");
    await saveLoad;
    $("playBtn").classList.remove("busy");
    starting = false;
  }
  gameId++;
  stopAll();
  R.clearFx();
  inGame = true;
  const level = devOn() ? devState.level : dev.bot;
  match = new Match(lay.L, { level, lives: dev.lives, god: dev.god || (devOn() && devState.infinite), autoLevel: dev.autoplay ? 6 : undefined });
  match.T.m[0].y = lay.L - PARK;
  match.finger = [0.5, lay.L - PARK];
  setOpp(match.level);
  hud();
  hearts(false);
  $("banner").classList.add("hidden");
  $("dragHint").classList.add("hidden");
  // the opponent comes on, then (first game ever) the drag hint, then the first serve
  intro(match.level, () => {
    if (!save.flags.dragHint) {
      save.flags.dragHint = true;
      void persist();
      hintT = 0;
      $("dragHint").classList.remove("hidden", "fade");
      setState("ready");
    } else startPlay();
  });
}

function startPlay(): void {
  $("dragHint").classList.add("hidden");
  setState("play");
  handle(match.start());
}

/** The VS screen for the opponent at this level. With `then`, the game waits for it (game start). */
function intro(level: number, then?: () => void): void {
  const b = botChar(level);
  setOpp(level);
  ($("vsMed") as HTMLImageElement).src = medal(level, 184);
  $("vsLv").textContent = `LEVEL ${level}`;
  $("vsName").textContent = botName(level);
  $("vsTag").textContent = b.tag;
  const need = goalsNeeded(level);
  $("vsQuota").textContent = `Score ${need} ${need === 1 ? "goal" : "goals"} to beat ${b.name}`;
  const vf = $("vsFace");
  vf.innerHTML = "";
  if (face) vf.appendChild(face.cloneNode() as HTMLImageElement);
  $("vsLives").innerHTML = livesHtml();
  const el = $("vs");
  el.classList.remove("hidden");
  restartAnim(el, "play");
  sfx.vs();
  const id = gameId;
  window.setTimeout(() => {
    if (id === gameId) el.classList.add("hidden");
  }, VS_TIME * 1000);
  if (then) {
    introT = 0;
    introThen = then;
    setState("intro");
  }
}

function hud(): void {
  $("goalNum").textContent = String(match.goals);
  $("botLv").textContent = String(match.level);
  $("botName").textContent = botName(match.level);
  pips(false);
}

/** The opponent's goal quota as dots: filled for each goal you've scored against them. */
function pips(pop: boolean): void {
  const need = goalsNeeded(match.level);
  const el = $("pips");
  if (el.children.length !== need) el.innerHTML = "<i></i>".repeat(need);
  [...el.children].forEach((p, i) => {
    const on = i < match.levelGoals;
    if (pop && on && !p.classList.contains("on")) restartAnim(p as HTMLElement, "pop");
    p.classList.toggle("on", on);
  });
  const left = need - match.levelGoals;
  $("quotaTxt").textContent = left === 1 ? "1 to beat" : `${left} to beat`;
}

const HEART = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.8 4.5c2.2 0 3.6 1.2 5.2 3 1.6-1.8 3-3 5.2-3 3.8 0 5.9 3.9 4.4 7.3C19.5 16.4 12 21 12 21z" fill="currentColor"/></svg>`;
const totalLives = () => Math.max(LIVES, dev.lives);
function livesHtml(): string {
  let h = "";
  for (let i = 0; i < totalLives(); i++) h += HEART.replace("<svg", `<svg class="${i >= match.lives ? "lost" : ""}"`);
  return h;
}
function hearts(pop: boolean): void {
  const el = $("lives");
  if (el.children.length !== totalLives()) el.innerHTML = HEART.repeat(totalLives());
  [...el.children].forEach((h, i) => {
    const lost = i >= match.lives;
    if (pop && lost && !h.classList.contains("lost")) restartAnim(h as HTMLElement, "pop");
    h.classList.toggle("lost", lost);
  });
  el.setAttribute("aria-label", `${match.lives} lives`);
}

function restartAnim(el: HTMLElement | Element, cls: string): void {
  el.classList.remove(cls);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
}

function banner(big: string, small: string, kind: "good" | "bad"): void {
  const el = $("banner");
  el.classList.remove("hidden", "good", "bad");
  el.classList.add(kind);
  $("bannerBig").textContent = big;
  $("bannerSmall").textContent = small;
  $("bannerSmall").classList.toggle("hidden", !small);
  restartAnim(el, "show");
}

function later(ms: number, fn: () => void): void {
  const id = gameId;
  window.setTimeout(() => {
    if (id === gameId && inGame) fn();
  }, ms);
}

/** Game events -> sound, haptics, effects, HUD, banners. */
function handle(evs: MatchEv[]): void {
  const hap = save.settings.haptics;
  const pk = puckStyle(save.selected.puck);
  for (const e of evs) {
    switch (e.t) {
      case "hit": {
        const k = Math.min(1, e.speed / MAX_PUCK);
        sfx.hit(k);
        if (k > 0.45) R.burst(e.x, e.y, e.side === 0 ? "#ff3355" : botChar(match.level).color, 0.08 + k * 0.08);
        if (e.side === 0) buzz(k > 0.5 ? 14 : 8, hap);
        break;
      }
      case "rail": {
        const k = Math.min(1, e.speed / MAX_PUCK);
        sfx.rail(k);
        if (k > 0.2) R.sparks(e.x, e.y, k, pk.trail);
        break;
      }
      case "post":
        sfx.post();
        R.sparks(e.x, e.y, Math.min(1, e.speed / MAX_PUCK) + 0.3, "#ffffff");
        break;
      case "kick":
        sfx.kick();
        R.burst(e.x, e.y, pk.trail, 0.16);
        break;
      case "goal":
        if (e.scorer === 0) R.goal(1, "#ffd23f", "255,210,63");
        else R.goal(0, "#ff3355", "255,51,85");
        break;
      case "progress":
        sfx.goalFor();
        buzz(40, hap);
        bumpScore();
        pips(true);
        banner("GOAL!", e.need - e.have === 1 ? `1 more to beat ${botName(match.level)}` : `${e.need - e.have} more to beat ${botName(match.level)}`, "good");
        break;
      case "levelup": {
        const lv = e.level;
        const beaten = botName(lv - 1);
        sfx.goalFor();
        buzz([40, 30, 60], hap);
        bumpScore();
        // the last dot fills, then the new opponent comes on
        const el = $("pips");
        [...el.children].forEach((p) => p.classList.add("on"));
        banner("GOAL!", `${beaten} beaten!`, "good");
        later(1050, () => {
          intro(lv);
          hud();
        });
        break;
      }
      case "life":
        sfx.goalAgainst();
        buzz([60, 40, 60], hap);
        hearts(true);
        banner(e.lives <= 0 ? "GAME OVER" : "OUCH!", e.lives <= 0 ? "" : e.lives === 1 ? "Last life!" : `${e.lives} lives left`, "bad");
        break;
      case "serve":
        sfx.serve();
        break;
      case "over":
        gameOver();
        break;
    }
  }
}

function bumpScore(): void {
  const n = $("goalNum");
  n.textContent = String(match.goals);
  restartAnim(n, "bump");
}

function gameOver(): void {
  stopAll(); // nothing keeps playing over the card
  inGame = false;
  const g = match.goals;
  const prev = save.best;
  const isBest = g > prev;
  if (isBest) save.best = g;
  const s = save.stats;
  s.games++;
  s.goals += g;
  s.conceded += match.conceded;
  s.topLevel = Math.max(s.topLevel, match.level);
  const news = unlockByBest();
  if (news.length) save.flags.seenStyle = false;
  void persist();
  // leaderboard: the best score, every game over (the board keeps each player's best-ever)
  sendBest("overStatus");

  const of = $("overFace");
  of.innerHTML = "";
  if (face) of.appendChild(face.cloneNode() as HTMLImageElement);
  countUp($("overScore"), g, 650);
  const best = $("overBest");
  best.classList.toggle("new", isBest);
  best.innerHTML = isBest ? (prev > 0 ? `NEW BEST! <s>was ${prev}</s>` : "YOUR FIRST BEST!") : `BEST <b>${save.best}</b>`;
  // the opponents you beat, then the one who knocked you out
  const bt = $("overBeaten");
  let h = "";
  for (let lv = 1; lv < match.level; lv++) h += `<img src="${medal(lv, 56)}" alt="${botName(lv)} beaten" />`;
  h += `${match.level > 1 ? `<span class="sep">·</span>` : ""}<span>Knocked out by</span><img class="ko" src="${medal(match.level, 56)}" alt="" /><span>${botName(match.level)}</span>`;
  bt.innerHTML = h;
  const un = $("overUnlock");
  const nm = nextMilestone(save.best);
  if (news.length) un.innerHTML = `Unlocked: <b>${news.join(" &amp; ")}</b>! Try it in Style.`;
  else if (nm !== undefined) un.innerHTML = `Score <b>${nm}</b> in one game to unlock new designs`;
  un.classList.toggle("hidden", !news.length && nm === undefined);
  const t = $("overTitle");
  t.textContent = isBest && prev > 0 ? "NEW RECORD!" : "GAME OVER";
  t.classList.toggle("record", isBest && prev > 0);
  $("overStatus").textContent = "";
  setState("over");
  sfx.over();
  if (isBest && prev > 0) sfx.best();
}

function countUp(el: HTMLElement, to: number, ms: number): void {
  const t0 = performance.now();
  const step = (t: number) => {
    const k = Math.min(1, (t - t0) / ms);
    el.textContent = String(Math.round(to * (1 - (1 - k) * (1 - k))));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function pause(): void {
  if (state !== "play" && state !== "ready" && state !== "intro") return;
  pausedFrom = state;
  activePointer = null;
  setState("paused");
}

// ------------------------------------------------------------------ leaderboard

/** The Leaderboard buttons stay locked until a score has reached the Snapchat leaderboard
 *  (before that, the board has nothing to show). */
function boardButtons(): void {
  for (const id of ["boardBtn", "overBoardBtn"]) {
    const b = $(id) as HTMLButtonElement;
    b.disabled = !save.boardSent;
    b.classList.toggle("locked", !save.boardSent);
  }
}

/** Sends the best score; the first time Snapchat accepts one, the Leaderboard unlocks. */
function sendBest(statusId?: string): void {
  if (save.best <= 0) return;
  void snap.submitBest(save.best).then((r) => {
    if (statusId) boardStatus(r, statusId);
    if (r.ok && !save.boardSent) {
      save.boardSent = true;
      void persist();
      boardButtons();
    }
  });
}

/** Release builds: only "Leaderboard best: N" when Snapchat confirms it, never an error code. */
function boardStatus(r: snap.SubmitResult, id: string): void {
  const el = $(id);
  if (debugOn) el.textContent = r.ok ? `Leaderboard: sent ${save.best}${r.best !== undefined ? ` · best ${r.best}` : ""}` : `Leaderboard: ${r.error}${r.detail ? " · " + r.detail : ""}`;
  else if (r.ok && r.best !== undefined) el.textContent = `Leaderboard best: ${r.best}`;
}

let boardOpening = false;
async function openLeaderboard(btnId: string, statusId: string): Promise<void> {
  if (boardOpening || !save.boardSent) return;
  if (!snap.has("leaderboards")) {
    $(statusId).textContent = "The leaderboard opens inside Snapchat.";
    return;
  }
  boardOpening = true; // one request at a time
  const btn = $(btnId);
  btn.classList.add("busy");
  try {
    const r = await Promise.race([
      snap.showLeaderboard(save.best),
      new Promise<snap.SubmitResult>((res) => setTimeout(() => res({ ok: false, error: "TIMEOUT" }), 12000)),
    ]);
    if (debugOn || r.ok) boardStatus(r, statusId);
  } finally {
    boardOpening = false;
    btn.classList.remove("busy");
  }
}

// ------------------------------------------------------------------ style (the locker)

let mIdx = 0;
let pIdx = 0;
let styleFrom: State = "home";
function openStyle(from: State): void {
  styleFrom = from;
  mIdx = Math.max(0, MALLETS.findIndex((m) => m.id === save.selected.mallet));
  pIdx = Math.max(0, PUCKS.findIndex((p) => p.id === save.selected.puck));
  if (!save.flags.seenStyle) {
    save.flags.seenStyle = true;
    void persist();
  }
  $("styleBadge").classList.add("hidden");
  renderStyle();
  idleTable();
  setState("style");
}

function renderStyle(): void {
  const m = MALLETS[mIdx];
  const p = PUCKS[pIdx];
  const line = (el: HTMLElement, kind: "mallet" | "puck", id: string, at: number, label: string) => {
    const have = owns(kind, id);
    el.textContent = have ? (id === (kind === "mallet" ? save.selected.mallet : save.selected.puck) ? `${label} · selected` : label) : `Score ${at} to unlock`;
    el.className = have ? "on" : "locked";
  };
  $("malletName").textContent = m.name;
  $("puckName").textContent = p.name;
  line($("malletState"), "mallet", m.id, m.at, "Mallet");
  line($("puckState"), "puck", p.id, p.at, "Puck");
}

/** Browsing picks: an unlocked design is selected as soon as it's shown. */
function stepStyle(kind: "mallet" | "puck", dir: number): void {
  if (kind === "mallet") {
    mIdx = (mIdx + dir + MALLETS.length) % MALLETS.length;
    if (owns("mallet", MALLETS[mIdx].id)) save.selected.mallet = MALLETS[mIdx].id;
  } else {
    pIdx = (pIdx + dir + PUCKS.length) % PUCKS.length;
    if (owns("puck", PUCKS[pIdx].id)) save.selected.puck = PUCKS[pIdx].id;
  }
  void persist();
  renderStyle();
}

// ------------------------------------------------------------------ input

let activePointer: number | null = null;
const isUi = (t: EventTarget | null) => t instanceof Element && !!t.closest("button, .dev-panel");
const playing = () => state === "play" || state === "ready";

function aim(e: PointerEvent): void {
  match.finger = R.toWorld(e.clientX, e.clientY);
}
window.addEventListener("pointerdown", (e) => {
  unlockAudio();
  if (!playing() || isUi(e.target)) return;
  activePointer = e.pointerId;
  aim(e);
});
window.addEventListener("pointermove", (e) => {
  if (!playing() || e.pointerId !== activePointer) return;
  aim(e);
});
for (const t of ["pointerup", "pointercancel"]) {
  window.addEventListener(t, (e) => {
    if ((e as PointerEvent).pointerId === activePointer) activePointer = null;
  });
}
// no scrolling, zooming or long-press menus on the table
document.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });
document.addEventListener("contextmenu", (e) => e.preventDefault());

function onTap(id: string, fn: () => void, quiet = false): void {
  const el = $(id);
  el.addEventListener("pointerdown", () => el.classList.add("pressed"));
  for (const t of ["pointerup", "pointerleave", "pointercancel"]) el.addEventListener(t, () => el.classList.remove("pressed"));
  el.addEventListener("click", () => {
    if ((el as HTMLButtonElement).disabled) return;
    unlockAudio();
    if (!quiet) sfx.click();
    fn();
  });
}

onTap("playBtn", () => void play(), true);
onTap("retryBtn", () => void play(), true);
onTap("overHomeBtn", goHome);
onTap("overStyleBtn", () => openStyle("over"));
onTap("helpBtn", () => {
  idleTable();
  setOpp(1);
  hud();
  hearts(false);
  setState("help");
});
onTap("helpClose", () => {
  if (!save.flags.seenHelp) {
    save.flags.seenHelp = true;
    void persist();
  }
  goHome();
});
onTap("styleBtn", () => openStyle("home"));
onTap("styleClose", () => (styleFrom === "over" ? goHome() : goHome()));
onTap("malletPrev", () => stepStyle("mallet", -1));
onTap("malletNext", () => stepStyle("mallet", 1));
onTap("puckPrev", () => stepStyle("puck", -1));
onTap("puckNext", () => stepStyle("puck", 1));
onTap("boardBtn", () => void openLeaderboard("boardBtn", "homeStatus"));
onTap("overBoardBtn", () => void openLeaderboard("overBoardBtn", "overStatus"));
onTap("muteBtn", () => {
  setMuted(!isMuted());
  save.settings.muted = isMuted();
  $("muteBtn").classList.toggle("off", isMuted());
  void persist();
});
onTap("pauseBtn", pause);
onTap("resumeBtn", () => {
  setState(pausedFrom);
  last = performance.now();
});
onTap("quitBtn", goHome);

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    pause();
    void persist(); // a Lens is closed by a swipe with no teardown: save now
    suspendAudio(); // mutes and stops everything
  } else {
    resumeAudio();
    last = performance.now();
  }
});
window.addEventListener("pagehide", () => void persist());

// ------------------------------------------------------------------ frame loop

let last = performance.now();
function frame(t: number): void {
  const dt = Math.min(0.05, Math.max(0, (t - last) / 1000));
  last = t;
  if (state === "intro") {
    introT += dt;
    if (introT >= VS_TIME - 0.15 && introThen) {
      const f = introThen;
      introThen = null;
      f();
    }
  } else if (state === "ready") {
    match.tick(dt); // your mallet moves (try it), the puck isn't down yet
    hintT += dt;
    const el = $("dragHint");
    if (hintT > HINT_SHOW && !el.classList.contains("fade")) el.classList.add("fade");
    if (hintT > HINT_SHOW + HINT_FADE) startPlay();
  } else if (state === "play") {
    handle(match.tick(dt));
  }
  const menu = state === "home" || state === "style";
  R.draw({
    T: match.T,
    bot: botChar(match.level),
    mallet: malletStyle(save.selected.mallet),
    puck: puckStyle(save.selected.puck),
    face: state === "style" ? null : face,
    drop: match.phase === "drop" ? 1 - match.phaseT / SERVE_DROP : -1,
    showPuck: inGame,
    showBot: !menu,
    showYou: state !== "style" && state !== "over",
    dt,
  });
  if (state === "style") {
    const cx = lay.ox + lay.s / 2;
    const p = PUCKS[pIdx];
    const m = MALLETS[mIdx];
    R.preview("puck", cx, lay.oy + lay.L * 0.33 * lay.s, 2.2, p, null, !owns("puck", p.id));
    R.preview("mallet", cx, lay.oy + lay.L * 0.6 * lay.s, 1.6, m, face, !owns("mallet", m.id));
  }
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ dev panel (test builds only)

function devPanel(): void {
  if (!DEV_TOOLS) return;
  try {
    Object.assign(devState, JSON.parse(localStorage.getItem("puckrush.dev") || "{}"));
  } catch {
    /* ignore */
  }
  const keep = () => {
    try {
      localStorage.setItem("puckrush.dev", JSON.stringify(devState));
    } catch {
      /* ignore */
    }
  };
  const chip = document.createElement("button");
  chip.className = "dev-chip";
  const panel = document.createElement("div");
  panel.className = "dev-panel hidden";
  panel.innerHTML = `
    <label>Dev mode <input id="devOn" type="checkbox"></label>
    <label>Unlock every mallet and puck <input id="devUnlock" type="checkbox"></label>
    <label>Endless lives <input id="devInf" type="checkbox"></label>
    <div class="row">Start at level <button id="devLvDn">−</button><b id="devLv">1</b><button id="devLvUp">+</button><span id="devLvName"></span></div>
    <div class="row"><button id="devGoal">Score a goal</button><button id="devConcede">Concede</button><button id="devReset">Reset save</button></div>`;
  document.body.append(chip, panel);
  const q = (id: string) => panel.querySelector("#" + id) as HTMLInputElement;
  const sync = () => {
    chip.textContent = devState.on ? "DEV ON" : "DEV";
    chip.classList.toggle("off", !devState.on);
    q("devOn").checked = devState.on;
    q("devUnlock").checked = devState.unlockAll;
    q("devInf").checked = devState.infinite;
    q("devLv").textContent = String(devState.level);
    q("devLvName").textContent = botName(devState.level);
    keep();
    if (state === "style") renderStyle();
  };
  chip.addEventListener("click", () => panel.classList.toggle("hidden"));
  q("devOn").addEventListener("change", () => { devState.on = q("devOn").checked; sync(); });
  q("devUnlock").addEventListener("change", () => { devState.unlockAll = q("devUnlock").checked; sync(); });
  q("devInf").addEventListener("change", () => { devState.infinite = q("devInf").checked; if (inGame) match.god = devOn() && devState.infinite; sync(); });
  q("devLvDn").addEventListener("click", () => { devState.level = Math.max(1, devState.level - 1); sync(); });
  q("devLvUp").addEventListener("click", () => { devState.level = Math.min(BOTS.length + 4, devState.level + 1); sync(); });
  const force = (who: "me" | "bot") => {
    if (!inGame || match.phase !== "live") return;
    const T = match.T;
    T.puck.x = 0.5;
    T.puck.y = who === "me" ? -0.03 : T.L + 0.03;
    T.puck.vx = 0;
    T.puck.vy = who === "me" ? -2 : 2;
  };
  q("devGoal").addEventListener("click", () => force("me"));
  q("devConcede").addEventListener("click", () => force("bot"));
  q("devReset").addEventListener("click", () => {
    try {
      localStorage.removeItem("puckrush.save");
    } catch {
      /* ignore */
    }
    location.reload();
  });
  sync();
}

// ------------------------------------------------------------------ boot

let saveLoad: Promise<void> = Promise.resolve();

function debugTag(): void {
  if (!debugOn) return;
  $("buildTag").textContent = `BUILD ${BUILD} · DEBUG · ${snap.snapInfo()} · save: ${snap.storageStatus}`;
  $("buildTag").classList.remove("hidden");
}

async function boot(): Promise<void> {
  resize();
  idleTable();
  renderHome();
  setState("home");
  devPanel();
  requestAnimationFrame(frame);
  const fonts = ['400 16px "Bungee"', '600 16px "Saira"', '700 16px "Saira"', '800 16px "Saira"'].map((f) => document.fonts.load(f).catch(() => []));
  void Promise.race([Promise.all(fonts), new Promise((r) => setTimeout(r, 2500))]).then(() => document.body.classList.add("ready"));
  await snap.initSnap();
  debugTag();
  saveLoad = (async () => {
    try {
      await Promise.race([loadSave(dev.fresh), new Promise((r) => setTimeout(r, 8000))]);
    } catch (e) {
      console.warn("[save] load failed", e);
    }
    if (!saveReady()) await loadSave(true); // storage never answered: play on (local mirror only)
    if (dev.best !== undefined) {
      save.best = dev.best;
      unlockByBest();
    }
    setMuted(save.settings.muted);
    debugTag();
  })();
  await Promise.all([saveLoad, ...fonts]);
  if (state === "home") renderHome();
  boardButtons();
  // a best that never reached the leaderboard (offline last time, say): send it now
  if (!save.boardSent) sendBest();
  let img: HTMLImageElement | null = null;
  if (!dev.noface) img = await snap.loadBitmoji();
  if (!img && dev.standin && !dev.noface) img = await svgImage(standInSvg());
  face = img ?? (await svgImage(rookieSvg()));
  (window as unknown as { __pr: unknown }).__pr = {
    ready: true,
    get state() { return state; },
    get match() { return match; },
    get save() { return save; },
    get lay() { return lay; },
    get faceRect() { return R.faceRect; },
    get face() { return face; },
    play: () => void play(),
    /** move your finger to a world point (tests) */
    finger: (x: number, y: number) => { match.finger = [x, y]; },
    toScreen: (x: number, y: number) => R.toScreen(x, y),
    /** test builds: the dev switches and bare engine pieces */
    dev: DEV_TOOLS ? devState : undefined,
    Table: DEV_TOOLS ? Table : undefined,
    /** test builds: put a given opponent on the table mid-game (HUD and colours follow) */
    showLevel: DEV_TOOLS ? (n: number) => { match.level = n; match.levelGoals = 0; setOpp(n); hud(); } : undefined,
    /** test builds: play an opponent's VS entrance */
    vs: DEV_TOOLS ? (n: number) => intro(n) : undefined,
  };
}
void boot();
