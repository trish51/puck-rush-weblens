// snap.ts — everything that talks to Snapchat (Web Lens API 0.1.2). Every call fails soft:
// the game stays fully playable in a plain browser and on hosts without a capability.
import snapchat from "@snap/web-lens-api";

type Cap = "leaderboards" | "bitmoji" | "storage";
let ready = false;

export async function initSnap(): Promise<void> {
  sniffBridge();
  try {
    await snapchat.init();
  } catch (e) {
    console.warn("[snap] init failed", e);
  }
  ready = true;
  console.log("[snap] stub:", snapchat.isStub, "leaderboards:", has("leaderboards"), "bitmoji:", has("bitmoji"), "storage:", has("storage"));
}

export function has(cap: Cap): boolean {
  return ready && snapchat.isSupported(cap);
}

export function snapInfo(): string {
  return `v${snapchat.version} stub:${snapchat.isStub} lb:${has("leaderboards")} st:${has("storage")} bm:${has("bitmoji")}`;
}

// ---------- one call in flight ----------
// The host bounds how many bridge calls can be in flight (a burst rejects). Every write and every
// leaderboard call goes through this chain, so exactly one is in flight at a time.
let chain: Promise<unknown> = Promise.resolve();
function queued<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

// ---------- storage ----------
// Per the 0.1.2 README: the first read of a session can take seconds; nothing is written until it
// has answered (a write before then replaces the save that is still being read), and if it fails,
// Snapchat saving stays off for the session rather than writing over a save it couldn't read.
// localStorage is kept as a mirror for desktop testing and hosts without storage.

const KEY = "save";
let snapLoaded = false;
export let storageStatus = "not loaded";

export async function loadSave<T>(): Promise<T | null> {
  let local: T | null = null;
  try {
    const raw = localStorage.getItem("puckrush." + KEY);
    local = raw ? (JSON.parse(raw) as T) : null;
  } catch {
    /* ignore */
  }
  // The desktop stub's storage is an in-memory map that's gone on reload: use the local mirror.
  if (!has("storage") || snapchat.isStub) {
    storageStatus = "local only";
    return local;
  }
  try {
    const r = await queued(() => snapchat.storage.get(KEY));
    snapLoaded = true;
    storageStatus = r.found ? "loaded" : "new player";
    return r.found ? (r.value as T) : null;
  } catch (e) {
    storageStatus = "read failed: " + errCode(e);
    console.warn("[snap] storage.get failed", e);
    return local;
  }
}

/** Resolves true once the save lands in Snapchat storage. */
export function writeSave(value: unknown): Promise<boolean> {
  try {
    localStorage.setItem("puckrush." + KEY, JSON.stringify(value));
  } catch {
    /* ignore */
  }
  if (!snapLoaded) return Promise.resolve(false);
  return queued(() => snapchat.storage.set(KEY, value)).then(
    () => {
      storageStatus = "saved";
      return true;
    },
    (e) => {
      storageStatus = "save failed: " + errCode(e);
      console.warn("[snap] storage.set failed", e);
      return false;
    },
  );
}

// ---------- leaderboard ----------
// Lessons from Pocket Racer: the board ranks higher-is-better only (ordering:'ascending' is ignored),
// keeps each player's best-ever value, and needs leaderboardId 'main' (the library adds it).
// Puck Rush submits the best survival score (goals scored before the 3 lives run out, an integer):
// higher is better and only the best-ever value counts.
//
// The wrapper resolves submitScore with only {bestScore} and drops the native payload's own `ok`
// flag, so we also listen to the raw bridge traffic to know what Snapchat actually replied.

interface RawReply { t: number; text: string; ok?: boolean; payload?: Record<string, unknown> }
const raw: RawReply[] = [];
let sniffing = false;

function remember(data: unknown): void {
  try {
    const obj = typeof data === "string" ? JSON.parse(data) : data;
    const payload = (obj && typeof obj === "object" && "payload" in obj ? (obj as { payload: unknown }).payload : obj) as Record<string, unknown> | undefined;
    const ok = obj && typeof obj === "object" && "ok" in obj ? Boolean((obj as { ok: unknown }).ok) : undefined;
    raw.push({ t: Date.now(), text: JSON.stringify(obj).slice(0, 160), ok, payload: payload && typeof payload === "object" ? payload : undefined });
    if (raw.length > 12) raw.shift();
  } catch {
    /* not JSON */
  }
}

