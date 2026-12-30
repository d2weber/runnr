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
- Maps come from OpenStreetMap, downloaded once in a browser and loaded back
  into the app. The Maps dialog has one link, **Download all maps**: it opens a
  small page hosted from this repository, which asks Overpass for the roads,
  water and place names inside the rectangle around every run on the device and
  saves the answer as one gzipped file. Load it with **Load map file**. The app
  itself makes no network request — the page does, which is also what gives the
  request a `Referer`, so `overpass-api.de` answers it instead of 406-ing the
  way it does to a link tapped in a chat.
- That one request is deliberately lean. A run's rectangle is tight — the
  sample 5 km loop covers 0.6 km², which is 88 KB of `out tags geom` JSON, 11 KB
  gzipped and 26 KB once trimmed and stored, for 101 streets and a place name.
  Footways, service roads and landuse polygons are left out on purpose: asking
  for them made an 8 km² area 32 MB, which no public instance serves in
  reasonable time. Packs live in IndexedDB on the device and can be shared into
  the chat as a file, so one download covers everybody. A run without a pack
  still draws its track.
- The link carries only rectangles (`?b=lat,lon,lat,lon;...`), about 30
  characters per run, and the page builds the Overpass query from them. The
  picker takes that `.json.gz` (or a plain Overpass JSON file) and a pack shared
  from another member; OSM XML and GeoJSON are not imported.

## Install

Build `runlog.xdc` and open it in Delta Chat ("Send app to chat" / attach as an
app). Fill in `source_code_url` in `manifest.toml` before publishing.

The download link points at `HELPER_URL` in `src/lib/map.js` —
`https://d2weber.github.io/runnr/` — which is where the `pages` workflow
publishes `site/` on every push to `main`. Change the constant if you publish
elsewhere.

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
| `src/lib/map.js` | bbox maths, Mercator projection, the download link, JSON → SVG layers |
| `site/` | the map download page and its Overpass query builder |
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
- One request per download, cached on the device: a pack is never re-fetched.
  A run uses the saved pack it overlaps most, so a run at the edge of a saved
  area draws a partly blank map.
- OSM data is © OpenStreetMap contributors, ODbL; the attribution is drawn on
  every map.
