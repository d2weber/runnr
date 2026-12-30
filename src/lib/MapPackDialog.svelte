<script>
  import { app, importPack, deletePack, sharePack, trackOf } from "./store.svelte.js";
  import { bboxOf, mapDataUrl } from "./map.js";
  import { fmtBytes, fmtDay } from "./format.js";

  let { onclose } = $props();

  let error = $state("");
  let note = $state("");
  let busy = $state(false);
  let inputEl = $state(null);

  // one rectangle per run, exactly around its track
  const boxes = $derived.by(() => {
    const out = [];
    for (const a of app.list) {
      const points = trackOf(a);
      if (points.length) out.push(bboxOf(points));
    }
    return out;
  });
  const url = $derived(boxes.length ? mapDataUrl(boxes) : "");

  async function pick() {
    const api = globalThis.webxdc;
    if (api?.importFiles) {
      try {
        const res = await api.importFiles({ extensions: [".json", ".gz"], mimeTypes: ["application/json", "application/gzip"] });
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

  const boxLabel = (b) => `${b.minLat.toFixed(2)}, ${b.minLon.toFixed(2)} – ${b.maxLat.toFixed(2)}, ${b.maxLon.toFixed(2)}`;
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && onclose()} />

<div class="sheet">
  <div class="sheetpanel" role="dialog" aria-modal="true" aria-labelledby="map-title">
    <div class="row" style="margin-bottom:6px">
      <h2 id="map-title" class="grow">Maps</h2>
      <button class="sheetclose" aria-label="Close" onclick={onclose}>✕</button>
    </div>

    <input type="file" accept=".json,.gz,application/json,application/gzip" bind:this={inputEl} onchange={onFile} hidden />

    {#if boxes.length}
      <p class="small muted">
        Covers the rectangle around every run on this device — one file, one download. Load it here afterwards.
      </p>
      <a class="btn primary" href={url} target="_blank" rel="noopener noreferrer">Download all maps</a>
    {:else}
      <p class="small muted">No runs yet, so there is nothing to download.</p>
    {/if}

    <div class="row" style="margin-top:8px">
      <button class="btn" onclick={pick} disabled={busy}>{busy ? "Loading…" : "Load map file"}</button>
    </div>

    {#if note}<p class="notice">{note}</p>{/if}
    {#if error}<p class="error">{error}</p>{/if}

    <h3 style="margin:22px 0 4px">Saved maps · {fmtBytes(app.packBytes)}</h3>
    {#if !app.packs.length}
      <p class="small muted">None yet. Once one is loaded, runs in that area draw streets behind the track.</p>
    {/if}
    {#each app.packs as p (p.id)}
      <div class="packrow">
        <div class="grow">
          <div class="mono">{boxLabel(p.bbox)}</div>
          <div class="small muted">{fmtBytes(p.bytes)} · {fmtDay(p.at)}</div>
        </div>
        <button class="btn small" onclick={() => share(p.id)}>Share</button>
        <button class="btn small danger" aria-label="Delete map {boxLabel(p.bbox)}" onclick={() => remove(p.id)}>Delete</button>
      </div>
    {/each}
    <p class="small muted" style="margin-top:16px">
      Maps are OSM data © OpenStreetMap contributors, ODbL. Saved on this device only.
    </p>
  </div>
</div>
