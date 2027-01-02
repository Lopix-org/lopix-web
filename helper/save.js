// Saves the page of a tab as one HTML file. pack.js in the tab writes it down, this fetches its files and hands it to
// the downloads of the engine, which ask for the place. Only our window begins it: see "save" in window.js.
// What comes from a tab is untrusted: its text is only text here, and every size is checked again.
"use strict";
const MOST_TEXT = 64 << 20, MOST_FILE = 20 << 20, MOST_ALL = 100 << 20, MOST_FILES = 1000, MOST_PARTS = 1000000;
const FILES_MS = 30000, PACK_MS = 60000, AT_ONCE = 8, DEEP = 5;
const CANCELLED = "Download canceled by the user";
// By tab: the one that is packed now, or waits for its place.
const savings = new Map();
// The engine asks for one place at a time.
let asking = Promise.resolve();

const quoted = (s, level) => { for (; level > 0; level--) s = s.replace(/&/g, "&amp;").replace(/"/g, "&quot;"); return s; };
const inStyle = s => s.replace(/<\/(?=style)/gi, "<\\/");
const dataOf = blob => new Promise((done, bad) => {
  const r = new FileReader();
  r.onload = () => done(r.result);
  r.onerror = () => bad(r.error);
  r.readAsDataURL(blob);
});

// What the bytes are, whatever the server calls them: nothing else gets into the file.
function typeOf(bytes, kind, said) {
  const head = String.fromCharCode(...bytes.subarray(0, 32));
  const known = kind === "font"
    ? { "wOFF": "font/woff", "wOF2": "font/woff2", "OTTO": "font/otf", "\0\x01\0\0": "font/ttf", "true": "font/ttf", "ttcf": "font/collection" }
    : { "\x89PNG": "image/png", "\xff\xd8\xff": "image/jpeg", "GIF8": "image/gif", "BM": "image/bmp", "\0\0\x01\0": "image/x-icon" };
  for (const start in known) if (head.startsWith(start)) return known[start];
  if (kind !== "font" && head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") return "image/webp";
  if (kind === "font" ? /^(application\/vnd\.ms-fontobject|image\/svg\+xml)$/.test(said) : /^image\/[\w.+-]+$/.test(said)) return said;
  return null;
}

class Saving {
  constructor(url) {
    this.url = url; this.parts = []; this.text = 0; this.loads = new Map(); this.bytes = 0; this.written = 0;
    this.missed = { picture: new Set(), other: new Set() }; this.running = 0; this.line = []; this.stop = new AbortController();
  }
  miss(kind, url) { if (kind !== "icon") this.missed[kind === "picture" ? "picture" : "other"].add(url); }

  // ---- Files ----

  // Every file once. Null: it does not come.
  load(url, kind) {
    const what = kind === "sheet" || kind === "style" ? "style" : kind === "icon" ? "picture" : kind, key = `${what} ${url}`;
    if (!this.loads.has(key)) {
      if (!this.loads.size) setTimeout(() => this.stop.abort(), FILES_MS);
      // Never an address of our own: it has the secret in it.
      const may = /^https?:\/\//.test(url) && this.loads.size < MOST_FILES;
      this.loads.set(key, may ? this.fetched(url, what).catch(() => null) : Promise.resolve(null));
    }
    return this.loads.get(key);
  }
  async fetched(url, kind) {
    if (this.running >= AT_ONCE) await new Promise(go => this.line.push(go));
    this.running++;
    try {
      const { signal } = this.stop;
      if (signal.aborted) return null;
      const r = await fetch(url, { credentials: "include", cache: "force-cache", signal });
      if (!r.ok || !r.body || Number(r.headers.get("content-length")) > MOST_FILE) { r.body?.cancel(); return null; }
      const reader = r.body.getReader(), chunks = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length; this.bytes += value.length;
        if (size > MOST_FILE || this.bytes > MOST_ALL) { reader.cancel(); return null; }
        chunks.push(value);
      }
      const said = (r.headers.get("content-type") ?? "").toLowerCase(), type = said.split(";")[0].trim();
      const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
      if (kind === "style" || kind === "svg") {
        if (type !== (kind === "svg" ? "image/svg+xml" : "text/css")) return null;
        const own = /^(?:\xef\xbb\xbf)?@charset "([\w-]+)"/.exec(String.fromCharCode(...bytes.subarray(0, 64)));
        let read;
        try { read = new TextDecoder(/charset="?([\w-]+)/.exec(said)?.[1] ?? own?.[1] ?? "utf-8"); } catch { read = new TextDecoder(); }
        return { text: read.decode(bytes), base: r.url || url };
      }
      const real = typeOf(bytes, kind, type);
      return real && { data: await dataOf(new Blob([bytes], { type: real })) };
    } finally { this.running--; this.line.shift()?.(); }
  }

  // ---- The file ----

  write(out, s) { this.written += s.length; out.push(s); }
  // `above`: the style sheets that this one is in.
  async put(out, [kind, url, hash, level], above) {
    const address = () => { this.miss(kind, url); return quoted(styleAddress(url + hash), level); };
    if (kind === "sheet" || kind === "style") {
      const sheet = above.length < DEEP && !above.includes(url) ? await this.load(url, kind) : null;
      if (!sheet || this.written + sheet.text.length > MOST_ALL) { this.write(out, kind === "sheet" ? quoted('@import url("', level) + address() + quoted('");', level) : address()); return; }
      const inside = [];
      for (const p of stylePieces(sheet.text, sheet.base)) {
        if (typeof p === "string") this.write(inside, kind === "sheet" ? quoted(inStyle(p), level) : p);
        else if (/^https?:/.test(p.url)) await this.put(inside, [p.kind, p.url, p.hash, kind === "sheet" ? level : 0], [...above, url]);
        else this.write(inside, quoted(styleAddress(p.url + p.hash), kind === "sheet" ? level : 0));
      }
      if (kind === "sheet") { for (const s of inside) out.push(s); return; }
      this.write(out, await dataOf(new Blob(inside, { type: "text/css;charset=utf-8" })));
      return;
    }
    const file = await this.load(url, kind);
    if (!file || this.written + file.data.length > MOST_ALL) { this.write(out, address()); return; }
    this.write(out, file.data + quoted(hash, level));
  }
  // A message of the tab. False: no more of them.
  async hear(m, port) {
    if (Array.isArray(m?.parts)) {
      for (const p of m.parts) {
        if (typeof p === "string") this.text += p.length;
        else {
          const [kind, url, hash, level] = Array.isArray(p) ? p : [];
          if (!["picture", "icon", "font", "style", "sheet"].includes(kind)) throw new Error("failed");
          // Only the page could read it, and could not.
          if (url === undefined) { this.miss(kind, `${this.parts.length}`); continue; }
          if (typeof url !== "string" || typeof hash !== "string" || !Number.isInteger(level) || level < 0 || level > 5) throw new Error("failed");
          this.text += url.length + hash.length;
          // It begins at once. An import waits for its sheet.
          this.load(url, kind);
        }
        this.parts.push(p);
        if (this.text > MOST_TEXT || this.parts.length > MOST_PARTS) throw new Error("large");
      }
    } else if (typeof m?.svg === "string") {
      // It goes into the tab, so only what the website of the tab could read anyway.
      const same = URL.canParse(m.svg) && new URL(m.svg).origin === new URL(this.url).origin;
      const file = same ? await this.load(m.svg, "svg") : null;
      const stayed = file && new URL(file.base).origin === new URL(this.url).origin;
      port.postMessage({ svg: m.svg, text: stayed && file.text.length < 5 << 20 ? file.text : null });
    } else if (m?.bad) throw new Error(m.bad === "large" ? "large" : "failed");
  }
  packed(tab) {
    return new Promise((done, bad) => {
      const late = setTimeout(() => bad(new Error("failed")), PACK_MS);
      this.join = port => {
        this.join = null;
        port.onMessage.addListener(m => { if (m?.end) { clearTimeout(late); done(); port.disconnect(); } else this.hear(m, port).catch(e => { bad(e); port.disconnect(); }); });
        port.onDisconnect.addListener(() => bad(new Error("failed")));
      };
      // The scripts are in this one tab and only now.
      browser.tabs.executeScript(tab, { file: "styles.js" }).then(() => browser.tabs.executeScript(tab, { file: "pack.js" })).catch(bad);
    });
  }
  async file() {
    const out = [];
    for (const p of this.parts) if (typeof p === "string") out.push(p); else await this.put(out, p, []);
    this.stop.abort();
    return new Blob(out, { type: "text/html" });
  }
}
browser.runtime.onConnect.addListener(port => {
  if (port.name !== "save") return;
  const now = port.sender?.frameId === 0 ? savings.get(port.sender.tab?.id) : null;
  if (now?.join) now.join(port); else port.disconnect();
});

// The person chooses the place. Ends when the download has begun.
function place(what) {
  const mine = asking.then(() => browser.downloads.download({ ...what, saveAs: true }));
  asking = mine.catch(() => {});
  return mine;
}
async function kindOf(tab, url) {
  try { return (await browser.tabs.executeScript(tab, { file: "kind.js" }))[0]; } catch {
    // Most likely the viewer for PDF files, where no extension gets in.
    const stop = new AbortController(), late = setTimeout(() => stop.abort(), 10000);
    const r = await fetch(url, { credentials: "include", cache: "force-cache", signal: stop.signal });
    clearTimeout(late);
    const type = (r.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    stop.abort();
    if (!r.ok || !/^(application|text)\/pdf$/.test(type)) throw new Error("failed");
    return { kind: "file", type };
  }
}
// An address without an ending says nothing about the file. Then it is called like the tab.
function named(url, type, name) {
  if (/\.\w{2,5}$/.test(new URL(url).pathname)) return {};
  const end = { jpeg: "jpg", "svg+xml": "svg", "x-icon": "ico", "vnd.microsoft.icon": "ico", mpeg: type[0] === "a" ? "mp3" : "mpg" };
  const last = type.split("/")[1] ?? "", ending = end[last] ?? last.replace(/^x-|^.*\+/, "");
  return /^\w{2,5}$/.test(ending) ? { filename: name.replace(/html$/, ending) } : {};
}
// `name` is that of the HTML file.
async function save(tab, name) {
  if (savings.has(tab)) return;
  let word = "failed", now = null, own = "";
  savings.set(tab, null);
  try {
    const { url } = await browser.tabs.get(tab), { kind, type } = await kindOf(tab, url);
    if (kind !== "page") { tell("saved", `/${tab}/asks/0/0`); await place({ url, ...named(url, type, name) }); }
    else {
      savings.set(tab, now = new Saving(url));
      await now.packed(tab);
      own = URL.createObjectURL(await now.file());
      tell("saved", `/${tab}/asks/0/0`);
      await place({ url: own, filename: name });
    }
    word = "done";
  } catch (e) { word = e?.message === CANCELLED ? "cancelled" : e?.message === "large" ? "large" : "failed"; }
  now?.stop.abort();
  if (own) URL.revokeObjectURL(own);
  savings.delete(tab);
  tell("saved", `/${tab}/${word}/${now?.missed.picture.size ?? 0}/${now?.missed.other.size ?? 0}`);
}
browser.runtime.onMessage.addListener((m, sender) => {
  if (["picture", "video", "sound", "file", "page"].includes(m?.kind) && sender.frameId === 0 && sender.tab) tell("kind", `/${sender.tab.id}/${m.kind}`);
});
