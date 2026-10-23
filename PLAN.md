# Marginalia MVP plan

Date: 3 September 2026. Status: plan only. Nothing is built.

Are.na keeps the things you save. Marginalia computes the connections between them, ranks the ones worth seeing, and draws the map. This is the plan for the first version.

## 1. What the MVP is

One sentence. You log in with Are.na and see your Are.na as a network that shows connections you did not make yourself.

Why this scope: your Are.na's own structure gives almost no cross-links (see section 4). So the product is the connection logic and the ranking. The network view is how you read the result.

What you can do in the MVP:

- Log in with your Are.na account, including your private channels.
- See a map of your channels, with lines between channels that share blocks or sit inside each other.
- Click a channel or a block and see everything near it. That includes blocks in other channels that are about the same thing, and other people's channels that contain your blocks.
- Search your own blocks and channels by text and by meaning.

What the MVP is not:

- It is not a replacement for Are.na. You keep saving things in Are.na.
- It does not pull facts from Wikipedia or Wikidata yet.
- It does not have the capture shortcut for podcasts and videos yet.
- It does not import from Letterboxd or Last.fm yet.

## 2. Decisions so far

- Are.na is the source of your saved items. Marginalia keeps its own database for the graph, the embeddings, and the rankings.
- Connections between your own items are made automatically. There is no confirm step. The quality comes from ranking, not from asking you.
- Marginalia is a website you open, not a tool that runs while you watch or listen. The capture shortcut comes later.
- Embeddings handle the messy content. 81 of your 105 public blocks are images, so the embedding model must handle images, not just text.
- Anything from outside your collection, e.g. another person's channel, is shown as a suggestion, marked as such, with its source.

## 3. What the Are.na API gives us

Checked against the live V3 spec on 3 September 2026. The V2 API and the old dev.are.na docs are deprecated.

Spec: https://api.are.na/v3/openapi.json. Explorer: https://www.are.na/developers/explore.

| | |
|---|---|
| Base URL | `https://api.are.na`. Every response is JSON with a `data` array and a `meta` object for pages. |
| Login | OAuth2 authorization code with PKCE, so a browser app can log in without a client secret. Authorize at `www.are.na/oauth/authorize`, exchange the code at `api.are.na/v3/oauth/token`. Scopes are `read` and `write`. Tokens do not expire. Register the app at https://www.are.na/developers/oauth/applications. |
| Local dev login | A personal access token from https://www.are.na/developers/personal-access-tokens, sent as `Authorization: Bearer …`. Good enough for the first local build. |
| Rate limit | 120 requests per minute for your account (free tier). 30 per minute without login. The limit is global across all endpoints, not per endpoint. Every response carries `X-RateLimit-*` headers with the remaining budget. |
| Pages | `page` and `per`, at most 100 per page. `meta.has_more_pages` says whether to keep going. |
| Caching | Every response has an `ETag`. Send it back as `If-None-Match` and get a 304 when nothing changed. Public responses can be reused for 5 minutes. |
| Official SDK | `@aredotna/sdk` (TypeScript, generated from the spec, with OAuth and pagination helpers) and `@aredotna/react-query`. Version 0.1.1, published June 2026. |

### Endpoints the MVP needs

- `GET /v3/me`. Who is logged in.
- `GET /v3/users/{id}/contents`. Every channel and block you created, newest first. With login it includes private channels. Without login it shows 12 of your channels; your profile says 23, so 11 are probably private.
- `GET /v3/channels/{id}/contents`. The blocks and channels inside a channel. Each item carries `position`, `connected_at`, and who connected it. Nested channels appear here as items of type `Channel`.
- `GET /v3/channels/{id}/connections`. The channels that contain this channel. Together with the item above, this gives nesting in both directions.
- `GET /v3/blocks/{id}/connections`. Every channel that contains this block, including other people's public channels. With `filter=EXCLUDE_OWN` it returns only other people's. This one endpoint is the whole social layer in section 6.
- `POST /v3/connections` and `POST /v3/blocks`. Write back to Are.na later, e.g. when you add a block from Marginalia. Needs the `write` scope.

Cost for your account: about 25 requests for channel contents, 23 for channel parents, and one per block for the social layer. A full first sync is a few hundred requests, two to three minutes at the free-tier limit.

### What the API does not give us

- Search. `GET /v3/search` is Premium only and you are on the free tier. Marginalia has to index your content itself. That is fine, because the index is needed for embeddings anyway.
- Block-to-block links. Connections are only block-to-channel or channel-to-channel. Every computed connection lives in Marginalia's database. Connections can now carry metadata (up to 50 key-value pairs), so a note could be written back onto a real connection later.
- Bulk access. The terms say the API is for integrations, not bulk collection. Syncing your own account is normal use. The design should still fetch pages on demand, cache with ETags, and only look up connections for your own blocks.

## 4. Your account today

Numbers from your 12 public channels, pulled on 3 September 2026. Private channels will roughly double them.

