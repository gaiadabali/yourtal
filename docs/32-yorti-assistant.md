# 32. YORTI, the website assistant (contract)

YORTI answers anonymous visitors on the YourTal website (yourtal.gaiada.com). It runs inside this API as the module
`apps/api/src/modules/assistant/`, mounted on the raw Fastify instance beside the Spambank mounts. It holds no member
data, has no database access and stores no transcript. Plan and decisions: `god/websites/redesign-2026-12-04/YORTI-ASSISTANT-PLAN.md`
(D1 to D6 approved by the owner).

**It ships off.** With no `YT_ASSISTANT_*` value set, the API boots as before, `status` answers `{"ok":false}` and
`chat` is a 404. The facts and fixed lines are DRAFT until the owner approves them (`brands/yorti/facts.ts`,
`brands/yorti/canned.ts`); do not switch YORTI on before that.

## 1. Routes

| Method | Path                          | Answer                                                       |
| ------ | ----------------------------- | ------------------------------------------------------------ |
| GET    | `/api/assistant/yorti/status` | `200 {"ok":true}` when fully configured, else `{"ok":false}` |
| POST   | `/api/assistant/yorti/chat`   | `200 text/event-stream` (section 2)                          |

Brands are a closed list in `@yourtal/contracts/assistant/chat` (`ASSISTANT_BRANDS`, today `["yorti"]`). Any other
`/api/assistant/*` path is the app's 404. Every response carries `Cache-Control: no-store` and
`X-Content-Type-Options: nosniff`.

Checks, in order, before the body is read:

1. **Proxy gate.** nginx adds `X-Yorti-Proxy: <YT_ASSISTANT_PROXY_SECRET>` (compared as SHA-256 digests in constant
   time). No usable secret set: status `{"ok":false}`, chat 404. Secret set: a missing or wrong header is a 404 on
   both routes.
2. **Browser.** `Sec-Fetch-Site` other than `same-origin` or `none`, or an `Origin` not in `YT_ASSISTANT_ORIGINS`:
   `403 {"error":"forbidden"}`.
3. **Body.** `application/json` only, at most 16 KB (`413 {"error":"too_large"}`). Unreadable JSON, another content
   type or a body outside the schema: `400 {"error":"bad_request"}`.

Then: chat is a 404 unless the assistant is fully configured; `503 {"error":"busy"}` with `Retry-After: 10` when all
stream slots are taken.

Request body (`chatRequestSchema`):

```json
{
  "sessionId": "<uuid>",
  "page": { "path": "/" },
  "messages": [{ "role": "user", "content": "..." }],
  "hp": ""
}
```

At most 24 messages, the last from the user; a user message at most 600 characters after cleaning (NFKC, invisible
and control characters removed); the model sees the last 10 within 6,000 characters. `page.path` counts only if it
is one of the site's pages. `hp` is a honeypot: anything in it gets the greeting and no model call.

## 2. Events

One JSON object per `data:` line. In order: `meta`, `delta`*, an optional `replace`, `actions`, `done`; or `meta`,
`error`. A comment line `: ping` every 15 s keeps the stream open.

| Event     | Data                                                                                                         |
| --------- | ------------------------------------------------------------------------------------------------------------ |
| `meta`    | `{"id":"<10 hex>","intent":"<label>"}`                                                                       |
| `delta`   | `{"t":"<text to append>"}`                                                                                   |
| `replace` | `{"text":"<the whole answer, replacing everything shown>"}`                                                  |
| `actions` | `{"chips":["<follow-up question>", ...up to 3],"cta":"join"\|"business"\|"contact"\|"trust"}` (cta optional) |
| `done`    | `{"sources":[{"title":"...","url":"/help/"}],"ms":<total ms>}`                                               |
| `error`   | `{"code":"rate_limited"\|"busy"\|"unavailable","text":"<what to show>"}`                                     |

`packages/contracts/src/assistant/golden-greeting.sse` is the golden stream; the API test and the website's test
both parse it.

## 3. What answers what

- **The server itself, no model call:** greeting and thanks; self-harm (Lifeline 13 11 14, 000); prompt extraction,
  abuse and sexual requests; tax, legal and financial advice; other people's details; other members; earnings
  promises; age; other countries; privacy and "are you an AI"; and every NOT_BUILT or LEGAL_HOLD topic (cash and
  cash-out, the $2 wallet, trading, the avatar's phone and P.O. Box, the other reward kinds, competitions, levels,
  guarantees, profile depth, budget run-out, selling data). Rules: `brands/yorti/intents.ts`; lines: `canned.ts`.
  A SIMULATED topic (cash, cash-out, trading and business deposit, the demo money that works with the switches the
  host has on) is answered by the one approved demo line instead, and never described as live (`profile.ts`
  `fixedLineFor`). A feature behind a switch that is off stays NOT_BUILT and on its neutral line until the PR that
  turns the switch on flips its row (`facts.ts` `FLAG_GATES`, `SWITCHED_ON`).
