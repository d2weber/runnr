<script>
  import { bucketOf } from "./stats.js";
  import { fmtDist, fmtDur, fmtPace } from "./format.js";

  let { activities } = $props();
  let mode = $state("week");

  const MODES = [
    ["week", "Week"],
    ["month", "Month"],
    ["all", "All time"],
  ];

  const rows = $derived.by(() => {
    const bucket = bucketOf(Date.now(), mode);
    const byAth = new Map();
    for (const a of activities) {
      if (bucketOf(a.start, mode) !== bucket) continue;
      let r = byAth.get(a.ath);
      if (!r) byAth.set(a.ath, (r = { ath: a.ath, dist: 0, runs: 0, dur: 0, gain: 0 }));
      r.dist += a.dist;
      r.runs++;
      r.dur += a.dur;
      r.gain += a.gain;
    }
    return [...byAth.values()].sort((x, y) => y.dist - x.dist);
  });

  function efforts(key) {
    const bucket = bucketOf(Date.now(), mode);
    return activities
      .filter((a) => a[key] && bucketOf(a.start, mode) === bucket)
      .sort((x, y) => x[key] - y[key])
      .slice(0, 5);
  }

  const b5 = $derived(efforts("b5"));
  const b10 = $derived(efforts("b10"));
</script>

<div class="seg" role="group" aria-label="Time range">
  {#each MODES as [value, label]}
    <button aria-pressed={mode === value} onclick={() => (mode = value)}>{label}</button>
  {/each}
</div>

{#if !rows.length}
  <p class="empty">No runs in this period.</p>
{:else}
  <h3 style="margin:8px 0 4px">Distance</h3>
  <table class="board">
    <thead>
      <tr><th class="rank"></th><th>Runner</th><th class="num">km</th><th class="num">Runs</th><th class="num">Time</th><th class="num">m</th></tr>
    </thead>
    <tbody>
      {#each rows as r, i}
        <tr>
          <td class="rank">{i + 1}</td>
          <td>{r.ath}</td>
          <td class="num"><b>{fmtDist(r.dist)}</b></td>
          <td class="num">{r.runs}</td>
          <td class="num muted">{fmtDur(r.dur)}</td>
          <td class="num muted">{Math.round(r.gain)}</td>
        </tr>
      {/each}
    </tbody>
  </table>

  {#if b5.length}
    <h3 style="margin:22px 0 4px">Fastest 5 km</h3>
    <table class="board">
      <tbody>
        {#each b5 as a, i}
          <tr>
            <td class="rank">{i + 1}</td>
            <td>{a.ath}<div class="small muted">{a.name}</div></td>
            <td class="num"><b>{fmtDur(a.b5)}</b><div class="small muted">{fmtPace(a.b5 / 5)} /km</div></td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}

  {#if b10.length}
    <h3 style="margin:22px 0 4px">Fastest 10 km</h3>
    <table class="board">
      <tbody>
        {#each b10 as a, i}
          <tr>
            <td class="rank">{i + 1}</td>
            <td>{a.ath}<div class="small muted">{a.name}</div></td>
            <td class="num"><b>{fmtDur(a.b10)}</b><div class="small muted">{fmtPace(a.b10 / 10)} /km</div></td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
{/if}
