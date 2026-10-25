# Puck Rush

A top-down air hockey survival game that plays right inside Snapchat, built as a Snapchat **Web Lens** for the Web Lens Game Challenge.

Work in progress: in testing before release.

## How it plays

- **Drag anywhere** to move your mallet around your half of the table. The mallet follows your finger's movement from where it is, so it never jumps and your thumb never covers it.
- Hit the puck through the **glowing slot at the top**.
- Beat each opponent to face the next: **PIP** and **DASH** need one goal each, then two, three and finally four for **NOVA**, the champion. Dots under the opponent's name show how many you still need, and every new opponent arrives with a VS entrance in their own colour.
- Every goal against you costs a **life**. Lose all 3 and the game is over. Your score is the number of goals you scored.
- After each goal, the puck is served to whoever conceded. A puck jammed between a mallet and a rail shoots back out.
- Score 5, 10 and 20 goals in one game to unlock new mallet and puck designs (Comet, Gold Rush, Galaxy; Neon, Flame, Starburst).

## Snapchat Web Lens APIs

- **Bitmoji:** your 2D Bitmoji rides on your mallet and shows on the game-over card (always the whole image, never cropped). Without one, Rookie, an original character, stands in.
- **Leaderboard:** your best score (goals) is submitted at game over, and on launch if it never got through.
- **Persistent Storage:** best score, stats, unlocked and selected designs, settings and one-time help flags.

## Development

```bash
npm install
npm run dev              # dev server (dev URL flags: ?debug ?god ?autoplay ?bot=N ?lives=N ?fresh ?noface ?standin ?carousel)
npm run build && npm test  # headless end-to-end test of the Lens build
npm run sim              # headless physics, jam, bot-ladder and save-rate checks
node scripts/combos.mjs  # every opponent x mallet x puck on 7 screen sizes (after preview:single)
npm run preview:single   # single-file playable preview (dist-preview/index.html)
npm run zip              # the Lens zip to upload
```

`src/config.ts` holds the `DEBUG` switch. Test builds (dev server and the single-file preview) have a **DEV** switch in the corner: unlock every design, start at any level, endless lives, and score or concede on demand. Dev tools, including that switch, are compiled out of the Lens build.
