# ADR-007: Self-hosted, private-network web access to one vault

Status: accepted, 2026-11-30.

## Context

The vault owner wants to read and edit the same vault from a laptop, an always-on host (a small cloud instance first, a Mac mini later), a tablet, and a phone, while agents keep writing through `brainarium-mcp`. Brainarium is a desktop application, and v1 excluded web and mobile apps, accounts, and hosted storage. iOS cannot run the Electron app, and mobile file-sync clients for an arbitrary folder are unreliable, so a thin browser client is the practical way to reach the vault from a phone.

The renderer already talks to the main process only through a typed preload API, the vault services in `src/main/vault/` depend on Node rather than Electron, and both the app and the MCP protect writes with the same SHA-256 base version. Those boundaries make a second transport cheap; the risk is security, not mechanics.

## Decision

Add `brainarium-server`, an optional headless Node process that serves the existing renderer as a web bundle and exposes the same typed API over HTTP, with Server-Sent Events for vault and graph changes.

- One process serves exactly one canonical vault named by `BRAINARIUM_VAULT`, mirroring the MCP. Clients cannot choose, list, or switch roots.
- The server binds only to `127.0.0.1`. Remote devices reach it solely through a private overlay network's authenticated reverse proxy (Tailscale `serve`); public exposure, including Tailscale Funnel, is out of scope.
- Every request must carry the proxy's verified identity header (`Tailscale-User-Login`) naming an allowlisted login. State-changing requests must also match the configured public origin and carry a client marker header.
- The web client never receives absolute filesystem paths. Capabilities that need a host OS integration (vault chooser, Trash, PDF export, native image import, Finder open) are reported as unavailable and hidden rather than emulated.
- Markdown on disk remains canonical. The server adds no account system, database, proprietary vault format, or real-time merge; concurrent edits use the existing base-version conflict flow.
- Devices that need offline access, such as a laptop running the desktop app, use an external file-sync tool between ordinary folders. Brainarium does not implement sync.

## Consequences

- The Electron-free vault logic moves behind a shared core (`VaultContext`) used by both the Electron main process and the server; `electron` imports are forbidden there.
- The renderer obtains its API through one adapter that is either the preload bridge or an HTTP client, and it hides actions by reported capability.
- The PRD non-goal narrows to hosted, multi-user, or publicly reachable services and accounts. A self-hosted, single-owner, private-network server is in scope.
- A process on the host that can reach the loopback port could forge the identity header. The deployment guidance therefore assumes a single-owner host and keeps the port loopback-only.
- External sync tools produce conflict copies such as `note.sync-conflict-…md`. How Brainarium presents them is tracked as OPN-10.
- Web Trash on a Linux host is unresolved and tracked as OPN-11.
