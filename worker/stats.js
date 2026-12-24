/* POST /e: anonymous visit counting (site/js/stats.js sends the batches; docs/stats.md). Each event becomes one data point in
   Workers Analytics Engine (binding STATS, dataset yaljabri_events, kept 3 months). Nothing that identifies a visitor is kept:
   no IP address, no user agent, no cookie, no id. Country comes from Cloudflare, the device is reduced to phone / tablet /
   computer, the referrer to a site name. Without the STATS binding (previews, tests) the batch is read, checked and dropped.

   Data point layout (the SQL on the stats page relies on it, keep it stable):
     index1  event kind
     blob1 kind   blob2 item (lesson id, series id, "site" or a path)   blob3 detail (search text, "next", "404")
     blob4 country   blob5 device   blob6 referrer site   blob7 "app" | "web"   blob8 theme
     double1 value (seconds heard, % mark, results found, error code)   double2 1 on a browser's first batch of the day
   Kinds: v page view, p play, m listening mark (25/50/90), h seconds heard, s search, sh share, x audio error,
          dl download and c contact form (both written by the Worker itself, see index.js). */
export const KINDS = ["v", "p", "m", "h", "s", "sh", "x"];
const ID = /^[A-Za-z0-9_-]{1,60}$/, PATH = /^\/[A-Za-z0-9_\-/.%]{0,99}$/;
const CTRL = /[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069<>]/g;
const MAX_BODY = 8000, MAX_EVENTS = 20;

/* referrer host -> site name; anything else is "other" (the host itself is not kept) */
const REF = [["telegram", /(^|\.)(t\.me|telegram\.(org|me))$/], ["whatsapp", /(^|\.)(whatsapp\.(com|net)|wa\.me)$/],
  ["youtube", /(^|\.)(youtube\.com|youtu\.be)$/], ["google", /(^|\.)google\.[a-z.]+$/], ["bing", /(^|\.)bing\.com$/],
  ["facebook", /(^|\.)(facebook\.com|fb\.com|fb\.me)$/], ["x", /(^|\.)(twitter\.com|x\.com|t\.co)$/],
  ["instagram", /(^|\.)instagram\.com$/], ["yandex", /(^|\.)yandex\.[a-z.]+$/], ["duckduckgo", /(^|\.)duckduckgo\.com$/],
  ["linkfly", /(^|\.)linkfly\.to$/], ["darsjeddah", /(^|\.)darsjeddah\.com$/]];
export const refSite = h => { h = String(h || "").toLowerCase(); if (!h) return ""; for (const [n, re] of REF) if (re.test(h)) return n; return "other"; };
export const device = ua => /iPad|Tablet|Tab\b|PlayBook|Silk/i.test(ua) ? "tablet" : /Mobi|Android|iPhone|iPod/i.test(ua) ? "phone" : "computer";
export const isBot = ua => !ua || /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|whatsapp|telegram/i.test(ua);
const text = s => String(s || "").replace(CTRL, "").replace(/\s+/g, " ").trim().slice(0, 60);

/* one event from the browser -> [item, detail, value], or null when it isn't one we count */
export function clean(e, keepSearch = true) {
  if (!e || typeof e !== "object" || !KINDS.includes(e.k)) return null;
  const i = String(e.i || ""), v = Math.min(1e6, Math.max(0, Math.round(+e.v || 0)));
  if (e.k === "v") return PATH.test(i) && !i.includes("..") ? [i, e.d === "404" ? "404" : "", 0] : null;
  if (e.k === "s") { const q = text(e.d); return q && ID.test(i) ? [i, keepSearch ? q : "", Math.min(v, 1e5)] : null; }
  if (e.k === "sh") return ID.test(i) || PATH.test(i) ? [i, "", 0] : null;
  if (!ID.test(i)) return null;
  if (e.k === "p") return [i, e.d === "next" ? "next" : "", 0];
  if (e.k === "m") return [25, 50, 90].includes(v) ? [i, "", v] : null;
  if (e.k === "h") return v ? [i, "", Math.min(v, 6 * 3600)] : null;
  return [i, "", Math.min(v, 10)];   // x: MediaError code
}

/* the fields every event of a request shares */
export function shared(req) {
  const ua = req.headers.get("user-agent") || "";
  return { country: /^[A-Z]{2}$/.test(req.cf?.country || "") ? req.cf.country : "XX", device: device(ua) };
}

export function point(kind, [item, detail, value], s, b = {}) {
  return { indexes: [kind], blobs: [kind, item, detail, s.country, s.device, refSite(b.r), b.a ? "app" : "web", b.t === "dark" ? "dark" : "light"],
    doubles: [value, b.n ? 1 : 0] };
}

/* a count written by the Worker itself (downloads, contact form); never fails the request it belongs to */
export function log(env, req, kind, item, detail = "", value = 0) {
  try { if (env.STATS && !isBot(req.headers.get("user-agent"))) env.STATS.writeDataPoint(point(kind, [item, detail, value], shared(req))); } catch {}
}

const none = () => new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
export async function events(req, env) {
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  if (+(req.headers.get("content-length") || 0) > MAX_BODY) return new Response(null, { status: 413 });
  const ua = req.headers.get("user-agent") || "";
  const o = req.headers.get("origin"); if (o && o !== new URL(req.url).origin) return new Response(null, { status: 403 });
  if (isBot(ua)) return none();
  if (env.STATS_RL) { try { const { success } = await env.STATS_RL.limit({ key: req.headers.get("cf-connecting-ip") || "x" }); if (!success) return none(); } catch {} }
  let b; try { const t = await req.text(); if (t.length > MAX_BODY) return new Response(null, { status: 413 }); b = JSON.parse(t); } catch { return new Response(null, { status: 400 }); }
  if (!b || !Array.isArray(b.ev)) return new Response(null, { status: 400 });
  const s = shared(req), keep = env.STATS_SEARCH !== "off";
  let first = !!b.n;   // "first visit today" is counted once, on the batch's first event
  const pts = b.ev.slice(0, MAX_EVENTS).map(e => { const c = clean(e, keep); if (!c) return null; const p = point(e.k, c, s, { ...b, n: first }); first = false; return p; }).filter(Boolean);
  if (env.STATS) for (const p of pts) { try { env.STATS.writeDataPoint(p); } catch {} }
  return none();
}
