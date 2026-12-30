import test from "node:test";
import assert from "node:assert/strict";
import {
  bboxOf,
  bboxUnion,
  bboxOverlap,
  bufferBbox,
  packId,
  merc,
  makeProjector,
  buildGeometry,
  layoutLabels,
  parseOverpass,
  trimPack,
  packBBox,
  mapDataUrl,
  HELPER_URL,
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

test("overlap decides whether a pack covers a run", () => {
  const pack = { minLat: 47.9, minLon: 10.9, maxLat: 48.2, maxLon: 11.3 };
  const run = { minLat: 48, minLon: 11, maxLat: 48.1, maxLon: 11.1 };
  assert.ok(bboxOverlap(pack, run) > 0.01);
  assert.equal(bboxOverlap(run, pack), bboxOverlap(pack, run));
  // a pack that only touches an edge, or misses it, does not count
  assert.equal(bboxOverlap(pack, { minLat: 48.2, minLon: 11.4, maxLat: 48.3, maxLon: 11.5 }), 0);
  assert.ok(Math.abs(bboxOverlap(run, { minLat: 48.01, minLon: 11.01, maxLat: 48.02, maxLon: 11.02 }) - 0.0001) < 1e-12);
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

test("the map link carries rectangles, not a query", () => {
  const a = { minLat: 48.11, minLon: 11.5292, maxLat: 48.1699, maxLon: 11.6216 };
  const b = { minLat: 52.4, minLon: 13.2, maxLat: 52.55, maxLon: 13.5 };
  const url = mapDataUrl([a, b]);
  assert.ok(url.startsWith(HELPER_URL + "?b="));
  const boxes = new URL(url).searchParams.get("b").split(";").map((p) => p.split(",").map(Number));
  assert.deepEqual(boxes, [
    [a.minLat, a.minLon, a.maxLat, a.maxLon],
    [b.minLat, b.minLon, b.maxLat, b.maxLon],
  ]);
  // 100 runs must still fit comfortably in a request line
  const many = Array.from({ length: 100 }, () => a);
  assert.ok(mapDataUrl(many).length < 4000, `url is ${mapDataUrl(many).length} chars`);
});
