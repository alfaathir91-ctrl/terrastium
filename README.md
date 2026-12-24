# Terrastium

AI clip studio: upload a long recording (or paste a YouTube link), and
Terrastium transcribes the audio, picks the strongest moments, and exports
ready-to-post vertical clips with captions — rendered locally in the browser.

Production: https://terrastium.alfaathir91.workers.dev

## Features

- Landing page with interactive dot-grid hero, pointer tilt, and cursor ring
- Account-gated studio with five views: Overview, Import, Transcript,
  Highlights, Settings
- File upload (audio/video) and YouTube/direct-URL import with a speech
  preflight so no-speech sources stop early
- Transcript with search, segment preview, and .txt/.srt/.vtt download
- AI highlight clips with virality scores, sorting, caption/hashtag copy
- Export with trim/extend controls, many caption styles, single + multi clip
- Dark titanium theme by default, working light mode, EN/ID interface
- All studio APIs require a signed session; credential endpoints are
  rate-limited per IP + email

## Plans and tokens

Every account has a daily token balance that resets at 00:00 UTC:

| Plan | Tokens/day | How to get it |
| --- | --- | --- |
| Free | 250 | Default for every new account |
| Pro | 500 | Displayed as “Pro”; set manually: `UPDATE users SET plan = 'ultra' WHERE email = 'you@example.com';` (US$5/month list price; Doku checkout coming soon) |

Admins have no daily limit; their usage is still recorded.

Token costs grow with duration and features:

- Transcription: 1 token per 10 seconds of audio (billed on what Whisper
  actually processed, minimum 1).
- Highlights: 5 tokens base + 1 token per requested clip.
- Local rendering/export in the browser costs no tokens.

Requests that would exceed the balance are rejected with 429 before any
AI work runs. Balances are tracked per user in the `token_usage` table.

## Accounts

Registration is closed: only existing accounts can sign in, with a password or
Google. A database without any account accepts its first one. To open
registration again, set the plain Worker variable `SIGNUPS_OPEN` to `"true"`
under `vars` in `wrangler.jsonc` and deploy.

## Admin

There is no public admin signup. A user becomes an admin only by a direct
database change, and the role is read from the database on every request
(it is never accepted from the client):

```sql
UPDATE users SET role = 'admin' WHERE email = 'owner@example.com';
```

Admins see an **Admin** card in Studio → Settings that lists accounts and
switches their plan (Free/Pro). The backing endpoints are
`GET /api/admin/users` and `POST /api/admin/plan`; both return 401 without a
session and 403 for non-admins. Logging out bumps `session_version`, which
revokes every older cookie for that account.

## Development

```bash
npm install
npm test          # unit + worker auth-gate integration tests
npm run build     # bundles worker.js and dist/index.js/css
npm run deploy    # build + wrangler deploy
```

Local Worker development:

```bash
cp .dev.vars.example .dev.vars   # fill in the names below (never commit .dev.vars)
npx wrangler dev
```

## Required configuration

Set these as Worker secrets (`wrangler secret put <NAME>`) — never hard-code
or commit values:

| Name | Purpose |
| --- | --- |
| `SESSION_SECRET` | HMAC key for session cookies and password pepper |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google sign-in (optional if email/password only) |
| `YOUTUBE_API_KEY` | YouTube metadata resolution |
| `NVIDIA_API_KEY` | Optional alternative highlights model |

Bindings (`DB` D1 database, `AI` Workers AI, `ASSETS` static assets) are
declared in `wrangler.jsonc`.

## Layout

- `src/worker/index.ts` — API worker (auth, quota, transcribe, highlights,
  import proxies)
- `src/components/` — landing, auth, and studio UI
- `src/lib/` — shared client/worker helpers (auth, URL parsing, export)
- `src/styles/` — base, landing, studio, modal, and titanium styles
- `dist/` — built frontend entry (`index.html`), favicon, og-image, `_headers`
- `tests/` — node:test suites (auth, clip intelligence, YouTube URLs, i18n parity)
