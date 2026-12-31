// On-demand page reader & DOM action executor for Celest Agent. Does zero work unless the
// user asks Celest Agent about this tab or uses Point & Ask. Runs in an isolated content-script
// world; private windows never load this extension.
"use strict";
{
  const MAX_ELEMS = 80;
  const CAP_EDITABLE = 16;
  const CAP_BUTTONS = 20;
  const CAP_CONTENT = 24;
  let port = null;
  let reconnectTimer = null;
  let elems = new Map();

  function clean(s, max) {
    if (!s) return "";
    const t = String(s).replace(/\u200B/g, "").replace(/\s+/g, " ").trim();
    return t.length > max ? t.slice(0, max) : t;
  }

  function boxOf(el) {
    const r = el.getBoundingClientRect();
    return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)];
  }

  function visible(r) {
    return r[2] >= 10 && r[3] >= 10 && r[0] + r[2] > 0 && r[1] + r[3] > 0 &&
      r[0] < innerWidth && r[1] < innerHeight;
  }

  function isRendered(el, r) {
    if (r[2] < 10 || r[3] < 10) return false;
    try {
      const st = getComputedStyle(el);
      if (st && (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) === 0)) return false;
    } catch {}
    return true;
  }

  function isVisible(el, r) {
    return visible(r) && isRendered(el, r);
  }

  function safeHref(raw) {
    if (!raw) return "";
    try {
      const u = new URL(raw, location.href);
      if (u.protocol !== "http:" && u.protocol !== "https:") return "";
      return u.href.slice(0, 224);
    } catch {
      return "";
    }
  }

  function isFormTextInput(el) {
    if (!el || !el.tagName) return false;
    const tag = el.tagName.toLowerCase();
    if (tag === "textarea") return true;
    if (tag !== "input") return false;
    const t = (el.getAttribute("type") || "text").toLowerCase();
    return t !== "hidden" && t !== "submit" && t !== "button" && t !== "reset" &&
      t !== "file" && t !== "checkbox" && t !== "radio" && t !== "image";
  }

  function isContentEditableEl(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    const ce = el.getAttribute?.("contenteditable");
    return ce === "true" || ce === "" || ce === "plaintext-only";
  }

  function isEditable(el) {
    if (!el) return false;
    return isFormTextInput(el) || isContentEditableEl(el) || el.getAttribute?.("role") === "textbox";
  }

  function normalizeEditable(el) {
    if (!el) return null;
    if (isEditable(el)) return el;
    return el.querySelector?.(
      "[contenteditable='true'], [contenteditable=''], [contenteditable='plaintext-only'], [role='textbox'], textarea, input:not([type='hidden']):not([type='submit']):not([type='button']):not([type='reset']):not([type='file'])"
    ) || null;
  }

  function hasEditableAncestor(el, seen) {
    let p = el.parentElement;
    while (p && p !== document.body) {
      if (seen.has(p) && isEditable(p)) return true;
      if (isContentEditableEl(p)) return true;
      p = p.parentElement;
    }
    return false;
  }

  function linkOf(el, role) {
    if (el.tagName && el.tagName.toLowerCase() === "a") return safeHref(el.getAttribute("href"));
    if (role === "post" || role === "article") {
      // Surface the first external/content link inside a post/card so the agent can fetch it directly.
      for (const a of el.querySelectorAll("a[href]")) {
        const href = safeHref(a.getAttribute("href"));
        if (!href) continue;
        try {
          const u = new URL(href);
          if (u.host !== location.host) return href;
        } catch {}
      }
      const first = el.querySelector("a[href]");
      if (first) return safeHref(first.getAttribute("href"));
    }
    if (role === "input") return "";
    const parentLink = el.closest?.("a[href]");
    return parentLink ? safeHref(parentLink.getAttribute("href")) : "";
  }

  function roleOf(el) {
    if (el.matches?.("article[data-testid='tweet']")) return "post";
    if (el.matches?.("article")) return "article";
    const tag = el.tagName ? el.tagName.toLowerCase() : "";
    if (tag === "input") {
      const t = (el.getAttribute("type") || "text").toLowerCase();
      if (t === "submit" || t === "button" || t === "reset") return "button";
      return "input";
    }
    if (tag === "textarea" || isContentEditableEl(el) || el.getAttribute?.("role") === "textbox") return "input";
    if (tag === "button" || el.getAttribute?.("role") === "button") return "button";
    if (tag === "a") return "link";
    if (/^h[1-4]$/.test(tag)) return "heading";
    return "text";
  }

  function ariaText(el) {
    const direct = clean(el.getAttribute("aria-label"), 80);
    if (direct) return direct;
    const lby = el.getAttribute("aria-labelledby");
    if (lby) {
      const parts = [];
      for (const id of lby.trim().split(/\s+/)) {
        const ref = document.getElementById(id);
        const t = clean(ref?.innerText || ref?.textContent, 60);
        if (t) parts.push(t);
      }
      if (parts.length) return clean(parts.join(" "), 80);
    }
    if (el.id) {
      try {
        const esc = typeof CSS !== "undefined" && typeof CSS.escape === "function"
          ? CSS.escape(el.id)
          : el.id.replace(/"/g, '\\"');
        const lbl = document.querySelector(`label[for="${esc}"]`);
        const t = clean(lbl?.innerText || lbl?.textContent, 80);
        if (t) return t;
      } catch {}
    }
    return clean(el.getAttribute("title") || el.getAttribute("name"), 60);
  }

  function placeholderOf(el) {
    const direct = clean(
      el.getAttribute("placeholder") ||
      el.getAttribute("data-placeholder") ||
      el.getAttribute("aria-placeholder"),
      80
    );
    if (direct) return direct;
    // DraftJS / X.com / Lexical sibling placeholder inside composer wrappers.
    const roots = [];
    const draftRoot = el.closest?.(".DraftEditor-root, [data-testid*='tweetTextarea'], [data-testid='tweetTextarea_0_label']");
    if (draftRoot) roots.push(draftRoot);
    if (el.parentElement) roots.push(el.parentElement);
    if (el.parentElement?.parentElement) roots.push(el.parentElement.parentElement);
    for (const root of roots) {
      const phEl = root.querySelector?.(
        ".public-DraftEditorPlaceholder-inner, .public-DraftEditorPlaceholder-root, [data-placeholder], [class*='DraftEditorPlaceholder']"
      );
      if (phEl && phEl !== el) {
        const t = clean(phEl.getAttribute?.("data-placeholder") || phEl.innerText || phEl.textContent, 80);
        if (t) return t;
      }
    }
    return "";
  }

  function readEditableValue(el) {
    if (!el) return "";
    if (isFormTextInput(el)) return String(el.value || "");
    return String(el.innerText || el.textContent || "").replace(/\u200B/g, "");
  }

  function editableLabel(el) {
    const aria = ariaText(el);
    const ph = placeholderOf(el);
    const isPwd = el.tagName?.toLowerCase() === "input" &&
      (el.getAttribute("type") || "").toLowerCase() === "password";
    const val = clean(readEditableValue(el), 60);

    let base = "";
    if (aria && ph && aria.toLowerCase() !== ph.toLowerCase()) {
      base = `${aria} ("${ph}")`;
    } else if (aria) {
      base = aria;
    } else if (ph) {
      base = `"${ph}"`;
    } else {
      const tag = el.tagName?.toLowerCase() || "";
      base = tag === "textarea" ? "Text area" : "Text box";
    }

    let status = " [empty]";
    if (isPwd) {
      status = val ? " [filled]" : " [empty]";
    } else if (val) {
      status = ` [value: "${val.slice(0, 48)}"]`;
    }
    return clean(`${base}${status}`, 160);
  }

  function labelOf(el, role) {
    if (role === "input") return editableLabel(el);
    if (role === "post") {
      const user = clean(el.querySelector("[data-testid='User-Name']")?.innerText, 64);
      const body = clean(el.querySelector("[data-testid='tweetText']")?.innerText || el.innerText, 240);
      return clean(user ? `${user}: ${body}` : body, 160);
    }
    const aria = clean(
      el.getAttribute("aria-label") || el.getAttribute("title") || el.getAttribute("placeholder") ||
      (el.tagName?.toLowerCase() === "input" ? el.value : ""),
      100
    );
    const txt = clean(el.innerText || el.textContent, role === "article" ? 160 : 120);
    if (role === "button") {
      let lbl = (aria && (!txt || /^[\d.,KkMmBb\s+]+$/.test(txt))) ? aria : (txt || aria || role);
      if (el.disabled || el.getAttribute("aria-disabled") === "true") {
        lbl = clean(`${lbl} [disabled]`, 160);
      }
      return lbl;
    }
    return txt || aria || role;
  }

  function metaDescription() {
    const m = document.querySelector("meta[name='description'], meta[property='og:description']");
    return m ? clean(m.getAttribute("content"), 400) : "";
  }

  function snapshot(budget) {
    const prevPicked = elems.get("#picked");
    elems.clear();
    if (prevPicked && prevPicked.isConnected) elems.set("#picked", prevPicked);

    // Full snapshot can use the remaining bridge capacity after the elements.
    const limit = Math.max(1500, Math.min(131072, Number(budget) || 12000));
    const list = [];
    const seen = new Set();
    let idx = 0;

    function addElem(el, forcedRole, allowOffscreen) {
      if (idx >= MAX_ELEMS || !el || seen.has(el)) return false;
      const b = boxOf(el);
      if (allowOffscreen ? !isRendered(el, b) : !isVisible(el, b)) return false;
      const role = forcedRole || roleOf(el);
      const label = labelOf(el, role);
      if (!label || (role !== "input" && label.length < 2)) return false;
      seen.add(el);
      idx += 1;
      const id = `#e${idx}`;
      elems.set(id, el);
      const item = { i: id, r: role, l: label.slice(0, 160), b };
      const href = linkOf(el, role);
      if (href) item.h = href;
      list.push(item);
      return true;
    }

    function fillBucket(selectorGroups, cap, opts) {
      let added = 0;
      for (const sel of selectorGroups) {
        if (added >= cap || idx >= MAX_ELEMS) break;
        let nodes;
        try { nodes = document.querySelectorAll(sel); } catch { continue; }
        for (const raw of nodes) {
          if (added >= cap || idx >= MAX_ELEMS) break;
          let el = raw;
          if (opts?.editable) {
            el = normalizeEditable(raw);
            if (!el || seen.has(el) || hasEditableAncestor(el, seen)) continue;
          }
          if (opts?.requireHref && !safeHref(el.getAttribute("href"))) continue;
          if (addElem(el, opts?.role, !!opts?.allowOffscreen)) added += 1;
        }
      }
      return added;
    }

    // Bucket 1: Editable controls FIRST (up to 16 slots) so composers are never crowded out by feeds.
    const editAdded = fillBucket([
      "[data-testid^='tweetTextarea'][role='textbox'], [data-testid^='tweetTextarea'][contenteditable='true']",
      "[data-testid^='tweetTextarea']",
      "[role='textbox']",
      "[contenteditable='true'], [contenteditable=''], [contenteditable='plaintext-only']",
      "textarea",
      "input:not([type='hidden']):not([type='submit']):not([type='button']):not([type='reset']):not([type='file'])"
    ], CAP_EDITABLE, { editable: true, role: "input" });

    // If a dedicated tweet composer exists just below the fold, still surface it so [[TYPE:]] can scroll to it.
    if (editAdded < CAP_EDITABLE) {
      fillBucket([
        "[data-testid^='tweetTextarea'][role='textbox'], [data-testid^='tweetTextarea'][contenteditable='true']",
        "[data-testid^='tweetTextarea']"
      ], Math.min(2, CAP_EDITABLE - editAdded), { editable: true, role: "input", allowOffscreen: true });
    }

    // Bucket 2: Action buttons (up to 20 slots), prioritizing compose/post/reply/submit controls.
    fillBucket([
      "[data-testid='tweetButtonInline'], [data-testid='tweetButton'], [data-testid='SideNav_NewTweet_Button'], [data-testid='reply']",
      "button[type='submit'], input[type='submit']",
      "button, [role='button'], input[type='button']"
    ], CAP_BUTTONS, { role: "button" });

    // Bucket 3: Posts, articles, headings, and readable text blocks (up to 24 slots).
    fillBucket([
      "article[data-testid='tweet']",
      "article",
      "main h1, main h2, main h3",
      "h1, h2, h3",
      "main p, blockquote, pre"
    ], CAP_CONTENT, null);

    // Bucket 4: Remaining slots up to MAX_ELEMS (80): visible links with valid http(s) href.
    fillBucket([
      "a[href]"
    ], MAX_ELEMS - idx, { role: "link", requireHref: true });

    const selText = clean(window.getSelection?.()?.toString(), 2000);
    const mainEl = document.querySelector("main");
    const artEl = document.querySelector("article");
    let root = document.body;
    if (mainEl && (mainEl.innerText || "").trim().length > 80) root = mainEl;
    else if (artEl && (artEl.innerText || "").trim().length > 80) root = artEl;

    let rawText = root ? clean(root.innerText, limit) : "";
    const desc = metaDescription();
    if (desc && rawText.indexOf(desc.slice(0, 40)) < 0) {
      rawText = clean(`${desc}\n${rawText}`, limit);
    }

    const docEl = document.documentElement;
    const sh = Math.round(Math.max(docEl?.scrollHeight || 0, document.body?.scrollHeight || 0, innerHeight));
    return {
      u: location.href.slice(0, 512),
      t: clean(document.title, 200),
      s: selText,
      x: rawText,
      sy: Math.round(window.scrollY || 0),
      sh,
      vh: Math.round(window.innerHeight || 0),
      e: list
    };
  }

  function pickAt(x, y) {
    let el = document.elementFromPoint(x, y);
    if (!el) return null;
    const interactive = el.closest(
      "[data-testid^='tweetTextarea'][role='textbox'], [data-testid^='tweetTextarea'][contenteditable='true'], [role='textbox'], [contenteditable='true'], textarea, input, button, [role='button'], a[href]"
    );
    const semantic = interactive || el.closest("article[data-testid='tweet'], article, section, pre, blockquote, figure, li, p");
    if (semantic && semantic !== document.body && semantic !== document.documentElement) el = semantic;
    elems.set("#picked", el);
    const b = boxOf(el);
    const role = roleOf(el);
    const text = clean(
      (role === "input" ? readEditableValue(el) : el.innerText) ||
      el.getAttribute("aria-label") || el.getAttribute("alt") || "",
      2400
    );
    const out = { p: true, r: role, l: labelOf(el, role).slice(0, 160), x: text, b };
    const href = linkOf(el, role);
    if (href) out.h = href;
    return out;
  }

  // ---- Reliable DOM Actions (Typing & Clicking) ----

  function findFirstEditable(allowOffscreen) {
    const sels = [
      "[data-testid^='tweetTextarea'][role='textbox'], [data-testid^='tweetTextarea'][contenteditable='true']",
      "[data-testid^='tweetTextarea']",
      "[role='textbox']",
      "[contenteditable='true'], [contenteditable=''], [contenteditable='plaintext-only']",
      "textarea",
      "input:not([type='hidden']):not([type='submit']):not([type='button']):not([type='reset']):not([type='file'])"
    ];
    for (const sel of sels) {
      let nodes;
      try { nodes = document.querySelectorAll(sel); } catch { continue; }
      for (const raw of nodes) {
        const el = normalizeEditable(raw);
        if (!el) continue;
        const b = boxOf(el);
        if (allowOffscreen ? isRendered(el, b) : isVisible(el, b)) return el;
      }
    }
    return null;
  }

  function resolveTarget(id, wantEditable) {
    if (id && id !== "#composer") {
      const ref = elems.get(id);
      if (ref && ref.isConnected) {
        if (wantEditable) return normalizeEditable(ref) || ref;
        return ref;
      }
    }
    if (!wantEditable) return null;
    if (document.activeElement && document.activeElement !== document.body && isEditable(document.activeElement)) {
      return document.activeElement;
    }
    return findFirstEditable(false) || findFirstEditable(true);
  }

  function scrollIntoCenter(el) {
    try { el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }); }
    catch { try { el.scrollIntoView(true); } catch {} }
  }

  function dispatchPointerMouse(el, doClick) {
    const r = el.getBoundingClientRect();
    const cx = Math.round(r.left + Math.max(4, Math.min(r.width / 2, r.width - 4)));
    const cy = Math.round(r.top + Math.max(4, Math.min(r.height / 2, r.height - 4)));
    const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0, buttons: 1 };
    try { if (typeof PointerEvent === "function") el.dispatchEvent(new PointerEvent("pointerdown", opts)); } catch {}
    try { el.dispatchEvent(new MouseEvent("mousedown", opts)); } catch {}
    try { el.focus({ preventScroll: true }); } catch { try { el.focus(); } catch {} }
    try { if (typeof PointerEvent === "function") el.dispatchEvent(new PointerEvent("pointerup", { ...opts, buttons: 0 })); } catch {}
    try { el.dispatchEvent(new MouseEvent("mouseup", { ...opts, buttons: 0 })); } catch {}
    if (doClick) {
      try {
        if (typeof el.click === "function") el.click();
        else el.dispatchEvent(new MouseEvent("click", { ...opts, buttons: 0 }));
      } catch {}
    } else {
      try { el.dispatchEvent(new MouseEvent("click", { ...opts, buttons: 0 })); } catch {}
    }
  }

  function placeCaretForEditor(el) {
    try {
      const sel = window.getSelection();
      if (!sel) return;
      if (sel.rangeCount > 0 && el.contains(sel.anchorNode) && sel.anchorNode !== el) return;
      const range = document.createRange();
      // DraftJS expects the caret inside a [data-text="true"] or [data-offset-key] leaf node.
      const leaf = el.querySelector("[data-text='true']") || el.querySelector("[data-offset-key]");
      if (leaf) {
        if (leaf.tagName && leaf.tagName.toLowerCase() === "br") {
          range.setStartBefore(leaf);
          range.collapse(true);
        } else if (leaf.lastChild && leaf.lastChild.nodeType === 3) {
          range.setStart(leaf.lastChild, leaf.lastChild.nodeValue.length);
          range.collapse(true);
        } else {
          range.selectNodeContents(leaf);
          range.collapse(false);
        }
      } else {
        range.selectNodeContents(el);
        range.collapse(false);
      }
      sel.removeAllRanges();
      sel.addRange(range);
    } catch {}
  }

  function verifyInserted(el, before, text) {
    const after = readEditableValue(el).trim();
    const want = clean(text, 40);
    const probe = want.slice(0, Math.min(16, want.length));
    if (!after) return { ok: false, after };
    if (after !== before) {
      if (!probe || clean(after, 400).indexOf(probe) >= 0 || after.length > before.length) {
        return { ok: true, after };
      }
    }
    if (probe && clean(after, 400).indexOf(probe) >= 0) return { ok: true, after };
    return { ok: false, after };
  }

  function sendSnapWithAct(budget, act) {
    if (!port) return;
    const payload = snapshot(budget);
    payload.act = act;
    try { port.postMessage({ kind: "snap", payload }); } catch {}
  }

  function insertIntoFormInput(el, before, text) {
    const tag = el.tagName.toLowerCase();
    const valText = tag === "input" ? text.replace(/\r?\n/g, " ") : text;
    const proto = tag === "textarea"
      ? window.HTMLTextAreaElement?.prototype
      : window.HTMLInputElement?.prototype;
    const desc = proto ? Object.getOwnPropertyDescriptor(proto, "value") : null;
    if (desc && typeof desc.set === "function") {
      desc.set.call(el, valText);
    } else {
      el.value = valText;
    }
    // Reset React's value tracker if present so controlled inputs register the update.
    try {
      const tracker = el._valueTracker;
      if (tracker && typeof tracker.setValue === "function") tracker.setValue(before);
    } catch {}
    try {
      el.dispatchEvent(new InputEvent("input", {
        bubbles: true, cancelable: false, composed: true, inputType: "insertText", data: valText
      }));
    } catch {
      try { el.dispatchEvent(new Event("input", { bubbles: true })); } catch {}
    }
    try { el.dispatchEvent(new Event("change", { bubbles: true })); } catch {}
  }

  function doType(id, text, budget) {
    const targetId = id || "";
    const str = typeof text === "string" ? text : "";
    if (!str) {
      sendSnapWithAct(budget, { ok: false, op: "type", id: targetId, msg: "No text provided to type", b: [0, 0, 0, 0] });
      return;
    }
    let el = resolveTarget(targetId, true);
    if (!el) {
      sendSnapWithAct(budget, {
        ok: false, op: "type", id: targetId,
        msg: `Editable element ${targetId || "(none)"} not found on page`,
        b: [0, 0, 0, 0]
      });
      return;
    }
    scrollIntoCenter(el);
    dispatchPointerMouse(el, false);

    // Wait ~60ms for React/DraftJS/Lexical focus handlers to settle before inserting text.
    setTimeout(() => {
      if (!el.isConnected && document.activeElement && isEditable(document.activeElement)) {
        el = document.activeElement;
      }
      const before = readEditableValue(el).trim();
      try { el.focus({ preventScroll: true }); } catch { try { el.focus(); } catch {} }

      const finish = () => {
        setTimeout(() => {
          if (!el.isConnected && document.activeElement && isEditable(document.activeElement)) {
            el = document.activeElement;
          }
          const res = verifyInserted(el, before, str);
          const b = el.isConnected ? boxOf(el) : [0, 0, 0, 0];
          const msg = res.ok
            ? `Inserted ${str.length} chars into ${targetId || "composer"} ("${clean(res.after, 72)}")`
            : `Failed to insert text into ${targetId || "composer"} (field is ${res.after ? `"${clean(res.after, 48)}"` : "still empty"})`;
          sendSnapWithAct(budget, { ok: res.ok, op: "type", id: targetId, msg: msg.slice(0, 196), b });
        }, 120);
      };

      if (isFormTextInput(el)) {
        insertIntoFormInput(el, before, str);
        finish();
        return;
      }

      // ContentEditable / DraftJS / Lexical path:
      // Stage 1: execCommand("insertText") — handles full UTF-8, emojis, and newlines cleanly.
      placeCaretForEditor(el);
      try { document.execCommand("insertText", false, str); } catch {}
      if (readEditableValue(el).trim() !== before) {
        finish();
        return;
      }

      // Stage 2: DraftJS/Lexical beforeinput event.
      let biHandled = false;
      try {
        const bi = new InputEvent("beforeinput", {
          inputType: "insertText", data: str, bubbles: true, cancelable: true, composed: true
        });
        biHandled = !el.dispatchEvent(bi);
      } catch {}
      if (readEditableValue(el).trim() !== before) {
        finish();
        return;
      }

      // Wait briefly if editor intercepted beforeinput asynchronously, then run paste / Range fallback.
      const runFallback = () => {
        if (readEditableValue(el).trim() !== before) {
          finish();
          return;
        }
        // Stage 2b: synthetic paste event (DraftJS editOnPaste syncs full multiline text cleanly).
        try {
          if (typeof DataTransfer === "function" && typeof ClipboardEvent === "function") {
            const dt = new DataTransfer();
            dt.setData("text/plain", str);
            el.dispatchEvent(new ClipboardEvent("paste", {
              clipboardData: dt, bubbles: true, cancelable: true, composed: true
            }));
          }
        } catch {}
        if (readEditableValue(el).trim() !== before) {
          finish();
          return;
        }
        // Stage 3: Selection/Range text node insertion + InputEvent("input").
        placeCaretForEditor(el);
        try {
          const sel = window.getSelection();
          if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
            const range = sel.getRangeAt(0);
            range.deleteContents();
            const node = document.createTextNode(str);
            range.insertNode(node);
            range.setStartAfter(node);
            range.collapse(true);
            sel.removeAllRanges();
            sel.addRange(range);
          } else {
            el.textContent = before ? `${before}\n${str}` : str;
          }
        } catch {
          try { el.textContent = str; } catch {}
        }
        try {
          el.dispatchEvent(new InputEvent("input", {
            inputType: "insertText", data: str, bubbles: true, cancelable: false, composed: true
          }));
        } catch {
          try { el.dispatchEvent(new Event("input", { bubbles: true })); } catch {}
        }
        finish();
      };

      if (biHandled) setTimeout(runFallback, 40);
      else runFallback();
    }, 60);
  }

  function doClick(id, budget) {
    const targetId = id || "";
    const el = resolveTarget(targetId, false);
    if (!el) {
      sendSnapWithAct(budget, {
        ok: false, op: "click", id: targetId,
        msg: `Element ${targetId || "(none)"} not found on page`,
        b: [0, 0, 0, 0]
      });
      return;
    }
    scrollIntoCenter(el);
    const b = boxOf(el);
    const lbl = clean(labelOf(el, roleOf(el)), 60);
    if (el.disabled || el.getAttribute?.("aria-disabled") === "true") {
      sendSnapWithAct(budget, {
        ok: false, op: "click", id: targetId,
        msg: `Element ${targetId} ("${lbl}") is disabled`,
        b
      });
      return;
    }
    dispatchPointerMouse(el, true);
    setTimeout(() => {
      const fb = el.isConnected ? boxOf(el) : b;
      sendSnapWithAct(budget, {
        ok: true, op: "click", id: targetId,
        msg: `Clicked ${targetId} ("${lbl}")`.slice(0, 196),
        b: fb
      });
    }, 300);
  }

  function scheduleReconnect() {
    if (reconnectTimer || port) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, 600);
  }

  function connect() {
    if (port) return;
    try {
      port = browser.runtime.connect({ name: "agent" });
    } catch {
      scheduleReconnect();
      return;
    }
    port.onDisconnect.addListener(() => {
      port = null;
      scheduleReconnect();
    });
    port.onMessage.addListener(msg => {
      if (!msg || typeof msg !== "object") return;
      if (msg.cmd === "snap") {
        try { port?.postMessage({ kind: "snap", payload: snapshot(msg.budget) }); } catch {}
      } else if (msg.cmd === "pick") {
        const res = pickAt(msg.x, msg.y);
        if (res) { try { port?.postMessage({ kind: "snap", payload: res }); } catch {} }
      } else if (msg.cmd === "scroll") {
        const before = Math.round(window.scrollY || 0);
        const dy = msg.dy || 480;
        window.scrollBy({ top: dy, behavior: "smooth" });
        setTimeout(() => {
          if (!port) return;
          try {
            const payload = snapshot(msg.budget);
            payload.scrollId = msg.scrollId;
            payload.scrollMoved = (payload.sy - before) * dy > 0;
            port.postMessage({ kind: "snap", payload });
          } catch {}
        }, 340);
      } else if (msg.cmd === "type") {
        doType(msg.id, msg.text, msg.budget);
      } else if (msg.cmd === "click") {
        doClick(msg.id, msg.budget);
      }
    });
  }

  connect();
  addEventListener("pageshow", () => { if (!port) connect(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !port) connect(); });
}