| | |
|---|---|
| 12 (23) | Public channels (all channels, from your profile count) |
| 105 | Unique blocks across the public channels |
| 81 / 16 / 3 / 3 / 2 | Images / links / text / attachments / embeds |
| 38 | Blocks with a source link |
| 26 | Blocks with a description |
| 57 | Blocks first created by someone else. You connected them from elsewhere on Are.na, or a collaborator added them. |
| 1 | Blocks that sit in two of your channels |
| 1 + 1 | Nested channels. One of yours holds someone else's channel, and one of yours sits inside someone else's. |
| 77 of 105 | Blocks added in 2026. The collection is young and growing. |
| 39 / 31 / 10 | Largest channels: Studio Collaborative, Studio Ananmay Sharan, nutmeg. Nine channels have six blocks or fewer. |

The finding that shapes the design: drawn as it is, your network is twelve separate clusters joined by one block. The connections have to be computed.

What the numbers mean:

- Are.na's own structure gives almost no cross-links. The Map view (section 7) would be empty of lines without the computed layers.
- The social layer is real. I looked up 71 of your blocks. 18 of them sit in other people's public channels, across 415 distinct channels. The channels with the most overlap match your interests directly. "+ Abnormal Computing" shares three blocks with your studio and interface channels. "footy loops", "Coppa C", and "Futebol" each share two blocks with "le foot". These are curated by people, they have titles, and each one is a place to keep going.
- Popular blocks are weak evidence. Seven of your images sit in about 50 other channels each. A channel that shares one such image with you is not a neighbor. The ranking has to discount blocks by how widely they are shared.
- Text is thin. Only 38 blocks have a link and 26 have a description. Image embeddings do most of the semantic work, and captions from a vision model would help the text search.

## 5. The graph model

Nodes:

- Block. One per Are.na block. Fields: Are.na id, type, title, description, source URL, image URLs, created date, who created it, and an embedding.
- Channel. One per Are.na channel. Fields: Are.na id, slug, title, description, owner, counts, visibility, an embedding (the mean of its blocks), and a flag for whether it is yours.
- Suggested channel. A channel owned by someone else that we found through your blocks. Same fields as a channel, plus the list of your blocks it contains. Stored apart from your own channels so it never counts as yours.

Edges. Every edge has a kind, a weight, a short explanation, a source, and a status. The status is one of `from_arena`, `computed`, or `suggested`. Suggested edges point outside your collection. A line between two things is trivia. The sentence that explains the line is the product, so every edge kind produces one.

| Kind | Between | Weight | Explanation it produces |
|---|---|---|---|
| contains | channel and block, or channel and channel | 1, from Are.na | "Connected on 12 March 2026 by you." |
| shares | two of your channels | number of shared blocks | "le foot and nutmeg share 1 block: [thumbnail]." |
| appears_in | your block and someone else's channel | discounted by the block's popularity | "This image is also in footy loops (tatiana-zancajo, 194 items)." |
| similar | two blocks, or two channels | embedding similarity | "Close in meaning to [thumbnail] in interface-think, which shares no channel with it." |

## 6. Where connections come from

### Layer 1. Structure

Read all `contains` edges from Are.na. Compute `shares` edges between your channels. Cost: one request per 100 items per channel, plus one request per channel for its parents. For your account that is about 50 requests at first login and a few per day after that.

### Layer 2. Other people

For each of your blocks, call `/v3/blocks/{id}/connections?filter=EXCLUDE_OWN`. Group the results by channel. Score each channel by four things:

- Overlap. The number of your blocks it contains.
- Specificity. Each shared block counts 1 divided by log(2 + the number of channels that block is in). A block in 50 channels counts for little. This is the single most important term.
- Size. A penalty for channels over a few hundred items, because large channels are less specific.
- Bridging. A bonus when the channel touches blocks from two or more of your channels, because that is a link between your clusters that you do not have yet.

Cost: one request per block, spread over a minute or two. Cache per block and refresh weekly.

This layer borrows other people's curation. No model, no Wikipedia, and every suggestion has a title, an author, and a place to click through to.

### Layer 3. Meaning

Embed every block with a model that handles both images and text, e.g. a CLIP-style model run locally or a hosted multimodal embedding API. Text and link blocks are embedded from their title, description, and source title. Images are embedded from the image itself. Build `similar` edges between blocks that are close and do not share a channel. Compute each channel's embedding as the mean of its blocks, which gives channel-to-channel similarity even when no block is shared.

### What "unexpected" means, precisely

An unexpected connection is a pair of things that are close in meaning and far apart in your structure. Score = similarity × structural distance, where structural distance is 0 for two blocks in the same channel, 1 for blocks in channels that share a block, and 2 for blocks in channels with nothing in common. The Margin panel (section 7) lists the top pairs by this score.

### Taste, version 1

Taste is the ranking above plus four rules:

- Never show a connection between two items in the same channel. You already know it.
- Prefer connections that cross clusters.
- Prefer channels curated by one person over channels with many collaborators.
- Discount anything very popular.

### Taste, later

