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
