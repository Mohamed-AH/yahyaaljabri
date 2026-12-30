/* worker/contact.js (POST /contact, the contact form) against fake send_email + rate-limit bindings.   Usage: node tests/contact_check.mjs */
import w from "../worker/index.js";
import { contact, mime, validate } from "../worker/contact.js";
let bad = 0; const t = (n, c) => { if (!c) bad++; console.log(c ? "ok  " : "FAIL", n); };
const sent = [];
class Message { constructor(from, to, raw) { Object.assign(this, { from, to, raw }); } }
const env = { CONTACT_TO: "owner@example.org", CONTACT: { send: async m => sent.push(m) }, ASSETS: { fetch: r => new Response("asset " + new URL(r.url).pathname) } };
const form = (o, h = {}) => new Request("https://yaljabri.com/contact", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: "https://yaljabri.com", ...h }, body: new URLSearchParams(o) });
const good = { name: "عبد الله", email: "Visitor@Example.com", subject: "سؤال", message: "السلام عليكم، عندي سؤال عن درس الأمس.", t: String(Date.now() - 10000) };
const json = { accept: "application/json" };

let r = await contact(form(good, json), env, { Message }); t("valid -> 200 ok", r.status === 200 && (await r.json()).ok === true && sent.length === 1);
const m = sent[0], raw = m.raw;
t("from / to", m.from === "form@yaljabri.com" && m.to === "owner@example.org" && raw.includes("To: <owner@example.org>"));
t("reply-to the visitor (lower-cased)", /Reply-To: =\?UTF-8\?B\?[^?]+\?= <visitor@example.com>/.test(raw));
const body = new TextDecoder().decode(Uint8Array.from(atob(raw.split("\r\n\r\n")[1].replace(/\r\n/g, "")), c => c.charCodeAt(0)));
t("utf-8 body keeps the message", body.startsWith(good.message) && body.includes("الاسم: عبد الله"));
t("subject encoded", /Subject: =\?UTF-8\?B\?/.test(raw) && !/[؀-ۿ]/.test(raw.split("\r\n\r\n")[0]));

