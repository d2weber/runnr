// Dev only. Not part of the built app: main.js imports it under import.meta.env.DEV.
const KEY = "runlog:mock:updates";
const MAX = 200;

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    return [];
  }
}

const updates = load();
const listeners = [];
const self = "mock:self";

function deliver(u, cb) {
  for (const l of cb ? [cb] : listeners) setTimeout(() => l({ ...u }), 0);
}

function download(file) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

globalThis.webxdc = {
  selfName: "You",
  selfAddr: self,
  getSelfAddr: () => self,
  sendUpdate(u) {
    const full = { ...u, serial: updates.length + 1, max_serial: updates.length + 1, senderAddr: self };
    updates.push(full);
    try {
      localStorage.setItem(KEY, JSON.stringify(updates.slice(-MAX)));
    } catch {
      /* quota — dev only */
    }
    deliver(full);
  },
  setUpdateListener(cb) {
    listeners.push(cb);
    for (const u of updates) deliver(u, cb);
  },
  importFiles({ extensions = [] } = {}) {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.multiple = true;
      input.accept = extensions.join(",");
      input.onchange = () => resolve({ files: [...input.files] });
      input.click();
    });
  },
  sendToChat({ file, text }) {
    download(file);
    alert(`Dev mock: would send "${file.name}" to the chat.\n${text || ""}`);
    return Promise.resolve();
  },
};

globalThis.__runlogReset = () => {
  localStorage.removeItem(KEY);
  location.reload();
};

console.info("runlog: dev mock webxdc installed — window.__runlogReset() clears it");
