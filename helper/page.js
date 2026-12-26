// "Install in Lopix Web" in the place of "Download Firefox" on the page of an extension.
// The window decides: it reads the address of the tab, asks the person and installs.
"use strict";
const WORDS = { add: "Install in Lopix Web", busy: "Installing…", added: "Installed in Lopix Web" };
const HIDDEN = "data-lopix-web-hidden";
const button = document.createElement("button");
button.type = "button";
// What the window said last about the page with this path. Any other word: the page stays as it is.
let path = "", state = "", turn = 0, due = false;

async function ask(word) {
  const mine = ++turn;
  for (let tries = 0; tries < 20;) {
    let said;
    try { said = await browser.runtime.sendMessage({ ask: word, path }); }
    catch { // The other half has not started yet.
      tries++;
      await new Promise(done => setTimeout(done, 250));
    }
    if (mine !== turn) return;
    if (said === undefined) continue;
    state = said;
    show();
    if (said !== "busy") return;
    word = "wait"; // Answered when the install has ended.
  }
  state = "";
  show();
}
// The website is a React page: it changes without loading, and takes our button away when it draws
// that part again. Its own nodes stay where they are. Doing this twice changes nothing.
function show() {
  due = false;
  // The class names, not the words, which are in many languages. "rta" names the extension that Firefox gets.
  const link = document.querySelector(".Addon-extension")?.querySelector("a.GetFirefoxButton-button, a[href*='utm_content=rta']");
  if (link && path !== location.pathname) { path = location.pathname; state = ""; ask("look"); }
  if (!link) path = "";
  const box = link && Object.hasOwn(WORDS, state) ? link.closest(".GetFirefoxButton") ?? link : null;
  const hide = box ? [box, ...document.querySelectorAll(".GetFirefoxBanner")] : [];
  for (const e of document.querySelectorAll(`[${HIDDEN}]`)) if (!hide.includes(e)) e.removeAttribute(HIDDEN);
  for (const e of hide) if (!e.hasAttribute(HIDDEN)) e.setAttribute(HIDDEN, "");
  if (!box) { button.remove(); return; }
  const look = `${link.className} lopix-web-install`;
  if (button.className !== look) button.className = look;
  if (button.dataset.state !== state) {
    button.dataset.state = state;
    button.textContent = WORDS[state];
    button.setAttribute("aria-disabled", String(state !== "add"));
  }
  if (box.nextSibling !== button) box.after(button);
}
function later() { if (!due) { due = true; requestAnimationFrame(show); } }
// It may have been installed or removed elsewhere since.
function again() { if (path && state !== "busy" && !document.hidden) ask("look"); }

button.addEventListener("click", e => {
  if (!e.isTrusted || state !== "add") return;
  state = "busy";
  show();
  ask("add");
});
addEventListener("focus", again);
document.addEventListener("visibilitychange", again);
new MutationObserver(later).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "href"] });
show();
