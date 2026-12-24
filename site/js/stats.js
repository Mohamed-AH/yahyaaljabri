/* Anonymous visit counting (docs/stats.md). Events wait in memory and go to our own Worker (POST /e) in one small batch when
   the visitor leaves or hides the page, or after 20 events. No cookies, no visitor id: the only things kept in this browser are
   the date of its last visit (so the first batch of a day can say "first visit today") and nothing else. Nothing is sent when the
   browser asks not to be tracked (Do Not Track / Global Privacy Control). Search text is cleaned by cleanQuery() before it gets here. */
const nav = typeof navigator === "object" ? navigator : {};
export const OFF = nav.doNotTrack === "1" || nav.globalPrivacyControl === true || typeof nav.sendBeacon !== "function";
const MAX = 20;
const q = [];
let ctx = null;   // once per page load: referrer site, first visit today, installed app or browser

function context() {
  let r = "";
  try { const u = new URL(document.referrer); if (u.hostname !== location.hostname) r = u.hostname.slice(0, 60); } catch {}
  let n = 0;
  try {
    const day = new Date().toISOString().slice(0, 10);
    if (localStorage.getItem("seen") !== day) { localStorage.setItem("seen", day); n = 1; }
  } catch {}
  const a = matchMedia("(display-mode: standalone)").matches || nav.standalone === true ? 1 : 0;
  return { r, n, a };
}

/* k: event kind, i: lesson / series id or path, d: detail (text), v: number */
export function track(k, i = "", d = "", v = 0) {
  if (OFF) return;
  q.push({ k, i: String(i).slice(0, 100), d: String(d).slice(0, 60), v: Math.max(0, Math.round(+v || 0)) });
  if (q.length >= MAX) flush();
}

export function flush() {
  beforeFlush.forEach(f => f());
  if (OFF || !q.length) return;
  if (!ctx) ctx = context();
  const t = document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme:dark)").matches ? "dark" : "light");
  const body = JSON.stringify({ ...ctx, t, ev: q.splice(0, MAX) });
  ctx = { r: "", n: 0, a: ctx.a };   // the referrer and "first today" go with the first batch only
  try { nav.sendBeacon("/e", new Blob([body], { type: "text/plain" })); } catch {}
  if (q.length) flush();
}

/* app.js adds the listening time heard so far just before a batch goes */
const beforeFlush = [];
export const onFlush = f => beforeFlush.push(f);

if (!OFF) {
  addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
}