- **The model:** everything else, with the LIVE facts that match (BM25, at most 6 and about 1,300 words) and the core
  facts. NOT_BUILT, LEGAL_HOLD and SIMULATED facts are never indexed and never sent.
- **The output guard** (`core/guard-output.ts`) judges the whole answer so far before any of it is shown, holding back
  any word or phrase still being written. A figure not in a LIVE fact, a promise, banned website copy, an unbuilt
  topic or another app's name withdraws the answer (`replace` with a fixed safe reply). Links off the allow-list lose
  their target, other emails and phone numbers become the contact address, em dashes become commas, 3,200 characters
  at most.

## 4. Settings (names only; values live in the server's `app.env`)

| Name                              | Meaning                                                                                                                             | Default                      |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| `YT_ASSISTANT_DRIVER`             | `live` turns it on; platform driver rule (unknown value, or `live` without the key, refuses the boot); allowed live on staging (D1) | `simulated` (off)            |
| `YT_ASSISTANT_OPENROUTER_API_KEY` | secret: YourTal's own OpenRouter key, credit cap set at OpenRouter (D4: AUD $60 a month)                                            | none                         |
| `YT_ASSISTANT_PROXY_SECRET`       | secret, 32+ characters, sent by nginx                                                                                               | none                         |
| `YT_ASSISTANT_LOG_SALT`           | secret, 16+ characters, salts the daily hashes                                                                                      | none                         |
| `YT_ASSISTANT_MODEL`              | OpenRouter model id                                                                                                                 | `z-ai/glm-5.3-flash`         |
| `YT_ASSISTANT_FALLBACK_MODEL`     | tried once before the first token when the model fails                                                                              | the model                    |
| `YT_ASSISTANT_DAILY_LIMIT`        | model answers per UTC day across everyone, then `busy`; fixed lines are free                                                        | 1000                         |
| `YT_ASSISTANT_MAX_CONCURRENT`     | streams at once, then 503                                                                                                           | 6                            |
| `YT_ASSISTANT_ORIGINS`            | comma-separated `https://` origins allowed in `Origin`                                                                              | `https://yourtal.gaiada.com` |

Any other blank or bad value turns YORTI off and never stops the boot. Nothing in the module reads `process.env`,
an unprefixed `ASSISTANT_*` name or another app's OpenRouter key (`isolation.test.ts`).

## 5. Limits

Per client (an IPv4 address, or an IPv6 /64): 6 a minute, 40 an hour, 150 a day, counting every message. Per
session: 60; a session over that stays refused until it has been idle for a full day (each refused attempt restarts
the day), and the hint is one day. Everyone: `YT_ASSISTANT_DAILY_LIMIT` model answers a UTC day; fixed lines never
spend it. Over a limit the stream sends `error` `rate_limited` or `busy`. In memory, one
API process; counters reset on restart, so the OpenRouter credit cap is the real ceiling. nginx adds its own limit
in front (A11, not in this change).

Model call: OpenRouter with `HTTP-Referer: https://yourtal.gaiada.com`, `X-Title: YourTal`, provider routing by
latency with `data_collection: deny`; 650 tokens at temperature 0.3; 7 s to the first token, 25 s in all; one retry
before the first token, for a network error, a 429 or a 5xx only (a refusal such as 402, out of credit, is not
retried). A visitor leaving aborts the model call.

## 6. Log and retention

One JSON line per answer on stdout (`svc: "assistant"`, `ev: "answer"`): UTC time, brand, intent, route (`model`,
`canned`, `refused`, `filtered`, `limited`, `error`), model id, tokens, `usage.cost` (USD), time to first piece,
total time, guard flags, page path from the allow-list, and 16-character SHA-256 hashes of the client (IPv6 by /64)
and the session, salted with `YT_ASSISTANT_LOG_SALT` plus the UTC date. No question or answer text, raw IP or user
agent. Kept 30 days (D3). `pnpm --filter api assistant:report <log file> [YYYY-MM-DD]` prints a day's answers,
routes, 429s, guard flags and cost.
