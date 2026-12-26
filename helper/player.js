// Tells the window what plays in this page, and pauses it when a person wants that. Without anything
// that plays it does nothing at all. It only looks: no website can see it.
"use strict";
{
  // Seconds. Shorter ones are signals and not something to pause.
  const LEAST = 5;
  // What has begun here, the last one at the end, and those of them that were heard.
  const all = new Set(), heard = new WeakSet();
  let port = null, said = "", clock = 0, held = [];

  function state(m) {
    if (!(m.duration >= LEAST) || m.srcObject) return "none";
    const on = !m.paused && !m.ended;
    // A film can have no sound at all.
    if (!m.muted && m.volume > 0 && m.audioTracks?.length !== 0) {
      if (on) heard.add(m);
      return on ? "play" : heard.has(m) ? "pause" : "none";
    }
    // Without sound only what looks like a film: no decoration that repeats, no small moving picture.
    return on && m.videoWidth > 0 && !m.loop && m.clientWidth >= 200 && m.clientHeight >= 100 ? "silent" : "none";
  }
  function look() {
    let now = "none";
    for (const m of all) {
      if (!m.isConnected && m.paused) { all.delete(m); continue; }
      const s = state(m);
      if (s === "play" || (s === "silent" && now !== "play") || (s === "pause" && now === "none")) now = s;
    }
    // Neither a new title nor a new size is an event.
    const on = now === "play" || now === "silent";
    if (on && !clock) clock = setInterval(look, 2000);
    if (!on && clock) { clearInterval(clock); clock = 0; }
    if (now === "none" && !port) return;
    const song = navigator.mediaSession?.metadata;
    const word = [now, (song?.title ?? "").slice(0, 200), (song?.artist ?? "").slice(0, 200)];
    if (!port) {
      port = browser.runtime.connect({ name: "player" });
      said = "";
      // The other half may not have started yet. The clock tries again.
      port.onDisconnect.addListener(() => { port = null; });
      port.onMessage.addListener(act);
    }
    if (said === (said = JSON.stringify(word))) return;
    port.postMessage(word);
  }
  function act(what) {
    if (what === "pause") {
      held = [...all].filter(m => state(m) === "play");
      for (const m of held) m.pause();
    } else if (what === "play") {
      const last = [...all].filter(m => state(m) === "pause");
      const again = held.filter(m => last.includes(m));
      for (const m of again.length ? again : last.slice(-1)) m.play().catch(() => {});
    }
  }
  function begun(e) {
    if (!(e.target instanceof HTMLMediaElement)) return;
    all.delete(e.target);
    all.add(e.target);
    look();
  }
  function changed(e) { if (all.has(e.target)) look(); }
  // They do not bubble, but on their way down they pass here.
  addEventListener("playing", begun, true);
  for (const name of ["pause", "ended", "volumechange", "emptied", "durationchange"]) addEventListener(name, changed, true);
  // Back from another page, with a new connection.
  addEventListener("pageshow", e => { if (e.persisted) look(); });
}
