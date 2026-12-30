# Runlog

A Strava-shaped running log for a Delta Chat group, packaged as a webxdc app.
Everyone in the chat imports their own GPX files; the feed, splits and
leaderboard are the same for every member. No accounts, no server, no network
calls from the app.

## How it works

- An imported run travels as one encrypted webxdc update: name, distance,
  moving time, elevation, best 5 k / 10 k, and the track encoded as deltas +
  varints + base64 (≤ 24 KB, decimated to one point per 5 s / 15 m and
  Douglas–Peucker simplified).
- Deletes are tombstones; the chat message stays, the run disappears.
- The whole log is replayed from the update history on every start — there is
  no local activity cache to go stale.
- Maps come from OpenStreetMap vector data that a member downloads once in
  their browser and loads back into the app. The link asks for the roads,
  water, parks and place names of one rectangle using `out tags geom`. That is
  ~0.16 MB per km² of JSON — 7 MB for a 45 km² area, about 1 MB over the wire
  because browsers and Overpass negotiate gzip — and about 2 MB once trimmed
  and stored. Footways, service roads and landuse polygons are left out on
  purpose: at a 6 km wide map they are sub-pixel, and asking for them made the
  same rectangle 32 MB, which no public instance will serve in reasonable time. Packs live in IndexedDB on the device and can be
  shared into the chat as a file, so one download covers everybody. A run
  without a pack still draws its track.
- The app makes no network requests. The only link it produces is an Overpass
  query URL, which contains a rectangle and nothing else.

### Which Overpass instance

The link points at `overpass.private.coffee` first, with `overpass-api.de` as
the alternate. That order is deliberate: since 19 April 2026 the main instance
answers **406 Not Acceptable** to any request that does not look like a page
view — no `Referer`, or a library User-Agent — and it does that *before* it
looks at the query. A link tapped inside a chat app sends no Referer, so it
always fails there, while the same URL opened from a web page works. Community
mirrors serve the same data and do not have that rule. The dialog offers both
mirrors plus a link to Overpass Turbo, whose own page does the fetching with a
Referer, for when both mirrors are busy.

The picker accepts four shapes: Overpass JSON (`out geom` / `out tags geom`),
Overpass Turbo's GeoJSON export, Overpass XML (`out geom` or `api/0.6/map`), and
a `.gz` shared from another member.

## Install

Build `runlog.xdc` and open it in Delta Chat ("Send app to chat" / attach as an
app). Fill in `source_code_url` in `manifest.toml` before publishing.

```
npm install
npm run build          # -> runlog.xdc
```

## Trying it by hand

```
npm run dev
```

Open the printed localhost URL in a browser. `sample/run.gpx` is a 5.2 km loop
around Munich; `sample/run-no-time.gpx` has no timestamps, for the error path.
The dev mock keeps the update history in localStorage, so a reload behaves like
a chat replay. `window.__runlogReset()` in the console starts over.

For the real thing, attach `runlog.xdc` to a Delta Chat chat (drag it into the
chat on desktop). Every member taps it to open their own copy.

## Development

```
npm run dev            # Vite with a fake webxdc (localStorage backed)
npm test               # node --test, pure logic only
npm run build          # vite build + packaging guards
```

`npm run dev` installs `window.webxdc` from `src/lib/webxdc-mock.js`: updates
are stored in localStorage and replayed like a real client, file picking opens a
real file input, `sendToChat` downloads the file. `window.__runlogReset()`
clears the mock history.

`npm run build` refuses to produce a zip with a module script, an absolute path,
or a file that does not belong there. The output is one classic script, one
stylesheet, `index.html` and `manifest.toml` — about 100 KB in total, no map
data inside.

## Layout

| file | what it owns |
| --- | --- |
| `src/lib/gpx.js` | GPX parsing, decimation, simplification, track codec |
| `src/lib/stats.js` | distance, moving time, gain, splits, best 5 k/10 k, weeks |
| `src/lib/map.js` | bbox maths, Mercator projection, Overpass query, JSON/GeoJSON/XML → SVG layers |
| `src/lib/store.svelte.js` | update log, identity, map packs (IndexedDB) |
| `src/lib/*.svelte` | feed, detail, board, import and map dialogs |

## Limits

- webxdc cannot read chat attachments, so import always goes through the app's
  own file picker; a shared map pack is saved and then loaded the same way.
- Clients without `senderAddr` / `getSelfAddr` identify people by display name,
  so two members with the same name merge. Own runs are also tracked by id.
- Best 5 k / 10 k are computed from the decimated track, so they can be off by
  one interpolation step.
- Map packs are capped at 8 MB each and 32 MB in total per device.
- One lean query per area, cached on the device: a pack is never re-fetched, and
  a 45 km² area is one request of ~7 MB (second downloads for the same
  rectangle come from the server's cache).
- OSM data is © OpenStreetMap contributors, ODbL; the attribution is drawn on
  every map.
