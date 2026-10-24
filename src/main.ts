// main.ts — game flow, input, HUD, menus and the frame loop.
// fonts (latin only, bundled, loaded before anything shows)
import "@fontsource/russo-one/latin-400.css";
import "@fontsource/titillium-web/latin-600.css";
import "@fontsource/titillium-web/latin-700.css";
import "@fontsource/titillium-web/latin-900.css";
import "./style.css";
import { Match, SERVE_DROP, GOAL_PAUSE, LIVES, type MatchEv } from "./match";
import { MAX_PUCK } from "./physics";
import { Renderer, type Layout } from "./render";
import { botChar, botName, botSkill } from "./bots";
import { MALLETS, PUCKS, mallet as malletStyle, puck as puckStyle, nextMilestone } from "./cosmetics";
import { dev, debugOn, BUILD, DEV_TOOLS } from "./config";
import { unlockAudio, suspendAudio, resumeAudio, setMuted, isMuted, stopAll, sfx, buzz } from "./audio";
import * as snap from "./snap";
import { save, loadSave, persist, saveReady, unlockByBest } from "./save";
import { rookieSvg, standInSvg, svgImage } from "./avatar";

const $ = (id: string) => document.getElementById(id)!;
if (dev.inset) document.documentElement.style.setProperty("--dev-inset", dev.inset + "px");
if (dev.carousel) $("carouselOverlay").classList.remove("hidden");

type State = "home" | "help" | "style" | "ready" | "play" | "paused" | "over";
let state: State = "home";
const SCREENS: Record<State, string[]> = {
  home: ["home"], help: ["home", "help"], style: ["home", "style"], ready: ["hud"], play: ["hud"], paused: ["hud", "pause"], over: ["over"],
};

const R = new Renderer($("game") as HTMLCanvasElement);
let lay: Layout;
/** the match on the table: a demo (bot vs bot) behind the menus, or your game */
let match: Match;
let demo = true;
/** bumps on every new game: stale timers check it */
let gameId = 0;
let face: HTMLImageElement | null = null;
let flashT = -1;
let flashEnd: 0 | 1 = 1;
let hintT = 0;
let pausedFrom: State = "play";
const HINT_SHOW = 2.6;
const HINT_FADE = 0.45;

// ------------------------------------------------------------------ layout

function resize(): void {
  const st = $("safeTop").getBoundingClientRect().height;
  const sb = $("safeBot").getBoundingClientRect().height;
  lay = R.resize(window.innerWidth, window.innerHeight, st, sb);
  match?.T.setLength(lay.L);
  const root = document.documentElement.style;
  root.setProperty("--mid", `${lay.oy + (lay.L / 2) * lay.s}px`);
  root.setProperty("--rail", `${lay.ox}px`);
  root.setProperty("--hint-y", `${lay.oy + lay.L * 0.8 * lay.s}px`);
}
window.addEventListener("resize", resize);

// ------------------------------------------------------------------ screens

function setState(s: State): void {
  state = s;
  for (const id of ["home", "help", "style", "hud", "pause", "over"]) $(id).classList.toggle("hidden", !SCREENS[s].includes(id));
  document.body.dataset.state = s;
}

function newDemo(): void {
  demo = true;
  match = new Match(lay.L, { level: 3, autoLevel: 3, god: true });
  match.start();
}

function goHome(): void {
  gameId++;
  stopAll();
  newDemo();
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
  demo = false;
  match = new Match(lay.L, { level: dev.bot, lives: dev.lives, god: dev.god, autoLevel: dev.autoplay ? 6 : undefined });
  match.finger = [0.5, lay.L - 0.22];
  flashT = -1;
  hud();
  hearts(false);
  $("banner").classList.add("hidden");
  if (!save.flags.dragHint) {
    // the very first game: the drag hint shows over the table (you can try dragging), then fades
    // out before the first serve
    save.flags.dragHint = true;
    void persist();
    hintT = 0;
    $("dragHint").classList.remove("hidden", "fade");
    setState("ready");
  } else {
    $("dragHint").classList.add("hidden");
    setState("play");
    handle(match.start());
  }
}

function hud(): void {
  $("goalNum").textContent = String(match.goals);
  $("botLv").textContent = String(match.level);
  $("botName").textContent = botName(match.level);
}

