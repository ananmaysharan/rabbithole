# Rabbithole

A personal media explorer built with React, Vite, and Three.js. Browse watched films, cast and director connections, Wikipedia pages, soundtracks, and listening history.

Books uses your Hardcover library and exact ISBN matches to BookBrainz, with Open Library as a fallback when BookBrainz has no unique match or is unavailable. Set `HARDCOVER_API_KEY` in `.env.local`, then run `npm run import:books`. The Books circle counts unique library books, including want-to-read and unfinished books, but excluding Hardcover's Ignored shelf. Unmatched books remain visible with Hardcover information. Edition matches and missing results are cached for 30 days; no title-based matches are assigned. Credentials, imported books, and the matching caches stay local and ignored by Git. The importer respects the shared request queue and retry headers; it does not write to your Hardcover account.

The Music circle counts albums and EPs heard in full, once per MusicBrainz release group. Every recording on at least one imported edition must have a play associated with that album. The count includes verified recording IDs, suggested recording IDs, and unique track-title suggestions from the played edition. The music import refreshes the tracklist cache used for this count. The album and song pages still show the whole library.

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

Movies and Books look through glass into an inward-facing panorama with clear covers in the center and softer detail around the rim. Selecting a sphere opens its collection immediately. Music wraps album art around its surface. Music and books refresh their grids during import. After replacing the Letterboxd export, run `npm run index:reflections` to rebuild the grids from your local collections. Each title gets a space, with a text card for unavailable artwork.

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

### Film reading

The Reading bubble shows saved articles from GPT‑6.2 Sol with web search. Add a server-side `OPENAI_API_KEY` to `.env.local` and run `npm run index:reading` to discover articles for unindexed films. To index one film, pass its TMDB ID, for example `npm run index:reading -- 1375441`. The job saves each completed film under `data/reading/` and resumes at the next missing film. Browsing uses the saved results.
