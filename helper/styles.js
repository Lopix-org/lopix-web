// Takes a style sheet apart: text that stays, and { kind, url, hash } where the address of a file stands.
// `kind` is "picture", "font" or "style". Used in the page by pack.js and in our own by save.js.
"use strict";
globalThis.stylePieces = function* (css, base) {
  // Every branch moves on over what it has read, so a hostile sheet takes no longer than a long one.
  const word = /\/\*[^]*?(?:\*\/|$)|@namespace\b[^;]*|@import\b|@font-face\b|:defined\b|url\(\s*(?:"((?:[^"\\]|\\[^])*)"|'((?:[^'\\]|\\[^])*)'|((?:[^\s"'()\\]|\\[^])+))\s*\)|"((?:[^"\\\n]|\\[^])*)"|'((?:[^'\\\n]|\\[^])*)'|image-set\(|type\(|[();}]/gi;
  let at = 0, depth = 0, set = 0, type = 0, font = false, next = false;
  for (let m; (m = word.exec(css));) {
    const [all, a, b, c, d, e] = m, low = all.toLowerCase();
    let raw = a ?? b ?? c;
    if (raw === undefined) {
      if (low === "@import") next = true;
      else if (low === "@font-face") font = true;
      else if (low === ";") next = false;
      else if (low === "}") { font = next = false; depth = set = type = 0; }
      else if (low === "(") depth++;
      else if (low === "image-set(") set = ++depth;
      else if (low === "type(") type = ++depth;
      else if (low === ")") { if (depth === set) set = 0; if (depth === type) type = 0; if (depth) depth--; }
      // Nothing defines an element in a saved page. Websites hide those that are not there yet.
      else if (low === ":defined") { yield css.slice(at, m.index) + ":not(_)"; at = word.lastIndex; }
      // A bare text is an address only in these two places.
      if ((d ?? e) === undefined || !(next || (set && !type))) continue;
      raw = d ?? e;
    }
    const kind = next ? "style" : font ? "font" : "picture";
    next = false;
    const text = raw.replace(/\\(?:([0-9a-f]{1,6})\s?|\n|([^]))/gi, (_, hex, sign) =>
      hex ? String.fromCodePoint(Math.min(parseInt(hex, 16) || 0xfffd, 0x10ffff)) : sign ?? "").trim();
    if (!text || text[0] === "#" || /^(data|about):/i.test(text)) continue;
    let url;
    try { url = new URL(text, base); } catch { continue; }
    yield css.slice(at, m.index) + 'url("';
    const hash = url.hash;
    url.hash = "";
    yield { kind, url: url.href, hash };
    at = word.lastIndex;
    yield '")';
  }
  yield css.slice(at);
};
// An address that can stand between the quotes of a style sheet.
globalThis.styleAddress = url => url.replace(/["\\\n]/g, encodeURIComponent);
