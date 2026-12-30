import test from "node:test";
import assert from "node:assert/strict";
import {
  bboxOf,
  bboxUnion,
  bboxContains,
  bboxAreaKm2,
  bufferBbox,
  packId,
  merc,
  makeProjector,
  buildGeometry,
  layoutLabels,
  parseOverpass,
  trimPack,
  packBBox,
  overpassUrl,
  overpassQuery,
  turboUrl,
  geojsonElements,
  OVERPASS_HOSTS,
  packSizeEstimate,
  ROAD_STYLES,
} from "../src/lib/map.js";

const overpass = {
  elements: [
    { type: "way", tags: { highway: "primary", name: "Main" }, geometry: [{ lat: 48, lon: 11 }, { lat: 48, lon: 11.01 }] },
    { type: "way", tags: { highway: "footway" }, geometry: [{ lat: 48.001, lon: 11 }, { lat: 48.001, lon: 11.01 }] },
    { type: "way", tags: { highway: "proposed" }, geometry: [{ lat: 48.002, lon: 11 }, { lat: 48.002, lon: 11.01 }] },
    { type: "way", tags: { building: "yes" }, geometry: [{ lat: 48, lon: 11 }, { lat: 48.0005, lon: 11.0005 }] },
    { type: "way", tags: { natural: "water" }, geometry: [{ lat: 48, lon: 11 }, { lat: 48.005, lon: 11 }, { lat: 48.005, lon: 11.005 }, { lat: 48, lon: 11 }] },
    { type: "way", tags: { waterway: "stream" }, geometry: [{ lat: 48, lon: 11 }, { lat: 48.01, lon: 11 }] },
    { type: "way", tags: { landuse: "grass" }, geometry: [{ lat: 48, lon: 11 }, { lat: 48.02, lon: 11.02 }] },
    { type: "node", lat: 48.01, lon: 11.01, tags: { place: "town", name: "Neuhausen" } },
    { type: "node", lat: 48.01, lon: 11.02, tags: { amenity: "bench" } },
  ],
};

test("bbox of a track and of a union", () => {
  const a = bboxOf([{ lat: 48, lon: 11 }, { lat: 48.1, lon: 11.2 }]);
  assert.deepEqual(a, { minLat: 48, minLon: 11, maxLat: 48.1, maxLon: 11.2 });
  const u = bboxUnion(a, { minLat: 47, minLon: 10, maxLat: 48.05, maxLon: 11.1 });
  assert.deepEqual(u, { minLat: 47, minLon: 10, maxLat: 48.1, maxLon: 11.2 });
});

test("a 3 km buffer grows the box by about 3 km on every side", () => {
  const b = { minLat: 48, minLon: 11, maxLat: 48.1, maxLon: 11.1 };
  const buffered = bufferBbox(b, 3000);
  const dLatM = (b.minLat - buffered.minLat) * 110574;
  const dLonM = (b.minLon - buffered.minLon) * 111320 * Math.cos((48.05 * Math.PI) / 180);
  assert.ok(Math.abs(dLatM - 3000) < 20, `lat buffer ${dLatM}`);
  assert.ok(Math.abs(dLonM - 3000) < 20, `lon buffer ${dLonM}`);
});

test("area of a one-degree box near the equator", () => {
  const km2 = bboxAreaKm2({ minLat: 0, minLon: 0, maxLat: 1, maxLon: 1 });
  assert.ok(Math.abs(km2 - 12308) < 200, `got ${km2}`);
});

test("containment decides whether a pack covers a run", () => {
  const pack = { minLat: 47.9, minLon: 10.9, maxLat: 48.2, maxLon: 11.3 };
  assert.equal(bboxContains(pack, { minLat: 48, minLon: 11, maxLat: 48.1, maxLon: 11.1 }), true);
  assert.equal(bboxContains(pack, { minLat: 48, minLon: 11, maxLat: 48.3, maxLon: 11.1 }), false);
});

test("pack ids are stable for the same box and differ for another", () => {
  const a = { minLat: 48.000001, minLon: 11, maxLat: 48.1, maxLon: 11.1 };
  const b = { minLat: 48.000002, minLon: 11, maxLat: 48.1, maxLon: 11.1 };
  assert.equal(packId(a), packId(b));
  assert.notEqual(packId(a), packId({ ...a, maxLat: 48.2 }));
});

test("mercator is centred at 0/0 and north is up", () => {
  const centre = merc(0, 0);
  assert.ok(Math.abs(centre.x - 0.5) < 1e-12);
  assert.ok(Math.abs(centre.y - 0.5) < 1e-12);
  assert.ok(merc(50, 0).y < merc(40, 0).y);
  assert.ok(merc(0, 20).x > merc(0, 10).x);
});

