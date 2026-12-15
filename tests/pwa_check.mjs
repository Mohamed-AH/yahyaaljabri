/* Home screen install (PWA + iOS): manifest fields, icon files and sizes, the Apple icon has no transparency, head tags.
   No dependencies. Usage:  node scripts/build.mjs && node tests/pwa_check.mjs   (reads dist/) */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { OFFICIAL_NAME } from "../site/js/core.js";

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
let fails = 0;
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) fails++; };
/* PNG header: width, height, colour type (2 = RGB, 6 = RGBA) */
const png = f => { const b = fs.readFileSync(path.join(DIST, f)); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), type: b[25], sig: b.toString("latin1", 1, 4) }; };

const m = JSON.parse(fs.readFileSync(path.join(DIST, "manifest.webmanifest"), "utf8"));
ok(m.name === OFFICIAL_NAME, "manifest name is the official name");
ok(m.short_name && [...m.short_name].length <= 14, `short_name fits under an icon (${m.short_name})`);
ok(m.lang === "ar" && m.dir === "rtl", "lang ar, dir rtl");
ok(m.display === "standalone" && m.start_url === "/" && m.scope === "/", "standalone, start_url and scope /");
ok(/^#[0-9a-f]{6}$/i.test(m.background_color) && /^#[0-9a-f]{6}$/i.test(m.theme_color), "background and theme colours");
for (const want of [["192x192", "any"], ["512x512", "any"], ["512x512", "maskable"]]) {
  const i = m.icons.find(x => x.sizes === want[0] && x.purpose === want[1] && x.type === "image/png");
  ok(!!i, `icon ${want.join(" ")}`);
  if (i) { const p = png(i.src.slice(1)), n = +want[0].split("x")[0]; ok(p.sig === "PNG" && p.w === n && p.h === n, `${i.src} is a ${n}px PNG`); }
}
const a = png("apple-touch-icon.png");
ok(a.w === 180 && a.h === 180 && a.type === 2, "apple-touch-icon.png is 180px RGB (no alpha)");
for (const i of m.icons) ok(fs.existsSync(path.join(DIST, i.src.slice(1))), `exists ${i.src}`);

const html = fs.readFileSync(path.join(DIST, "index.html"), "utf8");
for (const re of [/<link rel="manifest" href="\/manifest\.webmanifest">/, /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png">/,
  /<meta name="apple-mobile-web-app-capable" content="yes">/, /<meta name="apple-mobile-web-app-title" content="[^"]+">/,
  /<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">/,
  /<meta name="theme-color" content="#[0-9a-f]{6}" media="\(prefers-color-scheme: light\)">/, /<meta name="theme-color" content="#[0-9a-f]{6}" media="\(prefers-color-scheme: dark\)">/])
  ok(re.test(html), "head: " + re.source.replace(/\\/g, "").slice(0, 70));
const hdr = fs.readFileSync(path.join(DIST, "_headers"), "utf8");
ok(/\/manifest\.webmanifest\n  Content-Type: application\/manifest\+json/.test(hdr), "manifest served as application/manifest+json");
console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
