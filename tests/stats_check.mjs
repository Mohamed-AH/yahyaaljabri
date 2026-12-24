// Anonymous visit counting: the Worker side (POST /e, worker/stats.js, downloads and contact counted in worker/index.js) against a
// fake Analytics Engine binding, then the browser side (site/js/stats.js + app.js) against a built site, catching the batches.
//   MEDIA_JSON=tests/fixtures/media.json node scripts/build.mjs && (cd dist && python3 -m http.server 8000) &
//   node tests/stats_check.mjs http://localhost:8000        (without a URL only the Worker part runs)
import w from "../worker/index.js";
import { clean, refSite, device, isBot, events } from "../worker/stats.js";
let ok = 0, bad = 0;
const t = (n, c, info = "") => c ? ok++ : (bad++, console.log("  FAIL:", n, info));
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 15_8 like Mac OS X) AppleWebKit/605.1.15 Version/15.6 Mobile/15E148 Safari/604.1";
const pts = [], env = { STATS: { writeDataPoint: p => pts.push(p) }, ASSETS: { fetch: r => new Response("asset") },
  MEDIA: { get: async k => k === "audio/2137b5d426dbcd69.m4a" ? { body: "AUDIO", size: 5 } : null } };
const post = (body, h = {}, e = env) => { const r = new Request("https://yaljabri.com/e", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { "user-agent": UA, ...h } });
  Object.defineProperty(r, "cf", { value: { country: "SA" } }); return w.fetch(r, e); };

/* ── Worker ── */
let r = await post({ r: "web.telegram.org", n: 1, a: 1, t: "dark", ev: [
  { k: "v", i: "/lesson/jabiri-18/" }, { k: "p", i: "jabiri-18", d: "next" }, { k: "m", i: "jabiri-18", v: 50 }, { k: "h", i: "jabiri-18", v: 93.6 },
  { k: "s", i: "site", d: "  التوحيد\u202e <b>", v: 12 }, { k: "sh", i: "jabiri-18" }, { k: "x", i: "jabiri-18", v: 4 },
  { k: "zz", i: "a" }, { k: "v", i: "javascript:alert(1)" }, { k: "m", i: "jabiri-18", v: 33 }, { k: "p", i: "../x" }, { k: "s", i: "site", d: "" }] });
t("204 for a batch", r.status === 204);
t("only valid events kept", pts.length === 7, pts.length);
const [v, p, m, h, s, sh, x] = pts;
t("layout: index + 8 blobs + 2 doubles", v.indexes[0] === "v" && v.blobs.length === 8 && v.doubles.length === 2);
t("shared fields", v.blobs.slice(3).join() === "SA,phone,telegram,app,dark", v.blobs.join());
t("first-today on the first event only", v.doubles[1] === 1 && p.doubles[1] === 0);
t("play from the queue", p.blobs[1] === "jabiri-18" && p.blobs[2] === "next");
t("mark + seconds", m.doubles[0] === 50 && h.doubles[0] === 94);
t("search text cleaned", s.blobs[2] === "التوحيد b" && s.doubles[0] === 12, JSON.stringify(s.blobs[2]));
t("share + error", sh.blobs[0] === "sh" && x.doubles[0] === 4);
t("no IP or user agent stored", !JSON.stringify(pts).includes("iPhone") && !JSON.stringify(pts).includes("Mozilla"));
pts.length = 0;
await post({ ev: [{ k: "s", i: "site", d: "مفتاح دار السعادة", v: 0 }] }, {}, { ...env, STATS_SEARCH: "off" });
t("STATS_SEARCH=off drops the text, keeps the count", pts.length === 1 && pts[0].blobs[2] === "" && pts[0].blobs[0] === "s");
pts.length = 0;
t("bad JSON 400", (await post("{x")).status === 400 && (await post({ ev: 3 })).status === 400);
t("too big 413", (await post("x".repeat(9000))).status === 413);
t("other origin 403", (await post({ ev: [] }, { origin: "https://evil.test" })).status === 403);
t("GET 405", (await w.fetch(new Request("https://yaljabri.com/e"), env)).status === 405);
await post({ ev: [{ k: "v", i: "/" }] }, { "user-agent": "Googlebot/2.1" }); t("bots not counted", pts.length === 0);
t("no binding: accepted, nothing written", (await events(new Request("https://x/e", { method: "POST", body: '{"ev":[{"k":"v","i":"/"}]}', headers: { "user-agent": UA } }), {})).status === 204);
let limited = 0; await post({ ev: [{ k: "v", i: "/" }] }, {}, { ...env, STATS_RL: { limit: async () => (limited++, { success: false }) } });
t("rate limit: dropped quietly", limited === 1 && pts.length === 0);
t("referrer names", refSite("t.me") === "telegram" && refSite("www.google.com.sa") === "google" && refSite("l.facebook.com") === "facebook"
  && refSite("wa.me") === "whatsapp" && refSite("evil-t.me.example") === "other" && refSite("") === "");
