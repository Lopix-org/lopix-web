// Tells what fills this tab when it is no page: a picture, a film, a sound or another file. Such a tab is saved as
// the file that it is. The last value is also the answer for save.js, which asks again right before. No extension
// gets into the viewer for PDF files: the window guesses them by their address, so a page that is called so tells.
"use strict";
(() => {
  // Not document.contentType: a picture of the page may have that name.
  const all = Object.getOwnPropertyDescriptor(Document.prototype, "contentType").get.call(document), type = all.split("/")[0];
  let kind = "page";
  if (type === "image" || type === "video" || type === "audio") kind = { image: "picture", video: "video", audio: "sound" }[type];
  else if (/\bxml$/.test(all) && all !== "application/xhtml+xml") kind = "file";
  if (kind !== "page" || /\.pdf$/i.test(location.pathname)) browser.runtime.sendMessage({ kind }).catch(() => {});
  return { kind, type: all };
})();
