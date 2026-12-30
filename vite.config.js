import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

// webxdc serves the zip from a custom scheme: one classic script, no module
// loading, no absolute paths, nothing fetched at runtime.
const classicScript = () => ({
  name: "webxdc-classic-script",
  enforce: "post",
  transformIndexHtml: {
    order: "post",
    handler(html) {
      return html
        .replace(/<script type="module" crossorigin src="([^"]+)"><\/script>/, (_, src) => {
          return `<script defer src="${src.startsWith("/") ? "." + src : src}"></script>`;
        })
        .replace(/<link rel="modulepreload"[^>]*>/g, "");
    },
  },
});

export default defineConfig({
  base: "./",
  plugins: [svelte(), classicScript()],
  build: {
    target: "es2020",
    cssCodeSplit: false,
    modulePreload: { polyfill: false },
    assetsDir: "assets",
    rollupOptions: {
      // the entry must be a module for the bundler, classic for webxdc
      output: {
        format: "iife",
        inlineDynamicImports: true,
        entryFileNames: "assets/index-[hash].js",
        assetFileNames: "assets/index-[hash][extname]",
      },
    },
  },
});
