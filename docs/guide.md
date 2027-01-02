# Using Celest

Open **Celest** from the applications menu. Press **Ctrl+L** and type
a web address or search terms, then press **Enter**. For an address that
you copied, right-click the bar and choose **Paste and go**. The sidebar
holds your tabs. Press **Ctrl+B** if you can't see it.

## Keep a set of sites together

Suppose you're planning a trip. You want maps and timetables close at
hand without mixing them into your everyday tabs.

1. Select **+** at the foot of the sidebar. Name the new space *Travel*
   and pick an icon, then select **Create**.
2. Open your map. Right-click its tab and choose **Pin in this space**.
   Pinned tabs return when the browser starts. To keep just a link instead,
   press **Ctrl+D** to bookmark the page.
3. Press **Ctrl+T** to open another tab for a timetable. To bring an
   existing tab here, right-click it and select **Move to space**.
4. Use the icons at the foot of the sidebar to switch spaces.
   **Ctrl+Alt+Left** and **Ctrl+Alt+Right** also work.

**Spaces share website logins by default.** If you need a second account
on the same site, turn on **Keep logins separate** when creating the space.
This uses more memory and you add extensions separately in that space.

## Compare two pages

Open two websites in the same space. Right-click the map tab, choose
**Split view with**, then select the timetable. You can also press
**Ctrl+Alt+S** and search for the other tab.

Drag the divider to resize the pages. Press **F6** to switch between them.
To return to a single page, right-click a paired tab and choose **End split
view**. Both tabs stay open.

If only one page appears, widen the window or hide the sidebar. Blank tabs
and browser pages such as Settings cannot join a split view.

## Keep a video in sight

Right-click a video and choose **Small window**, or use the button that some
websites have for it. The video goes on in a small window above all others,
while you do something else. Drag it where you like and pull its edges to make
it larger. The button at its top right brings you back to the tab.

## Sign in with a passkey

When a website offers it, Celest asks below the address which passkey to use.
It can be on this computer, on a security key, or on your phone. For the phone
you scan a code, and both need Bluetooth.

Passkeys on this computer are kept in your keyring, behind a PIN that you
choose with the first one. If you forget this PIN, they are lost. Open
**Settings → Privacy → Passkeys** to see and remove them. Passkeys from other
browsers are not here: sign in another way, then create one in Celest.

## Check your spelling

Wrong words in the fields of websites get a red line. Right-click one to
choose a better word, to add it to your own dictionary, or to ignore it on
this page. Celest checks this on your computer and sends nothing anywhere.

It uses the Hunspell dictionaries of your system. If the right-click menu says
**Spelling: No dictionary**, open **Settings → Websites → Spelling**, which
names the package to install. There you can also add more languages and see
the words that you added. With several languages, a word is wrong only when
none of them knows it.

## Play games on websites

Connect a gamepad and press one of its buttons. Websites see it from then
on. A game can also hold your mouse pointer, and a line at the top of the
page tells you so. Press **Esc** to get the pointer back.

## Ask Celest Agent

Enter `about:agent` in the address bar to choose a local model or a cloud
provider. Check the endpoint and model name, enter an API key if needed,
then select **Test connection**. Celest saves keys in plain text in
`agent.json` in your settings folder. Keep this file out of bug reports.

Press **Ctrl+Shift+K** to open the agent. You can pin it beside the page.
Select **Point** and click an item to ask about it. With the page attached,
Celest can send the page address, visible text, selected text and form
content to your model. Select the site name to detach the page before
asking. Clear the conversation to start over without earlier messages.
**Web** controls background searches and page reads. A local model can
still use web services.

Each question has its own actions, answer and numbered sources. Select
the action count to expand or collapse the steps. Lists longer than three
actions start collapsed. Select a source below an answer to open it beside
the current page. Celest keeps the latest 16 questions in the panel.

Ask the agent to open a link in a new tab to keep the original page open.
Celest shows the destination before you approve it. The new tab becomes
active. If the page is attached, the agent can read it on the next step.
You can also ask for a blank tab.

Use **Settings → Agent → Page action permission** to choose how the agent
interacts with pages. By default it can scroll and asks before clicking,
typing or opening a tab. **Read only** disables these actions. **Autonomous**
skips confirmation. Select **Stop** to interrupt a task.

Under **Settings → Agent → Task limits**, Celest defaults to six model
requests and three background page reads per question. Set **Maximum steps
per turn** and **Background pages per task** to **Unlimited** to remove
both limits. Longer runs can increase costs. Page permissions still apply.

For **Maximum response length**, **Unlimited (provider default)** lets
the provider choose the reply limit. When you switch to Anthropic, Celest
uses 8,192 tokens for this setting. **Full snapshot** sends as much page
text as fits within the browser's limits. Model context limits still apply.

The agent can scroll and read more replies over several steps. Celest
asks the model to finish its answer with `[[END_TURN]]` and hides that
signal from chat. If the model omits it, Celest asks for the next action
or confirmation of the answer. It allows up to two consecutive retries
within **Maximum steps per turn**. If the model still hasn't finished,
Celest keeps the latest reply and shows a warning.

## Find your way back

| What you need | Default shortcut |
| --- | --- |
| Find an open tab | **Ctrl+Shift+F** |
| Search within the current page | **Ctrl+F** |
| Close a tab | **Ctrl+W** |
| Reopen the last closed tab | **Ctrl+Shift+T** |
| Browse history | **Ctrl+H** |
| Manage bookmarks | **Ctrl+Shift+O** |
| Find a download | **Ctrl+J** |
| Save the page as a file | **Ctrl+S** |

Use **Menu → Recently closed** to choose an earlier tab or window.
To reopen ordinary tabs at startup, go to **Settings → General** and
enable **Open the tabs of the last time**. To change the default keys,
open **Settings → Shortcuts**.

## Privacy and saved files

- **Private windows.** Press **Ctrl+Shift+P**. Private tabs stay out of
  your saved session and browsing history. Bookmarks and downloaded files
  remain after you close the window. Websites can still see your visits.
- **Search suggestions.** In **Settings → Search**, enabling **Suggestions
  while you type** lets a supported search engine receive search text
  before you press Enter. Private windows skip these requests.
- **Permissions.** A website that wants your camera, microphone or location
  asks below the address. **Allow this time** lasts until you close its last
  tab. Select the lock in the address bar to change your answer.
- **Screen sharing.** While a website sees your screen, its tab has a sign and
  the address bar says so, with a **Stop** button. For a tab that is not in
  front, right-click it and choose **Stop sharing your screen**. Closing the
  tab also ends it.
- **Downloads.** The button in the toolbar shows how far a download is, then
  a check mark, or a warning if it failed. Press **Ctrl+J** for the list.
  Clearing it leaves the files on disk. Use your file manager to remove them.
- **Saved pages.** **Ctrl+S** saves a page with its styles and pictures as one
  file that opens in every browser, also without a network. Scripts are not in
  it, nor what stands in password fields. Celest cannot print yet.
- **Extensions.** Open **Menu → Extensions** to manage add-ons. Check the
  requested permissions before installing. Some add-ons may only work
  partially with the preview engine.

Celest keeps browsing data in `~/.local/share/lopix-celest/` and settings
in `~/.config/lopix-celest/`. If you use custom XDG locations, look for
`lopix-celest/` under `$XDG_DATA_HOME` and `$XDG_CONFIG_HOME` respectively.
Close all browser windows before backing up both folders. Treat the
copies as private, since they can contain login sessions and browsing data.

For a problem report, get the version from **Menu → About Celest** and
reproduce the issue with a sample page. Leave your profile out of the report.
