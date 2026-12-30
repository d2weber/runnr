<script>
  import { fmtPace } from "./format.js";

  let { splits } = $props();

  const fastest = $derived.by(() => {
    const full = splits.filter((s) => !s.partial);
    return full.length ? Math.min(...full.map((s) => s.secs)) : 0;
  });
</script>

{#each splits as s}
  <div class={["split", !s.partial && s.secs === fastest ? "fast" : ""]}>
    <span class="muted">{s.partial ? `${Math.round(s.dist)} m` : `${s.km} km`}</span>
    <span class="barwrap">
      <span class="bar" style="width:{s.secs ? Math.max(6, (fastest / s.secs) * 100) : 6}%"></span>
    </span>
    <span class="t">{fmtPace(s.secs / (s.dist / 1000))}</span>
  </div>
{/each}