r = await contact(form(good), env, { Message }); t("no JS -> 303 /contact/sent/", r.status === 303 && r.headers.get("location") === "/contact/sent/");
r = await contact(form({ ...good, email: "x@y" }), env, { Message }); t("bad email -> /contact/error/?e=email", r.headers.get("location") === "/contact/error/?e=email");
r = await contact(form({ ...good, email: "a@b.com\r\nBcc: z@z.com" }, json), env, { Message }); t("header injection refused", (await r.json()).error === "email");
r = await contact(form({ ...good, name: "  " }, json), env, { Message }); t("empty name", (await r.json()).error === "name");
r = await contact(form({ ...good, message: "قصير" }, json), env, { Message }); t("short message", (await r.json()).error === "message");
const n = sent.length;
r = await contact(form({ ...good, website: "http://spam" }, json), env, { Message }); t("honeypot: ok but not sent", (await r.json()).ok && sent.length === n);
r = await contact(form({ ...good, t: String(Date.now() - 500) }, json), env, { Message }); t("too fast: ok but not sent", (await r.json()).ok && sent.length === n);
r = await contact(form(good, { ...json, origin: "https://evil.example" }), env, { Message }); t("other origin -> 403", r.status === 403 && sent.length === n);
r = await contact(form(good, json), { ...env, CONTACT_TO: "" }, { Message }); t("not set up -> fail, nothing sent", r.status === 400 && (await r.json()).error === "off");
r = await contact(form(good, json), { ...env, CONTACT_RL: { limit: async () => ({ success: false }) } }, { Message }); t("rate limited -> 429 busy", r.status === 429 && (await r.json()).error === "busy");
r = await contact(form(good, json), { ...env, CONTACT: { send: async () => { throw new Error("x"); } } }, { Message }); t("send error -> fail", (await r.json()).error === "send");
r = await contact(new Request("https://yaljabri.com/contact"), env); t("GET -> 405", r.status === 405);
r = await w.fetch(new Request("https://yaljabri.com/contact"), env); t("GET via index -> assets", (await r.text()) === "asset /contact");
// links in the name or subject (the spam of 2026-12-30 put them there); a link in the message itself is fine
for (const [k, val] of [["name", "Dear http://yaljabri.com/fekal0911 Owner"], ["subject", "Hello yaljabri.com/x Webmaster"], ["name", "www.spam.example"], ["subject", "visit cheap-pills.shop"]]) {
  r = await contact(form({ ...good, [k]: val }, json), env, { Message }); t(`link in ${k} -> link`, (await r.json()).error === "link");
}
r = await contact(form({ ...good, message: "السلام عليكم، انظر https://yaljabri.com/series/riyad/ جزاكم الله خيرًا" }, json), env, { Message }); t("link in message allowed", (await r.json()).ok === true);
r = await contact(form({ ...good, name: "أبو عبد الله م. الحربي", subject: "سؤال عن الدرس ٣.٢" }, json), env, { Message }); t("dots without a link allowed", (await r.json()).ok === true);
// Turnstile: off until both keys are set; then a token is needed and siteverify decides
const calls = []; const verify = ok => async (u, o) => { calls.push({ u, body: Object.fromEntries(o.body) }); return new Response(JSON.stringify({ success: ok })); };
const ts = { ...env, TURNSTILE_SITEKEY: "0xSITE", TURNSTILE_SECRET: "0xSECRET" };
const cfg = async e => (await (await w.fetch(new Request("https://yaljabri.com/contact?cfg"), e)).json()).turnstile;
t("cfg: off without keys", (await cfg(env)) === "" && (await cfg({ ...env, TURNSTILE_SITEKEY: "0xSITE" })) === "");
t("cfg: site key once both set", (await cfg(ts)) === "0xSITE");
let k = sent.length;
r = await contact(form({ ...good, "cf-turnstile-response": "x" }, json), { ...env, TURNSTILE_SECRET: "0xSECRET" }, { Message, fetch: verify(false) }); t("secret alone: not enforced", (await r.json()).ok && calls.length === 0 && sent.length === k + 1);
k = sent.length;
r = await contact(form(good, json), ts, { Message, fetch: verify(true) }); t("on, no token -> captcha", (await r.json()).error === "captcha" && calls.length === 0 && sent.length === k);
r = await contact(form(good), ts, { Message, fetch: verify(true) }); t("on, no JS -> /contact/error/?e=captcha", r.headers.get("location") === "/contact/error/?e=captcha");
r = await contact(form({ ...good, "cf-turnstile-response": "bad" }, json), ts, { Message, fetch: verify(false) }); t("on, rejected token -> captcha", (await r.json()).error === "captcha" && sent.length === k);
r = await contact(form({ ...good, "cf-turnstile-response": "tok" }, { ...json, "cf-connecting-ip": "1.2.3.4" }), ts, { Message, fetch: verify(true) });
const c = calls.at(-1); t("on, good token -> sent", (await r.json()).ok && sent.length === k + 1 && c.u.includes("challenges.cloudflare.com/turnstile/v0/siteverify") && c.body.secret === "0xSECRET" && c.body.response === "tok" && c.body.remoteip === "1.2.3.4");
r = await contact(form({ ...good, "cf-turnstile-response": "tok" }, json), ts, { Message, fetch: async () => { throw new Error("down"); } }); t("siteverify down -> captcha, not sent", (await r.json()).error === "captcha" && sent.length === k + 1);
const v = validate({ name: "أ‮ب\r\nس", email: "a@b.co", message: "x".repeat(6000) }).v;
t("cleans name, caps message", v.name === "أب س" && v.message.length === 5000);
t("long lines wrapped", mime({ v, to: "o@e.org" }).split("\r\n").every(l => l.length <= 998));
console.log(bad ? `${bad} FAILED` : "all contact checks passed"); process.exit(bad ? 1 : 0);
