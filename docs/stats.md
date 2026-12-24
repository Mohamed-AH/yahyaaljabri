# Visitor statistics (anonymous)

The site counts a few anonymous events so the team can see what visitors use and what needs fixing. No cookies, no visitor id,
no IP address or user agent kept, no third-party script. Nothing is sent when the browser asks not to be tracked (Do Not Track /
Global Privacy Control). The footer says so in one line.

## How it works
- `site/js/stats.js` keeps events in memory and sends them to `POST /e` (our own Worker) in one batch with `navigator.sendBeacon`
  when the page is hidden or closed, or after 20 events. On the free Workers plan (100,000 requests a day for the whole account)
  that is about one request per visit.
- `worker/stats.js` accepts only known events with ids that look like the site's, adds country (Cloudflare's), device class
  (phone / tablet / computer) and the referrer's site name, and writes each event to **Workers Analytics Engine**
  (binding `STATS`, dataset `yaljabri_events`, kept 3 months; free plan 100,000 data points a day). Rate limit `STATS_RL`:
  30 batches a minute per visitor. Bots are skipped. Without the binding (branch previews, tests) batches are checked and dropped.
- Downloads (`/dl/`) and the contact form are counted by the Worker itself.

## Events (data point layout, used by the stats page's SQL; keep it stable)
`index1` = kind. `blob1` kind, `blob2` item, `blob3` detail, `blob4` country, `blob5` device, `blob6` referrer site,
`blob7` app | web (installed home-screen app or browser), `blob8` theme. `double1` value, `double2` 1 on a browser's first
batch of the day (daily visitors).

| kind | item | detail | value |
|---|---|---|---|
| `v` page view | path | `404` on the not-found page | |
| `p` play | lesson id | `next` when the queue moved on by itself | |
| `m` listening mark | lesson id | | 25, 50 or 90 (% of the lesson reached) |
| `h` time heard | lesson id | | seconds heard since the last batch (seeking not counted) |
| `s` search | `site` or the series id | the cleaned query (60 characters) | results found (0 = nothing found) |
| `sh` share | lesson id | | |
| `x` audio error | lesson id | | MediaError code |
| `dl` download | audio file hash (media.json maps it to the lesson) | | |
| `c` contact form | `contact` | `sent` / `refused` | HTTP status |

## Switches
- `STATS_SEARCH` in `wrangler.jsonc` `vars`: `"on"` keeps the search text; `"off"` counts searches without their text.
- To stop counting altogether, remove the `analytics_engine_datasets` entry (batches are then dropped).

## Reading the data (before the stats page exists)
Cloudflare dashboard → Workers & Pages → Analytics Engine, or the SQL API with an API token that has *Account Analytics: Read*:

```sh
curl "https://api.cloudflare.com/client/v4/accounts/$ACCOUNT_ID/analytics_engine/sql" -H "Authorization: Bearer $TOKEN" \
  -d "SELECT blob2 AS lesson, SUM(_sample_interval) AS plays FROM yaljabri_events WHERE blob1 = 'p' AND timestamp > NOW() - INTERVAL '7' DAY GROUP BY lesson ORDER BY plays DESC LIMIT 20"
```
Counts use `SUM(_sample_interval)` because Analytics Engine samples at high volumes.

Test: `node tests/stats_check.mjs` (Worker part), `node tests/stats_check.mjs http://localhost:8000` after a build with
`MEDIA_JSON=tests/fixtures/media.json` (browser part).
