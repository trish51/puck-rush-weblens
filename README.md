<p align="center">
  <img src="docs/icon.png" width="140" alt="Puck Rush icon: a glowing red mallet striking an ice puck toward a neon goal slot" />
</p>

<h1 align="center">Puck Rush</h1>

<p align="center">
  <b>Neon air hockey survival that plays right inside Snapchat.</b><br />
  Built as a Snapchat <b>Web Lens</b> for the Web Lens Game Challenge.
</p>

<p align="center">
  <b><a href="https://www.snapchat.com/lens/3bea59d9e92d49f3b124e475926bf7d9">▶ Play Puck Rush on Snapchat</a></b>
</p>
<p align="center">
  <img src="docs/snapcode.png" width="180" alt="Snapcode for Puck Rush: scan in Snapchat to play" /><br />
  <i>Scan with the Snapchat camera to play.</i>
</p>

<p align="center">
  <img src="docs/preview.gif" width="240" alt="Gameplay: the home screen, PIP's VS entrance, rallies, goals that bring on DASH and RIVET, goals against, and the result screen" />
  <br /><sub><a href="docs/preview.mp4">Watch the full 33-second gameplay video (MP4, 720×1280)</a></sub>
</p>

## How it plays

A top-down air hockey table, you against a line-up of bots. Score through the glowing slot at the top; defend yours at the bottom.

- **Drag anywhere** to move your mallet around your half. It follows your finger's movement from where it already is, so it never jumps across the table and your thumb never covers it.
- **Real puck physics:** your mallet's speed goes into the puck, rails bounce, the puck glides on air with light friction and a top speed, and the simulation runs in small substeps so the puck never passes through anything. A goal only counts through the slot. A puck jammed between a mallet and a rail shoots back out.
- **Survival:** you have **3 lives**, and every goal against you costs one. Your score is the number of goals you score before they run out. After each goal, the puck is served to whoever conceded.
- **Opponents:** beat one to face the next. **PIP** and **DASH** need one goal each, **RIVET** and **BLAZE** two, **FROST**, **VOLT** and **TITAN** three, and **NOVA**, the champion, four. Each one is faster, reads the puck better and reacts sooner, and the later ones bank shots off the rails. Dots under the opponent's name show how many goals you still need, and every opponent arrives with a VS entrance in their own colour.
- **Style:** score 5, 10 and 20 goals in one game to unlock new mallets (Comet, Gold Rush, Galaxy) and pucks (Neon, Flame, Starburst).
- **Bitmoji:** your 2D Bitmoji rides on your mallet and appears on the VS screen, your BEST pill and the result screen, always the whole image and never cropped. Without one, Rookie, an original character, stands in.
- **Leaderboard:** your best score goes to the Lens's Snapchat leaderboard at the end of every game (and on launch if it never got through). The button unlocks once your first score is in.

## Screenshots

| Home | How to play | VS entrance | Rally | Goal |
|:---:|:---:|:---:|:---:|:---:|
| <img src="docs/screens/01-home.png" width="150" alt="Home: the neon sign title, PLAY on the centre spot and four round buttons" /> | <img src="docs/screens/02-how-to-play.png" width="150" alt="How to play: four numbered callouts on the table" /> | <img src="docs/screens/03-vs.png" width="150" alt="VS entrance for PIP, the first opponent" /> | <img src="docs/screens/04-play.png" width="150" alt="A rally: the puck streaking up the table" /> | <img src="docs/screens/05-goal.png" width="150" alt="GOAL! PIP beaten" /> |

| Next opponent | Paused | Game over | Style |
|:---:|:---:|:---:|:---:|
| <img src="docs/screens/06-level-up.png" width="150" alt="VS entrance for DASH, the second opponent" /> | <img src="docs/screens/07-paused.png" width="150" alt="Paused" /> | <img src="docs/screens/08-game-over.png" width="150" alt="Result: score, best, opponents beaten and RETRY" /> | <img src="docs/screens/09-style.png" width="150" alt="Style: choose your mallet and puck" /> |

## Built with

- **TypeScript + Canvas 2D**, bundled with **Vite**. No game engine. The whole Lens is under 300 KB.
- **Snapchat Web Lens API** (`@snap/web-lens-api` 0.1.2) for Bitmoji, the leaderboard and Persistent Storage. Every call fails soft, so the game also runs in a plain browser. One call is in flight at a time, nothing is written before the first storage read answers, and the save is mirrored to `localStorage` for desktop testing.
- **All art drawn in code:** the table, the neon markings, every mallet, puck and opponent emblem, the effects and the icon. Sounds are synthesized with the Web Audio API. Fonts (Bungee, Saira) are bundled.

## Development

```bash
npm install
npm run dev              # dev server (dev URL flags: ?debug ?god ?autoplay ?bot=N ?lives=N ?fresh ?noface ?standin ?carousel)
npm run build && npm test  # headless end-to-end test of the Lens build (add -- --shots to refresh docs/screens)
npm run sim              # headless physics, jam, bot-ladder and save-rate checks
npm run preview:single   # single-file playable preview (dist-preview/index.html)
node scripts/combos.mjs  # every opponent x mallet x puck on 7 screen sizes (after preview:single)
node scripts/make_icon.mjs   # docs/icon.png (after preview:single)
node scripts/record.mjs      # gameplay video and Lens preview clip (after preview:single)
npm run zip              # the Lens zip to upload
```

`src/config.ts` holds the `DEBUG` switch. Test builds (the dev server and the single-file preview) have a **DEV** switch in the corner: unlock every design, start at any level, endless lives, and score or concede on demand. Dev tools, including that switch, are compiled out of the Lens build, and the test checks it.

**Recording:** `scripts/record.mjs` replaces the page's clock (`performance.now`, `requestAnimationFrame`, timers, `Math.random`) and steps it exactly 1/30 s per frame, setting every CSS animation to the same time before each capture. The videos play at the game's real speed however long each capture takes, and the same seed gives the same game every time.

## Project layout

| Path | What's there |
|---|---|
| `src/physics.ts` | The table: substepped puck physics, kinematic mallets, rails, goal slots, jam protection |
| `src/bot.ts`, `src/bots.ts` | The mallet AI and the eight opponents, their skill curve and goal quotas |
| `src/match.ts` | One survival game: lives, goals, levels, serves |
| `src/render.ts` | The table, mallets, puck and effects |
| `src/main.ts` | Game flow, input, HUD, screens, VS entrances, dev mode |
| `src/snap.ts`, `src/save.ts` | Snapchat APIs and the save |
| `src/cosmetics.ts`, `src/avatar.ts`, `src/audio.ts`, `src/icon.ts` | Designs, the Bitmoji and fallback, sounds, the Lens icon |
| `scripts/` | Tests, sims, combination test, zip, icon and video recorders |
