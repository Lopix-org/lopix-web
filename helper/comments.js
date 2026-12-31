// Ladybird 2026.53.0 appends a padding <br> after a preserved newline even
// when one is already there. Remove this when LibWeb reuses the padding.
"use strict";
(() => {
  const editor = 'ytd-commentbox yt-formatted-string[split-lines] > #contenteditable-root[contenteditable="true"]';
  const padding = new WeakSet();

  // Remember only placeholders left by the editor's own line breaks.
  window.addEventListener("input", event => {
    if (!event.isTrusted || event.inputType !== "insertLineBreak" || !event.target.matches(editor)) return;
    const last = event.target.lastChild;
    if (last?.nodeName === "BR" && last.previousSibling?.nodeType === Node.TEXT_NODE) padding.add(last);
  });

  window.addEventListener("beforeinput", event => {
    if (!event.isTrusted || event.defaultPrevented || event.isComposing || event.inputType !== "insertLineBreak") return;
    const field = event.target;
    if (!field.matches(editor) || !padding.has(field.lastChild)) return;
    const selection = getSelection();
    const text = selection?.anchorNode;
    if (!selection?.isCollapsed || text?.nodeType !== Node.TEXT_NODE || text.nextSibling !== field.lastChild ||
        selection.anchorOffset !== text.length || getComputedStyle(field).whiteSpace !== "pre-wrap") return;

    // Let the native edit replace just the padding. This keeps the caret
    // and undo history together without synthesizing a second input event.
    const end = field.childNodes.length;
    selection.setBaseAndExtent(field, end - 1, field, end);
  });
})();
