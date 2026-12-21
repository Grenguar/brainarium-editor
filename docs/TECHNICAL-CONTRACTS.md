# Brainarium technical contracts

Status: normative MVP contracts, 2026-08-25.

## Markdown fidelity

Markdown text is the persisted representation. Reading and assisted editing are views over it. Support CommonMark/GFM headings, lists, task items, block quotes, fenced code, tables, links, images, frontmatter display, and documented wiki-links. Preserve newline convention, final-newline state, whitespace outside an explicit edit, frontmatter text, unknown syntax, and unrecognized source. Raw Source is available for every document. Raw HTML, scripts, Mermaid, and remote embeds are inert; rendered HTML is sanitized.

Milestone 0 must keep golden fixtures for CRLF/LF, malformed frontmatter, reference/inline links, escaped paths, fragments, nested lists/tasks, tables, code fences, duplicate titles, aliases, ambiguous wiki-links, case-sensitive volumes, local images, unknown syntax, external edits, formatter undo, and IME/selection behavior. An engine fails the MVP gate if it causes an unintended change, loses content, or cannot recover through Raw Source.

## Vault, watcher, and save behavior

The selected directory is the vault. Main-process file operations resolve a real path and check containment. Path traversal is rejected. A symlink may be followed only when its target remains inside the vault; external/unavailable targets are shown as unavailable. Index Markdown (`.md`, `.markdown`), CSV, plain text (`.txt`), JSON, XML, HTML (`.html`, `.htm`), PDFs (`.pdf`), and image files (`.avif`, `.gif`, `.jpeg`, `.jpg`, `.png`, `.webp`). Text formats remain UTF-8 only; images are limited to 25 MB and must match an approved extension and content signature before their bytes reach the renderer. PDFs are read-only, limited to 64 MB, must start with the `%PDF-` signature, and reach the sandboxed renderer as verified bytes for the bundled local PDF.js renderer rather than as a filesystem URL. A native image import validates the selected bytes, atomically places them under `images/<active-note-parent-path>/`, removes the original only after that placement succeeds, reuses identical bytes, and inserts a vault-relative Markdown reference; name collisions never overwrite different data. Markdown and CSV have dedicated views; TXT, JSON, XML, and HTML are inert, exact-source, read-only previews; PDFs use a local paginated canvas view with page and zoom controls; images are inert, read-only fit/zoom previews. PDFs and images remain excluded from full-text search, MCP reads/writes, graphing, review, and copy-content actions. Copy always re-reads the active, vault-bound text document before placing its current text on the clipboard.

PDF export is the one operation that writes outside the vault, and it does so only to a destination the user picks in a native save dialog; vault containment checks therefore do not apply to that destination. The renderer supplies a relative path and nothing else — never markup, never a destination — and the main process re-reads the saved document, builds the printable HTML itself, and renders it in a hidden window with JavaScript disabled under a `default-src 'none'; img-src data:` policy. Images are inlined as `data:` URIs only after passing the same containment, size, extension, and signature checks as any other image read, subject to an aggregate inline budget; CSV exports are capped at 1,000 rows and 40 columns with the truncation stated in the document. Only the chosen file's basename returns to the renderer, so the no-filesystem-paths-in-the-renderer rule holds. Exports use the document as saved on disk, so the action is unavailable while a Markdown buffer is dirty. Image and PDF documents cannot be exported.

| Buffer state     | Disk event               | Required behavior                                         |
| ---------------- | ------------------------ | --------------------------------------------------------- |
| Clean            | modify/rename/delete     | Reconcile and reload or show a recoverable missing state  |
| Dirty            | modify                   | Freeze autosave; offer Compare, Reload Disk, or Keep Mine |
| Any              | rename pairing uncertain | Reconcile from a fresh scan; never guess a link rewrite   |
| Proposal pending | any version change       | Mark proposal stale; block application until regenerated  |

Saves use same-directory temporary replacement where supported and leave either the complete old or complete new file after interruption. The main process uses native recursive events as a fast path, debounces them for 350 ms, and reconciles every three seconds as a correctness backstop. A clean open file reloads from the fresh scan; a dirty Markdown editor remains untouched and shows an external-change notice. A missing open file becomes a recoverable missing state.

Markdown review state is bounded application-support data, keyed by the canonical vault path; it never becomes vault content or enters version control. The first reconciliation establishes a per-file reviewed baseline without reporting a change. Later external Markdown changes preserve that baseline and surface a readable block-level comparison until the person explicitly marks the file reviewed. The comparison includes whole affected prose, list, quote, code, or table blocks, with word-level emphasis where useful; it does not imply acceptance, rejection, or a write to the vault.

## Rebuildable link graph and search

Brainarium's vault navigation graph is first-party and deterministic: an explicitly invoked, packaged Rust indexer reads active-vault Markdown only, resolves explicit wiki and local Markdown links only when targets are unambiguous, and retains only resolved edges. It ignores dot-directories, invalid UTF-8, symlinks, inline code, and fenced code. It needs no LLM.

