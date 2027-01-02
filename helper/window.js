// Asks the window of the browser by an address of this extension, which it takes and never opens.
// It answers with one word, and a word can only come back as an error. The secret is another one
// at each start and stays here: pages and other extensions never see it.
"use strict";
const SECRET = "@SECRET@";
const tell = (word, path) =>
  browser.windows.create({ type: "popup", url: `/${SECRET}/${word}${path}` }).then(() => "no", e => e.message);
browser.runtime.onMessage.addListener(m => m?.ask ? answer(m) : undefined);
async function answer({ ask, path }) {
  // "added ID": the window does not hear when an extension is removed on the engine's page, but the engine knows.
  const [word, id] = (await tell(ask, path)).split(" ");
  const all = id && await browser.management.getAll().catch(() => null);
  if (!all || all.some(e => e.id === id)) return word;
  return (await tell("gone", path)).split(" ")[0];
}

// ---- What plays, and search engines ----

// By tab, whose number is the engine's own: the frames that tell something, the last one that began at the end.
const tabs = new Map(), told = new Map(), searchTabs = new Map(), agentTabs = new Map();
let agentSeq = 0;
async function sendAgentChunks(tab, obj) {
  let raw = encodeURIComponent(JSON.stringify(obj));
  // Reserve the controls and action result first. Fit text by its actual wire
  // size so a full snapshot of a long page doesn't fall back to just 2K.
  const limit = 118000;
  if (raw.length > limit && typeof obj.x === "string") {
    const trimmed = { ...obj, x: "" };
    raw = encodeURIComponent(JSON.stringify(trimmed));
    while (raw.length > limit && trimmed.e?.length) {
      trimmed.e = trimmed.e.slice(0, -1);
      raw = encodeURIComponent(JSON.stringify(trimmed));
    }
    const remaining = limit - raw.length;
    let end = 0, high = Math.min(obj.x.length, remaining);
    while (end < high) {
      const mid = Math.ceil((end + high) / 2);
      const text = JSON.stringify(obj.x.slice(0, mid)).slice(1, -1);
      if (encodeURIComponent(text).length <= remaining) end = mid;
      else high = mid - 1;
    }
    if (end && /[\uD800-\uDBFF]/.test(obj.x[end - 1])) end--;
    trimmed.x = obj.x.slice(0, end);
    raw = encodeURIComponent(JSON.stringify(trimmed));
  }
  const CHUNK = 16000;
  const total = Math.max(1, Math.ceil(raw.length / CHUNK));
  const id = ++agentSeq;
  for (let i = 0; i < total; i++) {
    const part = raw.slice(i * CHUNK, (i + 1) * CHUNK);
    await tell("agent", `/${tab}/${id}/${i}/${total}/${part}`);
  }
}
const RANK = { none: 0, pause: 1, silent: 2, play: 3 };
function report(tab) {
  let now = ["none", "", ""];
  for (const one of tabs.get(tab) ?? []) if (RANK[one.now[0]] >= RANK[now[0]]) now = one.now;
  const path = `/${tab}/${now.map(encodeURIComponent).join("/")}`;
  const same = told.get(tab) === path;
  if (tabs.has(tab)) told.set(tab, path); else told.delete(tab);
  if (!same) tell("now", path);
}
browser.runtime.onConnect.addListener(port => {
  const tab = port.sender?.tab?.id;
  if (tab === undefined) return;
  if (port.name === "search") {
    searchTabs.set(tab, port);
    port.onMessage.addListener(msg => {
      if (!Array.isArray(msg)) return;
      if (msg[0] === "found") {
        tell("search", `/${tab}/1/${encodeURIComponent(msg[1] || "")}/${encodeURIComponent(msg[2] || "")}`);
      } else if (msg[0] === "none") {
        tell("search", `/${tab}/0//`);
      } else if (msg[0] === "result") {
        tell("found", `/${tab}/${msg[1] === "1" ? "1" : "0"}/${encodeURIComponent(msg[2] || "")}/${encodeURIComponent(msg[3] || "")}/${encodeURIComponent(msg[4] || "")}`);
      }
    });
    port.onDisconnect.addListener(() => {
      if (searchTabs.get(tab) === port) { searchTabs.delete(tab); tell("search", `/${tab}/0//`); }
    });
    return;
  }
  if (port.name === "agent") {
    agentTabs.set(tab, port);
    port.onMessage.addListener(msg => {
      if (msg && msg.kind === "snap" && msg.payload) sendAgentChunks(tab, msg.payload);
    });
    port.onDisconnect.addListener(() => {
      if (agentTabs.get(tab) === port) agentTabs.delete(tab);
    });
    return;
  }
  if (port.name !== "player") return;
  const one = { port, now: ["none", "", ""] };
  if (!tabs.has(tab)) tabs.set(tab, new Set());
  const list = tabs.get(tab);
  list.add(one);
  port.onMessage.addListener(now => {
    if (now[0] === "play" && one.now[0] !== "play") { list.delete(one); list.add(one); }
    one.now = now;
    report(tab);
  });
  port.onDisconnect.addListener(() => {
    list.delete(one);
    if (!list.size) tabs.delete(tab);
    report(tab);
  });
});
function decodeForm(raw) {
  if (!raw) return "";
  const spaced = String(raw).replace(/\+/g, " ");
  try { return decodeURIComponent(spaced); } catch { return spaced; }
}
function sendToAgentTab(tid, msg, fallbackObj) {
  const p = agentTabs.get(tid);
  if (p) {
    try { p.postMessage(msg); return; } catch {}
  }
  setTimeout(() => {
    const p2 = agentTabs.get(tid);
    if (p2) {
      try { p2.postMessage(msg); return; } catch {}
    }
    if (fallbackObj) sendAgentChunks(tid, fallbackObj);
  }, 250);
}
// The window answers when a person pressed something: "pause 12" or "search 12" is about tab 12.
(async () => {
  for (;;) {
    const parts = (await tell("next", "/")).split(" ");
    const what = parts[0], tab = parts[1];
    if (tab === undefined) { await new Promise(done => setTimeout(done, 1000)); continue; }
    if (what === "search") {
      const p = searchTabs.get(Number(tab));
      if (p) p.postMessage("fetch");
      else tell("found", `/${tab}/0///`);
      continue;
    }
    // "save 12 My%20page.html": save.js
    if (what === "save") { save(Number(tab), decodeForm(parts[2] || "")); continue; }
    if (what === "agent_snap") {
      const tid = Number(tab);
      const budget = Number(parts[2] || 12000);
      sendToAgentTab(tid, { cmd: "snap", budget }, { empty: true });
      continue;
    }
    if (what === "agent_pick") {
      const p = agentTabs.get(Number(tab));
      if (p) p.postMessage({ cmd: "pick", x: Number(parts[2] || 0), y: Number(parts[3] || 0) });
      continue;
    }
    if (what === "agent_scroll") {
      const tid = Number(tab);
      const dy = Number(parts[2] || 420);
      const budget = Number(parts[3] || 12000);
      const scrollId = Number(parts[4]);
      sendToAgentTab(tid, { cmd: "scroll", dy, budget, scrollId }, { empty: true, scrollId });
      continue;
    }
    if (what === "agent_type") {
      const tid = Number(tab);
      const id = decodeForm(parts[2] || "");
      const budget = Number(parts[3] || 12000);
      const text = decodeForm(parts.slice(4).join(" "));
      sendToAgentTab(
        tid,
        { cmd: "type", id, budget, text },
        { empty: true, act: { ok: false, op: "type", id, msg: "Page helper not connected to tab", b: [0, 0, 0, 0] } }
      );
      continue;
    }
    if (what === "agent_click") {
      const tid = Number(tab);
      const id = decodeForm(parts[2] || "");
      const budget = Number(parts[3] || 12000);
      sendToAgentTab(
        tid,
        { cmd: "click", id, budget },
        { empty: true, act: { ok: false, op: "click", id, msg: "Page helper not connected to tab", b: [0, 0, 0, 0] } }
      );
      continue;
    }
    for (const one of tabs.get(Number(tab)) ?? []) if (one.now[0] === "play" || one.now[0] === "pause") one.port.postMessage(what);
  }
})();
