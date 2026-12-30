<script>
  import { onMount } from "svelte";
  import Feed from "./lib/Feed.svelte";
  import ActivityDetail from "./lib/ActivityDetail.svelte";
  import Board from "./lib/Board.svelte";
  import ImportDialog from "./lib/ImportDialog.svelte";
  import MapPackDialog from "./lib/MapPackDialog.svelte";
  import { app, start } from "./lib/store.svelte.js";

  let route = $state(read());
  let showImport = $state(false);
  let mapsFor = $state(null); // {bbox, all} or null

  function read() {
    const h = location.hash || "#/";
    const m = /^#\/activity\/(.+)$/.exec(h);
    if (m) return { view: "detail", id: decodeURIComponent(m[1]) };
    if (h.startsWith("#/board")) return { view: "board" };
    return { view: "feed" };
  }

  onMount(() => {
    start();
    const onHash = () => {
      route = read();
      window.scrollTo(0, 0);
    };
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  });

  const go = (hash) => {
    location.hash = hash;
  };
</script>

<header class="topbar">
  <button class="brand" onclick={() => go("#/")}>Run<span>log</span></button>
  <div class="spacer"></div>
  <button class="btn small" onclick={() => (mapsFor = { bbox: null })}>Maps</button>
  <button class="btn primary small" onclick={() => (showImport = true)}>+ Run</button>
</header>

<main>
  {#if route.view === "feed"}
    <Feed activities={app.list} onopen={(id) => go(`#/activity/${id}`)} onimport={() => (showImport = true)} />
  {:else if route.view === "detail"}
    <ActivityDetail
      id={route.id}
      onback={() => go("#/")}
      onmaps={(bbox) => (mapsFor = { bbox })}
    />
  {:else}
    <Board activities={app.list} />
  {/if}
</main>

<nav class="tabs" aria-label="Sections">
  <a href="#/" aria-current={route.view === "feed" ? "page" : undefined}>Feed</a>
  <a href="#/board" aria-current={route.view === "board" ? "page" : undefined}>Leaderboard</a>
</nav>

{#if showImport}
  <ImportDialog
    onclose={() => (showImport = false)}
    ondone={(id) => {
      showImport = false;
      go(`#/activity/${id}`);
    }}
  />
{/if}

{#if mapsFor}
  <MapPackDialog bbox={mapsFor.bbox} onclose={() => (mapsFor = null)} />
{/if}
