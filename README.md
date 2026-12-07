# Rabbithole

A personal media explorer built with React, Vite, and Three.js. Browse watched films, cast and director connections, Wikipedia pages, soundtracks, and listening history.

Books uses your Hardcover library and exact ISBN matches to BookBrainz, with Open Library as a fallback when BookBrainz has no unique match or is unavailable. Set `HARDCOVER_API_KEY` in `.env.local`, then run `npm run import:books`. The Books circle counts unique library books, including want-to-read and unfinished books, but excluding Hardcover's Ignored shelf. Unmatched books remain visible with Hardcover information. Edition matches and missing results are cached for 30 days; no title-based matches are assigned. Credentials, imported books, and the matching caches stay local and ignored by Git. The importer respects the shared request queue and retry headers; it does not write to your Hardcover account.

The Music circle counts albums and EPs heard in full, once per MusicBrainz release group. Every recording on at least one imported edition must have a play associated with that album. The count includes verified recording IDs, suggested recording IDs, and unique track-title suggestions from the played edition. The music import refreshes the tracklist cache used for this count. The import also saves full tracklists for browsable editions and soundtracks, so opening them can use local data. Run `npm run index:tracklists` to fill missing lists independently. Music and artist galleries show albums with cached cover art. The gallery tiles neighboring stretches of listening history into a continuous wall of squares. Albums with more track plays across their editions get the larger squares within each stretch. Every imported play still contributes to listening statistics.

## Run locally

Use Node.js 24 or newer:

```sh
npm ci
cp .env.example .env.local # only on a fresh clone; preserve an existing .env.local
npm run dev
```

Set `TMDB_API_KEY` for live film credits. Set `LISTENBRAINZ_TOKEN` in `.env.local` and run `npm run import:music`. The first import downloads the authenticated account’s ListenBrainz export. Later imports sync new listens and check the account total. For backdated edits or deletions, run `npm run import:music:full`. Each account has a separate local snapshot in `data/listenbrainz/`. The browser shows the most recently imported account. MusicBrainz metadata and artwork caches are shared across imports. When artwork is missing, the import checks the Cover Art Archive for the played edition and release group. For albums identified only by name, it searches MusicBrainz and requires a unique match on both title and artist credit. Confirmed missing results are retried after 30 days. Albums with missing metadata show the tracks you played. Run `npm run enrich:music` to refresh optional recording suggestions, artist portraits, and album descriptions. The import uses native ListenBrainz matches without waiting for those lookups.

`npm run build` builds the browser app. `npm test` runs the music-library and indexer regression tests with mocked requests and temporary data. The Vite development and preview server provides the local API routes; a static build alone does not provide those routes.

## Data

Movies and Books look through glass into an inward-facing panorama with clear covers in the center and softer detail around the rim. Selecting a sphere opens its collection immediately. Music wraps album art around its surface. Music and books refresh their grids during import. After replacing the Letterboxd export, run `npm run index:reflections` to rebuild the grids from your local collections. The Music sphere shows albums with cached artwork. Movies and Books use a text card for unavailable artwork.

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

### Film and album reading

Each article opens from its own bubble. Album pages use reviews cited in the album’s Wikipedia ratings table when a curated reading list is unavailable. The review index records the source revision for each album.

Set `OPENAI_API_KEY` in `.env.local` to discover more interviews, criticism, and reporting with web search. Run `npm run index:reading -- 1375441` for a film or `npm run index:album-reading -- 6c153d3a-cf36-37ea-8409-0e48b428315f` for an album. Omitting the ID processes the corresponding library and skips completed searches. Each search writes its results to `data/reading/`.
