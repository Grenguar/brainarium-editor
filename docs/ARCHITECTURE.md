# Brainarium architecture

Status: proposed MVP architecture, 2026-08-25.

## Decision summary

Use Electron + TypeScript for the MVP shell. Keep the renderer sandboxed, put filesystem/process privileges in the main process, and define ports around vault, index, editor contributions, and agent providers. A deliberately narrow Rust sidecar owns only the deterministic, on-demand Markdown link graph; it does not own file writes, the editor, or application state.

This is a delivery decision, not a rejection of Rust. Electron plus a Rust sidecar has lifecycle and packaging cost, so Brainarium uses that boundary only for a small, independently testable graph index. Tauri remains the more coherent option if Rust must own the application core.

## Shell options

| Option                   | Time to usable MVP | Strengths                                                                                                     | Costs                                                                            | Verdict                            |
| ------------------------ | -----------------: | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------- |
| Electron + TypeScript    |            Fastest | One language across shell/UI, mature web editor ecosystem, direct filesystem/subprocess APIs, Forge packaging | Large bundle; strict Electron security discipline required                       | **MVP choice**                     |
| Electron + Rust sidecar  |             Medium | Rust isolates deterministic graph parsing/indexing from the UI                                                | Two custom runtimes, IPC, lifecycle/debug/packaging overhead                     | **Chosen only for the link graph** |
| Tauri v2 + TypeScript UI |             Medium | Natural Rust core, smaller binary, explicit capabilities                                                      | Different webviews, more Rust integration/setup, not the requested Electron plan | Best Rust-first alternative        |

## High-level design

```text
┌──────────────────── Electron renderer (sandboxed) ────────────────────┐
│ React shell │ File tree │ Read renderer │ Editor host │ CSV │ Panels │
│                         contribution + agent-action registries        │
└──────────────────────── typed contextBridge API ──────────────────────┘
                                  │ validated IPC
┌───────────────────────── Electron main process ───────────────────────┐
│ Window/menu │ Vault service │ File service │ Index coordinator       │
│ Settings    │ Watcher       │ Extension host │ Agent provider host    │
└───────────────┬───────────────────┬──────────────────────┬────────────┘
                │ worker messages   │ JSONL stdio          │ filesystem
          ┌─────▼─────┐       ┌─────▼──────────┐       ┌──▼──────────┐
          │ Rust link │       │ codex          │       │ selected    │
          │ graph CLI │       │ app-server     │       │ vault       │
          └───────────┘       └────────────────┘       └─────────────┘
```

The renderer never receives arbitrary filesystem or process APIs. It receives immutable data and narrow operations.

## Suggested stack

- Electron Forge with TypeScript. The Vite plugin is currently documented as experimental; use the first-party webpack-typescript template for the stable build path, or pin the Vite template during the spike if its speed matters more.
- React for component composition.
- CodeMirror 6 for the default assisted/raw Markdown editor.
- `unified`/`remark-parse`/`remark-gfm` plus a custom wiki-link plugin for rendered Reading mode and link extraction.
- A strict sanitizer such as `rehype-sanitize` before renderer output.
- Pure-JS streaming CSV parser plus a virtualized table.
- `chokidar` or a small watcher adapter in the main process, with reconciliation.
- Zod or equivalent runtime schemas at every IPC and agent boundary.
- Electron Forge makers for macOS DMG/ZIP, Windows Setup, Debian, and RPM
  artifacts; Developer ID signing/notarization for macOS production releases.
- Rust `serde`/`serde_json` for the versioned graph cache; do not add a graph database, parser framework, or native full-text engine until measurement requires one.

Versions must be pinned after the implementation spike. Context7 verification was attempted but blocked by an invalid configured key; official documentation is the current evidence source.

## Editor engine decision

### Why CodeMirror first

The file text is the canonical editor state, so exact frontmatter, whitespace, unknown directives, and mixed syntax survive. CodeMirror extensions support syntax trees, commands, tooltips, panels, line/mark/widget/replacement decorations, and dynamic configuration. Those primitives can implement Typora-like visual assistance without HTML-to-Markdown round trips.

### What CodeMirror must prove

- Style headings/lists/quotes/code semantically.
- Reveal markers on the active block and optionally hide/dim them elsewhere.
- Maintain cursor, IME, selection, copy/paste, undo, and screen-reader behavior.
- Apply formatting and insert-block commands as deterministic text transactions.
- Render or assist GFM tables without corrupting source.

### ProseMirror/Tiptap alternative

ProseMirror provides schemas, input rules, commands, nodes, marks, and Markdown parser/serializer support. Tiptap wraps it with a modular extension API, selection menus, and tables, making the Notion-like UI faster. The cost is normalization: a structured document has one canonical representation and Markdown serialization may change whitespace or unsupported syntax. Tiptap's first-party Markdown surface is labeled beta in its current docs.

