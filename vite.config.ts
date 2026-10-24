import { defineConfig } from "vite";

// base './' = every asset path is relative (required by Web Lenses; absolute paths = blank screen)
export default defineConfig(({ command }) => ({
  base: "./",
  // dev tools (?debug, ?god, ?autoplay, ?bot=N) only on the dev server; compiled out of the Lens build
  define: { __DEV_TOOLS__: JSON.stringify(command === "serve") },
  build: {
    outDir: "dist",
    assetsInlineLimit: 0, // keep index.html thin (1 MB limit)
    target: "es2020",
  },
}));
