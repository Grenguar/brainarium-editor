# ADR-008: Cloud vaults on S3, served from one private Fargate task

Status: accepted, 2026-11-30. Extends [ADR-007](007-self-hosted-private-web-access.md) and [ADR-003](003-external-rust-mcp.md).

## Context

ADR-007 serves one vault from a host the owner runs and leaves syncing to an external tool. The owner wants something closer to a personal Dropbox or Obsidian Sync:
- several vaults kept in their own S3 bucket;
- a browser client on every tailnet device, which picks a vault without a separate login;
- agents (Claude Code, Codex, Ollama-based clients, and the Hermes agent host) that reach the vaults over the network;
- desktop folders that sync with a cloud vault when the owner asks.

A server that has to stay up all the time and be maintained is what this tries to avoid, and the bill should stay in single-digit dollars.

Amazon S3 Files (GA 2026) exposes a versioned S3 bucket as an NFSv4.1 file system that Fargate tasks mount directly. File-system writes reach the bucket within about a minute, and S3-side changes appear in the file system within seconds. The vault code therefore keeps working on ordinary paths, and S3 stays the durable store.

## Decision

- **Storage.** One versioned, encrypted S3 bucket per installation, mounted at `/data` through S3 Files. Each non-hidden directory under `/data/vaults/` is one vault. Server application state lives under `/data/state/`, outside every vault. Nothing outside the stack writes the bucket directly.
- **Compute.** One ECS Fargate service with exactly one task on Graviton, on Spot by default and on demand when a parameter says so. The task runs three containers:
  - `tailscale`, a userspace-mode node tagged `tag:brainarium` that terminates HTTPS with `tailscale serve`;
  - `web`, the `brainarium-server` from ADR-007;
  - `mcp`, `brainarium-mcp` with a streamable HTTP transport.

  The task has no inbound security-group rules and no load balancer. `web` and `mcp` bind only to `127.0.0.1`.
- **Several vaults per server.** `brainarium-server` gets a vaults root (`BRAINARIUM_VAULTS_ROOT`). It lists its non-hidden, non-symlink child directories, can create a new one under strict name rules, and routes every API call and event stream through `/api/v/<vault>/…`. A vault name from a request is only ever looked up in the server's own listing and is never joined into a path. Each vault keeps its review and session state in its own data directory.
- **Identity.** Tailscale policy admits only the owner's devices and named agent hosts to `tag:brainarium:443`.
  - Browser, API and desktop-sync requests also need an allowlisted `Tailscale-User-Login` header, as in ADR-007.
  - The MCP accepts either an allowlisted login or a bearer token. Tokens are stored as SHA-256 hashes, each with a scope (`ro` or `rw`) and a vault list. Tagged nodes such as Hermes get no identity headers from Tailscale, so they always use a token.
- **MCP over HTTP.** stdio stays the default and the only local transport. `brainarium-mcp --http 127.0.0.1:<port>` serves the same tools at `/mcp/<vault>` (read-write, when the caller's grant allows it) and `/mcp/ro/<vault>` (read-only). All ADR-003 path, type, size and version rules apply per vault. There is still no delete, rename, shell or network tool.
- **Desktop folder sync.** The desktop app can link an open local folder to a cloud vault. A built-in sync engine reconciles local, last-synced and remote versions over the server's sync API:
  - a change on one side is copied to the other;
  - when both sides changed, both are kept and a Syncthing-style `*.sync-conflict-*` copy is created (OPN-10 already labels these);
  - a deletion propagates only when the other side is unchanged.

  Writes on both sides are version-checked. No AWS credentials ever reach a client.
- **Recovery.** Bucket versioning keeps noncurrent versions for 90 days. No role in the stack gets `s3:DeleteObjectVersion`.

## Consequences

- The vault on disk is still a folder of plain files, now backed by S3. There is no database, account system or proprietary format, and Markdown stays canonical.
- **Cost.** About $9 a month for Spot compute, the public IPv4 address Tailscale needs without a NAT gateway, and a few cents of S3 and S3 Files storage. A Spot interruption costs a minute or two of downtime. Data is not lost, because a save is acknowledged only after it reaches the file system.
- **Change detection.** NFS does not deliver change events across clients. The server relies on the watcher's periodic reconciliation, plus its own writes, to notice changes.
- **Concurrent writes.** The web and MCP containers write the same files over NFS. Both re-check the base version immediately before an atomic rename, which leaves only a small window for a lost update. Advisory locking is tracked as OPN-13.
- **Deletes.** How deletions propagate during folder sync, and whether there is a server-side Trash, are tracked as OPN-12 and OPN-11.
- **ADR-007 stays valid** for a single vault on a host the owner runs, with Syncthing. The Fargate deployment is the managed alternative.
