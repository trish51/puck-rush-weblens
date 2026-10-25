// config.ts — release / debug switch.
//
// DEBUG = false  -> the build players get: no build number, no debug text, no error codes. The
//                  leaderboard line only appears when Snapchat confirms a score ("Leaderboard best: N").
// DEBUG = true   -> test builds: BUILD under the home buttons and every leaderboard / storage step
//                  (errors and Snapchat's replies) on screen.
//
// DEV TOOLS (?debug, ?god, ?autoplay, ?bot=N, ?lives=N, ?standin in the URL) only exist in test
// builds: the dev server (npm run dev) and the single-file preview (vite.preview.config.ts). The Lens
// build (npm run zip) compiles them out (__DEV_TOOLS__ = false), so with DEBUG = false nothing a
// player can do turns dev mode on.
export const DEBUG = false;
export const BUILD = 3;

declare const __DEV_TOOLS__: boolean;
export const DEV_TOOLS = __DEV_TOOLS__;

const params = new URLSearchParams(location.search);
export const debugOn = DEBUG || (DEV_TOOLS && params.has("debug"));

/** Dev URL flags (desktop testing only; Snapchat never passes a query string). */
export const dev = {
  /** ?inset=120  simulate a top safe-area inset of N px. */
  inset: params.get("inset"),
  /** ?carousel  draw Snapchat's Lens-carousel overlay areas on top of the game. */
  carousel: params.has("carousel"),
  /** ?fresh  ignore the saved game (start as a new player). */
  fresh: params.has("fresh"),
  /** ?noface  use the fallback avatar even when a Bitmoji is available (clean screenshots). */
  noface: params.has("noface"),
  /** ?standin  (test builds, desktop) a stand-in "Bitmoji" so the avatar spots can be judged. */
  standin: DEV_TOOLS && params.has("standin"),
  /** ?god  (test builds) the bot's goals don't cost lives. */
  god: DEV_TOOLS && params.has("god"),
  /** ?autoplay  (test builds) your mallet plays itself (recordings, soak tests). */
  autoplay: DEV_TOOLS && params.has("autoplay"),
  /** ?bot=N  (test builds) start against bot level N (1-based). */
  bot: DEV_TOOLS && params.has("bot") ? Math.max(1, Number(params.get("bot")) || 1) : 1,
  /** ?lives=N  (test builds) start with N lives. */
  lives: DEV_TOOLS && params.has("lives") ? Math.max(1, Number(params.get("lives")) || 3) : 3,
  /** ?best=N  (test builds) pretend the best score is N (to look at unlocks). */
  best: DEV_TOOLS && params.has("best") ? Number(params.get("best")) : undefined,
};
