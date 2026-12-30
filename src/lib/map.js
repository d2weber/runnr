// Offline map packs: bbox maths, Web Mercator projection, Overpass -> layers.
export const ROAD_STYLES = {
  motorway: { w: 3.2, c: "#71767e" },
  trunk: { w: 3, c: "#6a6f77" },
  primary: { w: 2.6, c: "#61666e" },
  secondary: { w: 2.2, c: "#575c64" },
  tertiary: { w: 1.9, c: "#4e535b" },
  residential: { w: 1.5, c: "#464b53" },
  unclassified: { w: 1.2, c: "#41464e" },
  service: { w: 0.9, c: "#3a3f47" },
  footway: { w: 0.8, c: "#3d424a" },
  path: { w: 0.7, c: "#3a3f47" },
  cycleway: { w: 0.8, c: "#3a3f47" },
};

const WAYS = 40075016.686; // m around the equator
const E5 = 1e5;

export function bboxOf(points) {
  let minLat = 90;
  let maxLat = -90;
  let minLon = 180;
  let maxLon = -180;
  for (const p of points) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
  }
  return { minLat, minLon, maxLat, maxLon };
}

export function bboxUnion(a, b) {
  if (!a) return b;
  if (!b) return a;
  return {
    minLat: Math.min(a.minLat, b.minLat),
    minLon: Math.min(a.minLon, b.minLon),
    maxLat: Math.max(a.maxLat, b.maxLat),
    maxLon: Math.max(a.maxLon, b.maxLon),
  };
}

/** Grow a bbox by `meters` on every side. */
export function bufferBbox(b, meters) {
  const midLat = ((b.minLat + b.maxLat) / 2) * (Math.PI / 180);
  const dLat = meters / 110574;
  const dLon = meters / (111320 * Math.max(0.05, Math.cos(midLat)));
  return {
    minLat: b.minLat - dLat,
    maxLat: b.maxLat + dLat,
    minLon: b.minLon - dLon,
    maxLon: b.maxLon + dLon,
  };
}

/** Overlap area of two bboxes, 0 when they do not touch. */
export function bboxOverlap(a, b) {
  const h = Math.min(a.maxLat, b.maxLat) - Math.max(a.minLat, b.minLat);
  const w = Math.min(a.maxLon, b.maxLon) - Math.max(a.minLon, b.minLon);
  return h > 0 && w > 0 ? h * w : 0;
}

/** Stable key for a pack: the bbox rounded to ~1 m. */
export function packId(b) {
  const r = (v) => Math.round(v * E5) / E5;
  return [r(b.minLat), r(b.minLon), r(b.maxLat), r(b.maxLon)].join(",");
}

export function merc(lat, lon) {
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const s = Math.sin((clamped * Math.PI) / 180);
  return {
    x: (lon + 180) / 360,
    y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI),
  };
}

const PAD = 14;
const VIEW_W = 1000;

/**
 * Fit a bbox into a 1000 x h viewBox without distorting angles.
 * Returns {w, h, project(lat, lon) -> [x, y], pxPerM}.
 */
export function makeProjector(b, width = VIEW_W) {
  const p1 = merc(b.minLat, b.minLon);
  const p2 = merc(b.maxLat, b.maxLon);
  const dx = Math.max(p2.x - p1.x, 1e-12);
  const dy = Math.max(p1.y - p2.y, 1e-12);
  // clamped so a straight north-south run does not become a three-screen-tall map
  const aspect = Math.min(1.4, Math.max(0.55, dy / dx));
  const w = width;
  const h = Math.round(width * aspect);
  const scale = Math.min((w - 2 * PAD) / dx, (h - 2 * PAD) / dy);
  const cx = (p1.x + p2.x) / 2;
  const cy = (p1.y + p2.y) / 2;
  const midLat = (b.minLat + b.maxLat) / 2;
  return {
    w,
    h,
    project(lat, lon) {
      const q = merc(lat, lon);
      return [w / 2 + (q.x - cx) * scale, h / 2 + (q.y - cy) * scale];
    },
    pxPerM: scale / (WAYS * Math.max(0.02, Math.cos((midLat * Math.PI) / 180))),
  };
}

function wayPath(pts, project, minStep = 0.6) {
  let d = "";
  let lastX = NaN;
  let lastY = NaN;
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = project(pts[i].lat, pts[i].lon);
    const first = i === 0;
    if (!first && Math.abs(x - lastX) < minStep && Math.abs(y - lastY) < minStep) continue;
    d += (first ? "M" : "L") + x.toFixed(1) + " " + y.toFixed(1);
    lastX = x;
    lastY = y;
  }
  return d;
}