Phase zero must round-trip representative vault fixtures through both approaches. Switch to Tiptap only if it preserves all P0 syntax or has a safe opaque-node/raw-source strategy. Regardless of engine, the rest of the app talks to an `EditorAdapter`.

```ts
interface EditorAdapter {
  open(input: { path: string; text: string; version: string }): void;
  getText(): string;
  getSelection(): TextSelection;
  applyTransaction(tx: TextTransaction): void;
  setMode(mode: "assisted" | "source"): void;
  register(contribution: EditorContribution): Disposable;
}
```

## Main components

### Vault service

- Opens a directory selected through Electron's native dialog.
- Persists recent paths under `app.getPath('userData')`, not in the vault.
- Canonicalizes and authorizes every file operation against the active root.
- Treats recent entries as references; Remove never touches the folder.

### File service

- Reads supported UTF-8 files and returns text plus version metadata.
- Saves with base-version conflict detection and a same-directory temporary file/atomic replacement where supported.
- Preserves newline and final-newline behavior.
- Resolves local assets through a controlled custom protocol or validated byte API, never `file://` access exposed generally.

### Rust link-graph indexer

Runs off the renderer thread as a packaged CLI and receives exactly one canonical, active-vault path. On an explicit Build/Open or Refresh action it scans Markdown only, ignores dot-directories and symlinks, extracts wiki and local Markdown links outside inline/fenced code, resolves only unambiguous targets, and atomically writes `.brainarium/graph-v1.json` inside the selected vault. The file is versioned, derived, disposable, and is never treated as content or scanned as input.

The Electron main process launches it with an explicit `PATH`-only environment, validates the returned JSON before the typed preload bridge receives it, and reports failure without impairing reading, editing, or lexical vault search. The sidecar owns neither document writes nor the visual layout. The React graph view uses the returned data for force-directed global/local navigation, including pan/zoom, filter, and direct note opening.

The first implementation builds the graph explicitly, then treats the cache as graph-enabled: a debounced external Markdown change rebuilds it in the main process and pushes its validated result to an open graph view. Richer Markdown parsing and full-text/semantic indexes remain separately benchmark-gated; do not add SQLite, a vector store, or a graph database to open or graph a vault.

### Watcher

Uses Node's recursive native watch as the fast path, ignores the derived `.brainarium` directory, debounces noisy create/change/delete/rename sequences, and reconciles directory metadata every three seconds. Network/removable volumes can miss native events, so correctness cannot rely on notifications alone. The watcher updates the tree and clean open document; it preserves a dirty editor buffer and reports the conflict instead of overwriting it.

### External Rust MCP

`brainarium-mcp/` is a separately packaged Rust stdio service for Claude Desktop, Claude Code, and other MCP clients. It does not invoke Electron and owns a distinct, config-authorized filesystem capability. Its launch environment selects exactly one canonical active vault (`BRAINARIUM_VAULT`) and explicit write authority (`BRAINARIUM_MCP_ALLOW_WRITE=true`); changing vaults means starting a separate process with a new configuration. The service returns relative document paths, requires SHA-256 optimistic versions for replacement writes, and atomically writes within the configured vault. `create_directory` creates only validated non-hidden vault-relative paths, while `write_file` can create those parents only with an explicit `createParents` request. Read-only graph tools build their result directly from Markdown source, leaving the cache private to the indexer. Electron's vault watcher observes those Markdown writes and refreshes the already enabled graph cache. It deliberately cannot select arbitrary roots, delete/rename files, run shell commands, access the network, or expose `.brainarium` internals.

### Shared core and self-hosted web server

`src/core/` holds the Electron-free vault session (`VaultContext`): the active vault, watcher, review and session stores, graph rebuilds, and change subscriptions. Host integrations such as native dialogs, the Trash, the clipboard, and external links stay in each host adapter, which calls the core for validated vault paths and text. `electron` imports are forbidden in `src/core/`, `src/shared/`, and `src/server/`. The Electron main process is an IPC adapter over that core.

`brainarium-server` ([ADR-007](adr/007-self-hosted-private-web-access.md)) is a second adapter over the same core. It serves the renderer as a web bundle, maps API methods to `POST /api/rpc/<method>`, streams changes as Server-Sent Events, and is reachable only through a loopback-bound private-network proxy. The renderer reads its API from one module that returns either the preload bridge or an HTTP client, and it hides actions the host reports as unavailable.

```text
 Electron renderer ─ preload IPC ─► Electron main ─┐
                                                   ├─► src/core VaultContext ─► vault
 Browser (tailnet) ─ HTTPS proxy ─► brainarium-server ┘
```

### Cloud vaults (S3 Files on Fargate)

