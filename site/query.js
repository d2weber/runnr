// Query building for the map helper page. Plain ES module so tests can import
// it with node --test; keep ROAD_CLASSES in sync with ROAD_STYLES in map.js.

// Roads visible at a 6 km wide map. Footways, paths and service roads are
// sub-pixel at that scale and were 60 % of the bytes in a city test.
export const ROAD_CLASSES = "motorway|trunk|primary|secondary|tertiary|residential|unclassified";

const MAX_BOXES = 200;

/** "lat,lon,lat,lon;..." -> bboxes. Throws with a readable message on junk. */
export function parseBoxes(param) {
  if (!param) throw new Error("This link has no areas — open Maps in Runlog again.");
  const parts = param.split(";").filter(Boolean);
  if (!parts.length) throw new Error("This link has no areas — open Maps in Runlog again.");
  if (parts.length > MAX_BOXES) throw new Error(`That is too many areas at once (${parts.length}, limit ${MAX_BOXES}).`);
  return parts.map((part) => {
    const n = part.split(",").map(Number);
    if (n.length !== 4 || !n.every(Number.isFinite)) throw new Error("This link is damaged — open Maps in Runlog again.");
    const [minLat, minLon, maxLat, maxLon] = n;
    if (minLat < -90 || maxLat > 90 || minLon < -180 || maxLon > 180) throw new Error("This link has a rectangle outside the world.");
    if (minLat >= maxLat || minLon >= maxLon) throw new Error("This link has an empty rectangle.");
    return { minLat, minLon, maxLat, maxLon };
  });
}

/**
 * One union block, every area clipped to its own rectangle, one result set.
 * `tags geom` instead of `geom`: same geometry, none of the version/user
 * metadata we would drop, ~11 % fewer bytes.
 */
export function overpassQuery(boxes) {
  const box = (b) => `(${b.minLat},${b.minLon},${b.maxLat},${b.maxLon})`;
  const parts = [];
  for (const b of boxes) {
    parts.push(
      `way["highway"~"^(${ROAD_CLASSES})$"]${box(b)};`,
      `way["waterway"]${box(b)};`,
      `way["natural"="water"]${box(b)};`,
      `node["place"~"^(city|town|village|suburb)$"]${box(b)};`,
    );
  }
  return `[out:json][timeout:60];(${parts.join("")});out tags geom;`;
}