Record what you click, expand, open, and dismiss. Use that as feedback to adjust the weights. This is the cheapest way for the ranking to learn your taste instead of a general one.

## 7. The views

Three views, and one rule that applies to all of them: never draw every block at once. Graph tools become unreadable when they try.

### Map

Nodes are your channels, sized by block count. Lines are `shares` edges, with thickness for the number of shared blocks, and `contains` edges between channels, drawn in a different style because nesting is a different relation. Suggested channels from other people sit at the edge of the map, faded, attached to the channels they overlap with. With 23 channels the map fits on one screen and a force-directed layout has little to untangle.

### Focus

Click anything and it moves to the center. For a block: its thumbnail large, the channels that contain it, its nearest blocks by embedding with thumbnails, and the other people's channels it appears in. For a channel: its blocks as a grid of thumbnails, the other channels its blocks touch, and its suggested neighbors. One or two steps out, no more.

### Margin

A panel next to the graph that lists ranked connections as sentences with sources, e.g. "footy loops (tatiana-zancajo, 194 items) contains 2 of your blocks from le foot." Most of the value shows up here, because a ranked sentence is easier to read than a line in a graph. The graph shows where things are. The Margin panel explains why they are connected. The panel is the product's name: everything the machine adds is a note in the margin of your collection, with a source.

### Nesting

An Are.na channel can sit inside several channels, so nesting is not a tree and cannot be drawn as boxes inside boxes. Treat it as an edge type in the Map, and let you enter a channel, which makes it the Focus, to see what it holds. Channels inside channels become something you move through rather than a diagram you untangle.

### Search

A search box over your own blocks and channels, matching titles, descriptions, and source domains, plus semantic search over the embeddings once they exist. This replaces the Premium search endpoint.

### Rendering

For a few thousand nodes, d3-force with canvas rendering and image thumbnails is enough and simple. If the graph grows past that, sigma.js (WebGL) handles tens of thousands. Cytoscape.js is the option if you decide you want compound (nested) nodes after all.

## 8. Build plan

Each phase is usable on its own. Phase 2 is the first thing worth looking at.

1. Login and sync. Register an Are.na OAuth app. Web app with PKCE login through `@aredotna/sdk`. Fetch `/v3/me` and your contents. Store channels, blocks, and `contains` edges in a database, with ETags. Proves: auth works, the data model holds your real account, and private channels come through.
2. Map and Focus. Compute `shares` edges. Draw the Map. Click into Focus. Thumbnails everywhere. Proves: the network is readable, and the structural layer is as thin as expected.
3. Other people. Fetch block connections with `EXCLUDE_OWN`, paced to the rate limit and cached. Compute suggested channels and rank them with the specificity discount. Add them to the Map and the Margin panel. Proves: the social layer gives real neighbors with titles and sources.
4. Meaning. Embed blocks and channels. Compute `similar` edges and unexpected pairs. Add text and semantic search. Proves: connections appear between channels that share nothing, and the ranking surfaces ones you find interesting.
5. Stretch. Add a block from Marginalia (`POST /v3/blocks`, needs the `write` scope) and watch it land on the Map with its connections. This is the loop the whole idea is about, and it is small once phases 1 to 4 exist.

Stack suggestion: a Next.js or SvelteKit site, Postgres with pgvector for the graph and the embeddings, and a small sync worker that respects the rate limit. Pick whichever framework you would enjoy. Nothing here depends on the choice.

## 9. Not in the MVP

- Facts from Wikidata and Wikipedia (the Eugene Levy layer). This needs entity matching, which needs cleaner text than most of your blocks have. It fits best after embeddings exist, and it works best on link and text blocks.
- The capture shortcut for podcasts and videos.
- Imports from Letterboxd and Last.fm.
- Writing a note back to Are.na when you keep a suggestion. The API supports it, including metadata on connections, so this is easy later.
- Sharing your map with other people.

## 10. Risks and open questions

- Rate limits. 120 per minute is plenty for one account. A full first sync is a few hundred requests. Do it once, cache with ETags, and refresh a channel when you open it.
- Terms of use. Looking up connections for your own blocks is integration use. Do not crawl other people's channels beyond what your blocks touch.
- Image embeddings. They cost either a hosted API call per image or a local model. A few hundred images is trivial either way. Decide hosted or local in phase 4.
- Popular blocks. Without the popularity discount, the social layer fills with generic channels. The discount is the most important part of the ranking.
- Private channels. With login they appear, and they may change the picture a lot. 11 of your 23 channels are private.
- Open: which framework, where it runs, whether other people's channel data gets stored or fetched live, and whether a suggested channel opens in Are.na or inside Marginalia.

## 11. Next step

Register an OAuth application at https://www.are.na/developers/oauth/applications, or make a personal access token for local development. Then build phases 1 and 2 together. That is the smallest thing that shows your Are.na as a network.

If you want one more check before any code, layer 2 and a rough version of layer 3 can be run by hand on your public blocks to show the ranked Margin as a list.
