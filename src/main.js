import { mount } from "svelte";
import App from "./App.svelte";
import "./app.css";

async function boot() {
  // dev only: a fake webxdc backed by localStorage, dropped from the build
  if (import.meta.env.DEV) await import("./lib/webxdc-mock.js");
  mount(App, { target: document.getElementById("app") });
}

boot();