t("devices", device(UA) === "phone" && device("Mozilla/5.0 (iPad; CPU OS 15_0)") === "tablet" && device("Mozilla/5.0 (Windows NT 10.0)") === "computer");
t("bot filter", isBot("") && isBot("TelegramBot (like TwitterBot)") && !isBot(UA));
t("404 path kept as a path", clean({ k: "v", i: "/old/page.html", d: "404" })?.join() === "/old/page.html,404,0");
const dl = new Request("https://yaljabri.com/dl/2137b5d426dbcd69?n=x", { headers: { "user-agent": UA } });
r = await w.fetch(dl, env); t("download served and counted by file", r.status === 200 && pts.length === 1 && pts[0].blobs[0] === "dl" && pts[0].blobs[1] === "2137b5d426dbcd69");
pts.length = 0;
const fs = await import("node:fs"), wr = fs.readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
t("wrangler: /e runs in the Worker, binding + rate limit", wr.includes('"/e"]') && wr.includes('"binding": "STATS"') && wr.includes('"STATS_RL"') && wr.includes('"STATS_SEARCH": "on"'));

/* ── Browser ── */
const B = process.argv[2]?.replace(/\/$/, "");
if (B) {
  const { chromium } = await import("playwright");
  const TONE = fs.readFileSync(new URL("./fixtures/tone.ogg", import.meta.url));
  const b = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const run = async (extra = {}) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, permissions: ["clipboard-read", "clipboard-write"], ...extra }), got = [], errs = [];
    await ctx.route("https://media.test/**", r => r.fulfill({ status: 200, contentType: "audio/ogg", body: TONE, headers: { "Accept-Ranges": "none" } }));
    await ctx.route(B + "/e", r => { got.push(JSON.parse(r.request().postData())); r.fulfill({ status: 204 }); });
    const pg = await ctx.newPage();
    pg.on("response", r => r.status() >= 400 && process.env.DEBUG && console.log(r.status(), r.url()));
    pg.on("pageerror", e => errs.push(e.message)); pg.on("console", m => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errs.push(m.text()));   // (the 24-hour card script is not in dist/ here)
    return { ctx, pg, got, errs, ev: () => got.flatMap(x => x.ev) };
  };
  const hide = pg => pg.evaluate(() => { Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); delete document.visibilityState; });
  let c = await run();
  await c.pg.goto(B + "/"); await c.pg.waitForTimeout(800);
  await c.pg.locator('#app a[href^="/series/"]').first().click(); await c.pg.waitForTimeout(500);
  await hide(c.pg); await c.pg.waitForTimeout(200);   // (beacons sent while a page unloads don't reach Playwright's route, so each page is hidden first)
  await c.pg.goto(B + "/search/"); await c.pg.waitForTimeout(600);
  await c.pg.fill("#q", "التوحيد"); await c.pg.waitForTimeout(3000);
  await c.pg.fill("#q", "كلمة لا توجد ابدا"); await c.pg.waitForTimeout(400);
  await hide(c.pg); await c.pg.waitForTimeout(300);
  let ev = c.ev();
  t("nothing sent while the page is in use", c.got.length >= 1);
  t("page views", ev.filter(e => e.k === "v").map(e => e.i).join(" ").startsWith("/ /series/"), JSON.stringify(ev));
  t("finished search counted once, the last one on leaving", ev.filter(e => e.k === "s").map(e => e.d).join("|") === "التوحيد|كلمة لا توجد ابدا", JSON.stringify(ev.filter(e => e.k === "s")));
  t("no-result search has v 0", ev.find(e => e.d === "كلمة لا توجد ابدا")?.v === 0);
  t("first batch says first visit today", c.got[0].n === 1 && c.got[0].a === 0 && c.got.slice(1).every(x => !x.n));
  t("no extra keys in a batch", c.got.every(x => Object.keys(x).sort().join() === "a,ev,n,r,t"));
  await c.pg.evaluate(() => { history.pushState(null, "", "/no/such/page/"); dispatchEvent(new PopStateEvent("popstate")); }); await c.pg.waitForTimeout(300); await hide(c.pg); await c.pg.waitForTimeout(200);
  t("404 counted with its path", c.ev().some(e => e.k === "v" && e.d === "404" && e.i === "/no/such/page/"), JSON.stringify(c.ev().slice(-2)));
  // listening: play, marks, seconds heard
  await c.pg.goto(B + "/lesson/jabiri-2236/"); await c.pg.waitForTimeout(1000);
  await c.pg.evaluate(() => Object.defineProperty(document.getElementById("d-aud"), "duration", { get: () => 12 }));   // the test server sends no byte ranges, so the browser can't tell
  await c.pg.click("#lp-play"); await c.pg.waitForTimeout(3500);
  await c.pg.evaluate(() => { document.getElementById("d-aud").currentTime = 6.5; }); await c.pg.waitForTimeout(1500);
  await hide(c.pg); await c.pg.waitForTimeout(300);
  ev = c.ev().filter(e => e.i === "jabiri-2236");
  t("play counted once", ev.filter(e => e.k === "p").length === 1, JSON.stringify(ev));
  t("25 and 50% marks", ev.filter(e => e.k === "m").map(e => e.v).join() === "25,50", JSON.stringify(ev));
  const sec = ev.filter(e => e.k === "h").reduce((a, e) => a + e.v, 0);
  t("seconds heard, seek not counted", sec >= 3 && sec <= 6, sec);
  await c.pg.click("#share").catch(() => {}); await hide(c.pg); await c.pg.waitForTimeout(200);
  t("share counted", c.ev().some(e => e.k === "sh" && e.i === "jabiri-2236"));
  t("no console errors", !c.errs.length, c.errs.join(" | "));
  await c.ctx.close();
  // the next day's first visit only once; Do Not Track / GPC: nothing sent
  c = await run(); await c.pg.goto(B + "/"); await c.pg.waitForTimeout(600); await hide(c.pg); await c.pg.waitForTimeout(200); await c.pg.reload(); await c.pg.waitForTimeout(600); await hide(c.pg); await c.pg.waitForTimeout(200);
  t("first visit today only once per day", c.got.filter(x => x.n).length === 1, JSON.stringify(c.got.map(x => x.n)));
  await c.ctx.close();
  c = await run(); await c.ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { get: () => true }));
  await c.pg.goto(B + "/search/?q=x"); await c.pg.waitForTimeout(3000); await hide(c.pg); await c.pg.waitForTimeout(300);
  t("Global Privacy Control: nothing sent", c.got.length === 0);
  t("footer says so", (await c.pg.locator(".foot-stats").textContent()).includes("لا يُعرِّف بأحد"));
  await c.ctx.close(); await b.close();
}
console.log(`stats_check: ${ok} ok, ${bad} failed`);
process.exit(bad ? 1 : 0);
