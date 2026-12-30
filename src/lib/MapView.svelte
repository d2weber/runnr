<script>
  import { bboxOf, bboxUnion, makeProjector, buildGeometry } from "./map.js";
  import { packLayers } from "./store.svelte.js";

  let { points, packId = null } = $props();

  let pack = $state(null);
  let wide = $state(false);

  $effect(() => {
    const id = packId;
    pack = null;
    wide = false;
    if (!id) return;
    let dead = false;
    packLayers(id).then((r) => {
      if (!dead) pack = r;
    });
    return () => {
      dead = true;
    };
  });

  const trackBox = $derived(points.length ? bboxOf(points) : { minLat: 0, minLon: 0, maxLat: 0.001, maxLon: 0.001 });
  const view = $derived(makeProjector(wide && pack ? bboxUnion(trackBox, pack.bbox) : trackBox));
  const geo = $derived(pack ? buildGeometry(pack.layers, view.project, view.w, view.h) : null);

  const trackD = $derived.by(() => {
    let d = "";
    for (let i = 0; i < points.length; i++) {
      const [x, y] = view.project(points[i].lat, points[i].lon);
      d += (i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
    }
    return d;
  });

  const ends = $derived.by(() => {
    if (points.length < 2) return null;
    const a = view.project(points[0].lat, points[0].lon);
    const b = view.project(points[points.length - 1].lat, points[points.length - 1].lon);
    return { a, b };
  });

  const bar = $derived.by(() => {
    const steps = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
    const want = 90 / view.pxPerM;
    let m = steps[0];
    for (const s of steps) if (s <= want) m = s;
    return { label: m >= 1000 ? `${m / 1000} km` : `${m} m`, px: Math.max(18, m * view.pxPerM) };
  });
</script>

<div class="mapwrap" style="aspect-ratio: {view.w} / {view.h}">
  <svg viewBox="0 0 {view.w} {view.h}" role="img" aria-label="Run track map">
    <rect width={view.w} height={view.h} fill="#101418" />
    {#if geo}
      {#if geo.landuse}
        <path d={geo.landuse} fill="#181d23" stroke="none" />
      {/if}
      {#each geo.water as w}
        {#if w.line}
          <path d={w.d} fill="none" stroke="#1d3b52" stroke-width="1.4" vector-effect="non-scaling-stroke" />
        {:else}
          <path d={w.d} fill="#16293a" stroke="none" />
        {/if}
      {/each}
      {#each geo.roadPaths as r}
        <path
          d={r.d}
          fill="none"
          stroke={r.style.c}
          stroke-width={r.style.w}
          stroke-linecap="round"
          stroke-linejoin="round"
          vector-effect="non-scaling-stroke"
        />
      {/each}
    {/if}
    <path
      d={trackD}
      fill="none"
      stroke="#ff7a45"
      stroke-width="3"
      stroke-linecap="round"
      stroke-linejoin="round"
      vector-effect="non-scaling-stroke"
    />
    {#if ends}
      <circle cx={ends.a[0]} cy={ends.a[1]} r="4" fill="#e8ecf1" stroke="#101418" stroke-width="2" vector-effect="non-scaling-stroke" />
      <circle cx={ends.b[0]} cy={ends.b[1]} r="4" fill="#ff7a45" stroke="#101418" stroke-width="2" vector-effect="non-scaling-stroke" />
    {/if}
  </svg>

  {#if geo}
    {#each geo.labels as l}
      <span class="maplabel" style="left:{(l.x / view.w) * 100}%; top:{(l.y / view.h) * 100}%; font-size:{l.size}px">{l.name}</span>
    {/each}
  {/if}

  <span class="north" aria-hidden="true">N ↑</span>
  <div class="mapfoot">
    <div class="scalebar">
      <span>{bar.label}</span>
      <i style="width:{bar.px.toFixed(0)}px"></i>
    </div>
    {#if geo}<span>© OpenStreetMap contributors</span>{/if}
  </div>
</div>

{#if pack}
  <button class="btn small" onclick={() => (wide = !wide)}>
    {wide ? "Fit the run" : "Show the whole map"}
  </button>
{/if}
