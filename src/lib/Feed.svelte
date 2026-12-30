<script>
  import ActivityCard from "./ActivityCard.svelte";
  import { fmtDist, fmtDay } from "./format.js";
  import { weekStart } from "./stats.js";

  let { activities, onopen, onimport } = $props();

  const groups = $derived.by(() => {
    const out = [];
    const thisWeek = weekStart(Date.now()).getTime();
    const lastWeek = thisWeek - 7 * 86400000;
    for (const act of activities) {
      const ws = weekStart(act.start).getTime();
      let g = out[out.length - 1];
      if (!g || g.ws !== ws) {
        g = {
          ws,
          label: ws === thisWeek ? "This week" : ws === lastWeek ? "Last week" : `Week of ${fmtDay(ws)}`,
          items: [],
          dist: 0,
        };
        out.push(g);
      }
      g.items.push(act);
      g.dist += act.dist;
    }
    return out;
  });
</script>

{#if !activities.length}
  <div class="empty">
    <h2>No runs yet</h2>
    <p>Import a GPX file and everyone in this chat sees it.</p>
    <button class="btn primary" onclick={onimport}>+ Import a run</button>
  </div>
{:else}
  {#each groups as g (g.ws)}
    <div class="weekhead">
      <span>{g.label}</span>
      <span class="sum">· {fmtDist(g.dist)} km · {g.items.length} {g.items.length === 1 ? "run" : "runs"}</span>
    </div>
    {#each g.items as act (act.id)}
      <ActivityCard {act} {onopen} />
    {/each}
  {/each}
{/if}