[ADR-008](adr/008-cloud-vaults-s3-fargate.md) runs the server against a vaults root instead of one vault. Every child directory is a vault. The server keeps a registry of lazily opened `VaultContext`s keyed by the listed name and routes API calls through `/api/v/<vault>/…`.

In AWS the vaults root is an S3 bucket mounted through S3 Files inside one Fargate task. The task runs three containers:
- `tailscale`, the userspace node that serves HTTPS;
- `web`;
- `mcp`, the Rust MCP over streamable HTTP, with logins or per-agent bearer tokens.

The desktop app can link a local folder to a cloud vault. A main-process sync engine then reconciles the folder with the server's manifest, using version-checked writes and Syncthing-style conflict copies.

```text
 Phone / iPad / Mac browser ─┐                        ┌─ web  127.0.0.1:4477 ─┐
 Desktop folder sync ────────┼─ tailnet ─► tailscale ─┤                       ├─ /data (S3 Files) ─► S3
 Claude / Codex / Hermes ────┘   (tag:brainarium)     └─ mcp  127.0.0.1:4480 ─┘
```

### Reading renderer

Parses Markdown into a controlled AST, resolves wiki/Markdown links through the index, sanitizes output, and renders only allowed local assets. It never executes raw HTML scripts or remote content.

### CSV pipeline

Streams/segments parsing outside the renderer UI loop and sends bounded row pages to a virtual grid. CSV documents have no save capability in v1.

## Data model

```ts
type VaultRecord = {
  id: string; // hash/UUID associated with normalized path
  name: string;
  path: string;
  lastOpenedAt: string;
};

type DocumentRecord = {
  vaultId: string;
  relativePath: string;
  kind: "markdown" | "csv";
  title: string;
  frontmatter?: Record<string, unknown>;
  mtimeMs: number;
  size: number;
  hash: string;
  parseIssues: ParseIssue[];
};

type LinkEdge = {
  sourcePath: string;
  rawTarget: string;
  kind: "markdown" | "wiki" | "image";
  targetPath?: string;
  fragment?: string;
  status: "resolved" | "broken" | "ambiguous" | "external";
  candidates?: string[];
};

type TextTransaction = {
  baseVersion: string;
  edits: Array<{ from: number; to: number; insert: string }>;
  origin: "user" | "command" | "agent";
  label: string;
};
```

Document IDs must not be permanent content identity in v1 because files can move outside Brainarium. Relative paths plus content/version metadata are the practical keys.

## IPC surface

Expose named, schema-validated methods through preload, not `ipcRenderer` itself:

```text
vault.choose / vault.list / vault.open / vault.removeRecent
tree.snapshot / tree.subscribe
document.read / document.save / document.reveal
links.forDocument / links.resolve
csv.open / csv.page / csv.close
agent.providers / agent.start / agent.send / agent.approve / agent.interrupt
settings.get / settings.update
```

Validate sender frame, arguments, active vault, resolved target path, payload size, and response shape. Streaming subscriptions return unsubscribe functions and are cleaned up on navigation/window close.

The native desktop shell (`src/main/shell`, contract in `src/shared/contracts/desktop-shell.ts`) adds a small, separate surface, exposed as the optional `desktopShell` member of the renderer API and absent in the web client:

- `shell:menuCommand` (main → renderer): the only path from the application menu into the page. It carries one allowlisted `MenuAction`, or `openRecentVault` with a recent-vault id; preload re-checks it with `isMenuCommand`. The renderer runs the same function its keyboard shortcut runs. Its keydown handler claims a shortcut first (`preventDefault`), so a key press never also triggers the menu item.
- `shell:state` (renderer → main): menu enablement and window chrome state (dirty, document kind, vault-relative path, view, and the System/Light/Dark choice that checks View ▸ Appearance, whose items come back as the `appearanceSystem`/`appearanceLight`/`appearanceDark` menu actions). Main checks the sender and `isDesktopShellState`, then resolves the proxy-icon path itself against the active vault's document list.
- `shell:nativeTheme` (renderer → main): `system | light | dark` for `nativeTheme.themeSource`.
- The renderer loads CodeMirror and PDF.js with `import()` on first use. Lazy chunks are ordinary `'self'` scripts emitted next to the window bundle (`renderer/main_window/chunks/`), so the CSP keeps `script-src 'self'` and no eval.
- `shell:openDropped` (preload → main): a dropped item's path, which preload reads with `webUtils.getPathForFile`, so the page never sees host paths. Files built in script have no path and are refused. Main opens a folder as a vault, or a supported file the way a double-clicked one opens.

## Editor and extension model

Brainarium uses internal extensions from the start so built-in menus exercise the same contracts future packages will use.

