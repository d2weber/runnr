<script>
  import MapView from "./MapView.svelte";
  import Splits from "./Splits.svelte";
  import { app, trackOf, isMine, pickPack, deleteActivity } from "./store.svelte.js";
  import { bboxOf, bufferBbox } from "./map.js";
  import { derive } from "./stats.js";
  import { fmtDist, fmtDur, fmtPace, fmtDayLong } from "./format.js";

  let { id, onback, onmaps } = $props();

  const act = $derived(app.list.find((a) => a.id === id));
  const points = $derived(act ? trackOf(act) : []);
  const stats = $derived(points.length > 1 ? derive(points, { withSplits: true }) : null);
  const pack = $derived(points.length ? pickPack(bboxOf(points)) : null);
  const mine = $derived(act ? isMine(act) : false);

  const bestKm = $derived.by(() => {
    if (!stats) return null;
    const full = stats.splits.filter((s) => !s.partial);
    return full.length ? Math.min(...full.map((s) => s.secs)) : null;
  });

  // pace over distance: one point per km, slower drawn lower
  const spark = $derived.by(() => {
    if (!stats || stats.splits.length < 2) return null;
    const w = 300;
    const h = 56;
    const pad = 5;
    const paces = stats.splits.map((s) => s.secs / (s.dist / 1000));
    const min = Math.min(...paces);
    const span = Math.max(1, Math.max(...paces) - min);
    const d = paces
      .map((p, i) => {
        const x = pad + (i / (paces.length - 1)) * (w - 2 * pad);
        const y = pad + ((p - min) / span) * (h - 2 * pad);
        return (i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
      })
      .join("");
    return { w, h, d };
  });

  function remove() {
    if (!act) return;
    if (confirm(`Delete "${act.name}" for everyone in this chat?`)) {
      deleteActivity(act.id);
      onback();
    }
  }
</script>

{#if !act}
  <div class="empty">
    <h2>Could not find that run</h2>
    <p>It may have been deleted.</p>
    <button class="btn" onclick={onback}>Back to the feed</button>
  </div>
{:else}
  <div class="row" style="margin:10px 0 4px">
    <button class="btn small" onclick={onback} aria-label="Back to the feed">← Feed</button>
    <div class="spacer"></div>
    {#if mine}
      <button class="btn small danger" onclick={remove}>Delete</button>
    {/if}
  </div>

  <h2>{act.name}</h2>
  <div class="small muted">
    {act.ath}{#if mine}<span class="badge" style="margin-left:6px">You</span>{/if} · {fmtDayLong(act.start)}
  </div>

  <MapView {points} packId={pack?.id ?? null} />

  {#if !pack}
    <p class="small muted" style="margin:8px 0">
      No map for this area yet.
      <button class="btn small" onclick={() => onmaps(bboxOf(points))}>Get a map</button>
    </p>
  {:else}
    <p class="small muted" style="margin:8px 0">
      Map of this area · <button class="btn small" onclick={() => onmaps(bboxOf(points))}>Maps &amp; sharing</button>
    </p>
  {/if}

  <div class="statgrid">
    <div class="stat"><b>{fmtDist(act.dist)}<small> km</small></b><span>Distance</span></div>
    <div class="stat"><b>{fmtDur(act.dur)}</b><span>Moving time</span></div>
    <div class="stat"><b>{fmtPace(act.dur / (act.dist / 1000))}</b><span>Avg pace /km</span></div>
    <div class="stat"><b>{bestKm ? fmtPace(bestKm) : "–"}</b><span>Best 1 km</span></div>
    <div class="stat"><b>{Math.round(act.gain)}<small> m</small></b><span>Elevation</span></div>
    <div class="stat"><b>{fmtPace(act.b5 ? act.b5 / 5 : 0)}</b><span>Best 5 k pace</span></div>
  </div>

  {#if stats && stats.splits.length}
    <h3 style="margin:18px 0 6px">Splits</h3>
    <Splits splits={stats.splits} />
  {/if}

  {#if spark}
    <h3 style="margin:18px 0 6px">Pace over distance</h3>
    <svg class="spark" viewBox="0 0 {spark.w} {spark.h}" role="img" aria-label="Pace over distance">
      <path d={spark.d} fill="none" stroke="#ff7a45" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
    </svg>
  {/if}
{/if}
