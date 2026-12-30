<script>
  import { bboxOf, makeProjector } from "./map.js";
  import { trackOf, isMine, deleteActivity } from "./store.svelte.js";
  import { fmtDist, fmtDur, fmtPace, fmtRel } from "./format.js";

  let { act, onopen } = $props();

  const points = $derived(trackOf(act));
  const thumb = $derived.by(() => {
    if (points.length < 2) return { w: 1, h: 1, d: "" };
    const p = makeProjector(bboxOf(points), 100);
    let d = "";
    for (let i = 0; i < points.length; i++) {
      const [x, y] = p.project(points[i].lat, points[i].lon);
      d += (i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
    }
    return { w: p.w, h: p.h, d };
  });
  const mine = $derived(isMine(act));

  function remove() {
    if (confirm(`Delete "${act.name}" for everyone in this chat?`)) deleteActivity(act.id);
  }
</script>

<article class="card">
  <a class="cardlink" href="#/activity/{act.id}" onclick={(e) => { e.preventDefault(); onopen(act.id); }}>
    <div class="meta">
      <div class="row small muted" style="margin-bottom:2px">
        <span>{act.ath}</span>
        {#if mine}<span class="badge">You</span>{/if}
        <span class="grow"></span>
        <span>{fmtRel(act.start)}</span>
      </div>
      <div class="runname">{act.name}</div>
      <div class="bigdist">{fmtDist(act.dist)}<small>km</small></div>
      <div class="small muted mono">
        {fmtPace(act.dur / (act.dist / 1000))} /km · {fmtDur(act.dur)} · {Math.round(act.gain)} m
      </div>
    </div>
    <div class="thumb">
      <svg viewBox="0 0 {thumb.w} {thumb.h}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <path d={thumb.d} fill="none" stroke="#ff7a45" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" style="opacity:.9" />
      </svg>
    </div>
  </a>
  {#if mine}
    <button class="del" aria-label="Delete {act.name}" title="Delete" onclick={remove}>✕</button>
  {/if}
</article>
