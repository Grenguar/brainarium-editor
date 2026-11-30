# Graph Report - brainarium  (2026-11-30)

## Corpus Check
- 164 files · ~328,902 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 1305 nodes · 2254 edges · 140 communities (82 shown, 58 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 22 edges (avg confidence: 0.79)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `466c956f`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Brainarium research notes
- Brainarium implementation plan
- Brainarium UX specification
- Brainarium architecture
- Brainarium product requirements
- docs/README.md
- Brainarium contributor guide
- Main components
- Milestone 2 — Reading, Editing, and CSV (6–10 days)
- Brainarium technical contracts
- [Unreleased]
- GitHub Actions plan
- main/index.ts
- compilerOptions
- RecentVaultStore
- csv-preview.tsx
- webpack.main.config.js
- forge.config.js
- eslint.config.mjs
- main.rs
- brainarium-mcp/src/main.rs
- Brainarium MCP
- Brainarium contributor guide
- [Unreleased]
- Brainarium technical contracts
- GitHub Actions plan
- Brainarium planning documentation
- AGENTS.md
- ADR-003: Separate, capability-scoped Brainarium MCP
- ADR-002: First-party Rust vault link graph
- __init__.py
- brainarium-mcp-launcher
- vault-watcher.ts
- main/index.ts
- Brainarium — Engineering Onboarding
- vault.ts
- dependencies
- vault-reader.ts
- preload/index.ts
- ADR-004: Signed, notarized DMGs from immutable version tags
- Releasing Brainarium for macOS
- @electron-forge/maker-rpm
- @electron-forge/maker-squirrel
- @electron-forge/maker-zip
- @electron-forge/plugin-webpack
- eslint
- @eslint/js
- html-webpack-plugin
- prettier
- style-loader
- @types/electron-squirrel-startup
- @types/node
- @types/react
- @types/react-dom
- typescript
- typescript-eslint
- vitest
- webpack
- webpack-cli
- markdown-reading.tsx
- SourceBuffer
- RecentVaultStore
- vault-image-reader.ts
- vault-watcher.ts
- fork-ts-checker-webpack-plugin
- VaultSessionStore
- Brainarium UI/UX audit — 2026-08-26
- vault-scanner.ts
- VaultSnapshot
- ADR-006: Safe MCP folder creation and source-derived graph queries
- ADR-002: First-party Rust vault link graph
- vault-watcher.ts
- workspace-shortcuts.spec.ts
- @electron-forge/cli
- @playwright/test
- ts-loader
- @types/mdast
- Markdown showcase
- document-pdf-export.ts
- 01-welcome.md
- Run of show — 12 minutes
- VaultSnapshot
- linux-sandbox-doctor.mjs
- vault-pdf-reader.ts
- Inert by design
- Node.js Security Audit Report
- Contributor Covenant Code of Conduct
- The reading protocol
- Figures
- Brainarium Electron vault UI
- A folder that happens to be readable
- Brainarium lessons learned
- Security policy
- Brainarium versioned release
- Open questions
- ADR-007: Self-hosted, private-network web access to one vault
- Quick start
- The Study Vault — a Brainarium demo
- sigma
- @codemirror/lang-markdown
- @codemirror/state
- @codemirror/view
- css-loader
- attention-is-all-you-need.md
- chain-of-thought.md
- indirect-prompt-injection.md
- retrieval-augmented-generation.md
- toolformer.md
- images/README.md
- electron-squirrel-startup
- github-slugger
- graphology
- graphology-layout-forceatlas2
- hast-util-sanitize
- mdast-util-find-and-replace
- pdfjs-dist
- react
- react-markdown
- rehype-parse
- rehype-raw
- rehype-sanitize
- rehype-stringify
- remark-frontmatter
- remark-gfm
- remark-parse
- remark-rehype
- unified
- demo-vault-external-edit.sh
- pdfjs-webpack.d.ts
- changed-counts.test.ts
- webpack.server.config.js
- renderer/api.ts
- changes-view.tsx
- parseSyncConflictCopy
- webpack.web.config.js
- brainarium-mcp-ro
- brainarium-mcp-rw
- electron

## God Nodes (most connected - your core abstractions)
1. `Communities (131 total, 57 thin omitted)` - 72 edges
2. `VaultContext` - 36 edges
3. `VaultError` - 28 edges
4. `Vault` - 27 edges
5. `VaultSnapshot` - 27 edges
6. `scripts` - 23 edges
7. `VaultReviewStore` - 16 edges
8. `startBrainariumServer()` - 16 edges
9. `DocumentReviewState` - 16 edges
10. `VaultDocumentContent` - 14 edges

## Surprising Connections (you probably didn't know these)
- `GraphConnection` --references--> `LinkKind`  [EXTRACTED]
  brainarium-mcp/src/lib.rs → rust/src/lib.rs
- `SigmaGraphPreview()` --references--> `sigma`  [EXTRACTED]
  src/renderer/index.tsx → package.json
- `reviewStates()` --indirect_call--> `relativePath()`  [INFERRED]
  src/main/vault/vault-review-store.ts → src/main/vault/vault-scanner.ts
- `createHttpApi()` --indirect_call--> `relativePath()`  [INFERRED]
  src/renderer/http-api.ts → src/main/vault/vault-scanner.ts
- `App()` --indirect_call--> `relativePath()`  [INFERRED]
  src/renderer/index.tsx → src/main/vault/vault-scanner.ts

## Import Cycles
- None detected.

## Communities (140 total, 58 thin omitted)

### Community 0 - "Brainarium research notes"
Cohesion: 0.07
Nodes (27): Brainarium recommendation, Brainarium recommendation, Brainarium recommendation, Brainarium recommendation, Brainarium recommendation, Brainarium research notes, CodeMirror 6, Context7 verification status (+19 more)

### Community 1 - "Brainarium implementation plan"
Cohesion: 0.07
Nodes (29): Brainarium implementation plan, CSV, Delivery order after MVP, Editing, End-to-end, Exit gate, Exit gate, Exit gate (+21 more)

### Community 2 - "Brainarium UX specification"
Cohesion: 0.08
Nodes (23): Accessibility and motion, Brainarium UX specification, Connections, CSV viewer, Editing mode, Entry points, Extension UX contract, File tree (+15 more)

### Community 3 - "Brainarium architecture"
Cohesion: 0.07
Nodes (28): Agent edit protocol, Agent provider contract, Brainarium architecture, Cloud vaults (S3 Files on Fargate), Codex adapter, CSV pipeline, Data model, Decision summary (+20 more)

### Community 4 - "Brainarium product requirements"
Cohesion: 0.12
Nodes (16): Brainarium product requirements, Codex and agents, Core user stories, CSV, Discovery and connections, Goals, Non-functional targets, Non-goals for v1 (+8 more)

### Community 5 - "docs/README.md"
Cohesion: 0.23
Nodes (14): conflict(), isMissingError(), isPathInside(), missing(), readBytesOrMissing(), readVaultDocument(), resolveDocument(), saveQueues (+6 more)

### Community 6 - "Brainarium contributor guide"
Cohesion: 0.22
Nodes (5): ADR-001: Editor engine decision gate, ADR-002: First-party Rust vault link graph, Consequences, Context, Decision

### Community 7 - "Main components"
Cohesion: 0.17
Nodes (15): captured(), currentTextOf(), dedupedText(), emptyStore(), isCapturedFrom(), isRecord(), isStoredReviewData(), reviewStates() (+7 more)

### Community 8 - "Milestone 2 — Reading, Editing, and CSV (6–10 days)"
Cohesion: 0.18
Nodes (33): BTreeMap, build_graph(), build_vault_graph(), clean_link_target(), collect_markdown(), extract_line_links(), extract_links(), find_pair() (+25 more)

### Community 9 - "Brainarium technical contracts"
Cohesion: 0.03
Nodes (72): Communities (131 total, 57 thin omitted), Community 0 - "Brainarium research notes", Community 100 - "sigma", Community 10 - "[Unreleased]", Community 11 - "GitHub Actions plan", Community 12 - "main/index.ts", Community 13 - "compilerOptions", Community 14 - "RecentVaultStore" (+64 more)

### Community 10 - "[Unreleased]"
Cohesion: 0.25
Nodes (8): Changelog, Contributing to Brainarium, Local development, Local MCP, Local web server, Required checks, Required pull-request tags, Ubuntu and other Linux development hosts

### Community 11 - "GitHub Actions plan"
Cohesion: 0.09
Nodes (23): scripts, build, build:rust, build:server, build:web, check:rust, dev, doctor:linux (+15 more)

### Community 12 - "main/index.ts"
Cohesion: 0.10
Nodes (38): AsRef, applies_the_configured_size_limit(), concurrent_directory_creation_is_idempotent(), creates_directories_without_following_symlinks(), DirectoryReceipt, extension_for(), FileConnections, FileContent (+30 more)

### Community 13 - "compilerOptions"
Cohesion: 0.12
Nodes (15): node, src/**/*.ts, src/**/*.tsx, vitest/globals, compilerOptions, esModuleInterop, forceConsistentCasingInFileNames, jsx (+7 more)

### Community 14 - "RecentVaultStore"
Cohesion: 0.29
Nodes (7): @electron-forge/maker-dmg, @electron-forge/maker-squirrel, devDependencies, @electron-forge/maker-dmg, @electron-forge/maker-squirrel, @playwright/test, @playwright/test

### Community 15 - "csv-preview.tsx"
Cohesion: 0.11
Nodes (29): RFC-4180, exportDocumentToPdf(), imageResolver(), isLocalAsset(), renderPdf(), bodyFor(), buildPrintDocument(), csvToHtml() (+21 more)

### Community 16 - "webpack.main.config.js"
Cohesion: 0.33
Nodes (3): ForkTsCheckerWebpackPlugin, rules, rules

### Community 17 - "forge.config.js"
Cohesion: 0.17
Nodes (10): { execFileSync }, { MakerDeb }, { MakerDMG }, { MakerRpm }, { MakerSquirrel }, { MakerZIP }, path, process (+2 more)

### Community 20 - "brainarium-mcp/src/main.rs"
Cohesion: 0.24
Nodes (15): Arc, as_mcp_error(), BrainariumVaultServer, encode(), FilePathParams, ListFilesParams, Option, Result (+7 more)

### Community 21 - "Brainarium MCP"
Cohesion: 0.22
Nodes (9): Brainarium MCP, Configure one vault, Docker MCP configuration, Run directly with Cargo, Run in Docker, Run through uv, Safety boundary, Validation (+1 more)

### Community 22 - "Brainarium contributor guide"
Cohesion: 0.29
Nodes (7): Brainarium contributor guide, Commands and validation, Documentation and decisions, GitHub and releases, Product boundary, Start here, Working rules

### Community 23 - "[Unreleased]"
Cohesion: 0.17
Nodes (12): [0.1.6] - 2026-08-30, [0.1.7] - 2026-08-30, Added, Added, Changed, Changelog, Changelog rules, Fixed (+4 more)

### Community 24 - "Brainarium technical contracts"
Cohesion: 0.20
Nodes (10): Agent safety and protocol, Brainarium technical contracts, Cloud vaults, Distribution boundary, External Brainarium MCP, Markdown fidelity, Performance evidence, Rebuildable link graph and search (+2 more)

### Community 25 - "GitHub Actions plan"
Cohesion: 0.33
Nodes (5): CI contract, GitHub Actions plan, Release safety, Repository protections to enable after the first green CI run, Workflow sequence

### Community 26 - "Brainarium planning documentation"
Cohesion: 0.33
Nodes (6): Brainarium documentation, Default MVP decisions, Document map, First implementation spike, MVP in one sentence, Recommended direction

### Community 27 - "AGENTS.md"
Cohesion: 0.25
Nodes (4): deliverPendingOpen(), pendingOpenPaths, vaults(), isDocumentExportRequest()

### Community 28 - "ADR-003: Separate, capability-scoped Brainarium MCP"
Cohesion: 0.40
Nodes (4): ADR-003: Separate, capability-scoped Brainarium MCP, Consequences, Context, Decision

### Community 29 - "ADR-002: First-party Rust vault link graph"
Cohesion: 0.40
Nodes (4): ADR-005: Native packages on each supported desktop platform, Consequences, Context, Decision

### Community 32 - "vault-watcher.ts"
Cohesion: 0.50
Nodes (4): Building and running Electron apps, Create your own Electron Forge app, Package Brainarium for the current platform, Run Brainarium from this checkout

### Community 33 - "main/index.ts"
Cohesion: 0.15
Nodes (12): Add it to your AI client, Build an installer locally, Develop, verify, contribute, Download a release, How it fits together, Model Context Protocol (MCP), Quick start, Roadmap (+4 more)

### Community 34 - "Brainarium — Engineering Onboarding"
Cohesion: 0.18
Nodes (15): openContext(), temporaryDirectory(), BlockChange, blockChanges(), ChangedText(), ChangeKind, ChangeList(), ChangeReviewPanel() (+7 more)

### Community 35 - "vault.ts"
Cohesion: 0.47
Nodes (3): DocumentConflictPanel(), documentDetails(), SourcePane()

### Community 36 - "dependencies"
Cohesion: 0.29
Nodes (7): codemirror, @codemirror/commands, dependencies, codemirror, @codemirror/commands, react-dom, react-dom

### Community 38 - "preload/index.ts"
Cohesion: 0.20
Nodes (19): StoredRecentVault, api, ChooseVaultResult, isSaveInput(), BrainariumAppInfo, DocumentExportRequest, DocumentExportResult, DocumentSaveInput (+11 more)

### Community 39 - "ADR-004: Signed, notarized DMGs from immutable version tags"
Cohesion: 0.40
Nodes (4): ADR-004: Signed, notarized DMGs from immutable version tags, Consequences, Context, Decision

### Community 40 - "Releasing Brainarium for macOS"
Cohesion: 0.40
Nodes (5): Cut a release, Local packaging, Optional macOS signing setup, Releasing Brainarium, What is shipped

### Community 42 - "@electron-forge/maker-squirrel"
Cohesion: 0.15
Nodes (16): App(), currentShortcutPlatform, defaultAppInfo, documentLabel(), FileContextMenu, findPositions(), graphScope(), IconName (+8 more)

### Community 59 - "markdown-reading.tsx"
Cohesion: 0.10
Nodes (29): exactCandidates(), markdownDocuments(), MarkdownLinkResolution, normalizePath(), ParsedTarget, resolved(), resolveMarkdownLink(), resolveWikiLink() (+21 more)

### Community 60 - "SourceBuffer"
Cohesion: 0.11
Nodes (15): InsertRange, MarkdownEditor, MarkdownEditorHandle, MarkdownEditorMode, MarkdownInsertMenu, filterMarkdownInsertCommands(), insertionSelection(), insertMarkdownAtRange() (+7 more)

### Community 61 - "RecentVaultStore"
Cohesion: 0.24
Nodes (3): isStoredRecentVault(), RecentVaultStore, temporaryRoots

### Community 62 - "vault-image-reader.ts"
Cohesion: 0.22
Nodes (14): decodedLocalAssetPath(), expectedMimeType(), hasExpectedSignature(), importVaultImage(), isMissingError(), isPathInside(), MIME_BY_EXTENSION, readVaultImage() (+6 more)

### Community 63 - "vault-watcher.ts"
Cohesion: 0.26
Nodes (9): applySaveResult(), DocumentSessionAction, documentSessionReducer(), DocumentSessionState, DocumentSessionStatus, editDocumentSession(), emptyDocumentSession(), PendingSave (+1 more)

### Community 65 - "VaultSessionStore"
Cohesion: 0.22
Nodes (5): isScrollPositions(), isStoredVaultSession(), StoredVaultSession, temporaryRoots, VaultSessionStore

### Community 66 - "Brainarium UI/UX audit — 2026-08-26"
Cohesion: 0.14
Nodes (13): 1. Shell and accessibility foundation (P0), 2. Navigation and connections (P1), 3. Writer command model (P2), 4. Visual polish and release gate (P3), Brainarium UI/UX audit — 2026-08-26, Findings and recommendations, Implementation plan, P0 — correct before additional feature polish (+5 more)

### Community 67 - "vault-scanner.ts"
Cohesion: 0.07
Nodes (22): temporaryRoots, temporaryRoots, roots, temporaryRoots, documentKind(), IGNORED_DIRECTORY_NAMES, isIgnoredDirectory(), isSupportedVaultDocument() (+14 more)

### Community 68 - "VaultSnapshot"
Cohesion: 0.07
Nodes (39): createHttpApi(), Listener, ADR-0007, unavailable(), writeClipboard(), readServerConfig(), required(), ServerConfig (+31 more)

### Community 69 - "ADR-006: Safe MCP folder creation and source-derived graph queries"
Cohesion: 0.40
Nodes (4): ADR-006: Safe MCP folder creation and source-derived graph queries, Consequences, Context, Decision

### Community 70 - "ADR-002: First-party Rust vault link graph"
Cohesion: 0.13
Nodes (9): markdownFingerprint(), storedStateFor(), contexts, temporaryRoots, VaultContext, VaultContextListener, relativePath(), isVaultSessionState() (+1 more)

### Community 71 - "vault-watcher.ts"
Cohesion: 0.22
Nodes (8): ADR-0007, VaultContextOptions, isPathInside(), relativePathIn(), vaultForFile(), searchVault(), PendingDocumentOpen, VaultSearchResult

### Community 72 - "workspace-shortcuts.spec.ts"
Cohesion: 0.50
Nodes (4): fixturePdf, fixturePng, launch(), packagedExecutable()

### Community 74 - "@playwright/test"
Cohesion: 0.18
Nodes (10): Community Hubs (Navigation), Corpus Check, God Nodes (most connected - your core abstractions), Graph Freshness, Graph Report - brainarium  (2026-11-30), Import Cycles, Knowledge Gaps, Suggested Questions (+2 more)

### Community 79 - "Markdown showcase"
Cohesion: 0.14
Nodes (14): Block quote, Emphasis and inline, Fenced code, Fourth level, Headings, Horizontal rule, Image, Links (+6 more)

### Community 80 - "document-pdf-export.ts"
Cohesion: 0.17
Nodes (11): author, description, engines, node, pnpm, homepage, license, main (+3 more)

### Community 82 - "Run of show — 12 minutes"
Cohesion: 0.20
Nodes (10): 0. Before you start, 1. It is only a folder (1 min), 2. Reading, then editing (2 min), 3. Links are the structure (2 min), 4. Finding things (1 min), 5. Formats it reads without converting (3 min), 6. What changed while you were away (2 min), 7. Getting work back out (1 min) (+2 more)

### Community 83 - "VaultSnapshot"
Cohesion: 0.28
Nodes (5): executeFile, IndexerOutput, RustIndexerService, snapshot, validateGraph()

### Community 84 - "linux-sandbox-doctor.mjs"
Cohesion: 0.50
Nodes (6): diagnoseLinuxSandbox(), electronSandboxHelper(), isRootSetuidSandboxHelper(), require, runLinuxSandboxDoctor(), userNamespacesAvailable()

### Community 85 - "vault-pdf-reader.ts"
Cohesion: 0.43
Nodes (5): isPathInside(), isPdf(), readVaultPdfDocument(), VaultDocumentContent, VaultPdfContent

### Community 86 - "Inert by design"
Cohesion: 0.29
Nodes (7): A Mermaid block, A remote image, A script tag, An iframe, Inert by design, Raw HTML, Why this matters here

### Community 87 - "Node.js Security Audit Report"
Cohesion: 0.29
Nodes (6): Dependency audit results, Executive summary, Findings, Follow-up controls, Node.js Security Audit Report, Security controls verified

### Community 88 - "Contributor Covenant Code of Conduct"
Cohesion: 0.33
Nodes (5): Attribution, Contributor Covenant Code of Conduct, Enforcement, Our pledge, Our standards

### Community 89 - "The reading protocol"
Cohesion: 0.33
Nodes (6): Pacing, Related, The five lines, The reading protocol, Three passes, Where this gets abandoned

### Community 90 - "Figures"
Cohesion: 0.33
Nodes (6): A status mark, Attention, as a picture, Figures, The reader's mark, The shape of scaling, Why keep media in one place

### Community 91 - "Brainarium Electron vault UI"
Cohesion: 0.33
Nodes (5): Brainarium Electron vault UI, Handoff, Implement deliberately, Start with the boundary, Validate the real workflow

### Community 92 - "A folder that happens to be readable"
Cohesion: 0.40
Nodes (5): A folder that happens to be readable, Paper notes, Start here, The question this vault answers, This week

### Community 93 - "Brainarium lessons learned"
Cohesion: 0.40
Nodes (5): Brainarium lessons learned, Decisions that held up, Evidence, Patterns to reuse, Surprises worth remembering

### Community 94 - "Security policy"
Cohesion: 0.40
Nodes (4): Reporting a vulnerability, Scope, Security policy, Supported versions

### Community 95 - "Brainarium versioned release"
Cohesion: 0.40
Nodes (4): Brainarium versioned release, Commit and push, Establish the release scope, Validate in release order

### Community 96 - "Open questions"
Cohesion: 0.50
Nodes (4): Next, Open questions, Settled, for now, Still unanswered

### Community 97 - "ADR-007: Self-hosted, private-network web access to one vault"
Cohesion: 0.21
Nodes (8): ADR-007: Self-hosted, private-network web access to one vault, Consequences, Context, Decision, ADR-008: Cloud vaults on S3, served from one private Fargate task, Consequences, Context, Decision

### Community 98 - "Quick start"
Cohesion: 0.18
Nodes (11): 1. Tailnet policy, 2. EC2 instance, 3. Accounts, folders, and binaries, 4. brainarium-server, 5. Syncthing between the laptop and the host, 6. Backups, 7. Agents over MCP, Checks after setup (+3 more)

### Community 99 - "The Study Vault — a Brainarium demo"
Cohesion: 0.67
Nodes (3): Safe reset, The Study Vault — a Brainarium demo, What it covers

### Community 100 - "sigma"
Cohesion: 0.67
Nodes (3): sigma, sigma, SigmaGraphPreview()

### Community 131 - "changed-counts.test.ts"
Cohesion: 0.28
Nodes (6): changedCounts(), file(), tree, VaultTreeDirectory, VaultTreeFile, VaultTreeNode

### Community 132 - "webpack.server.config.js"
Cohesion: 0.29
Nodes (6): version, ADR-0007, path, rules, { version }, webpack

### Community 133 - "renderer/api.ts"
Cohesion: 0.33
Nodes (5): initialCapabilities, ADR-0007, Window, BrainariumApi, BrainariumCapabilities

### Community 134 - "changes-view.tsx"
Cohesion: 0.43
Nodes (3): ChangeRow(), ChangesView(), formatChangedAt()

### Community 135 - "parseSyncConflictCopy"
Cohesion: 0.50
Nodes (3): TreeNode(), parseSyncConflictCopy(), SyncConflictCopy

### Community 136 - "webpack.web.config.js"
Cohesion: 0.40
Nodes (4): HtmlWebpackPlugin, ADR-0007, path, renderer

### Community 137 - "brainarium-mcp-ro"
Cohesion: 0.50
Nodes (3): brainarium-mcp-ro script, BRAINARIUM_MCP_ALLOW_WRITE, BRAINARIUM_VAULT

### Community 138 - "brainarium-mcp-rw"
Cohesion: 0.50
Nodes (3): brainarium-mcp-rw script, BRAINARIUM_MCP_ALLOW_WRITE, BRAINARIUM_VAULT

## Knowledge Gaps
- **558 isolated node(s):** `brainarium-mcp-launcher`, `ADR-0007`, `{ MakerDeb }`, `{ MakerDMG }`, `{ MakerRpm }` (+553 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **58 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `dependencies` connect `dependencies` to `unified`, `document-pdf-export.ts`, `sigma`, `@codemirror/lang-markdown`, `@codemirror/state`, `@codemirror/view`, `electron-squirrel-startup`, `github-slugger`, `graphology`, `graphology-layout-forceatlas2`, `hast-util-sanitize`, `mdast-util-find-and-replace`, `pdfjs-dist`, `react`, `react-markdown`, `rehype-parse`, `rehype-raw`, `rehype-sanitize`, `rehype-stringify`, `remark-frontmatter`, `remark-gfm`, `remark-parse`, `remark-rehype`?**
  _High betweenness centrality (0.115) - this node is a cross-community bridge._
- **Why does `SigmaGraphPreview()` connect `sigma` to `@electron-forge/maker-squirrel`, `vault-watcher.ts`?**
  _High betweenness centrality (0.109) - this node is a cross-community bridge._
- **Why does `sigma` connect `sigma` to `dependencies`?**
  _High betweenness centrality (0.108) - this node is a cross-community bridge._
- **What connects `brainarium-mcp-launcher`, `ADR-0007`, `{ MakerDeb }` to the rest of the system?**
  _558 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Brainarium research notes` be split into smaller, more focused modules?**
  _Cohesion score 0.07407407407407407 - nodes in this community are weakly interconnected._
- **Should `Brainarium implementation plan` be split into smaller, more focused modules?**
  _Cohesion score 0.06666666666666667 - nodes in this community are weakly interconnected._
- **Should `Brainarium UX specification` be split into smaller, more focused modules?**
  _Cohesion score 0.08333333333333333 - nodes in this community are weakly interconnected._