```ts
type Capability =
  | "document.readActive"
  | "document.proposeEdit"
  | "vault.search"
  | "vault.readSelected"
  | "process.agentProvider"
  | "ui.panel";

type EditorContribution = {
  id: string;
  owner: string;
  label: string;
  placements: Array<"slash" | "context" | "selection" | "commandPalette">;
  when: Applicability;
  capabilities: Capability[];
  execute: (ctx: CommandContext) => Promise<CommandResult>;
};
```

Rules:

- Contributions return text transactions or UI models, never mutate files directly.
- Agent/provider code runs in the main process or a supervised child/utility process, not the renderer.
- A future package manifest is signed/identified, versioned, and capability-scoped.
- Unknown extension data is namespaced; one extension cannot override a built-in ID silently.
- V1 loads only bundled extensions. Dynamic third-party loading is P2 after threat modeling.

## Agent provider contract

Inspired by Hermes' separation of orchestration, providers, tools, and transports:

```ts
interface AgentProvider {
  id: string;
  capabilities(): AgentCapabilities;
  start(config: ProviderConfig): Promise<ProviderSession>;
  send(sessionId: string, request: AgentRequest): AsyncIterable<AgentEvent>;
  approve(requestId: string, decision: "allow-once" | "deny"): Promise<void>;
  interrupt(sessionId: string, turnId?: string): Promise<void>;
  close(): Promise<void>;
}
```

Normalized events: `started`, `textDelta`, `reasoningDelta`, `toolStarted`, `toolFinished`, `approvalRequired`, `editProposal`, `completed`, and `failed`. Provider-native metadata is retained separately for diagnostics and forward compatibility.

### Codex adapter

1. Resolve a configured Codex binary or PATH entry and report its version.
2. Spawn `codex app-server --listen stdio://` (stdio is the supported initial transport).
3. Keep stdout exclusively for newline-delimited protocol messages; capture stderr diagnostics separately.
4. Perform `initialize`/`initialized`, then `thread/start` or `thread/resume`, and `turn/start`.
5. Map Codex thread/turn/item events to normalized events; map Brainarium Cancel to interrupt.
6. Generate TypeScript/JSON schemas from the installed Codex version during compatibility tests because the protocol evolves.
7. Scope cwd/workspace to the active vault and use read-only/fail-closed defaults.
8. Surface server-to-client approval requests; v1 answers deny. P1 may add reviewed, time-bounded approvals.

`codex mcp-server` is explicitly experimental and is not the primary adapter. Terminal scraping and `codex exec` lose structured approvals/session events and are fallback-only.

### Agent edit protocol

Agents propose `WorkspaceEdit` objects rather than writing files:

```ts
type WorkspaceEdit = {
  baseVersions: Record<string, string>;
  files: Array<{ path: string; edits: TextTransaction["edits"] }>;
  summary: string;
};
```

The main process revalidates paths and versions, the renderer previews diffs, and accepted hunks return to the file service. A stale base blocks apply and asks the agent/user to rebase.

## Security and privacy

- `nodeIntegration: false`, `contextIsolation: true`, renderer sandbox enabled.
- Packaged local UI only; deny renderer navigation and new windows.
- Validate IPC sender and expose narrow contextBridge functions.
- Sanitize rendered Markdown and URL schemes; external links go through the system browser allowlist.
- Never make user Markdown executable. Mermaid, HTML, plugins, or JS code blocks are inert in v1.
- Pass child processes an explicit environment allowlist plus required Codex variables; do not leak the entire shell environment into UI/logs.
- Keep protocol diagnostics on stderr and redact secrets before persisted logs.
- A local connector is not local inference; the context preview must make remote model use understandable.
- Mac App Sandbox security-scoped bookmarks matter if pursuing the Mac App Store; Developer ID distribution avoids making that a v1 dependency.

## Reliability and observability

- Structured local logs with component, vault id, relative path, operation, duration, and redacted error.
- No file contents in routine logs.
- Metrics are local unless the user explicitly opts in.
- Timeouts and bounded queues for indexing, CSV pages, IPC, and agent events.
- Kill supervised child processes on app exit; restart Codex only with bounded backoff.
- Crash recovery reopens the last vault/document but never auto-applies an unreviewed agent proposal.

## Rust sidecar evolution

The graph indexer is the only Rust component adopted now ([ADR-002](adr/002-rust-vault-link-graph.md)). Keep a `CoreBackend` boundary around scan/watch/index/search/links, but move a responsibility fully only after measured evidence:

- manual graph rebuild misses performance targets;
- watch-based refresh needs platform-specific handling;
- full-text or semantic search needs a native index;
- parsing untrusted or very large inputs benefits from process isolation; or
- the core will be reused outside Electron.

Any expansion must preserve one save authority in Electron, preserve source fidelity, define a versioned cache migration, and retain a no-LLM path. The sidecar must not own UI state or document writes.
