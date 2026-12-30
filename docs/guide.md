# Using Lopix Web

Open **Lopix Web** from the applications menu. Press **Ctrl+L** and type
a web address or search terms, then press **Enter**. The sidebar holds
your tabs. Press **Ctrl+B** if you can't see it.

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
- **Downloads.** Clearing the list in Downloads leaves the files on disk.
  Use your file manager to remove them.
- **Extensions.** Open **Menu → Extensions** to manage add-ons. Check the
  requested permissions before installing. Some add-ons may only work
  partially with the preview engine.

Lopix Web keeps browsing data in `~/.local/share/lopix-web/` and settings
in `~/.config/lopix-web/`. If you use custom XDG locations, look for
`lopix-web/` under `$XDG_DATA_HOME` and `$XDG_CONFIG_HOME` respectively.
Close all browser windows before backing up both folders. Treat the
copies as private, since they can contain login sessions and browsing data.

For a problem report, get the version from **Menu → About Lopix Web** and
reproduce the issue with a sample page. Leave your profile out of the report.
