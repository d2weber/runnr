// Owns the update log, identity, and the local map-pack store.
import { bufferBbox, packId, packBBox, parseOverpass, osmXmlElements, geojsonElements, trimPack } from "./map.js";
import { fmtDist, fmtDur } from "./format.js";
import { decodeTrack } from "./gpx.js";

const MAX_PACK = 8 * 1024 * 1024;
const MAX_TOTAL = 32 * 1024 * 1024;

export const app = $state({
  ready: false,
  list: [],
  packs: [],
  packBytes: 0,
  selfName: "",
  mine: "",
});

const byId = new Map();
const tomb = new Set();
const seenSerial = new Map();
const myIds = new Set();
const warnings = new Set();
const layerCache = new Map();
const trackCache = new Map();

const xd = () => globalThis.webxdc || {};

function myKey() {
  return app.mine || `name:${app.selfName}`;
}

export function isMine(act) {
  return myIds.has(act.id) || act.ath === app.selfName || act.authorKey === myKey();
}

function refresh() {
  app.list = [...byId.values()].sort((a, b) => b.start - a.start);
}

function skipOnce(what) {
  if (warnings.has(what)) return;
  warnings.add(what);
  console.warn("runlog: ignoring", what);
}

export function ingest(update) {
  const p = update?.payload;
  if (!p || typeof p !== "object") return;
  if (p.k !== "act" && p.k !== "del") return skipOnce(`unknown update kind ${p.k}`);
  if (typeof p.v !== "number" || p.v > 1) return skipOnce(`update version ${p.v}`);
  const serial = update.serial || 0;
  const info = update.info || p.ath || "Runner";

  if (p.k === "del") {
    tomb.add(p.id);
    byId.delete(p.id);
    refresh();
    return;
  }

  if (!p.id || !p.enc || typeof p.dist !== "number") return skipOnce("malformed activity");
  if (serial && seenSerial.has(p.id)) return; // first serial wins
  if (serial) seenSerial.set(p.id, serial);
  if (tomb.has(p.id)) return;
  byId.set(p.id, {
    id: p.id,
    ath: p.ath || info,
    authorKey: update.senderAddr || `name:${info}`,
    name: p.name || "Run",
    start: p.start,
    dist: p.dist,
    dur: p.dur,
    gain: p.gain || 0,
    npts: p.npts || 0,
    b5: p.b5 ?? null,
    b10: p.b10 ?? null,
    enc: p.enc,
  });
  refresh();
}

/** Decoded geometry, cached — only called for visible cards and the detail view. */
export function trackOf(act) {
  if (!trackCache.has(act.id)) trackCache.set(act.id, decodeTrack(act.enc));
  return trackCache.get(act.id);
}

export function start() {
  const api = xd();
  app.selfName = api.selfName || "You";
  try {
    const a = api.getSelfAddr?.();
    if (typeof a === "string") app.mine = a;
    else if (a?.then) a.then((v) => (app.mine = v || "")).catch(() => {});
  } catch {
    /* older clients */
  }
  app.mine = app.mine || api.selfAddr || "";
  app.ready = true;
  api.setUpdateListener?.(ingest, 0);
  loadPacks();
}

export function sendActivity(fields) {
  const id = crypto.randomUUID();
  const payload = {
    k: "act",
    v: 1,
    id,
    ath: app.selfName,
    type: "run",
    name: fields.name,
    start: fields.start,
    dist: fields.dist,
    dur: fields.dur,
    gain: Math.round(fields.gain),
    b5: fields.b5,
    b10: fields.b10,
    npts: fields.npts,
    enc: fields.enc,
  };
  xd().sendUpdate?.({
    payload,
    info: app.selfName,
    summary: `${app.selfName}: ${fmtDist(payload.dist)} km in ${fmtDur(payload.dur)}`,
    notify: true,
    href: `index.html#/activity/${id}`,
  });
  myIds.add(id);
  ingest({ payload, info: app.selfName, serial: 0, senderAddr: app.mine });
  return id;
}

export function deleteActivity(id) {
  xd().sendUpdate?.({
    payload: { k: "del", v: 1, id },
    info: app.selfName,
    summary: `${app.selfName} deleted a run`,
    notify: false,
  });
  byId.delete(id);
  refresh();
}

