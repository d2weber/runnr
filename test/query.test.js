import test from "node:test";
import assert from "node:assert/strict";
import { parseBoxes, overpassQuery, ROAD_CLASSES } from "../site/query.js";
import { ROAD_STYLES } from "../src/lib/map.js";

const box = { minLat: 48.11, minLon: 11.53, maxLat: 48.17, maxLon: 11.62 };

test("box parameter round-trips", () => {
  const boxes = parseBoxes("48.11,11.53,48.17,11.62;52.4,13.2,52.55,13.5");
  assert.equal(boxes.length, 2);
  assert.deepEqual(boxes[0], box);
  assert.equal(boxes[1].maxLon, 13.5);
});

test("damaged box parameters are refused with a readable message", () => {
  assert.throws(() => parseBoxes(null), /no areas/);
  assert.throws(() => parseBoxes(""), /no areas/);
  assert.throws(() => parseBoxes("48.1,11.5"), /damaged/);
  assert.throws(() => parseBoxes("48.1,11.5,48.2,abc"), /damaged/);
  assert.throws(() => parseBoxes("48.2,11.5,48.1,11.6"), /empty rectangle/);
  assert.throws(() => parseBoxes("48.1,11.6,48.2,11.5"), /empty rectangle/);
  assert.throws(() => parseBoxes("91,0,92,1"), /outside the world/);
  assert.throws(() => parseBoxes(Array.from({ length: 201 }, () => "48,11,49,12").join(";")), /too many/);
});

test("one query holds every rectangle, clipped to it", () => {
  const q = overpassQuery([box]);
  assert.ok(q.startsWith("[out:json][timeout:60];("));
  assert.ok(!q.includes("[bbox:"));
  assert.ok(!q.includes("leisure"));
  assert.equal(q.split("out tags geom").length, 2);
  // four filters, each carrying the rectangle
  assert.equal(q.split("(48.11,11.53,48.17,11.62)").length, 5);
  assert.ok(q.includes('way["highway"~"^'));
  assert.ok(q.includes('way["waterway"]'));
  assert.ok(q.includes('way["natural"="water"]'));
  assert.ok(q.includes('node["place"~"^(city|town|village|suburb)$"]'));
});

test("two rectangles cost two sets of statements in one request", () => {
  const second = { minLat: 52.4, minLon: 13.2, maxLat: 52.55, maxLon: 13.5 };
  const q = overpassQuery([box, second]);
  assert.equal(q.split("(48.11,11.53,48.17,11.62)").length, 5);
  assert.equal(q.split("(52.4,13.2,52.55,13.5)").length, 5);
  assert.equal(q.split("out tags geom").length, 2);
});

test("every requested road class has a style, so the page and the app agree", () => {
  for (const cls of ROAD_CLASSES.split("|")) assert.ok(ROAD_STYLES[cls], `no style for ${cls}`);
});