After validating the selected root and refusing a symlinked `.brainarium` directory, the indexer atomically writes the versioned, non-authoritative cache `.brainarium/graph-v1.json` within that same vault. The UI identifies this file before the user invokes the build action. It is disposable and must be rebuilt solely from Markdown source; it is never indexed as a document, never modifies source files, and failure leaves navigation, reading, editing, copying, and search available. Once this cache exists, an externally changed Markdown file triggers a debounced automatic rebuild and pushes the fresh graph to an open graph view; changes to other supported types do not rebuild the graph. The Electron main process supplies only the canonical active-vault path and a `PATH`-only environment, then validates every node and edge before exposing a typed graph to the renderer.

The initial global search is local, case-insensitive lexical search across supported documents; it returns bounded result metadata, match counts, and source snippets over the typed preload bridge. Semantic/vector search and graph persistence beyond the derived cache are later, benchmark-gated capabilities rather than dependencies of opening, searching, or graphing a vault.

## External Brainarium MCP

`brainarium-mcp` is a separately installed Rust stdio server, not a renderer bridge and not the built-in Codex adapter. Its authoritative per-process configuration lives outside a vault: `BRAINARIUM_VAULT` names one canonical active vault and `BRAINARIUM_MCP_ALLOW_WRITE=true` opts into write authority. Switching vaults requires starting a new process with the new explicit configuration; the server never accepts a client-supplied root or exposes configuration mutation as an MCP tool.

MCP file and directory paths are normalized and non-hidden relative paths. The server rejects absolute paths, traversal, symlinks, unsupported extensions, oversize reads/writes, and direct `.brainarium` access. `create_directory` is write-authorized and idempotently creates a requested non-hidden directory tree. `write_file` creates missing parents only when `createParents=true`; it otherwise reports the missing directory. It returns exact bytes/text with a SHA-256 version; replacing an existing file requires that version, performs a same-directory atomic replacement, and fails on a stale version. A successful Markdown write rebuilds the shared graph cache when enabled. Read-only `vault_graph` and `file_connections` derive resolved links directly from Markdown source and never read or modify `.brainarium/graph-v1.json`. JSON-RPC is stdout-only; redacted operational diagnostics are stderr-only.

This is intentional authority separation: the built-in Codex provider remains proposal-only under this document's agent contract, while an owner who installs `brainarium-mcp` and configures `read-write` for a vault grants that MCP server direct, capability-scoped write access. The MCP exposes no delete, rename, shell, network, arbitrary-folder, or graph-cache mutation tools.

## Self-hosted web server

`brainarium-server` ([ADR-007](adr/007-self-hosted-private-web-access.md)) is an optional headless Node process. It serves the renderer bundle and the same typed API the preload bridge exposes, using the same vault, save, watcher, search, and graph code as the Electron main process. Every vault path rule in this document applies unchanged.

- **One vault.** `BRAINARIUM_VAULT` names one canonical vault per process. No request can choose, list, open, or switch a root, and recent-vault and chooser operations are unavailable.
- **Loopback only.** The listener binds to `127.0.0.1` and has no option to bind elsewhere. Remote access goes through the private network's reverse proxy (`tailscale serve`); public tunnels such as Funnel are unsupported.
- **Identity.** Every request, including static assets and the event stream, must carry `Tailscale-User-Login` with a login listed in `BRAINARIUM_ALLOWED_LOGINS`; otherwise the server returns 403 with no body detail.
- **Request forgery.** Every `POST` must carry `Origin` equal to `BRAINARIUM_PUBLIC_ORIGIN` and `X-Brainarium-Client: web`. Request bodies are capped at 8 MiB and validated by the same guards as IPC arguments before any vault access.
- **Responses.** HTML responses carry the renderer's Content Security Policy with `connect-src 'self'`, plus `frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer`. Static files come only from the built web bundle. Vault bytes are never served as executable content types.
- **No host paths.** Snapshots, results, and errors carry vault-relative paths and an opaque vault id, never an absolute host path.
- **Capabilities.** `appInfo` reports which host-integrated actions exist. The web server reports vault choice, Trash, PDF export, native image import, and Finder open as unavailable, and the API rejects those calls; the renderer hides them.
- **Changes.** Vault and graph changes reach every connected client as Server-Sent Events with a periodic heartbeat. After reconnecting, a client re-reads the snapshot before trusting its open buffer. Concurrent saves from web clients, the desktop app, and the MCP resolve through the base-version conflict flow above.
- **Application data.** Review and session state live in `BRAINARIUM_SERVER_DATA`, outside the vault, and follow the same bounded-store rules as the desktop app's application-support data.

### Cloud vaults

[ADR-008](adr/008-cloud-vaults-s3-fargate.md) adds the rules below. All rules above still apply.