function sniffBridge(): void {
  if (sniffing) return;
  sniffing = true;
  const g = window as unknown as {
    snapWebLensBridge?: { addEventListener?: (t: string, f: (e: MessageEvent) => void) => void };
    webkit?: { messageHandlers?: { snapWebLensBridge?: { postMessage: (m: unknown) => unknown } } };
  };
  try {
    g.snapWebLensBridge?.addEventListener?.("message", (e) => remember(e.data)); // Android
  } catch { /* ignore */ }
  try {
    const h = g.webkit?.messageHandlers?.snapWebLensBridge; // iOS: postMessage returns the reply
    if (h) {
      const orig = h.postMessage.bind(h);
      h.postMessage = (m: unknown) => {
        const r = orig(m);
        Promise.resolve(r).then((v) => remember(v), (e) => remember({ ok: false, error: String(e) }));
        return r;
      };
    }
  } catch { /* ignore */ }
}

function lastBoardReply(t0: number): RawReply | undefined {
  for (let i = raw.length - 1; i >= 0; i--) {
    const r = raw[i];
    if (r.t < t0) break;
    const p = r.payload ?? {};
    if ("submittedScore" in p || "newScore" in p || "bestScore" in p || r.ok === false) return r;
  }
  return undefined;
}

export interface SubmitResult {
  ok: boolean;
  error?: string;
  best?: number;
  detail?: string;
}

function errCode(e: unknown): string {
  return (e as Error)?.message || String(e);
}

async function trySubmit(score: number): Promise<SubmitResult> {
  const t0 = Date.now();
  try {
    const r = await queued(() => snapchat.leaderboards.submitScore({ score }));
    await new Promise((res) => setTimeout(res, 30)); // let the sniffer see the reply
    const rep = lastBoardReply(t0);
    console.log("[snap] submitScore", score, "->", r, rep?.text);
    if (rep?.payload?.ok === false) return { ok: false, error: "REFUSED", detail: rep.text };
    return { ok: true, best: r.bestScore, detail: rep?.text };
  } catch (e) {
    console.warn("[snap] submitScore failed", e);
    return { ok: false, error: errCode(e), detail: lastBoardReply(t0)?.text };
  }
}

/** Submits the player's best survival score (goals). One retry. Never throws. */
export async function submitBest(total: number): Promise<SubmitResult> {
  if (!has("leaderboards")) return { ok: false, error: "UNSUPPORTED" };
  const score = Math.max(0, Math.round(total));
  const res = await trySubmit(score);
  if (res.ok) return res;
  await new Promise((r) => setTimeout(r, 800));
  return trySubmit(score);
}

/** Opens Snapchat's native leaderboard panel, (re)submitting the best first so it has data. */
export async function showLeaderboard(total: number): Promise<SubmitResult> {
  if (!has("leaderboards")) return { ok: false, error: "UNSUPPORTED" };
  const sub = total > 0 ? await submitBest(total) : { ok: true };
  try {
    await queued(() => snapchat.leaderboards.show());
    return sub;
  } catch (e) {
    console.warn("[snap] leaderboard show failed", e);
    return { ...sub, ok: false, error: sub.ok ? "SHOW_" + errCode(e) : sub.error };
  }
}

// ---------- Bitmoji ----------

/** The player's 2D Bitmoji as a loaded <img>, or null (no capability, no avatar, any failure). */
export async function loadBitmoji(): Promise<HTMLImageElement | null> {
  // The desktop stub's avatar is a 1x1 placeholder: show the fallback avatar instead.
  if (!has("bitmoji") || snapchat.isStub) return null;
  try {
    const { hasAvatar } = await snapchat.bitmoji.getAvatarInfo();
    if (!hasAvatar) return null;
    const { url } = await snapchat.bitmoji.get2DAvatar({ size: "large" });
    // The URL expires after ~5 minutes: load it into an <img> now and keep the element.
    return await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  } catch (e) {
    console.warn("[snap] bitmoji failed", e);
    return null;
  }
}

export const isStub = (): boolean => snapchat.isStub;