// --- map packs ---------------------------------------------------------

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("runlog", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("packs", { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction("packs", mode);
    const req = fn(t.objectStore("packs"));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readJson(pack) {
  if (!pack.gz) return JSON.parse(new TextDecoder().decode(pack.blob));
  const stream = new Blob([pack.blob]).stream().pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(stream).text());
}

export async function loadPacks() {
  try {
    const db = await openDb();
    const all = (await tx(db, "readonly", (s) => s.getAll())) || [];
    db.close();
    app.packs = all.sort((a, b) => b.at - a.at);
    app.packBytes = all.reduce((n, p) => n + p.bytes, 0);
  } catch (e) {
    console.warn("runlog: could not read map packs", e);
  }
}

/** Parsed layers for a pack, decoded once and kept in memory. */
export async function packLayers(id) {
  if (layerCache.has(id)) return layerCache.get(id);
  const pack = app.packs.find((p) => p.id === id);
  if (!pack) return null;
  const raw = await readJson(pack);
  const value = { layers: parseOverpass(raw), bbox: pack.bbox };
  layerCache.set(id, value);
  return value;
}

export function pickPack(bbox) {
  let best = null;
  let bestArea = -1;
  for (const p of app.packs) {
    if (!p.bbox) continue;
    const contains =
      p.bbox.minLat <= bbox.minLat && p.bbox.maxLat >= bbox.maxLat && p.bbox.minLon <= bbox.minLon && p.bbox.maxLon >= bbox.maxLon;
    if (!contains) continue;
    const area = (p.bbox.maxLat - p.bbox.minLat) * (p.bbox.maxLon - p.bbox.minLon);
    if (area > bestArea) {
      bestArea = area;
      best = p;
    }
  }
  return best;
}

export async function importPack(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  let text;
  if (buf[0] === 0x1f && buf[1] === 0x8b) {
    // a map another member shared from their phone
    if (typeof DecompressionStream === "undefined") throw new Error("This client cannot read a compressed map — ask for the .json version.");
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
    text = await new Response(stream).text();
  } else {
    text = new TextDecoder().decode(buf);
  }
  let elements;
  if (text.trimStart().startsWith("<")) {
    elements = osmXmlElements(text);
  } else {
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error("That file is not a map export.");
    }
    if (Array.isArray(json.elements)) elements = json.elements;
    else if (json.type === "FeatureCollection") elements = geojsonElements(json);
    else throw new Error("That file is not an Overpass or GeoJSON export.");
  }
  const layers = parseOverpass({ elements });
  if (!layers.roads.length && !layers.water.length && !layers.landuse.length && !layers.labels.length) {
    throw new Error("No streets, water or places in that file.");
  }
  const { data } = trimPack({ elements });
  const raw = new TextEncoder().encode(JSON.stringify(data));
  if (raw.byteLength > MAX_PACK) throw new Error(`That map is too big (${(raw.byteLength / 1048576).toFixed(1)} MB, limit 8 MB).`);
  if (app.packBytes + raw.byteLength > MAX_TOTAL) throw new Error("Map storage is full — delete a map first (32 MB limit).");

  let blob = raw;
  let gz = false;
  if (typeof CompressionStream !== "undefined") {
    const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream("gzip"));
    blob = new Uint8Array(await new Response(stream).arrayBuffer());
    gz = true;
  }
  const owned = packBBox(data);
  if (!owned) throw new Error("No coordinates in that file.");
  // shortcut: coverage uses the drawn extent + 300 m, so an edge-of-pack run
  // still gets a map; at worst it shows a blank margin.
  const bbox = bufferBbox(owned, 300);
  const record = { id: packId(bbox), bbox, at: Date.now(), src: "overpass", bytes: raw.byteLength, gz, blob };

  const db = await openDb();
  const existing = app.packs.find((p) => p.id === record.id);
  await tx(db, "readwrite", (s) => s.put(record));
  db.close();
  app.packs = [record, ...app.packs.filter((p) => p.id !== record.id)];
  app.packBytes += record.bytes - (existing?.bytes || 0);
  layerCache.set(record.id, { layers, bbox });
  return record.id;
}

export async function deletePack(id) {
  const db = await openDb();
  await tx(db, "readwrite", (s) => s.delete(id));
  db.close();
  const gone = app.packs.find((p) => p.id === id);
  app.packBytes -= gone?.bytes || 0;
  app.packs = app.packs.filter((p) => p.id !== id);
  layerCache.delete(id);
}

export async function sharePack(id) {
  const pack = app.packs.find((p) => p.id === id);
  if (!pack) return;
  const name = `runlog-map.${pack.gz ? "json.gz" : "json"}`;
  const file = new File([pack.blob], name, { type: pack.gz ? "application/gzip" : "application/json" });
  const api = xd();
  if (!api.sendToChat) throw new Error("This client cannot share files into the chat.");
  await api.sendToChat({ file, text: "Map pack for Runlog — load it under Maps." });
}
