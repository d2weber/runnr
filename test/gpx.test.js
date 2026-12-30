import test from "node:test";
import assert from "node:assert/strict";
import { encodeTrack, decodeTrack, simplify, decimate, trimEnds } from "../src/lib/gpx.js";
import { haversine, cumulative } from "../src/lib/stats.js";

const M_PER_DEG_LAT = 111194.9266;
const M_PER_DEG_LON = (lat) => 111194.9266 * Math.cos((lat * Math.PI) / 180);

/** A wiggly track so Douglas–Peucker cannot collapse it to a line. */
function wiggly(n, step = 30, speed = 3) {
  const lat0 = 48;
  const dLon = step / M_PER_DEG_LON(lat0);
  return Array.from({ length: n }, (_, i) => ({
    lat: lat0 + (i % 2 ? 0.00045 : -0.00045),
    lon: 11.5 + i * dLon,
    t: 1_700_000_000 + i * Math.round(step / speed),
    ele: 500 + Math.round(i / 10),
  }));
}

test("encode/decode keeps the shape, the times and the elevation", () => {
  const pts = wiggly(50);
  const back = decodeTrack(encodeTrack(pts));
  assert.ok(back.length >= 3, "expected a decodable track");

  assert.ok(Math.abs(back[0].lat - pts[0].lat) < 1e-4);
  assert.ok(Math.abs(back[0].lon - pts[0].lon) < 1e-4);
  assert.equal(back[0].t, pts[0].t);
  assert.ok(Math.abs(back[0].ele - pts[0].ele) < 0.1);

  const last = pts.at(-1);
  assert.ok(Math.abs(back.at(-1).lat - last.lat) < 1e-4);
  assert.ok(Math.abs(back.at(-1).lon - last.lon) < 1e-4);
  assert.equal(back.at(-1).t, last.t);

  const a = cumulative(pts).at(-1);
  const b = cumulative(back).at(-1);
  assert.ok(Math.abs(a - b) / a < 0.02, `distance drifted: ${a} -> ${b}`);
});

test("elevation survives the round trip at 0.1 m precision", () => {
  const pts = Array.from({ length: 20 }, (_, i) => ({ lat: 48 + i * 0.001, lon: 11, t: 1_700_000_000 + i * 10, ele: 100.5 + i * 0.1 }));
  const back = decodeTrack(encodeTrack(pts));
  assert.ok(Math.abs(back[0].ele - 100.5) < 0.05);
  assert.ok(Math.abs(back.at(-1).ele - (100.5 + 19 * 0.1)) < 0.05);
});

test("a track without elevation decodes without elevation", () => {
  const pts = Array.from({ length: 20 }, (_, i) => ({ lat: 48 + i * 0.001, lon: 11, t: 1_700_000_000 + i * 10, ele: null }));
  const back = decodeTrack(encodeTrack(pts));
  assert.equal(back[0].ele, null);
});

test("a 3600-point track stays under the 24 KB budget", () => {
  // one hour at 3 m/s, one sample per second — a realistic 1 Hz export
  const pts = Array.from({ length: 3600 }, (_, i) => ({
    lat: 48 + Math.sin(i / 40) * 0.004,
    lon: 11 + i * 0.00002,
    t: 1_700_000_000 + i,
    ele: 500 + Math.sin(i / 30) * 20,
  }));
  const enc = encodeTrack(pts);
  assert.ok(enc.length <= 24000, `encoded ${enc.length} chars`);

  const back = decodeTrack(enc);
  assert.ok(back.length > 2);
  assert.ok(back.length < pts.length, "expected decimation");
  const real = cumulative(pts).at(-1);
  const kept = cumulative(back).at(-1);
  assert.ok(Math.abs(real - kept) / real < 0.05, `${real} -> ${kept}`);
});

test("decimate keeps an endpoint every 5 s or 15 m", () => {
  const pts = Array.from({ length: 20 }, (_, i) => ({ lat: 48, lon: 11 + i * 0.00001, t: 1_700_000_000 + i, ele: null }));
  const out = decimate(pts);
  assert.ok(out.length < pts.length);
  assert.equal(out[0], pts[0]);
  for (let i = 1; i < out.length; i++) {
    const dt = out[i].t - out[i - 1].t;
    assert.ok(dt >= 5 || haversine(out[i - 1], out[i]) >= 15);
  }
});

test("simplify keeps the ends and drops a straight middle", () => {
  const pts = Array.from({ length: 50 }, (_, i) => ({ lat: 48, lon: 11 + i * 0.001, t: i, ele: null }));
  const out = simplify(pts, 3);
  assert.equal(out.length, 2);
  assert.equal(out[0], pts[0]);
  assert.equal(out[1], pts.at(-1));
});

test("trimEnds hides the first and last metres", () => {
  const pts = Array.from({ length: 41 }, (_, i) => ({ lat: 48, lon: 11 + i * 0.0002, t: i * 10, ele: null }));
  const total = cumulative(pts).at(-1);
  const out = trimEnds(pts, 200);
  assert.ok(out.length < pts.length);
  const kept = cumulative(out).at(-1);
  assert.ok(Math.abs(total - kept - 400) < 40, `trimmed ${total - kept} m`);
});

test("an empty or single-point track encodes and decodes without throwing", () => {
  assert.deepEqual(decodeTrack(""), []);
  const one = [{ lat: 48, lon: 11, t: 1_700_000_000, ele: null }];
  const back = decodeTrack(encodeTrack(one));
  assert.equal(back.length, 1);
  assert.equal(back[0].lat, 48);
});
