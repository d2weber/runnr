<script>
  import { parseGPX, decimate, trimEnds, encodeTrack } from "./gpx.js";
  import { derive } from "./stats.js";
  import { bboxOf, makeProjector } from "./map.js";
  import { sendActivity } from "./store.svelte.js";
  import { fmtDist, fmtDur, fmtPace, fmtDayLong } from "./format.js";

  let { onclose, ondone } = $props();

  let gpx = $state(null);
  let name = $state("");
  let hideEnds = $state(true);
  let error = $state("");
  let busy = $state(false);
  let inputEl = $state(null);

  const points = $derived(gpx ? decimate(trimEnds(gpx.points, hideEnds ? 200 : 0)) : []);
  const stats = $derived(points.length > 1 ? derive(points) : null);

  const preview = $derived.by(() => {
    if (points.length < 2) return null;
    const p = makeProjector(bboxOf(points), 320);
    let d = "";
    for (let i = 0; i < points.length; i++) {
      const [x, y] = p.project(points[i].lat, points[i].lon);
      d += (i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
    }
    return { w: p.w, h: p.h, d };
  });

  const tooShort = $derived(!!gpx && points.length < 2);

  async function loadFile(f) {
    error = "";
    busy = true;
    try {
      const parsed = parseGPX(await f.text());
      gpx = parsed;
      name = parsed.name || `Run · ${fmtDayLong(parsed.points[0].t * 1000).split(",")[0]}`;
    } catch (e) {
      gpx = null;
      error = e.message;
    } finally {
      busy = false;
    }
  }

  async function pick() {
    error = "";
    const api = globalThis.webxdc;
    if (api?.importFiles) {
      try {
        const res = await api.importFiles({
          extensions: [".gpx"],
          mimeTypes: ["application/gpx+xml", "application/xml", "text/xml"],
        });
        const f = res?.files?.[0];
        if (f) await loadFile(f);
      } catch {
        error = "Could not open the file picker.";
      }
    } else if (inputEl) {
      inputEl.click();
    }
  }

  async function onFile(e) {
    const f = e.currentTarget.files?.[0];
    if (f) await loadFile(f);
  }

  function send() {
    if (!stats || points.length < 2 || busy) return;
    busy = true;
    try {
      const enc = encodeTrack(points);
      const id = sendActivity({
        name: name.trim() || "Run",
        start: Math.round(points[0].t * 1000),
        dist: stats.dist,
        dur: stats.dur,
        gain: stats.gain,
        b5: stats.b5,
        b10: stats.b10,
        npts: points.length,
        enc,
      });
      ondone(id);
    } catch (e) {
      error = e.message;
      busy = false;
    }
  }
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && onclose()} />

<div class="sheet">
  <div class="sheetpanel" role="dialog" aria-modal="true" aria-labelledby="import-title">
    <div class="row" style="margin-bottom:6px">
      <h2 id="import-title" class="grow">Import a run</h2>
      <button class="sheetclose" aria-label="Close" onclick={onclose}>✕</button>
    </div>

    <input type="file" accept=".gpx,application/gpx+xml" bind:this={inputEl} onchange={onFile} hidden />

    {#if !gpx}
      <button class="drop" onclick={pick} disabled={busy}>
        {busy ? "Reading…" : "Choose a GPX file"}
        <div class="small" style="margin-top:4px">From your watch or phone app</div>
      </button>
    {/if}

    {#if tooShort}
      <p class="error">Too short after hiding the ends — turn that off to keep the full track.</p>
    {/if}

    {#if gpx && preview}
      <div class="mapwrap" style="aspect-ratio: {preview.w} / {preview.h}">
        <svg viewBox="0 0 {preview.w} {preview.h}" role="img" aria-label="Track preview">
          <rect width={preview.w} height={preview.h} fill="#101418" />
          <path d={preview.d} fill="none" stroke="#ff7a45" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
        </svg>
      </div>

      <div class="statgrid">
        <div class="stat"><b>{fmtDist(stats?.dist || 0)}<small> km</small></b><span>Distance</span></div>
        <div class="stat"><b>{fmtDur(stats?.dur || 0)}</b><span>Moving time</span></div>
        <div class="stat"><b>{stats && stats.dur ? fmtPace(stats.dur / (stats.dist / 1000)) : "–"}</b><span>Pace /km</span></div>
        <div class="stat"><b>{Math.round(stats?.gain || 0)}<small> m</small></b><span>Elevation</span></div>
        <div class="stat"><b>{fmtDayLong(points[0].t * 1000).split(",")[0]}</b><span>Start</span></div>
        <div class="stat"><b>{points.length}</b><span>Track points</span></div>
      </div>

      <label class="field">
        <span>Name</span>
        <input type="text" bind:value={name} maxlength="80" placeholder="Morning run" />
      </label>

      <label class="check">
        <input type="checkbox" bind:checked={hideEnds} />
        <span>
          Hide the first and last 200 m
          <div class="small muted">Keeps your home address out of the track.</div>
        </span>
      </label>

      <div class="notice">This track is sent to everyone in this chat.</div>

      <div class="row" style="margin-top:12px">
        <button class="btn" onclick={onclose}>Cancel</button>
        <div class="spacer"></div>
        <button class="btn primary" onclick={send} disabled={busy || tooShort || !stats}>
          {busy ? "Sharing…" : "Share to chat"}
        </button>
      </div>
    {/if}

    {#if error}
      <p class="error">{error}</p>
    {/if}

    {#if !gpx}
      <p class="small muted" style="margin-top:14px">
        Nothing leaves this chat. The file is read on your device only.
      </p>
    {/if}
  </div>
</div>
