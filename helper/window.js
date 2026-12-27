// Asks the window of the browser by an address of this extension, which it takes and never opens.
// It answers with one word, and a word can only come back as an error. The secret is another one
// at each start and stays here: pages and other extensions never see it.
"use strict";
const SECRET = "@SECRET@";
const tell = (word, path) =>
  browser.windows.create({ type: "popup", url: `/${SECRET}/${word}${path}` }).then(() => "no", e => e.message);
browser.runtime.onMessage.addListener(async ({ ask, path }) => {
  // "added ID": the window does not hear when an extension is removed on the engine's page, but the engine knows.
  const [word, id] = (await tell(ask, path)).split(" ");
  const all = id && await browser.management.getAll().catch(() => null);
  if (!all || all.some(e => e.id === id)) return word;
  return (await tell("gone", path)).split(" ")[0];
});

// ---- What plays, and search engines ----

// By tab, whose number is the engine's own: the frames that tell something, the last one that began at the end.
const tabs = new Map(), told = new Map(), searchTabs = new Map();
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
// The window answers when a person pressed something: "pause 12" or "search 12" is about tab 12.
(async () => {
  for (;;) {
    const [what, tab] = (await tell("next", "/")).split(" ");
    if (tab === undefined) { await new Promise(done => setTimeout(done, 1000)); continue; }
    if (what === "search") {
      const p = searchTabs.get(Number(tab));
      if (p) p.postMessage("fetch");
      else tell("found", `/${tab}/0///`);
      continue;
    }
    for (const one of tabs.get(Number(tab)) ?? []) if (one.now[0] === "play" || one.now[0] === "pause") one.port.postMessage(what);
  }
})();
