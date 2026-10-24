# Puck Rush

A top-down air hockey survival game that plays right inside Snapchat, built as a Snapchat **Web Lens** for the Web Lens Game Challenge.

Work in progress: the gameplay is in, the look comes next.

## How it plays

- **Drag anywhere** to move your mallet around your half of the table.
- Hit the puck through the **slot at the top**. Every goal levels the bot up: a new character takes over, faster, sharper and quicker to react.
- Every goal against you costs a **life**. Lose all 3 and the game is over. Your score is the number of goals you scored.
- After each goal, the puck is served to whoever conceded.
- Score 5, 10 and 20 goals in one game to unlock new mallet and puck designs.

## Snapchat Web Lens APIs

- **Bitmoji:** your 2D Bitmoji rides on your mallet and shows on the game-over card (always the whole image, never cropped). Without one, Rookie, an original character, stands in.
- **Leaderboard:** your best score (goals) is submitted at game over, and on launch if it never got through.
- **Persistent Storage:** best score, stats, unlocked and selected designs, settings and one-time help flags.

## Development

```bash
npm install
npm run dev              # dev server (dev URL flags: ?debug ?god ?autoplay ?bot=N ?lives=N ?fresh ?noface ?standin ?carousel)
npm run build && npm test  # headless end-to-end test of the Lens build
npm run sim              # headless physics and bot-ladder checks
npm run preview:single   # single-file playable preview (dist-preview/index.html)
npm run zip              # the Lens zip to upload
```

`src/config.ts` holds the `DEBUG` switch. Dev tools are compiled out of the Lens build.
