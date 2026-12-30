# Contact form («تواصل معنا»)

The page `/contact/` has a form (name, email, optional subject, message). It posts to the Worker (`POST /contact`,
`worker/contact.js`), which emails it to the team through **Cloudflare Email Routing**. The email's Reply-To is the visitor,
so you answer with a normal reply from your inbox. Visitors never see your address.

## One-time setup (Cloudflare dashboard)

1. **Email Routing on the domain:** yaljabri.com → Email → Email Routing → enable it (Cloudflare adds the MX/TXT records).
   Under *Destination addresses*, the inbox that should receive messages must show **Verified**.
2. *(optional)* Routing rules → add the custom address `contact@yaljabri.com` → send to that inbox, so people can also write by email.
3. **Secret CONTACT_TO:** Workers & Pages → yahyaaljabri → Settings → Variables and Secrets → Add → type *Secret*,
   name `CONTACT_TO`, value = the verified inbox address. (A secret, so the address is not in the repository.)
4. Deploy (merge to `main`). `wrangler.jsonc` already declares the `send_email` binding `CONTACT` and the rate limit `CONTACT_RL`.

Messages are sent **from** `form@yaljabri.com` (an address on the domain; it needs no mailbox). Until step 3 is done the form
answers «تعذّر إرسال الرسالة الآن» and the Worker logs `CONTACT binding or CONTACT_TO secret missing`.

## Spam protection: Cloudflare Turnstile (added 2026-12-30)

Turnstile checks in the background that the sender is a person; most visitors see nothing, a few are asked to tick a box.
It stays **off until both values below are set**, so deploying the code first changes nothing.

1. Cloudflare dashboard → **Turnstile** → *Add widget*. Name: `yaljabri contact`. Hostnames: `yaljabri.com`
   (add `emah84.workers.dev` too if the form should also work on preview links). Widget mode: **Managed**. Create.
   Cloudflare shows a **Site Key** and a **Secret Key**.
2. Workers & Pages → yahyaaljabri → Settings → Variables and Secrets → Add:
   - type *Text*, name `TURNSTILE_SITEKEY`, value = the Site Key (public; `keep_vars` in `wrangler.jsonc` keeps it across deploys);
   - type *Secret*, name `TURNSTILE_SECRET`, value = the Secret Key.
3. Nothing to redeploy. Check `https://yaljabri.com/health`: `"turnstile": "on"`.

How it works: `app.js` asks `GET /contact?cfg` for the site key, loads Cloudflare's script only then, and renders the widget
(`appearance: interaction-only`, Arabic, the site's light/dark theme). The Worker sends the token to Cloudflare's
siteverify (with the visitor's IP) after the cheap checks pass, and refuses the message (`captcha`) if Cloudflare does not
confirm it or cannot be reached. A token is good for one message; the page fetches a new one after each send.
The CSP in `site/_headers` allows `https://challenges.cloudflare.com` in `script-src` and `frame-src` (site-wide, because
the site navigates between pages without reloading). This is the site's one third-party script, approved by the owner.

**Without JavaScript** the form cannot get a token, so while Turnstile is on a no-JS post lands on `/contact/error/?e=captcha`,
which asks the visitor to turn JavaScript on. With Turnstile off the no-JS form still works as before.

To turn it off again, delete either value.

## Spam and limits
- A hidden field and a minimum fill time (3 s) drop simple bots silently; at most 3 messages a minute per visitor (`CONTACT_RL`).
- Links (`http://…`, `www.…`, `name.com`) in the **name or subject** are refused with «لا تضع روابط في الاسم أو الموضوع»;
  the message itself may contain links. (The spam of 2026-12-30 put its link in the name and subject.)
- Name ≤ 80, email ≤ 200, subject ≤ 150, message 10–5000 characters; control and text-direction characters are removed.

Test (no network): `node tests/contact_check.mjs`.
