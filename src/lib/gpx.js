// GPX import and the compact track encoding that travels in the update payload.
import { haversine } from "./stats.js";

// --- import ------------------------------------------------------------

/** Parse GPX text into {name, points}. Points: {lat, lon, t (s), ele|null}. */
export function parseGPX(text) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("Could not read that GPX file.");
  const nodes = doc.querySelectorAll("trkpt");
  if (!nodes.length) throw new Error("No track points in that file.");
  const points = [];
  let timed = 0;
  for (const node of nodes) {
    const lat = Number(node.getAttribute("lat"));
    const lon = Number(node.getAttribute("lon"));
    if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const timeText = node.querySelector("time")?.textContent?.trim();
    let t = timeText ? Date.parse(timeText) / 1000 : null;
    if (t != null && !isFinite(t)) t = null;
    if (t == null) continue; // points without a timestamp cannot be placed in time
    timed++;
    const eleText = node.querySelector("ele")?.textContent?.trim();
    const ele = eleText != null && eleText !== "" && isFinite(Number(eleText)) ? Number(eleText) : null;
    if (points.length && t <= points[points.length - 1].t) continue; // duplicate timestamp
    points.push({ lat, lon, t, ele });
  }
  if (!timed) throw new Error("Track has no timestamps — export GPX with time enabled.");
  if (points.length < 2) throw new Error("That track has only one point.");
  const name = doc.querySelector("trk > name")?.textContent?.trim() || "";
  return { name, points };
}

/** Keep a point every 5 s or 15 m — the raw samples of a phone GPS are far too many. */
export function decimate(points) {
  if (points.length < 3) return points.slice();
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    const last = out[out.length - 1];
    if (p.t - last.t >= 5 || haversine(last, p) >= 15) out.push(p);
  }
  return out;
}

/** Drop `meters` of track at both ends (privacy guard, on by default). */
export function trimEnds(points, meters) {
  if (!meters) return points;
  const n = points.length;
  let from = 0;
  let acc = 0;
  while (from < n - 2 && acc < meters) {
    acc += haversine(points[from], points[from + 1]);
    from++;
  }
  let to = n - 1;
  acc = 0;
  while (to > from + 1 && acc < meters) {
    acc += haversine(points[to - 1], points[to]);
    to--;
  }
  return points.slice(from, to + 1);
}

// --- simplification ----------------------------------------------------

function toLocalXY(points) {
  const lat0 = points[0].lat;
  const lon0 = points[0].lon;
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
  return points.map((p) => [(p.lon - lon0) * kx, (p.lat - lat0) * 110540]);
}

function perpDist(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  return Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / len;
}

/** Douglas–Peucker. Returns the kept points (first and last always kept). */
export function simplify(points, tolerance) {
  if (points.length < 3) return points.slice();
  const xy = toLocalXY(points);
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let worst = -1;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = perpDist(xy[i], xy[a], xy[b]);
      if (d > worst) {
        worst = d;
        idx = i;
      }
    }
    if (worst > tolerance && idx > a) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

// --- encoding ----------------------------------------------------------

const MAX_ENC = 24000;
const HARD_MAX = 60000;
const TOL_MIN = 3;
const TOL_MAX = 40;

function varint(n, out) {
  let v = n >= 0 ? n * 2 : -n * 2 - 1;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v = Math.floor(v / 128);
  }
  out.push(v);
}

function encodePoints(points, withEle) {
  const out = [];
  let plat = 0;
  let plon = 0;
  let pt = 0;
  for (const p of points) {
    const lat = Math.round(p.lat * 1e5);
    const lon = Math.round(p.lon * 1e5);
    const t = Math.round(p.t);
    const ele = withEle && p.ele != null ? Math.round(p.ele * 10) : 0;
    varint(lat - plat, out);
    varint(lon - plon, out);
    varint(t - pt, out);
    if (withEle) varint(ele, out);
    plat = lat;
    plon = lon;
    pt = t;
  }
  let s = "";
  for (let i = 0; i < out.length; i++) s += String.fromCharCode(out[i]);
  return btoa(s);
}

export function decodeTrack(enc) {
  if (!enc) return [];
  const withEle = enc[0] !== "n";
  const bin = atob(enc.slice(1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const points = [];
  let i = 0;
  let lat = 0;
  let lon = 0;
  let t = 0;
  const read = () => {
    let shift = 1;
    let value = 0;
    for (;;) {
      const b = bytes[i++];
      if (b === undefined) return null;
      value += (b & 0x7f) * shift;
      if (!(b & 0x80)) break;
      shift *= 128;
    }
    return value % 2 ? -(value + 1) / 2 : value / 2;
  };
  for (;;) {
    const dlat = read();
    if (dlat == null) break;
    const dlon = read();
    const dt = read();
    if (dlon == null || dt == null) break;
    lat += dlat;
    lon += dlon;
    t += dt;
    const ele = withEle ? read() : null;
    points.push({ lat: lat / 1e5, lon: lon / 1e5, t, ele: ele == null ? null : ele / 10 });
  }
  return points;
}

/** Encode a track for the update payload, shrinking it until it fits. */
export function encodeTrack(points) {
  let tol = TOL_MIN;
  let withEle = points.some((p) => p.ele != null);
  let enc = "";
  for (;;) {
    enc = encodePoints(simplify(points, tol), withEle);
    if (enc.length <= MAX_ENC) break;
    if (tol < TOL_MAX) {
      tol = Math.min(TOL_MAX, tol * 1.6);
      continue;
    }
    if (withEle) {
      withEle = false;
      continue;
    }
    break;
  }
  if (enc.length > HARD_MAX) throw new Error("That track is too large to share — try a shorter run.");
  return (withEle ? "e" : "n") + enc;
}
