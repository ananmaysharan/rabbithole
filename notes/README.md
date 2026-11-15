# Notes

A single-user React app for scrolling through thoughts. The interface contains only note text. Swipe or use the arrow keys to move through an endless feed.

Live app: https://notes.ananmay01.workers.dev

## Hosting

The React build and API run on Cloudflare Workers. Notes are stored in Cloudflare D1. The worker, account and database IDs are recorded in `wrangler.jsonc`.

- Worker: `notes`
- Database: `notes`
- Cloudflare account: the personal account for ananmay01@gmail.com
- Entry point: `worker/index.mjs`
- Schema migrations: `migrations/`

The old SQLite file is retained at `.data/thoughts.sqlite` as a migration backup. It is no longer the live database. The five existing notes were imported into D1.

## Access

The app opens directly to read-only cards without sign-in. Anyone with the link can read the notes. Adding notes requires the private Shortcut capture key. The password-protected API setup endpoint remains available for administrative configuration; there is no login form in the app.

`APP_PASSWORD`, `CAPTURE_TOKEN` and `SESSION_SECRET` are Cloudflare secrets. The local backup is `.data/cloudflare-secrets.json`. Keep it private. Updating the capture key requires updating the Shortcut; changing the session key signs out existing browser sessions.

Reading the feed is public. The capture key authorizes adding notes; it cannot retrieve setup information.

## iPhone Shortcut

The ready-to-install private Shortcut is `.data/Add a thought.shortcut`. Transfer it to your iPhone and open it in Shortcuts. It already contains the live API address and capture key. It is never included in the public build.

Run **Add a thought** to open a text box immediately. Type your note or tap the iPhone keyboard microphone to dictate, then submit. You can also invoke it with Siri. Typed and dictated text use the same API request. Audio is not sent to this app.

The publicly downloadable `public/Add a thought.shortcut` is a credential-free template with setup questions. Run `npm run shortcut:config` locally to retrieve the live address and capture key if you need to configure it manually.

To regenerate the public template:

```sh
python3 scripts/make-shortcut.py
shortcuts sign --mode anyone --input 'shortcut/Add a thought.unsigned.shortcut' --output 'public/Add a thought.shortcut'
```

To regenerate the private, preconfigured version:

```sh
python3 scripts/make-shortcut.py --configured
shortcuts sign --mode anyone --input '.data/Add a thought.private.unsigned.shortcut' --output '.data/Add a thought.shortcut'
```

## Development

Requires Node 22.13+; Node 24 LTS is recommended.

```sh
npm ci
npm run build
npm run db:migrate
npm run dev
```

For a fresh checkout, copy `.dev.vars.example` to `.dev.vars` and supply private development values. This machine already has an ignored `.dev.vars` file. Local development uses Wrangler and local D1; it does not write to the hosted database. The Vite frontend runs at http://127.0.0.1:5178 and proxies `/api` to Wrangler on port 3018. The local feed also opens without sign-in.

## Validate and deploy

```sh
npm test
npm run db:migrate:remote
npm run deploy
```

Wrangler must be logged into the configured account with Workers and D1 permissions. Existing hosted secrets are retained by subsequent deployments. For a first deployment, upload them with `wrangler deploy --secrets-file .data/cloudflare-secrets.json` after building.

Tests run against an isolated local D1 database. They cover public reading, protected writes, secure admin sessions, concurrent idempotency, input validation, cross-origin rejection, database-backed login limits, and missing-secret handling.

## API

```http
POST /api/thoughts
Authorization: Bearer YOUR_CAPTURE_KEY
Content-Type: application/json
Idempotency-Key: OPTIONAL_UNIQUE_REQUEST_ID

{"text":"Remember this thought"}
```

Returns `201` with `{thought, message}`. Blank input and text above 4,000 characters are rejected. Reusing the same request key and text returns the original note. `GET /api/thoughts` is public; `GET /api/setup` requires an admin session. The feed refreshes on focus and every eight seconds while visible.

## Deployment verification

The deployed API was tested for capture, duplicate prevention, password login, public reading, and rejection of writes without a capture key. The temporary verification note was removed. The preconfigured Shortcut is signed; physical iPhone typing and dictation still need an on-device run.
