/* POST /contact: the «تواصل معنا» form (/contact/). Sends the message as an email through Cloudflare Email Routing
   (send_email binding CONTACT in wrangler.jsonc) to the owner's verified inbox (secret CONTACT_TO), with Reply-To set to the
   visitor, so answering is a plain reply. Setup: docs/contact-form.md.
   Spam: a hidden field (website) and a minimum fill time (t, set by app.js) are silently "accepted"; the rate-limit binding
   CONTACT_RL (when present) allows a few messages a minute per IP; links in the name or subject are refused (spam put them there).
   Cloudflare Turnstile is on once both TURNSTILE_SITEKEY (variable) and TURNSTILE_SECRET (secret) are set: GET /contact?cfg gives
   app.js the site key, and every message must then carry a token that siteverify accepts (so the form needs JavaScript). */
export const FROM = "form@yaljabri.com";   // any address on the Email Routing domain; it needs no mailbox
export const LIMITS = { name: 80, email: 200, subject: 150, message: 5000, minMessage: 10, minMs: 3000 };
const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f‎‏‪-‮⁦-⁩]/g;
/* a web address: a scheme, www., or a name.tld followed by / or a common spam TLD */
export const LINK = /(?:[a-z][a-z0-9+.-]*:\/\/|www\.|[a-z0-9-]\.[a-z]{2,}\/|\b[a-z0-9-]+\.(?:com|net|org|info|biz|ru|xyz|top|site|online|shop|store|link|click|io|co|me|ly|gl|cc|tk|su|pro)\b)/i;
export const TURNSTILE_VERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
export const turnstileKey = env => (env.TURNSTILE_SECRET && env.TURNSTILE_SITEKEY ? String(env.TURNSTILE_SITEKEY) : "");
export const EMAIL = /^[^\s@<>()",;:\\[\]]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,}$/i;

/* one line (headers, name): no CR/LF, control or direction characters */
const line = (s, n) => String(s || "").replace(CTRL, "").replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
/* the message body keeps its line breaks */
const text = (s, n) => String(s || "").replace(/\r\n?/g, "\n").replace(CTRL, "").replace(/\n{4,}/g, "\n\n\n").trim().slice(0, n);

export function validate(f) {
  const v = { name: line(f.name, LIMITS.name), email: line(f.email, LIMITS.email).toLowerCase(), subject: line(f.subject, LIMITS.subject), message: text(f.message, LIMITS.message) };
  if (!v.name) return { error: "name" };
  if (LINK.test(v.name) || LINK.test(v.subject)) return { error: "link" };
  if (!EMAIL.test(v.email)) return { error: "email" };
  if (v.message.length < LIMITS.minMessage) return { error: "message" };
  return { v };
}

const b64 = s => { const u = new TextEncoder().encode(s); let bin = ""; for (const c of u) bin += String.fromCharCode(c); return btoa(bin); };
const word = s => `=?UTF-8?B?${b64(s)}?=`;   // RFC 2047 encoded word (Arabic names and subjects)
export function mime({ v, to, from = FROM, id = crypto.randomUUID(), date = new Date(), ip = "" }) {
  const subject = "رسالة من الموقع: " + (v.subject || v.name);
  const body = `${v.message}\n\n——\nالاسم: ${v.name}\nالبريد: ${v.email}\n${v.subject ? `الموضوع: ${v.subject}\n` : ""}أُرسلت من نموذج التواصل في yaljabri.com${ip ? ` (IP ${ip})` : ""}\nللرد: أجب على هذه الرسالة مباشرة.\n`;
  return [`From: ${word("نموذج التواصل، الموقع الرسمي")} <${from}>`, `To: <${to}>`, `Reply-To: ${word(v.name)} <${v.email}>`, `Subject: ${word(subject)}`,
    `Message-ID: <${id}@yaljabri.com>`, `Date: ${date.toUTCString()}`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64", "", b64(body).replace(/.{76}/g, "$&\r\n"), ""].join("\r\n");
}

async function fields(req) {
  const type = req.headers.get("content-type") || "";
  if (type.startsWith("application/json")) { const j = await req.json(); return j && typeof j === "object" ? j : {}; }
  if (type.startsWith("application/x-www-form-urlencoded") || type.startsWith("multipart/form-data")) return Object.fromEntries((await req.formData()).entries());
  return {};
}

/* JS (fetch, Accept: application/json) gets JSON; a plain form post is sent to /contact/sent/ or /contact/error/ */
const answer = (req, ok, error = "", detail = "") => (req.headers.get("accept") || "").includes("application/json")
  ? new Response(JSON.stringify(ok ? { ok } : { ok, error, ...(detail ? { detail } : {}) }), { status: ok ? 200 : error === "busy" ? 429 : 400, headers: { "content-type": "application/json", "cache-control": "no-store" } })
  : new Response(null, { status: 303, headers: { location: ok ? "/contact/sent/" : `/contact/error/?e=${encodeURIComponent(error)}`, "cache-control": "no-store" } });

/* Turnstile's answer for this token: true only when Cloudflare says success */
async function human(token, env, ip, fetchFn) {
  if (!token || typeof token !== "string" || token.length > 2048) return false;
  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token }); if (ip) body.set("remoteip", ip);
  try { const r = await fetchFn(TURNSTILE_VERIFY, { method: "POST", body }); const j = await r.json(); return !!(j && j.success === true); }
  catch (e) { console.log("contact: siteverify failed: " + String((e && e.message) || e).slice(0, 120)); return false; }
}

export async function contact(req, env, { now = Date.now(), Message, fetch: fetchFn = fetch } = {}) {
  if (req.method === "GET" && new URL(req.url).searchParams.has("cfg"))   // app.js asks whether to show the Turnstile widget
    return new Response(JSON.stringify({ turnstile: turnstileKey(env) }), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  const url = new URL(req.url), origin = req.headers.get("origin");
  if (origin && origin !== url.origin) return new Response("forbidden", { status: 403 });
  if (+(req.headers.get("content-length") || 0) > 20000) return answer(req, false, "size");
  if (!env.CONTACT || !env.CONTACT_TO) { console.log("contact: CONTACT binding or CONTACT_TO secret missing"); return answer(req, false, "off", !env.CONTACT ? "no CONTACT binding" : "no CONTACT_TO secret"); }
  let f; try { f = await fields(req); } catch { return answer(req, false, "bad"); }
  if (f.website) return answer(req, true);                                          // the hidden field: a bot
  const t = +f.t; if (t && now - t < LIMITS.minMs) return answer(req, true);       // filled in under 3 seconds: a bot
  const { v, error } = validate(f); if (error) return answer(req, false, error);
  const ip = req.headers.get("cf-connecting-ip") || "";
  if (env.CONTACT_RL) { try { if (!(await env.CONTACT_RL.limit({ key: ip || "none" })).success) return answer(req, false, "busy"); } catch {} }
  if (turnstileKey(env) && !(await human(f["cf-turnstile-response"], env, ip, fetchFn))) return answer(req, false, "captcha");
  try {
    const EM = Message || (await import("cloudflare:email")).EmailMessage;
    await env.CONTACT.send(new EM(FROM, env.CONTACT_TO, mime({ v, to: env.CONTACT_TO, ip })));
  } catch (e) {   // Cloudflare's reason (e.g. an unverified destination) is shown as a short code so the owner can fix the setup
    const why = String((e && e.message) || e).replace(/[^\w .:@()-]/g, " ").slice(0, 160);
    console.log("contact: send failed: " + why); return answer(req, false, "send", why);
  }
  return answer(req, true);
}
