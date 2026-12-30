import test from "node:test";
import assert from "node:assert/strict";
import { haversine, cumulative, movingTime, elevationGain, splits, bestEffort, derive, weekStart, monthStart, bucketOf, timeAt } from "../src/lib/stats.js";

const M_PER_DEG_LAT = 111194.9266;
const M_PER_DEG_LON = (lat) => 111194.9266 * Math.cos((lat * Math.PI) / 180);

/** A straight eastward track at `lat`: `n` points, `step` metres apart, `speed` m/s, no pauses. */
function line(n, step = 100, speed = 5, lat = 48) {
  const dLon = step / M_PER_DEG_LON(lat);
  return Array.from({ length: n }, (_, i) => ({ lat, lon: 11.5 + i * dLon, t: 1_700_000_000 + i * (step / speed), ele: 0 }));
}

test("haversine: one degree of latitude is 111.19 km", () => {
  const d = haversine({ lat: 48, lon: 11 }, { lat: 49, lon: 11 });
  assert.ok(Math.abs(d - M_PER_DEG_LAT) < 1, `got ${d}`);
});

test("haversine of a point with itself is 0", () => {
  assert.equal(haversine({ lat: 48, lon: 11 }, { lat: 48, lon: 11 }), 0);
});

test("distance adds up along a straight line", () => {
  const pts = line(11); // 10 steps of 100 m
  const total = cumulative(pts).at(-1);
  assert.ok(Math.abs(total - 1000) < 3, `got ${total}`);
});

test("moving time skips pauses longer than 30 s", () => {
  const pts = [
    { lat: 48, lon: 11, t: 0 },
    { lat: 48, lon: 11.001, t: 10 },
    { lat: 48, lon: 11.002, t: 20 },
    { lat: 48, lon: 11.003, t: 620 }, // 10 min pause
    { lat: 48, lon: 11.004, t: 630 },
  ];
  assert.equal(movingTime(pts), 10 + 10 + 10);
});

test("a slow climb still accrues gain", () => {
  const slow = Array.from({ length: 200 }, (_, i) => ({ lat: 48, lon: 11 + i / 2000, t: i * 5, ele: 500 + i * 0.4 }));
  const gain = elevationGain(slow);
  assert.ok(Math.abs(gain - 79.6) < 3, `got ${gain}`); // 199 * 0.4 m
});

test("elevation gain ignores noise but counts a climb", () => {
  const flat = Array.from({ length: 50 }, (_, i) => ({ lat: 48, lon: 11 + i / 1000, t: i * 5, ele: i % 2 ? 100.2 : 99.8 }));
  assert.equal(elevationGain(flat), 0);

  const climb = Array.from({ length: 101 }, (_, i) => ({ lat: 48, lon: 11 + i / 1000, t: i * 5, ele: i * 4 }));
  const gain = elevationGain(climb);
  assert.ok(gain > 385 && gain <= 400, `got ${gain}`);
});

test("a 1 km track at 5 m/s has one 200 s split", () => {
  const pts = line(11);
  const s = splits(pts);
  assert.equal(s.length, 1);
  assert.ok(Math.abs(s[0].secs - 200) < 3, `got ${s[0].secs}`);
  assert.equal(s[0].partial, false);
});

test("a 2.4 km track has two full splits and a 400 m part", () => {
  const s = splits(line(25));
  assert.deepEqual(s.map((x) => x.partial), [false, false, true]);
  assert.ok(Math.abs(s[2].dist - 400) < 5);
});

test("a run shorter than one km has no full splits", () => {
  const s = splits(line(5));
  assert.equal(s.filter((x) => !x.partial).length, 0);
});

test("best 5k needs at least 5 km", () => {
  const short = derive(line(40)); // 3.9 km
  assert.equal(short.b5, null);
  assert.equal(short.b10, null);

  const five = derive(line(51)); // 5 km
  assert.ok(five.b5 != null, "expected a 5k effort");
  assert.ok(Math.abs(five.b5 - 1000) < 10, `got ${five.b5}`);
});

test("best 5k is the fastest window, not the whole run", () => {
  // 1 km slowly, 5 km quickly, 1 km slowly
  const slow = line(11, 100, 2.5);
  const fast = line(51, 100, 6).map((p) => ({ ...p, lon: p.lon + 0.02, t: p.t - 1_700_000_000 + slow.at(-1).t }));
  const tail = line(11, 100, 2.5).map((p) => ({ ...p, lon: p.lon + 0.06, t: p.t - 1_700_000_000 + fast.at(-1).t }));
  const d = derive([...slow, ...fast.slice(1), ...tail.slice(1)]);
  assert.ok(d.b5 < 900, `expected a sub-900 s effort, got ${d.b5}`);
});

test("best effort interpolates the exact distance", () => {
  const pts = line(60);
  const cum = cumulative(pts);
  const effort = bestEffort(pts, cum, 1000);
  assert.ok(Math.abs(effort - 200) < 1, `got ${effort}`);
});

test("timeAt interpolates between points", () => {
  const pts = line(3);
  const cum = cumulative(pts);
  assert.equal(timeAt(pts, cum, 0), pts[0].t);
  const mid = timeAt(pts, cum, 50);
  assert.ok(Math.abs(mid - (pts[0].t + 10)) < 0.5, `got ${mid}`);
});

test("weeks start on Monday 00:00 local time", () => {
  const wednesday = new Date(2024, 0, 3, 10, 30);
  assert.equal(weekStart(wednesday.getTime()).getTime(), new Date(2024, 0, 1).getTime());

  const sunday = new Date(2024, 0, 7, 23, 59);
  assert.equal(weekStart(sunday.getTime()).getTime(), new Date(2024, 0, 1).getTime());

  const monday = new Date(2024, 0, 1, 0, 0);
  assert.equal(weekStart(monday.getTime()).getTime(), new Date(2024, 0, 1).getTime());
});

test("a run at 00:30 local stays in its own week whatever the UTC offset", () => {
  const run = new Date(2024, 0, 1, 0, 30).getTime();
  assert.equal(bucketOf(run, "week"), new Date(2024, 0, 1).getTime());
});

test("month buckets and all-time buckets", () => {
  const d = new Date(2024, 4, 17, 12);
  assert.equal(bucketOf(d.getTime(), "month"), new Date(2024, 4, 1).getTime());
  assert.equal(bucketOf(d.getTime(), "all"), 0);
  assert.equal(monthStart(d.getTime()), new Date(2024, 4, 1).getTime());
});
