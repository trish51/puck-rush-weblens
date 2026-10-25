// make_icon.mjs — renders the 512x512 Lens icon (no text) from the preview build.
//   npm run preview:single && node scripts/make_icon.mjs        -> docs/icon.png
// Set CHROME_PATH to use a system Chrome instead of Playwright's own.
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const page = await browser.newPage();
await page.goto("file://" + path.resolve("dist-preview/index.html") + "?fresh");
await page.waitForFunction(() => window.__pr?.ready === true);
const data = await page.evaluate(async () => {
  const cv = document.createElement("canvas");
  await window.__pr.icon(cv);
  return cv.toDataURL("image/png");
});
fs.mkdirSync("docs", { recursive: true });
fs.writeFileSync("docs/icon.png", Buffer.from(data.split(",")[1], "base64"));
console.log("docs/icon.png");
await browser.close();
