// Finds OpenSearch <link rel="search" type="application/opensearchdescription+xml"> on top-level
// web pages without making network requests on page load. Fetches and parses the OpenSearch XML
// only when the browser asks for it (after the person chooses "Add ... as search engine").
"use strict";
(() => {
  if (location.protocol !== "http:" && location.protocol !== "https:") return;
  const TYPE = "application/opensearchdescription+xml";
  const PLACEHOLDER = "__LOPIX_SEARCH_TERM__";
  const MAX_XML = 65536;
  let port = null, current = null, sent = "";

  function validUrl(raw, base) {
    try {
      const u = new URL(raw, base);
      if (u.protocol !== "http:" && u.protocol !== "https:") return null;
      if (location.protocol === "https:" && u.protocol !== "https:") return null;
      return u;
    } catch { return null; }
  }
  function findLink() {
    for (const el of document.querySelectorAll("link[rel][href]")) {
      const rel = (el.getAttribute("rel") || "").toLowerCase().trim().split(/\s+/);
      if (!rel.includes("search")) continue;
      const type = (el.getAttribute("type") || "").split(";")[0].trim().toLowerCase();
      if (type !== TYPE) continue;
      const u = validUrl(el.getAttribute("href"), document.baseURI);
      if (!u) continue;
      const title = (el.getAttribute("title") || "").trim().slice(0, 120);
      return { title, href: u.href };
    }
    return null;
  }
  function buildTemplate(el, baseHref) {
    const method = (el.getAttribute("method") || "get").trim().toLowerCase();
    if (method !== "get") return "";
    let raw = (el.getAttribute("template") || "").trim();
    if (!raw) return "";
    for (const ch of el.children) {
      if ((ch.localName || "").toLowerCase() !== "param") continue;
      const name = (ch.getAttribute("name") || "").trim();
      const val = ch.getAttribute("value") ?? "";
      if (!name) continue;
      const sep = raw.includes("?") ? "&" : "?";
      const encVal = val.includes("{") ? val : encodeURIComponent(val);
      raw += `${sep}${encodeURIComponent(name)}=${encVal}`;
    }
    if (!/\{searchTerms\??\}/.test(raw)) return "";
    raw = raw
      .replace(/\{searchTerms\??\}/g, PLACEHOLDER)
      .replace(/\{(?:inputEncoding|outputEncoding)\??\}/g, "UTF-8")
      .replace(/\{count\??\}/g, "10")
      .replace(/\{(?:startIndex|startPage)\??\}/g, "1")
      .replace(/\{language\??\}/g, "*")
      .replace(/\{[^}]+\?\}/g, "");
    const u = validUrl(raw, baseHref);
    if (!u || u.host.includes(PLACEHOLDER) || !u.href.includes(PLACEHOLDER)) return "";
    return u.href.split(PLACEHOLDER).join("%s");
  }
  async function fetchDescription() {
    if (!current) return ["result", "0", "", "", ""];
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(current.href, { credentials: "omit", cache: "force-cache", signal: ctrl.signal });
      if (!res.ok) return ["result", "0", "", "", ""];
      const text = await res.text();
      if (!text || text.length > MAX_XML) return ["result", "0", "", "", ""];
      const doc = new DOMParser().parseFromString(text, "application/xml");
      if (doc.querySelector("parsererror")) return ["result", "0", "", "", ""];
      let name = "";
      let searchUrl = "";
      let fallbackUrl = "";
      let suggestUrl = "";
      for (const el of doc.getElementsByTagName("*")) {
        const tag = (el.localName || "").toLowerCase();
        if (tag === "shortname" && !name) {
          name = (el.textContent || "").trim().slice(0, 120);
        } else if (tag === "url") {
          const type = (el.getAttribute("type") || "").split(";")[0].trim().toLowerCase();
          if (type === "text/html" && !searchUrl) {
            searchUrl = buildTemplate(el, current.href);
          } else if (type === "" && !fallbackUrl) {
            fallbackUrl = buildTemplate(el, current.href);
          } else if (type === "application/x-suggestions+json" && !suggestUrl) {
            suggestUrl = buildTemplate(el, current.href);
          }
        }
      }
      if (!searchUrl) searchUrl = fallbackUrl;
      if (!searchUrl) return ["result", "0", "", "", ""];
      if (!name) name = current.title;
      return ["result", "1", name, searchUrl, suggestUrl];
    } catch {
      return ["result", "0", "", "", ""];
    } finally {
      clearTimeout(timer);
    }
  }
  function ensurePort() {
    if (port) return port;
    port = browser.runtime.connect({ name: "search" });
    port.onMessage.addListener(async msg => {
      if (msg !== "fetch") return;
      const out = await fetchDescription();
      try { port?.postMessage(out); } catch {}
    });
    port.onDisconnect.addListener(() => { port = null; sent = ""; });
    return port;
  }
  function scan() {
    current = findLink();
    if (!current) {
      if (port && sent !== "none") {
        sent = "none";
        try { port.postMessage(["none", "", ""]); } catch {}
      }
      return;
    }
    const key = `${current.title}\n${current.href}`;
    if (key === sent) return;
    sent = key;
    try { ensurePort().postMessage(["found", current.title, current.href]); } catch {}
  }
  scan();
  const root = document.head || document.documentElement;
  if (root) new MutationObserver(scan).observe(root, { childList: true });
  addEventListener("pageshow", scan);
})();