test("projector puts the box centre in the middle of the viewBox", () => {
  const b = { minLat: 48, minLon: 11, maxLat: 48.1, maxLon: 11.2 };
  const p = makeProjector(b, 1000);
  const [x, y] = p.project(48.05, 11.1);
  assert.ok(Math.abs(x - p.w / 2) < 1);
  assert.ok(Math.abs(y - p.h / 2) < 1);

  const [x0, y0] = p.project(b.maxLat, b.minLon); // north-west corner
  const [x1, y1] = p.project(b.minLat, b.maxLon); // south-east corner
  assert.ok(x0 >= 0 && x1 <= p.w + 0.001);
  assert.ok(y0 >= 0 && y1 <= p.h + 0.001);
  assert.ok(p.pxPerM > 0);
});

test("a straight north-south run gets a map that fits a phone", () => {
  const tall = { minLat: 48, minLon: 11, maxLat: 48.06, maxLon: 11.001 };
  const p = makeProjector(tall, 400);
  assert.ok(p.h <= 400 * 1.4 + 1, `map is ${p.h} px tall for a 400 px wide box`);
  // nothing is cropped: both ends stay inside the viewBox
  const [x0, y0] = p.project(tall.maxLat, tall.minLon);
  const [x1, y1] = p.project(tall.minLat, tall.maxLon);
  assert.ok(y0 >= 0 && y1 <= p.h);
  assert.ok(x0 >= 0 && x1 <= p.w);
});

test("a zero-size box does not blow up", () => {
  const p = makeProjector({ minLat: 48, minLon: 11, maxLat: 48, maxLon: 11 });
  const [x, y] = p.project(48, 11);
  assert.ok(Number.isFinite(x) && Number.isFinite(y));
});

test("overpass JSON becomes layers; unknown tags are dropped", () => {
  const layers = parseOverpass(overpass);
  assert.equal(layers.roads.length, 2);
  assert.deepEqual(layers.roads.map((r) => r.cls).sort(), ["footway", "primary"]);
  assert.equal(layers.water.length, 2);
  assert.equal(layers.water.filter((w) => w.line).length, 1);
  assert.equal(layers.landuse.length, 1);
  assert.deepEqual(layers.labels, [{ lat: 48.01, lon: 11.01, name: "Neuhausen", place: "town" }]);
});

test("every rendered road class has a style", () => {
  for (const road of parseOverpass(overpass).roads) assert.ok(ROAD_STYLES[road.cls]);
});

test("junk is refused with a readable message", () => {
  assert.throws(() => parseOverpass({ nope: true }), /Overpass JSON/);
  assert.throws(() => parseOverpass(null), /Overpass JSON/);
});

test("trimPack keeps only what we draw", () => {
  const { data } = trimPack(overpass);
  const classified = data.elements.filter((e) => e.type === "way").map((e) => Object.keys(e.tags).join("+"));
  assert.ok(classified.includes("highway"));
  assert.ok(!classified.some((k) => k.includes("building")));
  assert.ok(!classified.some((k) => k.includes("amenity")));
  assert.deepEqual(Object.keys(packBBox(data)), ["minLat", "minLon", "maxLat", "maxLon"]);
});

test("empty layers render to empty geometry without throwing", () => {
  const p = makeProjector({ minLat: 48, minLon: 11, maxLat: 48.1, maxLon: 11.1 });
  const geo = buildGeometry({ water: [], landuse: [], roads: [], labels: [] }, p.project, p.w, p.h);
  assert.deepEqual(geo.roadPaths, []);
  assert.deepEqual(geo.water, []);
  assert.equal(geo.landuse, "");
  assert.deepEqual(geo.labels, []);
});

test("a single-element pack still draws a path", () => {
  const p = makeProjector({ minLat: 48, minLon: 11, maxLat: 48.1, maxLon: 11.1 });
  const layers = parseOverpass({ elements: [{ type: "way", tags: { highway: "residential" }, geometry: [{ lat: 48, lon: 11 }, { lat: 48.1, lon: 11.1 }] }] });
  const geo = buildGeometry(layers, p.project, p.w, p.h);
  assert.equal(geo.roadPaths.length, 1);
  assert.ok(geo.roadPaths[0].d.startsWith("M"));
});

test("labels that collide are skipped", () => {
  const p = makeProjector({ minLat: 48, minLon: 11, maxLat: 48.1, maxLon: 11.1 });
  const placed = layoutLabels(
    [
      { lat: 48.05, lon: 11.05, name: "Neuhausen", place: "town" },
      { lat: 48.0501, lon: 11.0501, name: "Neuhausen", place: "village" },
      { lat: 48.09, lon: 11.09, name: "Schwabing", place: "suburb" },
    ],
    p.project,
    p.w,
    p.h,
  );
  assert.equal(placed.length, 2);
  assert.ok(placed.some((l) => l.name === "Schwabing"));
});

