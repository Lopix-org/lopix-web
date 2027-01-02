// Writes down the page of this tab as it is now, for save.js. It only reads: nothing in the page changes, and no
// website can see it. Text goes out in parts, and [kind, url, hash, level] stands where save.js puts a file.
"use strict";
{
  const MOST_TEXT = 64 << 20, MOST_FILE = 20 << 20, PART = 1 << 16, TURN_MS = 8, FRAMES = 3;
  const VOID = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
  const OUT = new Set(["script", "noscript", "base", "template", "noembed", "noframes"]);
  const GONE = new Set(["nonce", "integrity", "crossorigin", "ping", "srcset", "srcdoc", "loading", "fetchpriority", "autofocus", "shadowrootmode"]);
  const ADDRESS = new Set(["href", "src", "action", "formaction", "cite", "longdesc", "data", "poster", "xlink:href"]);
  const HTML = "http://www.w3.org/1999/xhtml";
  const SECRET = /^(one-time-code|current-password|new-password)$/;
  const DOT = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  // A field called "attributes" stands in the place of the attributes of its form, so ask the prototypes.
  const of = (type, name) => { const { get } = Object.getOwnPropertyDescriptor(type.prototype, name); return n => get.call(n); };
  const kids = of(Node, "childNodes"), textOf = of(Node, "textContent"), local = of(Element, "localName"), space = of(Element, "namespaceURI"),
    attributes = of(Element, "attributes"), shadow = of(Element, "shadowRoot"), rootOf = of(Document, "documentElement"), headOf = of(Document, "head"),
    baseOf = of(Node, "baseURI"), urlOf = of(Document, "URL"), doctype = of(Document, "doctype"), sheetsOf = of(Document, "adoptedStyleSheets"), sheetsIn = of(ShadowRoot, "adoptedStyleSheets");
  const get = (e, name) => Element.prototype.getAttribute.call(e, name);
  const has = (e, name) => Element.prototype.hasAttribute.call(e, name);

  const port = browser.runtime.connect({ name: "save" });
  let open = true, parts = [], waits = 0, size = 0, since = performance.now();
  const asked = new Map();
  port.onDisconnect.addListener(() => { open = false; for (const done of asked.values()) done(null); });
  port.onMessage.addListener(({ svg, text }) => asked.get(svg)?.(text));
  // A timer waits a whole second in a tab that is out of sight, a message does not.
  const channel = new MessageChannel();
  let go = null;
  channel.port1.onmessage = () => go?.();
  const pause = async () => {
    await new Promise(done => { go = done; channel.port2.postMessage(0); });
    since = performance.now();
    if (!open) throw new Error("closed");
  };
  const due = () => performance.now() - since > TURN_MS;

  function flush() { if (parts.length) port.postMessage({ parts }); parts = []; waits = 0; }
  // Inside of srcdoc everything is the value of an attribute, once for each frame.
  const quoted = (s, level) => { for (; level > 0; level--) s = s.replace(/&/g, "&amp;").replace(/"/g, "&quot;"); return s; };
  function say(s, level) {
    if (!s) return;
    s = quoted(s, level);
    size += s.length;
    if (size > MOST_TEXT) throw new Error("large");
    if (typeof parts.at(-1) === "string") parts[parts.length - 1] += s; else parts.push(s);
    if ((waits += s.length) > PART) flush();
  }
  const missed = kind => parts.push([kind]);
  const plain = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\u00a0/g, "&nbsp;").replace(/\r/g, "&#13;");
  const value = s => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/\u00a0/g, "&nbsp;").replace(/\r/g, "&#13;");

  // ---- Files ----

  // Only the page itself can read a blob: of its own.
  async function own(url) {
    try {
      const blob = await (await fetch(url)).blob();
      return blob.size <= MOST_FILE ? await dataOf(blob) : null;
    } catch { return null; }
  }
  const dataOf = blob => new Promise(done => {
    const r = new FileReader();
    r.onload = () => done(r.result);
    r.onerror = () => done(null);
    r.readAsDataURL(blob);
  });
  // `level` counts the attributes that it stands in.
  async function file(kind, url, hash, level) {
    if (!url.startsWith("blob:")) { parts.push([kind, url, hash, level]); waits += url.length; return; }
    const data = await own(url);
    if (data) say(data + hash, 0); else missed(kind);
    await pause();
  }
  // The address, and what follows its first #.
  const cut = url => { const i = url.indexOf("#"); return i < 0 ? [url, ""] : [url.slice(0, i), url.slice(i)]; };
  function whole(s, c) {
    const text = s.trim();
    if (!text || (text[0] === "#" && !c.sprite)) return s;
    let url;
    try { url = new URL(text, c.base); } catch { return s; }
    const [page, hash] = cut(url.href);
    return hash && page === c.page ? hash : url.href;
  }
  // `tail` stands behind it in the same attribute.
  async function picture(name, address, c, tail = "") {
    const url = whole(address, c);
    if (/^(https?|blob):/.test(url)) {
      const [page, hash] = cut(url);
      say(` ${name}="`, c.level);
      await file("picture", page, hash, c.level + 1);
      say(tail + '"', c.level);
    } else if (url) say(` ${name}="${value(url)}${tail}"`, c.level);
  }

  // ---- Styles ----

  // `write` makes the text fit to where it stands, `more`: the quotes of an attribute are around it.
  async function css(text, base, c, write, more) {
    for (const p of stylePieces(text, base)) {
      if (typeof p === "string") say(write(p), c.level);
      else if (/^(https?|blob):/.test(p.url)) await file(p.kind, p.url, p.hash, c.level + more);
      else say(write(styleAddress(p.url + p.hash)), c.level);
      if (due()) await pause();
    }
  }
  const raw = s => s.replace(/<\/(?=style)/gi, "<\\/");
  async function rules(sheet, c, write, more = 0) {
    let text = "", base = sheet.href || c.base;
    for (const r of sheet.cssRules) {
      text += r.cssText + "\n";
      if (text.length > PART) { await css(text, base, c, write, more); text = ""; }
      if (due()) await pause();
    }
    await css(text, base, c, write, more);
  }
  // Scripts put rules into an element without a change of its text. The text is better: it has also what this engine
  // does not know.
  async function changed(sheet, text) {
    try {
      const fresh = new CSSStyleSheet();
      fresh.replaceSync(text);
      const live = [...sheet.cssRules].filter(r => !(r instanceof CSSImportRule));
      if (live.length !== fresh.cssRules.length) return true;
      for (let i = 0; i < live.length; i++) {
        if (live[i].cssText !== fresh.cssRules[i].cssText) return true;
        if (due()) await pause();
      }
    } catch {}
    return false;
  }
  async function adopted(sheets, c) {
    for (const sheet of sheets) {
      if (sheet.disabled) continue;
      const media = sheet.media.mediaText;
      say(media ? `<style media="${value(media)}">` : "<style>", c.level);
      await rules(sheet, c, raw);
      say("</style>", c.level);
    }
  }

  // ---- Elements ----

  function secret(e, type) {
    return type === "password" || type === "hidden" || /passw|pwd/i.test(`${get(e, "name")} ${get(e, "id")}`) ||
      (get(e, "autocomplete") ?? "").toLowerCase().split(/\s+/).some(w => SECRET.test(w));
  }
  // All attributes but `skip`. Scripts stay behind, and addresses become whole ones. Ends at once without a file in
  // them: most elements have none, and a promise for each would only be work for the collector.
  function written(e, c, skip) {
    let text = "", later = null;
    for (const a of attributes(e)) {
      const name = a.name.toLowerCase();
      let v = a.value;
      if (GONE.has(name) || skip?.includes(name) || /^on[a-z]/.test(name) || (v.includes(":") && /^(java|vb)script:/i.test(v.replace(/[\0-\x20]+/g, "")))) continue;
      if (name === "background" || (name === "style" && /url|image-set|\\/i.test(v))) { (later ??= []).push([name, v]); continue; }
      if (c.sprite) {
        if (name === "id") v = c.sprite.name(v);
        else if (/^(xlink:)?href$/.test(name) && v[0] === "#") v = "#" + c.sprite.want(v.slice(1));
        else v = v.replace(/url\((["']?)#([^)"']+)\1\)/g, (_, q, id) => `url(#${c.sprite.want(id)})`);
      }
      if (ADDRESS.has(name) && !(c.sprite && v[0] === "#")) v = whole(v, c);
      text += ` ${a.name}="${value(v)}"`;
    }
    say(text, c.level);
    return later && files(later, c);
  }
  async function files(list, c) {
    for (const [name, v] of list) {
      if (name === "background") { await picture("background", v, c); continue; }
      say(' style="', c.level);
      await css(v, c.base, c, value, 1);
      say('"', c.level);
    }
  }
  // The picture that is shown now, as large as it is now.
  async function shown(e, c) {
    const now = e.currentSrc || get(e, "src") || "";
    // Not there, or blocked: nobody asks for it again. A single dot only counts visits.
    const none = e.complete && e.currentSrc && !e.naturalWidth;
    if (e.naturalWidth === 1 && e.naturalHeight === 1) { say(` src="${DOT}"`, c.level); return; }
    if (none) { say(` src="${value(whole(now, c))}"`, c.level); return; }
    const from = [e, ...(e.parentElement && local(e.parentElement) === "picture" ? e.parentElement.children : [])];
    for (const list of from.map(s => get(s, "srcset")).filter(Boolean)) {
      for (const [, url, many, unit] of list.matchAll(/([^\s,]\S*[^\s,])(?:\s+([\d.]+)([xw]))?\s*(?:,|$)/g)) {
        if (!many || whole(url, c) !== now || (unit === "x" && many === "1")) continue;
        await picture("srcset", now, c, ` ${many}${unit}`);
        if (unit === "w") say(` sizes="${e.naturalWidth || 100}px"`, c.level);
        return;
      }
    }
    if (now) await picture("src", now, c);
  }
  function canvas(e) {
    return new Promise(done => {
      try { e.width && e.height ? e.toBlob(async b => done(b && b.size <= MOST_FILE ? await dataOf(b) : null)) : done(""); } catch { done(null); }
    });
  }
  const names = new Map();
  let count = 0;
  // A part of another SVG file: <use href="signs.svg#home">. No browser looks into another file from a saved page, so
  // the part comes along, and what it names itself.
  async function sprite(e, c, stack) {
    const at = get(e, "href") ?? get(e, "xlink:href") ?? "";
    let url;
    try { url = new URL(at, c.base); } catch { return null; }
    const id = decodeURIComponent(url.hash.slice(1)), page = url.href.split("#")[0];
    if (at[0] === "#" || !id || page === c.page || url.origin !== location.origin) return null;
    if (!names.has(page)) {
      names.set(page, null);
      const text = await new Promise(done => { asked.set(page, done); flush(); port.postMessage({ svg: page }); });
      if (text) names.set(page, { doc: new DOMParser().parseFromString(text, "image/svg+xml"), ids: new Map() });
      await pause();
    }
    const from = names.get(page);
    if (!from) { missed("picture"); return null; }
    const name = id => { if (!from.ids.has(id)) from.ids.set(id, `saved-${++count}`); return from.ids.get(id); };
    // Each shadow root finds only what is inside of it.
    if (!c.there.has(page)) c.there.set(page, new Set());
    const there = c.there.get(page), todo = [];
    const want = id => { if (!there.has(id)) { there.add(id); todo.push(id); } return name(id); };
    const goal = want(id);
    if (todo.length) {
      say("<defs>", c.level);
      const inside = { ...c, base: page, page, sprite: { name, want } };
      const more = () => {
        if (!todo.length) { say("</defs>", c.level); return; }
        stack.push(more);
        const part = from.doc.getElementById(todo.shift());
        if (part) stack.push([part, inside]);
      };
      return { goal, more };
    }
    return { goal };
  }
  const under = (stack, parent, c) => { const all = kids(parent); for (let i = all.length - 1; i >= 0; i--) stack.push([all[i], c]); };

  const SPECIAL = new Set("style html head meta link img source video audio canvas input textarea option iframe object embed pre listing".split(" "));
  // Most elements are only themselves. False: it is one of the others.
  function simple(e, c, stack) {
    const name = local(e);
    if (space(e) !== HTML || SPECIAL.has(name) || OUT.has(name) || !/^[a-z][a-z0-9-]*$/.test(name) || shadow(e)) return false;
    say(`<${name}`, c.level);
    const end = VOID.has(name) ? "" : `</${name}>`, rest = () => {
      say(">", c.level);
      if (!end) return;
      stack.push([end, c]);
      under(stack, e, c);
    };
    const later = written(e, c);
    return later ? later.then(rest) : (rest(), true);
  }
  async function element(e, c, stack) {
    const html = space(e) === HTML, name = html ? local(e).toLowerCase() : local(e), low = name.toLowerCase();
    if (OUT.has(low) || !/^[a-z][^\s/>"'<]*$/i.test(name)) return;
    const end = `</${name}>`;
    // `more` writes attributes of its own. `stay`: the tag is closed later.
    const begin = async (skip, more, stay) => { say(`<${name}`, c.level); await written(e, c, skip); if (more) await more(); if (!stay) say(">", c.level); };
    if (low === "style") {
      const sheet = e.sheet;
      if (!sheet || sheet.disabled) return;
      await begin();
      const text = textOf(e), write = html ? raw : plain, more = html ? 0 : 1;
      if (await changed(sheet, text)) await rules(sheet, c, write, more); else await css(text, c.base, c, write, more);
      say(end, c.level);
      return;
    }
    if (!html) {
      if (low === "use") {
        const part = await sprite(e, c, stack);
        if (part) {
          const last = () => { stack.push(() => say(end, c.level)); return begin(["href", "xlink:href"], () => say(` href="#${part.goal}"`, c.level)); };
          stack.push(last);
          if (part.more) stack.push(part.more);
          return;
        }
      }
      if (low === "image" || low === "feimage") await begin(["href", "xlink:href"], () => picture("href", get(e, "href") ?? get(e, "xlink:href") ?? "", c));
      else await begin();
      stack.push(() => say(end, c.level));
      under(stack, e, c);
      return;
    }
    switch (name) {
      case "html":
        await begin();
        if (!headOf(c.doc)) { say("<head>", c.level); await head(c); say("</head>", c.level); }
        break;
      case "head":
        await begin();
        say('<meta charset="utf-8">', c.level);
        // Scripts are out. This is for what only another browser would take for one. Frames have it from here.
        if (!c.level) say(`<meta http-equiv="Content-Security-Policy" content="script-src 'none'">`, 0);
        stack.push(async () => { await head(c); say(end, c.level); });
        under(stack, e, c);
        return;
      case "meta":
        if (has(e, "charset") || (has(e, "http-equiv") && !/^content-language$/i.test(get(e, "http-equiv")))) return;
        break;
      case "link": {
        const rel = (get(e, "rel") ?? "").toLowerCase().split(/\s+/);
        if (rel.includes("stylesheet")) {
          const sheet = e.sheet;
          if (!sheet || sheet.disabled) return;
          say("<style", c.level);
          await written(e, c, ["rel", "href", "type", "as", "title", "hreflang", "sizes", "disabled", "referrerpolicy"]);
          say(">", c.level);
          const url = whole(get(e, "href") ?? "", c);
          if (/^https?:/.test(url)) parts.push(["sheet", url.split("#")[0], "", c.level]);
          else try { await rules(sheet, c, raw); } catch { missed("style"); }
          say("</style>", c.level);
          return;
        }
        if (rel.includes("icon")) {
          await begin(["href", "sizes"], async () => {
            const url = whole(get(e, "href") ?? "", c);
            say(' href="', c.level);
            if (/^https?:/.test(url)) await file("icon", url.split("#")[0], "", c.level + 1); else say(value(url), c.level);
            say('"', c.level);
          });
          return;
        }
        if (rel.some(r => /^(modulepreload|preload|prefetch|prerender|preconnect|dns-prefetch|manifest|expect|apple-touch.*|mask-icon)$/.test(r))) return;
        break;
      }
      case "img":
        await begin(["src", "sizes"], () => shown(e, c));
        return;
      case "source":
        if (e.parentElement && local(e.parentElement) === "picture") return;
        break;
      // A film stays where it is. It starts nothing by itself.
      case "video": case "audio":
        await begin(["poster", "autoplay", "preload", ...(/^\s*blob:/.test(get(e, "src") ?? "") ? ["src"] : [])], async () => {
          say(' preload="none"', c.level);
          if (get(e, "poster")) await picture("poster", get(e, "poster"), c);
        });
        stack.push(() => say(end, c.level));
        under(stack, e, c);
        return;
      case "canvas": {
        const data = await canvas(e);
        if (data === null) missed("picture");
        // It stays a canvas, which the styles of the page mean, with its picture behind it.
        await begin(["style"], async () => {
          const style = get(e, "style") ?? "";
          if (!data) { if (style) { say(' style="', c.level); await css(style, c.base, c, value, 1); say('"', c.level); } return; }
          say(' style="', c.level);
          await css(style ? style + ";" : "", c.base, c, value, 1);
          say("background-image:url(", c.level);
          say(data, 0);
          say(")!important;background-size:100% 100%!important;background-repeat:no-repeat!important;background-origin:content-box!important;background-clip:content-box!important;background-position:0 0!important\"", c.level);
        });
        say(end, c.level);
        return;
      }
      case "input": {
        const type = (get(e, "type") ?? "text").toLowerCase(), hide = secret(e, type);
        await begin(["value", "checked", ...(type === "image" ? ["src"] : [])], async () => {
          if (type === "image" && get(e, "src")) await picture("src", get(e, "src"), c);
          // The name of a button stays its own. Of a file nobody has to know the name.
          const v = hide || type === "file" ? null : /^(checkbox|radio|button|submit|reset|image)$/.test(type) ? get(e, "value") : e.value;
          if (v) say(` value="${value(v)}"`, c.level);
          if (e.checked) say(' checked=""', c.level);
        });
        return;
      }
      case "textarea":
        await begin();
        if (!secret(e, "")) say("\n" + plain(e.value), c.level);
        say(end, c.level);
        return;
      case "option":
        await begin(["selected"], () => { if (e.selected) say(' selected=""', c.level); });
        stack.push(() => say(end, c.level));
        under(stack, e, c);
        return;
      case "iframe": {
        let doc = null;
        try { doc = e.contentDocument; } catch {}
        const skip = ["src", "sandbox", "allow", "name"];
        if (doc && rootOf(doc) && space(rootOf(doc)) === HTML && c.level < FRAMES) {
          await begin(skip, () => {
            say(' srcdoc="', c.level);
            // Written backwards, as everything on the stack.
            stack.push(() => say(`"></iframe>`, c.level));
            page(doc, c.level + 1, stack);
          }, true);
          return;
        }
        const url = get(e, "src") ? whole(get(e, "src"), c) : "";
        await begin(skip, () => {
          if (/^https?:/.test(url)) { say(' srcdoc="', c.level); say(`<a href="${value(url)}" target="_blank">${plain(url)}</a>`, c.level + 1); say('"', c.level); }
        });
        say(end, c.level);
        return;
      }
      case "object": case "embed": {
        const at = name === "object" ? "data" : "src", url = whole(get(e, at) ?? "", c);
        if (/^image\//i.test(get(e, "type") ?? "") || /\.(svg|png|jpe?g|gif|webp|avif)([?#]|$)/i.test(url)) await begin([at], () => picture(at, url, c));
        else await begin([at, "title"], () => { if (url) say(` title="${value(url)}"`, c.level); });
        if (name === "embed") return;
        stack.push(() => say(end, c.level));
        under(stack, e, c);
        return;
      }
      default:
        if (VOID.has(name)) { await begin(); return; }
        await begin();
    }
    if (VOID.has(name)) { if (name === "meta" || name === "link" || name === "source") await begin(); return; }
    const first = kids(e)[0];
    // The first new line of these is none.
    if ((name === "pre" || name === "listing") && first?.nodeType === 3 && first.data[0] === "\n") say("\n", c.level);
    stack.push(() => say(end, c.level));
    under(stack, e, c);
    const root = shadow(e);
    if (root) {
      const inside = { ...c, there: new Map() };
      say(`<template shadowrootmode="open"${root.delegatesFocus ? ' shadowrootdelegatesfocus=""' : ""}>`, c.level);
      stack.push(async () => { await adopted(sheetsIn(root), inside); say("</template>", c.level); });
      under(stack, root, inside);
    }
  }
  // The end of the head.
  async function head(c) {
    if (!c.level && !Document.prototype.querySelector.call(c.doc, "link[rel~=icon i]") && /^http/.test(location.protocol)) {
      say('<link rel="icon" href="', 0);
      await file("icon", location.origin + "/favicon.ico", "", 1);
      say('">', 0);
    }
    await adopted(sheetsOf(c.doc), c);
  }
  function page(doc, level, stack) {
    const c = { doc, level, base: baseOf(doc), page: urlOf(doc).split("#")[0], there: new Map(), sprite: null };
    const type = doctype(doc), word = s => s.replace(/["<>]/g, "");
    if (type) {
      const ids = type.publicId ? ` PUBLIC "${word(type.publicId)}"${type.systemId ? ` "${word(type.systemId)}"` : ""}` : type.systemId ? ` SYSTEM "${word(type.systemId)}"` : "";
      say(`<!DOCTYPE ${word(type.name) || "html"}${ids}>\n`, level);
    }
    if (!level) {
      const at = new URL(c.page);
      at.username = at.password = "";
      say(`<!-- Saved with Celest from ${at.href.slice(0, 400).replace(/[<>]/g, encodeURIComponent).replace(/--/g, "-%2D")} on ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC -->\n`, 0);
    }
    stack.push([rootOf(doc), c]);
  }
  (async () => {
    // What is still to be written, the next one at the end: a node with what is around it, or what to do then.
    const stack = [];
    page(document, 0, stack);
    while (stack.length) {
      const next = stack.pop();
      if (typeof next === "function") await next();
      else if (typeof next[0] === "string") say(next[0], next[1].level);
      else if (next[0].nodeType === 1) { const done = simple(next[0], next[1], stack); if (done !== true) await (done || element(next[0], next[1], stack)); }
      else if (next[0].nodeType === 3 || next[0].nodeType === 4) say(plain(next[0].data), next[1].level);
      if (due()) await pause();
    }
    flush();
    port.postMessage({ end: true });
  })().catch(e => { if (open) port.postMessage({ bad: e.message === "large" ? "large" : "failed" }); });
}
