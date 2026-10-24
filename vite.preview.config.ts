// vite.preview.config.ts — a single-file build (everything inlined into one HTML file) for sharing a
// playable preview outside Snapchat. Not the Lens build: `npm run zip` stays the one to upload.
//   npx vite build --config vite.preview.config.ts
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig({
  base: "./",
  plugins: [viteSingleFile()],
  define: { __DEV_TOOLS__: "true" }, // the preview keeps the Dev mode toggle
  build: { outDir: "dist-preview", target: "es2020", assetsInlineLimit: 100_000_000 },
});
