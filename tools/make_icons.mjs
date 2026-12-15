/* Renders the home screen icons from site/icons/icon.svg (full-bleed square, star kept inside the maskable safe circle).
   Run after changing the SVG: node tools/make_icons.mjs   (needs Playwright's Chromium, as the tests do)
   - icons/icon-192.png, icons/icon-512.png      manifest "any": rounded corners, transparent outside
   - icons/icon-maskable-512.png                 manifest "maskable": full bleed, Android cuts its own shape
   - apple-touch-icon.png (180)                  iOS: opaque, no transparency, iOS rounds the corners itself */
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SITE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "site");
const svg = fs.readFileSync(path.join(SITE, "icons", "icon.svg"), "utf8");
const OUT = [
  ["icons/icon-192.png", 192, 0.22],
  ["icons/icon-512.png", 512, 0.22],
  ["icons/icon-maskable-512.png", 512, 0],
  ["apple-touch-icon.png", 180, 0],
];
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const [file, size, round] of OUT) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}div{width:${size}px;height:${size}px;overflow:hidden;border-radius:${round * size}px}svg{display:block;width:100%;height:100%}</style><div>${svg}</div>`);
  await page.screenshot({ path: path.join(SITE, file), omitBackground: round > 0 });
  console.log(file, size);
}
await browser.close();