const HEART = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.8 4.5c2.2 0 3.6 1.2 5.2 3 1.6-1.8 3-3 5.2-3 3.8 0 5.9 3.9 4.4 7.3C19.5 16.4 12 21 12 21z" fill="currentColor"/></svg>`;
function hearts(pop: boolean): void {
  const el = $("lives");
  const total = Math.max(LIVES, dev.lives);
  if (el.children.length !== total) el.innerHTML = HEART.repeat(total);
  [...el.children].forEach((h, i) => {
    const lost = i >= match.lives;
    if (pop && lost && !h.classList.contains("lost")) restartAnim(h as HTMLElement, "pop");
    h.classList.toggle("lost", lost);
  });
  el.setAttribute("aria-label", `${match.lives} lives`);
}

function restartAnim(el: HTMLElement, cls: string): void {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

function banner(big: string, small: string, kind: "good" | "bad" | "level"): void {
  const el = $("banner");
  el.classList.remove("hidden", "good", "bad", "level");
  el.classList.add(kind);
  $("bannerBig").textContent = big;
  $("bannerSmall").textContent = small;
  $("bannerSmall").classList.toggle("hidden", !small);
  restartAnim(el, "show");
}

function later(ms: number, fn: () => void): void {
  const id = gameId;
  window.setTimeout(() => {
    if (id === gameId && !demo) fn();
  }, ms);
}

/** Game events -> sound, haptics, HUD, banners. */
function handle(evs: MatchEv[]): void {
  const hap = save.settings.haptics;
  for (const e of evs) {
    switch (e.t) {
      case "hit":
        sfx.hit(Math.min(1, e.speed / MAX_PUCK));
        if (e.side === 0) buzz(8, hap);
        break;
      case "rail":
        sfx.rail(Math.min(1, e.speed / MAX_PUCK));
        break;
      case "post":
        sfx.post();
        break;
      case "goal":
        flashT = 0;
        flashEnd = e.scorer === 0 ? 1 : 0;
        break;
      case "levelup": {
        const lv = e.level;
        sfx.goalFor();
        buzz(40, hap);
        $("goalNum").textContent = String(match.goals);
        banner("GOAL!", match.goals === 1 ? "1 goal" : `${match.goals} goals`, "good");
        later(760, () => {
          sfx.levelUp();
          hud();
          banner(`LEVEL ${lv}`, `${botName(lv)} · ${botChar(lv).tag}`, "level");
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

function gameOver(): void {
  stopAll(); // nothing keeps playing over the card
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

  overFace();
  countUp($("overScore"), g, 600);
  const best = $("overBest");
  best.classList.toggle("new", isBest);
  best.innerHTML = isBest ? (prev > 0 ? `NEW BEST! <s>was ${prev}</s>` : "FIRST GOALS ON THE BOARD!") : `BEST <b>${save.best}</b>`;
  $("overReached").textContent = `Reached level ${match.level} · ${botName(match.level)}`;
  const un = $("overUnlock");
  const nm = nextMilestone(save.best);
  if (news.length) un.innerHTML = `Unlocked: <b>${news.join(" &amp; ")}</b>! Pick it in Style.`;
  else if (nm !== undefined) un.innerHTML = `Score <b>${nm}</b> in one game to unlock new designs`;
  un.classList.toggle("hidden", !news.length && nm === undefined);
  $("overTitle").textContent = isBest && prev > 0 ? "NEW RECORD!" : "GAME OVER";
  $("overStatus").classList.add("hidden");
  setState("over");
  sfx.over();
  if (isBest && prev > 0) sfx.best();
}

function overFace(): void {
  const el = $("overFace");
  el.innerHTML = "";
  if (face) {
    const im = face.cloneNode() as HTMLImageElement;
    im.alt = "";
    el.appendChild(im);
  }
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
  if (state !== "play" && state !== "ready") return;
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
  if (debugOn) {
    el.textContent = r.ok ? `Leaderboard: sent ${save.best}${r.best !== undefined ? ` · best ${r.best}` : ""}` : `Leaderboard: ${r.error}${r.detail ? " · " + r.detail : ""}`;
    el.classList.remove("hidden");
  } else if (r.ok && r.best !== undefined) {
    el.textContent = `Leaderboard best: ${r.best}`;
    el.classList.remove("hidden");
  }
}

let boardOpening = false;
async function openLeaderboard(btnId: string, statusId: string): Promise<void> {
  if (boardOpening || !save.boardSent) return;
  if (!snap.has("leaderboards")) {
    const el = $(statusId);
    el.textContent = "The leaderboard opens inside Snapchat.";
    el.classList.remove("hidden");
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

// ------------------------------------------------------------------ style (mallet / puck designs)

function renderStyle(): void {
  const row = (el: HTMLElement, items: { id: string; name: string; at: number }[], owned: string[], sel: string, disc: (id: string) => string, pick: (id: string) => void) => {
    el.innerHTML = "";
    for (const it of items) {
      const b = document.createElement("button");
      const has = owned.includes(it.id);
      b.className = "sw" + (has ? "" : " locked") + (it.id === sel ? " sel" : "");
      b.innerHTML = `<i class="disc" style="background:${disc(it.id)}"></i>${has ? "" : `<i class="lockt">${it.at}</i>`}<span>${it.name}</span>${has ? "" : `<small>Score ${it.at}</small>`}`;
      b.setAttribute("aria-label", has ? it.name : `${it.name}, score ${it.at} to unlock`);
      b.addEventListener("click", () => {
        if (!has) return;
        sfx.click();
        pick(it.id);
        void persist();
        renderStyle();
      });
      el.appendChild(b);
    }
  };
  row($("malletRow"), MALLETS, save.unlocked.mallets, save.selected.mallet, (id) => {
    const m = malletStyle(id);
    return `radial-gradient(circle, ${m.knob} 0 34%, ${m.body} 35% 78%, ${m.rim} 79%)`;
  }, (id) => (save.selected.mallet = id));
  row($("puckRow"), PUCKS, save.unlocked.pucks, save.selected.puck, (id) => {
    const p = puckStyle(id);
    return `radial-gradient(circle, ${p.body} 0 34%, ${p.mark} 35% 44%, ${p.body} 45% 78%, ${p.rim} 79%)`;
  }, (id) => (save.selected.puck = id));
}

// ------------------------------------------------------------------ input

let activePointer: number | null = null;
const isUi = (t: EventTarget | null) => t instanceof Element && !!t.closest("button");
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

function onTap(id: string, fn: () => void): void {
  const el = $(id);
  el.addEventListener("pointerdown", () => el.classList.add("pressed"));
  for (const t of ["pointerup", "pointerleave", "pointercancel"]) el.addEventListener(t, () => el.classList.remove("pressed"));
  el.addEventListener("click", () => {
    if ((el as HTMLButtonElement).disabled) return;
    unlockAudio();
    sfx.click();
    fn();
  });
}

onTap("playBtn", () => void play());
onTap("retryBtn", () => void play());
onTap("overHomeBtn", goHome);
onTap("helpBtn", () => setState("help"));
onTap("helpClose", () => {
  if (!save.flags.seenHelp) {
    save.flags.seenHelp = true;
    void persist();
  }
  setState("home");
});
onTap("styleBtn", () => {
  renderStyle();
  if (!save.flags.seenStyle) {
    save.flags.seenStyle = true;
    void persist();
  }
  $("styleBadge").classList.add("hidden");
  setState("style");
});
onTap("styleClose", () => setState("home"));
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
  if (state === "home" || state === "help" || state === "style") {
    // the demo behind the menus: two bots, kept at one level, silent
    const ev = match.tick(dt);
    if (ev.some((e) => e.t === "levelup")) {
      match.level = 3;
      match.bot.setSkill(botSkill(3));
    }
  } else if (state === "ready") {
    match.tick(dt); // your mallet moves (try it), the puck isn't down yet
    hintT += dt;
    const el = $("dragHint");
    if (hintT > HINT_SHOW && !el.classList.contains("fade")) el.classList.add("fade");
    if (hintT > HINT_SHOW + HINT_FADE) {
      el.classList.add("hidden");
      setState("play");
      handle(match.start());
    }
  } else if (state === "play") {
    handle(match.tick(dt));
  }
  if (flashT >= 0) {
    flashT += dt / 0.6;
    if (flashT >= 1) flashT = -1;
  }
  const playMatch = !demo;
  R.draw({
    T: match.T,
    bot: botChar(match.level),
    mallet: malletStyle(playMatch ? save.selected.mallet : "classic"),
    puck: puckStyle(playMatch ? save.selected.puck : "classic"),
    face,
    drop: match.phase === "drop" ? 1 - match.phaseT / SERVE_DROP : -1,
    flash: flashT,
    flashEnd,
    time: match.time,
  });
  requestAnimationFrame(frame);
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
  newDemo();
  renderHome();
  setState("home");
  requestAnimationFrame(frame);
  const fonts = ['400 16px "Russo One"', '600 16px "Titillium Web"', '700 16px "Titillium Web"', '900 16px "Titillium Web"'].map((f) => document.fonts.load(f).catch(() => []));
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
    GOAL_PAUSE,
    // test builds: bare engine pieces for checks
    Match: DEV_TOOLS ? Match : undefined,
  };
}
void boot();
