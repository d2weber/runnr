// Pure run maths. Points are {lat, lon, t} with t = epoch seconds and optional ele (m).
const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;
const PAUSE = 30; // s — a longer gap is not moving time
const GAIN_MIN = 1; // m — smaller rises are noise

export function haversine(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function cumulative(points) {
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + haversine(points[i - 1], points[i]));
  return cum;
}

export function movingTime(points) {
  let s = 0;
  for (let i = 1; i < points.length; i++) {
    const dt = points[i].t - points[i - 1].t;
    if (dt > 0 && dt <= PAUSE) s += dt;
  }
  return s;
}

export function elevationGain(points) {
  const v = [];
  let last = null;
  for (const p of points) {
    if (p.ele != null) last = p.ele;
    if (last != null) v.push(last);
  }
  if (v.length < 2) return 0;
  const sm = v.map((_, i) => (v[Math.max(0, i - 1)] + v[i] + v[Math.min(v.length - 1, i + 1)]) / 3);
  // accumulate against a reference so a slow climb still counts and noise does not
  let ref = sm[0];
  let gain = 0;
  for (let i = 1; i < sm.length; i++) {
    const d = sm[i] - ref;
    if (Math.abs(d) < GAIN_MIN) continue;
    if (d > 0) gain += d;
    ref = sm[i];
  }
  return gain;
}

/** Time (s) at a cumulative distance, interpolated between track points. */
export function timeAt(points, cum, d) {
  const n = points.length;
  if (d <= 0) return points[0].t;
  if (d >= cum[n - 1]) return points[n - 1].t;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid;
    else hi = mid;
  }
  const span = cum[hi] - cum[lo];
  const f = span > 0 ? (d - cum[lo]) / span : 0;
  return points[lo].t + f * (points[hi].t - points[lo].t);
}

/**
 * Fastest time (s) over `target` metres, or null if the track is shorter.
 * shortcut: precision is one interpolation step between samples, so a best
 * effort can be a couple of seconds off; upgrade if ties start to annoy people.
 */
export function bestEffort(points, cum, target) {
  const total = cum[cum.length - 1];
  if (total < target) return null;
  let best = Infinity;
  for (let i = 0; i < points.length; i++) {
    const start = cum[i];
    if (start + target > total) break;
    const dt = timeAt(points, cum, start + target) - points[i].t;
    if (dt > 0 && dt < best) best = dt;
  }
  return best === Infinity ? null : best;
}

/** Per-km splits with the trailing part-km if it is at least 100 m. */
export function splits(points, cum = cumulative(points)) {
  const total = cum[cum.length - 1];
  const out = [];
  const full = Math.floor(total / 1000);
  for (let k = 1; k <= full; k++) {
    const a = timeAt(points, cum, (k - 1) * 1000);
    const b = timeAt(points, cum, k * 1000);
    out.push({ km: k, dist: 1000, secs: b - a, partial: false });
  }
  const rest = total - full * 1000;
  if (rest >= 100) {
    const a = timeAt(points, cum, full * 1000);
    out.push({ km: full + 1, dist: rest, secs: total === 0 ? 0 : timeAt(points, cum, total) - a, partial: true });
  }
  return out;
}

/** Everything the feed and the board need. Splits only for the detail view. */
export function derive(points, { withSplits = false } = {}) {
  const cum = cumulative(points);
  const dist = cum[cum.length - 1] || 0;
  return {
    dist,
    dur: movingTime(points),
    gain: elevationGain(points),
    b5: bestEffort(points, cum, 5000),
    b10: bestEffort(points, cum, 10000),
    ...(withSplits ? { splits: splits(points, cum), cum } : {}),
  };
}

export function weekStart(ms) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Monday
  return d;
}

export function monthStart(ms) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}

/** Bucket identity for "week" / "month" / "all"; null means "no grouping". */
export function bucketOf(ms, mode) {
  if (mode === "all") return 0;
  if (mode === "month") return monthStart(ms);
  return weekStart(ms).getTime();
}