/** Collapse every way of a class into a single path — thousands of nodes become a handful. */
export function buildGeometry(layers, project, w, h) {
  const roadPaths = [];
  const byClass = new Map();
  for (const way of layers.roads) {
    const d = wayPath(way.pts, project);
    if (!d) continue;
    byClass.set(way.cls, (byClass.get(way.cls) || "") + d);
  }
  for (const [cls, d] of byClass) roadPaths.push({ cls, d, style: ROAD_STYLES[cls] });
  return {
    water: layers.water.map((w2) => ({ d: wayPath(w2.pts, project), line: w2.line })).filter((x) => x.d),
    landuse: layers.landuse.map((l) => wayPath(l.pts, project)).filter(Boolean).join(""),
    roadPaths,
    labels: layoutLabels(layers.labels, project, w, h),
  };
}

/** Place labels greedily, skipping any that would overlap an already placed one. */
export function layoutLabels(labels, project, w, h) {
  const placed = [];
  for (const l of labels) {
    const [x, y] = project(l.lat, l.lon);
    if (x < 0 || y < 0 || x > w || y > h) continue;
    const size = l.place === "city" ? 12 : l.place === "town" ? 11 : 10;
    const lw = l.name.length * size * 0.56 + 8;
    const lh = size + 6;
    const rect = { x: x - lw / 2, y: y - lh / 2, w: lw, h: lh };
    if (placed.some((p) => rect.x < p.x + p.w && p.x < rect.x + rect.w && rect.y < p.y + p.h && p.y < rect.y + rect.h)) continue;
    placed.push(rect);
    placed[placed.length - 1].label = { name: l.name, x, y, size };
  }
  return placed.map((p) => p.label);
}

const PLACES = new Set(["city", "town", "village", "suburb"]);

function classify(tags) {
  const t = tags || {};
  if (t.natural === "water" || t.waterway === "riverbank" || t.landuse === "reservoir" || t.landuse === "basin") return "water";
  if (t.waterway) return "waterline";
  if (t.landuse) return "landuse";
  if (t.highway && ROAD_STYLES[t.highway]) return "road";
  return null;
}

/** Overpass JSON (`out geom`) or our trimmed form -> layers. Throws on junk. */
export function parseOverpass(json) {
  const elements = json && Array.isArray(json.elements) ? json.elements : null;
  if (!elements) throw new Error("That file is not an Overpass JSON export.");
  const layers = { water: [], landuse: [], roads: [], labels: [] };
  for (const el of elements) {
    const tags = el.tags || {};
    if (el.type === "node") {
      if (PLACES.has(tags.place) && tags.name) layers.labels.push({ lat: el.lat, lon: el.lon, name: tags.name, place: tags.place });
      continue;
    }
    if (el.type !== "way" || !Array.isArray(el.geometry)) continue;
    const pts = el.geometry.filter((g) => Number.isFinite(g.lat) && Number.isFinite(g.lon));
    if (pts.length < 2) continue;
    const kind = classify(tags);
    if (!kind) continue;
    if (kind === "water") layers.water.push({ pts, line: false });
    else if (kind === "waterline") layers.water.push({ pts, line: true });
    else if (kind === "landuse") layers.landuse.push({ pts });
    else layers.roads.push({ pts, cls: tags.highway });
  }
  return layers;
}

export function packBBox(data) {
  let b = null;
  for (const el of data.elements) {
    const pts = el.type === "node" ? [el] : el.geometry;
    if (!pts) continue;
    for (const p of pts) b = bboxUnion(b, { minLat: p.lat, minLon: p.lon, maxLat: p.lat, maxLon: p.lon });
  }
  return b;
}

/** Keep only the tags we render, so a stored pack stays small. */
export function trimPack(json) {
  const layers = parseOverpass(json);
  const elements = [];
  for (const el of json.elements) {
    const tags = el.tags || {};
    if (el.type === "node") {
      if (PLACES.has(tags.place) && tags.name) elements.push({ type: "node", lat: el.lat, lon: el.lon, tags: { place: tags.place, name: tags.name } });
      continue;
    }
    if (el.type !== "way" || !Array.isArray(el.geometry)) continue;
    const kind = classify(tags);
    if (!kind) continue;
    const keep = kind === "road" ? { highway: tags.highway } : kind === "water" ? { natural: tags.natural, waterway: tags.waterway, landuse: tags.landuse } : { landuse: tags.landuse };
    elements.push({ type: "way", tags: keep, geometry: el.geometry.map((g) => ({ lat: g.lat, lon: g.lon })) });
  }
  return { data: { elements }, layers };
}

// The app cannot fetch, so a hosted page makes the request. That also gives it
// a Referer: overpass-api.de answers 406 to links tapped in a chat, which send
// none (see README). The page rebuilds the query from the rectangles below.
export const HELPER_URL = "https://d2weber.github.io/runnr/";

/** One link for every run: rectangles only, ~30 chars each. */
export function mapDataUrl(boxes) {
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const b = boxes
    .map((x) => [clamp(x.minLat, -90, 90), clamp(x.minLon, -180, 180), clamp(x.maxLat, -90, 90), clamp(x.maxLon, -180, 180)])
    .map((n) => n.map((v) => v.toFixed(4)).join(","))
    .join(";");
  return `${HELPER_URL}?b=${b}`;
}