- **Vaults root.** `BRAINARIUM_VAULTS_ROOT` replaces `BRAINARIUM_VAULT`; a process sets exactly one of the two. Every non-hidden, non-symlink child directory of the root is a vault, and the vault's name is the directory name. `GET /api/vaults` lists the vaults and `POST /api/vaults` creates one. A name must be one path component of 1–255 bytes that does not start with `.` and contains no `/`, `\` or NUL. A name in a request is matched against the server's own listing; a name that is not listed returns 404.
- **Routing.** RPC calls use `POST /api/v/<vault>/rpc/<method>`, and events use `GET /api/v/<vault>/events`. Each vault has its own `VaultContext`, its own event subscribers, and its own data directory `<BRAINARIUM_SERVER_DATA>/vaults/<vault>/`. An error message never includes another vault's name or path.
- **Desktop sync API.**
  - `GET /api/v/<vault>/sync/manifest` lists every syncable file up to the size cap as `{path, version, size}`, where `version` is the SHA-256 of the file's bytes.
  - The manifest carries a strong `ETag` that changes exactly when a path or a version does. A request whose `If-None-Match` equals it gets `304` with no body.
  - A file is syncable when it is a regular, non-hidden file of a kind Brainarium shows (the supported documents, PDF, and images) and no folder on its path is hidden or ignored (`.git`, `node_modules`). Other files stay on the device that made them. Both sides apply the same rule, and the sync API refuses any other path.
  - When the rule excludes a file that an earlier pass synced, the next pass stops tracking it and deletes neither copy.
  - `GET …/sync/file?path=` returns the bytes and their version.
  - `PUT …/sync/file?path=&base=` with `base` set to a version replaces the file only if that version still matches; with `base=none` it creates the file only if it does not exist.
  - `DELETE …/sync/file?path=&base=` removes the file only if the version still matches.
  - A version mismatch returns 409 with the current version.
  - Requests without an `Origin` header must carry `X-Brainarium-Client: desktop`. Requests that send `Origin` follow the web rules above.
  - The desktop app checks a linked folder about once a minute, when the app comes to the front, shortly after a local change, and on Sync now. A check scans the folder and asks for the manifest with `If-None-Match`. When no syncable path differs between the two sides, it records the agreed versions and reports idle without starting a pass. Only a pass that copies or removes files reports `syncing`, with how many of the differing files it has settled.
- **MCP over HTTP.**
  - `brainarium-mcp --http 127.0.0.1:<port>` serves streamable HTTP at `/mcp/<vault>` and `/mcp/ro/<vault>`.
  - A caller presents either an allowlisted `Tailscale-User-Login` or `Authorization: Bearer <token>`. Tokens come from `BRAINARIUM_MCP_TOKENS` as SHA-256 hashes, each with a scope (`ro` or `rw`) and a vault list; the token is compared in constant time.
  - The effective write permission is the intersection of the path's mode and the caller's grant. A missing or wrong credential returns 401, and a vault outside the grant returns 404.
  - The `Host` header must be loopback or `BRAINARIUM_PUBLIC_HOST`.
  - The transport adds no tools and keeps every ADR-003 rule.

## Distribution boundary

Release builds run on their native target OS: unsigned macOS DMG and ZIP
artifacts for Apple Silicon and Intel, a Windows x64 Squirrel Setup `.exe`, and
Linux x64 `.deb` and `.rpm` packages. A release is published only after every
package job succeeds; the version tag must equal `package.json`. Native
installers never include a vault, an MCP configuration, or a user-specific
filesystem permission. macOS, Windows, and Linux artifacts are unsigned in the
initial release policy, so their installer provenance is the GitHub Release
checksum until their respective signing decisions are closed.

## Agent safety and protocol

The main process starts `codex app-server` over JSONL stdio, keeps protocol stdout separate from redacted stderr diagnostics, scopes cwd to the active vault, and passes an explicit environment allowlist. It initializes before a thread/turn and normalizes native events. A native patch or tool request is never applied directly: it becomes a bounded `WorkspaceEdit`, is path/version-validated, and is shown as a proposal/diff.

| Capability                                 | MVP behavior                                         |
| ------------------------------------------ | ---------------------------------------------------- |
| Active selection/document                  | Allowed only after exact bounded context preview     |
| Additional document                        | Explicit per-document opt-in                         |
| Vault search, shell, network, direct write | Denied                                               |
| Reviewed text proposal                     | File service applies it after immediate revalidation |

`requested` approvals become `denied` on timeout, cancellation, disconnect, vault switch, app quit, stale base, malformed event, or policy violation. Nothing writes a vault file until a reviewed proposal is accepted. The implementation spike must set explicit context, file-count, queue-depth, and cancellation limits. Routine logs exclude document contents, credentials, and raw protocol payloads.

## Performance evidence

Record hardware, macOS version, filesystem, fixture-manifest hash, cold/warm state, p50/p95, and peak RSS. Targets are: first tree for 5,000 supported files in <=2 seconds; cached switch <=150 ms p95; responsive 10 MB Markdown; a non-blocking 250 MB CSV; graceful behavior for 10,000 files/1 GB text. Keep a sanitized real-vault compatibility corpus separate from synthetic scale fixtures. A missed target needs a dated waiver with result, root cause, mitigation, and re-measurement plan.
