# Changelog

All notable Brainarium changes are documented here, following the structure of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and using [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- A vault-wide Changes inbox listing every Markdown note edited since it was last reviewed, with per-folder change counts in the file tree, expandable diffs, and a confirmed Mark all as read that leaves files on disk untouched. (#28)
- Export any Markdown, CSV, text, JSON, XML, or HTML document to PDF, from the document toolbar or a file's context menu. Markdown keeps the reading view's formatting and inlines verified vault images; CSV prints as a table whose header repeats across pages. Exports use the document as saved on disk and write only where you choose.
- Read and edit your vault from a phone or tablet with `brainarium-server`, an optional self-hosted web client for one vault. It listens on the local machine only and is meant to be reached through Tailscale, which vouches for who is connecting; edits use the same conflict protection as the desktop app and agents. The vault chooser, Trash, PDF export, and image import stay desktop-only.
- Serve several vaults from one `brainarium-server`: point `BRAINARIUM_VAULTS_ROOT` at a folder, and every folder inside it is a vault you can pick, switch to, or create from the browser. The browser reopens the vault you used last.
- Reach your vaults from agents on other machines: `brainarium-mcp --http 127.0.0.1:<port>` serves the same tools over streamable HTTP for every vault in a folder, read-write at `/mcp/<vault>` or read-only at `/mcp/ro/<vault>`. Your own devices are recognized through Tailscale; other agents use a scoped token. stdio stays the default.
- Run your vaults in AWS for about $9 a month: `deploy/aws` keeps every vault in a versioned S3 bucket and serves the web client and the MCP from one Fargate task that only your tailnet can reach. `deploy/docker/compose.yaml` runs the same containers locally.
- Sync any folder you open in the desktop app with a cloud vault: choose *Sync with cloud…*, point it at your Brainarium server, and pick or create a vault. Edits flow both ways shortly after you save and on a check about once a minute; when a file changed on both sides, both texts are kept and the local one is saved as a conflict copy. A deletion only carries over when the other side was unchanged, and the desktop app moves such files to the Trash.
- Mark conflict copies left by Syncthing (`note.sync-conflict-….md`) in the file tree, and show which device wrote one with a link back to the original. Brainarium never merges or deletes these copies for you.
- Follow the system's light or dark appearance everywhere, including the welcome screen, the editor, and the graph. The Appearance menu in the sidebar offers System, Light, and Dark, and remembers the choice.
- Add the web client to an iPhone or iPad home screen with its own icon and name, opening full screen like an app.
- A native macOS shell for the desktop app: a full menu bar (File, Edit, View, Window, Help) whose items run the same actions as their shortcuts and enable only when they apply, including Open Recent and Find Next/Previous; a native right-click menu with spelling suggestions, Look Up, Cut, Copy, and Paste in the editor and selected text; a hidden title bar with the window controls over a translucent sidebar; the open document's name and unsaved-changes dot in the window; and dropping a folder (opens it as a vault) or a supported file onto the window.
- The desktop window reopens at its last size, position, and maximized or full-screen state, kept on a connected display, and no longer flashes before its first paint.
- Move through the file tree with the keyboard like a Finder outline: arrow keys move and open or close folders, Home/End jump, Return opens, typing a name selects it, Space shows a quick preview, Shift+F10 or the menu key opens the row's actions, and <kbd>⌘⌫</kbd> moves a file to the Trash after confirmation in the desktop app.
- Context menus for folders (Expand All, Collapse All, Find Files in Folder) and for links in a note (Open, Copy full path, Copy content; Open Link and Copy Link Address for web links). On iPhone and iPad the open file has a "⋯" button and every row opens its menu on a long-press.
- On iPhone and narrow iPad windows a top bar shows Back, the current title, and a Files button; phones also get a bottom tab bar (Files, Search, Graph, Changes) and keep Read/Edit and Save above the keyboard while editing. On touch screens swipe right from just inside the left edge to bring the sidebar in, and swipe left to put it away.
- The web client's address bar follows the open note, so reload, Back, Forward, and swipe-back return to it, and the browser tab names the note and vault.
- Choose System, Light, or Dark appearance from the sidebar or, in the desktop app, View ▸ Appearance. Choosing System follows the system again.
- The graph lists its notes as buttons beside the canvas, filtered by the graph filter, so it works from the keyboard and with VoiceOver; on touch, the first tap highlights a note's links and a second tap or Open opens it.
- iPhone and iPad text follows the system text size (Dynamic Type).
- Start a new vault from the desktop app: the Open Vault dialog has a New Folder button on macOS.

### Changed

- `deploy/aws` no longer ships a default tailnet domain or login: pass `TailnetDomain=<tailnet>.ts.net` and `AllowedLogins=you@github` in `PARAMETERS` on the first deploy. Existing stacks keep their values.
- Cloud sync stays quiet until there is something to sync. A check finds nothing to copy, so the sidebar keeps saying **Up to date** and shows when a file last moved; a pass that does copy files shows how many of how many it has done. Checks run about once a minute, when you come back to the app, and after you save, and an unchanged cloud vault answers with a few bytes instead of its whole file list. The sync panel now has real buttons, the vault and server it syncs with, and a colored status dot.
- Keyboard shortcuts follow macOS conventions. **Back/Forward** is now <kbd>⌘[</kbd>/<kbd>⌘]</kbd> (<kbd>Alt+←</kbd>/<kbd>Alt+→</kbd> on Windows and Linux); <kbd>⌥←</kbd>/<kbd>⌥→</kbd> still work outside text but no longer steal word navigation in text fields or the editor. <kbd>⌘G</kbd>/<kbd>⇧⌘G</kbd> are now **Find Next/Previous**; **Graph** moved to <kbd>⌥⌘G</kbd> and **Connections** to <kbd>⇧⌥⌘G</kbd> (<kbd>Ctrl+Alt+G</kbd>/<kbd>Ctrl+Shift+Alt+G</kbd> elsewhere). **Toggle sidebar** is <kbd>⌃⌘S</kbd>; <kbd>⇧⌘L</kbd> remains an alias in the desktop app only.
- Shortcut hints render as symbols in every tooltip, are exposed to assistive technology through `aria-keyshortcuts` instead of button names, and are hidden on touch-only iPhone and iPad.
- iPad and narrow windows keep a sidebar beside the document from 700 px wide, and the sidebar comes back when the window grows again. Below that it is a drawer you can close by tapping outside it or pressing Escape, and it closes after you open anything from it. Your choice to hide the sidebar is remembered, and a collapsed sidebar keeps a button to show it again.
- Secondary document actions (Find, Copy, Raw source, Insert, Export PDF) move into a More menu on narrower windows, so the toolbar stays on one row. Phones show the note higher up.
- Touch devices get 44 pt controls, no zoom when you start editing, and no autocorrect or auto-capitalisation in the Markdown editor or search fields. Raw source mode no longer spell-checks.
- The version number no longer appears in the sidebar or on the welcome screen.
- Quick open is a real modal: Tab stays inside, Escape returns focus to where you were, and long paths keep the file name visible.
- Sidebar and toolbar text on a Mac uses system-sized type (13 px rows, 11 px section labels in title case) and compact toolbar buttons with icons; touch keeps 44 pt controls. Section labels are no longer tracked all caps.
- Screen readers get one heading per page for the open file (a note's headings sit one level below it), a Skip to document link, Vault and document landmarks, a search results count, and unresolved links and change markers read as text.
- The Read/Edit switch in dark mode marks the selected side with a raised dark surface instead of a light pill, and the idle "Saved from disk" status no longer shows on iPhone and iPad.
- Below 700 px the narrow left rail is gone; the document uses the full width under the top bar.
- The Markdown editor and the PDF viewer load the first time you use them, so the app starts with less code.
- The cloud sync panel labels the server address field, says why Find vaults is unavailable, says when a server has no vaults yet, always offers to create one, and explains an unreachable server or a login the server does not allow.

### Fixed

- Choosing another vault or an image no longer seems to hang when the window is in full screen: the folder and file pickers now open as a sheet on the window instead of on another desktop.
- `deploy/aws` keeps the tailnet HTTPS certificate on the shared volume, so a redeploy or a Fargate Spot restart reuses it instead of asking Let's Encrypt again. Before, a busy week of restarts hit the limit of five certificates per name and left the site without HTTPS until the limit reset.
- The graph opens again for vaults where a note links to the same note more than once; it used to stop on a blank screen. Large vaults now label only their best-connected notes until you zoom in, instead of piling every label on top of each other.
- On iPhone, Back in the top bar works from the first note you open: it returns to the previous note, or to the file list when there is none, instead of staying greyed out. Save above the keyboard keeps the keyboard up, so the tap lands on Save.

- Sync with cloud now copies only the files Brainarium can show — documents, PDFs, and images — and skips `node_modules` and `.git`. A folder that also holds code no longer pushes thousands of source files ahead of your notes; files synced earlier under the old rule are left in place on both sides.
- Stop syncing works while the first sync of a large folder is still running: linking no longer waits for the whole folder, and stopping ends the pass after the current file. Sync now also waits for the pass it asked for instead of returning after the one already running.

- <kbd>⌘C</kbd> with nothing selected no longer replaces the clipboard with the whole document; copying the whole file stays on <kbd>⇧⌘C</kbd>.
- The About panel shows the version once.
- Night mode: editor text, quotes, connection links, graph labels, and overlays are readable again.
- The workspace no longer shrinks to a sliver on iPad portrait and other 561–860 px windows when the sidebar is collapsed.
- Long file names wrap in the file tree instead of scrolling it sideways.
- Wiki-links to CSV and other non-note files (`[[03-data/paper-queue]]`) open the file instead of showing as unresolved.
- YAML front matter is highlighted as metadata in the editor instead of turning into a large heading, and vault search snippets skip it.
- Code blocks stay inside the reading column and scroll sideways, and inline code in headings is sized to its heading and no longer breaks mid-word.
- Choosing Light in the desktop app no longer gets stuck when the system is also light; Light, Dark, and System are kept as chosen.
- Serialize review-store writes so a watcher reconciliation can no longer overwrite a note you just marked reviewed.
- Open large vaults without a long unresponsive pause. Review reconciliation no longer blocks the vault from opening, skips notes whose modification time and size are unchanged instead of re-reading every file, and keeps one copy of an unchanged note's text rather than two. Overlapping watcher reconciliations now collapse into a single pass, so a vault edited by other tools cannot build a backlog of scans.

## [0.1.7] - 2026-08-30

### Fixed

- Include the Rust indexing helper in Windows installers.

## [0.1.6] - 2026-08-30

### Added

- Open local PDFs in a polished, read-only in-app viewer with verified bytes and no filesystem URL exposure. (#22)
- A Linux sandbox preflight and Ubuntu setup guidance that preserve Electron sandboxing. (#53)
- Downloadable unsigned macOS, Windows, Debian/Ubuntu, and RPM release assets without an Apple signing prerequisite.
- Cross-platform keyboard shortcuts for vault search, Find in file, and Copy content.
- Planning documentation, quality gates, tag taxonomy, and future GitHub Actions plan.
- Local macOS DMG packaging and a signed, notarized GitHub Release pipeline for version tags.
- Native Windows Setup and Debian/RPM Linux release artifacts with published checksums.
- Docker-first, per-vault Brainarium MCP configuration examples for Claude Desktop, Claude Code, Codex, and other stdio MCP clients.
- Brainarium product identity, version, and description in the Electron shell.
- CommonMark/GFM Reading mode with safe raw-HTML sanitization, frontmatter properties, reliable Markdown/wiki-links, and verified local images.
- Conflict-safe Markdown editing with external-change comparison, deliberate reload/overwrite choices, and CodeMirror-assisted source editing.
- Safe MCP folder creation, nested file creation, and read-only source-derived graph and connection queries.
- A source-safe Markdown Insert menu and slash palette for supported block types.
- Inline note connections, a prose-first reading measure with a wide canvas for tables, code, and images, read-only image documents with fit/zoom controls, and verified image moves into structured vault paths beside the active note's hierarchy.
- A readable, non-destructive “changed since reviewed” experience for Markdown files: app-support review watermarks, tree indicators, complete affected blocks, word-level emphasis, and an explicit **Mark reviewed** action. (#29)
- Automatic expansion of the folder path to any externally changed file, so changed notes are immediately discoverable in a deep vault tree.
- File context actions for copying a file’s canonical full vault path or its content without opening it first.

### Changed

- Refresh the project README with human and agent quick starts, MCP safety guidance, and the issue-backed roadmap.
- Product renamed to Brainarium.
- Make the reader review column responsive on large displays, with a 576–992px drag- and keyboard-resizable width that is remembered after a deliberate resize.

### Fixed

- Package Windows and Linux installers consistently in the GitHub Release workflow.
- Keep the active vault, file, and reading position after reload or relaunch.
- Keep JSON, source code, CSV, preview, and comparison surfaces readable in dark theme.
- Paste copied vault paths and document content as unstyled plain text in every theme.

### Security

- None.

## Changelog rules

- Add one user-meaningful entry under `Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`, or `Security` in the same pull request as a releasable change.
- Omit entries only for internal refactors, test-only work, dependency-only updates, or documentation-only changes that do not alter user-facing behavior; label those pull requests `changelog:skip`.
- Write in imperative, user-visible language and link an issue/PR when available.
- Keep entries under `Unreleased`; the release workflow moves them into a dated version heading without rewriting their meaning.
