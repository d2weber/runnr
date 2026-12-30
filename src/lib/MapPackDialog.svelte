<script>
  import { onMount } from "svelte";
  import { app, importPack, deletePack, sharePack, trackOf } from "./store.svelte.js";
  import { bboxOf, bboxUnion, bufferBbox, bboxAreaKm2, overpassUrl, turboUrl, packSizeEstimate, OVERPASS_HOSTS } from "./map.js";
  import { fmtBytes, fmtDay } from "./format.js";

  let { bbox = null, onclose } = $props();

  let scope = $state("all");
  let error = $state("");
  let note = $state("");
  let busy = $state(false);
  let inputEl = $state(null);

  onMount(() => {
    if (bbox) scope = "track";
  });

  const unionBox = $derived.by(() => {
    let b = null;
    for (const a of app.list) b = bboxUnion(b, bboxOf(trackOf(a)));
    return b;
  });

  const base = $derived(scope === "track" && bbox ? bbox : unionBox);
  const area = $derived(base ? bufferBbox(base, 3000) : null);
  const url = $derived(area ? overpassUrl(area) : "");
  // the last host is the main one; it refuses header-poor clients, so it is offered last
  const turbo = $derived(area ? turboUrl(area) : "");
  const alternates = $derived(
    area ? OVERPASS_HOSTS.slice(1).map((h) => ({ host: new URL(h).host, href: overpassUrl(area, h) })) : [],
  );
  const est = $derived(area ? packSizeEstimate(area) : null);
  const km2 = $derived(area ? bboxAreaKm2(area) : 0);
  const tooBig = $derived(km2 > 30);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      note = "Link copied — paste it in the chat so everyone can load the map.";
    } catch {
      note = "Could not copy on this device — long-press the link above.";
    }
  }

  async function pick() {
    const api = globalThis.webxdc;
    if (api?.importFiles) {
      try {
        const res = await api.importFiles({ extensions: [".json", ".gz", ".osm", ".geojson"], mimeTypes: ["application/json", "application/gzip", "text/xml"] });
        const f = res?.files?.[0];
        if (f) await load(f);
      } catch {
        error = "Could not open the file picker.";
      }
    } else if (inputEl) inputEl.click();
  }

  async function load(f) {
    error = "";
    note = "";
    busy = true;
    try {
      await importPack(f);
      note = "Map loaded. Runs inside this area draw on it now.";
    } catch (e) {
      error = e.message;
    } finally {
      busy = false;
    }
  }

  async function onFile(e) {
    const f = e.currentTarget.files?.[0];
    if (f) await load(f);
  }

  async function share(id) {
    error = "";
    try {
      await sharePack(id);
    } catch (e) {
      error = e.message;
    }
  }

  async function remove(id) {
    if (confirm("Delete this map from this device?")) {
      try {
        await deletePack(id);
        note = "Map deleted.";
      } catch (e) {
        error = e.message;
      }
    }
  }

  const areaLabel = (b) => `${b.minLat.toFixed(2)}, ${b.minLon.toFixed(2)} · ${bboxAreaKm2(b).toFixed(1)} km²`;
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && onclose()} />

<div class="sheet">
  <div class="sheetpanel" role="dialog" aria-modal="true" aria-labelledby="map-title">
    <div class="row" style="margin-bottom:6px">
      <h2 id="map-title" class="grow">Maps</h2>
      <button class="sheetclose" aria-label="Close" onclick={onclose}>✕</button>
    </div>

    <input type="file" accept=".json,.gz,.osm,.geojson,application/json,application/geo+json,application/gzip" bind:this={inputEl} onchange={onFile} hidden />

    <div class="seg" role="group" aria-label="Area">
      {#if bbox}<button aria-pressed={scope === "track"} onclick={() => (scope = "track")}>This run</button>{/if}
      <button aria-pressed={scope === "all"} onclick={() => (scope = "all")}>All our runs</button>
    </div>

    {#if area}
      <p class="small muted">
        Area {areaLabel(area)} — roughly {fmtBytes(est.low)}–{fmtBytes(est.high)} of map data, less to download once the browser compresses it.
      </p>
      {#if tooBig}
        <p class="small muted" style="margin-top:-4px">
          That is a big area and may take a while. “This run” alone is much lighter.
        </p>
      {/if}
      <a class="btn primary" href={url} target="_blank" rel="noopener noreferrer">Open map download in browser</a>
      <p class="small" style="margin:8px 0 0">
        Busy? Another instance:
        {#each alternates as alt, i}
          {#if i}<span class="muted"> · </span>{/if}
          <a href={alt.href} target="_blank" rel="noopener noreferrer">{alt.host}</a>
        {/each}
        <span class="muted">— overpass-api.de answers 406 to links opened from a chat, because it wants a Referer.</span>
      </p>
      <p class="small" style="margin:6px 0 0">
        Nothing works? <a href={turbo} target="_blank" rel="noopener noreferrer">Open it in Overpass Turbo</a>, then
        Export → Data → GeoJSON → download, and load that file here.
      </p>
      <div class="linkbox">{url}</div>
      <div class="row">
        <button class="btn small" onclick={copyLink}>Copy link</button>
        <button class="btn small" onclick={pick} disabled={busy}>{busy ? "Loading…" : "Load map file"}</button>
      </div>
      <p class="small muted" style="margin-top:10px">
        The link sends only a rectangle to the map server — no track, no name. Save the page in the browser, then load it here.
        One download per area is enough: the pack stays on this device.
      </p>
    {:else}
      <p class="small muted">No runs yet, so there is no area to ask for.</p>
      <button class="btn" onclick={pick} disabled={busy}>Load a map file</button>
    {/if}

    {#if note}<p class="notice">{note}</p>{/if}
    {#if error}<p class="error">{error}</p>{/if}

    <h3 style="margin:22px 0 4px">Saved maps · {fmtBytes(app.packBytes)}</h3>
    {#if !app.packs.length}
      <p class="small muted">None yet. Once one is loaded, runs in that area draw streets behind the track.</p>
    {/if}
    {#each app.packs as p (p.id)}
      <div class="packrow">
        <div class="grow">
          <div class="mono">{areaLabel(p.bbox)}</div>
          <div class="small muted">{fmtBytes(p.bytes)} · {fmtDay(p.at)}</div>
        </div>
        <button class="btn small" onclick={() => share(p.id)}>Share</button>
        <button class="btn small danger" aria-label="Delete map {areaLabel(p.bbox)}" onclick={() => remove(p.id)}>Delete</button>
      </div>
    {/each}
    <p class="small muted" style="margin-top:16px">
      Maps are OSM data © OpenStreetMap contributors, ODbL. Saved on this device only.
    </p>
  </div>
</div>
