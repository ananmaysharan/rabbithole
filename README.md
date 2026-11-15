# Rabbithole

A personal film and music explorer. Browse watched films, cast and director connections, Wikipedia pages, soundtracks, and listening history.

## Run locally

Use Node.js 24 or newer:

```sh
npm ci
cp .env.example .env.local # only on a fresh clone; preserve an existing .env.local
npm run dev
```

Set `TMDB_API_KEY` for live film credits. Music import uses `LASTFM_USERNAME` and `LASTFM_API_KEY`; `LISTENBRAINZ_TOKEN` enables suggestions for missing track IDs. Run `npm run import:music` to refresh listening history. These commands access external services only when run.

`npm run build` builds the browser app. `npm test` runs the music-library and indexer regression tests with mocked requests and temporary data. The Vite development and preview server provides the local API routes; a static build alone does not provide those routes.

## Data

Letterboxd data and the existing film indexes are versioned in this private repository. Music history, derived music/feed data, suggestions and `.env.local` remain local and ignored by Git. On the consolidated Mac copy, the original richer Letterboxd data and API settings are preserved. A fresh clone needs its own API settings and locally generated music/feed data.

## Repository history

This repository was previously named Marginalia. It now contains Rabbithole and the separate Notes app; the old Are.na app was removed from the current tree. Older commits remain in Git history. The separate Parts of Speech copy and Intent workspace were consolidated into this app. Useful indexing helpers from Intent were retained alongside the newer music and browsing features.

## Notes

The standalone Notes app lives in [`notes/`](notes/README.md). It is kept in its own folder for future integration; its interface, dependencies, Cloudflare Worker and database remain separate from the film/music app.

Run its commands from `notes/`:

```sh
cd notes
npm ci
npm run build
npm test
npm run dev
```

Local settings, database backups, private preconfigured Shortcuts, and Cloudflare development state stay ignored by Git. The existing live Notes app and iPhone Shortcut continue using their existing address and credentials. See the Notes README for development and deployment details.