test("labels outside the viewBox are dropped", () => {
  const p = makeProjector({ minLat: 48, minLon: 11, maxLat: 48.1, maxLon: 11.1 });
  const placed = layoutLabels([{ lat: 40, lon: 9, name: "Far away", place: "city" }], p.project, p.w, p.h);
  assert.equal(placed.length, 0);
});

test("the overpass link asks for a light pack, not the whole city", () => {
  const b = bufferBbox({ minLat: 48, minLon: 11, maxLat: 48.1, maxLon: 11.1 }, 3000);
  const url = overpassUrl(b);
  assert.ok(url.startsWith(OVERPASS_HOSTS[0] + "?data="));
  // overpass-api.de 406s any request without a Referer, so it cannot come first
  assert.ok(!OVERPASS_HOSTS[0].includes("overpass-api.de"));
  assert.ok(OVERPASS_HOSTS.at(-1).includes("overpass-api.de"));
  for (const h of OVERPASS_HOSTS) assert.ok(h.startsWith("https://") && h.endsWith("/api/interpreter"));

  const q = overpassQuery(b);
  assert.ok(q.startsWith("[out:json][timeout:"));
  assert.match(q, /\[bbox:-?\d+\.\d+,-?\d+\.\d+,-?\d+\.\d+,-?\d+\.\d+\]/);
  assert.ok(q.includes("out tags geom"));
  // these were 60 % of the bytes for no pixels at a 6 km wide map
  assert.ok(!q.includes('["landuse"]'));
  assert.ok(!q.includes('"service"'));
  assert.ok(!q.includes('"footway"'));
  assert.ok(q.includes('way["highway"~"^(motorway|trunk|primary|'));
  assert.ok(q.includes('node["place"~"^(city|town|village|suburb)$"]'));
  assert.ok(url.length < 600, `url is ${url.length} chars`);

  const mirror = overpassUrl(b, OVERPASS_HOSTS[1]);
  assert.ok(mirror.startsWith(OVERPASS_HOSTS[1]));
  assert.equal(decodeURIComponent(mirror.split("data=")[1]), q);
});

test("a Turbo GeoJSON export becomes the same layers", () => {
  const geojson = {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: { "@id": "way/1", highway: "primary", name: "Sendlinger Str." },
        geometry: { type: "LineString", coordinates: [[11.56, 48.13], [11.57, 48.135]] },
      },
      {
        type: "Feature",
        properties: { natural: "water" },
        geometry: { type: "Polygon", coordinates: [[[11.56, 48.13], [11.562, 48.13], [11.562, 48.132], [11.56, 48.13]]] },
      },
      { type: "Feature", properties: { building: "yes" }, geometry: { type: "LineString", coordinates: [[11.56, 48.13], [11.561, 48.131]] } },
      { type: "Feature", properties: { place: "suburb", name: "Altstadt" }, geometry: { type: "Point", coordinates: [11.57, 48.137] } },
      { type: "Feature", properties: { highway: "service" }, geometry: null },
    ],
  };
  const elements = geojsonElements(geojson);
  const layers = parseOverpass({ elements });
  assert.equal(layers.roads.length, 1);
  assert.equal(layers.roads[0].cls, "primary");
  assert.equal(layers.water.length, 1);
  assert.deepEqual(layers.labels, [{ lat: 48.137, lon: 11.57, name: "Altstadt", place: "suburb" }]);
  assert.equal(layers.landuse.length, 0, "a building is not a landuse");

  const { data } = trimPack({ elements });
  assert.equal(data.elements.filter((e) => e.type === "way").length, 2);

  assert.throws(() => geojsonElements({ type: "Feature" }), /FeatureCollection/);
});

test("the Turbo link carries the query and asks for it to run", () => {
  const b = { minLat: 48, minLon: 11, maxLat: 48.1, maxLon: 11.1 };
  const url = turboUrl(b);
  assert.ok(url.startsWith("https://overpass-turbo.eu/?Q="));
  assert.ok(url.endsWith("&R"));
  assert.equal(decodeURIComponent(url.slice(url.indexOf("Q=") + 2, url.indexOf("&R"))), overpassQuery(b));
});

test("the download estimate matches real data within a factor of three", () => {
  // measured: this 45 km2 box of central Munich is 8.0 MB and 1.9 MB trimmed
  const real = { minLat: 48.1105, minLon: 11.5292, maxLat: 48.1699, maxLon: 11.6216 };
  const est = packSizeEstimate(real);
  assert.ok(est.low < 8e6 && est.high > 8e6, `estimate ${est.low}-${est.high}`);
  assert.ok(bboxAreaKm2(real) > 40 && bboxAreaKm2(real) < 50);
});

test("size estimate grows with the area", () => {
  const small = packSizeEstimate({ minLat: 48, minLon: 11, maxLat: 48.02, maxLon: 11.02 });
  const big = packSizeEstimate({ minLat: 48, minLon: 11, maxLat: 48.2, maxLon: 11.2 });
  assert.ok(big.low > small.low);
  assert.ok(small.low < small.high);
});
