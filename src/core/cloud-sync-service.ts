import { createHash, randomUUID } from "node:crypto";
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import type {
  CloudLinkRequest,
  CloudSyncStatus,
} from "../shared/contracts/cloud-sync";
import { cloudOrigin, isSyncablePath } from "../shared/contracts/cloud-sync";
import { isValidVaultName } from "../shared/vault-names";
import {
  CloudOfflineError,
  CloudRequestError,
  CloudSyncClient,
} from "./cloud-sync-client";

export const CLOUD_UNREACHABLE_MESSAGE =
  "Brainarium cannot reach that server. Connect Tailscale on this Mac, then check the address.";
export const CLOUD_FORBIDDEN_MESSAGE =
  "This login is not allowed on that server. Ask its owner to add your Tailscale login.";

/** A failure to list a server's vaults, in words the person can act on. */
export const cloudListFailureMessage = (error: unknown): string => {
  if (error instanceof CloudOfflineError) return CLOUD_UNREACHABLE_MESSAGE;
  if (
    error instanceof CloudRequestError &&
    (error.status === 401 || error.status === 403)
  ) {
    return CLOUD_FORBIDDEN_MESSAGE;
  }
  if (error instanceof CloudRequestError) {
    return `The server could not list its vaults (${error.status}). ${error.message}`;
  }
  return error instanceof Error ? error.message : "That did not work.";
};
import {
  pathsToTransfer,
  type SyncBase,
  syncFolder,
  type SyncManifest,
} from "./cloud-sync-engine";
import { scanSyncManifest, VersionCache } from "./sync-files";

type CloudLink = {
  base: SyncBase;
  /** When a file last moved in either direction. */
  lastChangeAt?: string;
  lastSyncedAt?: string;
  origin: string;
  vault: string;
};

/** The base two sides agree on when nothing needs copying: each path's version. */
const agreedBase = (local: SyncManifest): SyncBase =>
  Object.fromEntries(
    [...local.values()]
      .filter((entry) => isSyncablePath(entry.path))
      .map((entry) => [entry.path, entry.version]),
  );

const sameBase = (left: SyncBase, right: SyncBase): boolean => {
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => left[key] === right[key])
  );
};

type LinkFile = { links: Record<string, CloudLink>; version: 1 };

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Seven base32 characters that name this installation in conflict copies. */
export const deviceIdFor = (seed: string): string => {
  const digest = createHash("sha256").update(seed).digest();
  return [...digest.subarray(0, 7)].map((byte) => BASE32[byte % 32]).join("");
};

export type CloudSyncServiceOptions = {
  clientFor?: (origin: string) => CloudSyncClient;
  /** Application data, never inside a vault. */
  dataDir: string;
  deviceId: string;
  /** Debounce for local edits before a sync starts. */
  debounceMs?: number;
  intervalMs?: number;
  onStatus: (root: string, status: CloudSyncStatus) => void;
  trash: (absolutePath: string) => Promise<void>;
};

type Runtime = {
  /** Cancels the pass in flight; set for each pass. */
  abort?: AbortController;
  cache: VersionCache;
  debounce?: NodeJS.Timeout;
  /** The cloud manifest last fetched, and its ETag for a cheap re-check. */
  remote?: { etag: string; manifest: SyncManifest };
  rerun: boolean;
  running?: Promise<void>;
  status: CloudSyncStatus;
};

/**
 * Keeps linked desktop folders in sync with their cloud vaults (ADR-008):
 * shortly after a local edit, on request, and on a periodic check. A check
 * that finds nothing to copy is silent: it compares a local scan with the
 * cloud manifest (a 304 when the cloud is unchanged) and never reports
 * "syncing". Links and their last agreed versions persist in the app's data
 * directory.
 */
export class CloudSyncService {
  private links: Record<string, CloudLink> = {};
  private loaded: Promise<void> | undefined;
  private readonly runtimes = new Map<string, Runtime>();
  private timer: NodeJS.Timeout | undefined;
  private writes: Promise<void> = Promise.resolve();

  constructor(private readonly options: CloudSyncServiceOptions) {}

  private get file(): string {
    return path.join(this.options.dataDir, "cloud-sync-links.json");
  }

  /** Loads links and starts the periodic sync. */
  async start(): Promise<void> {
    await this.load();
    this.timer ??= setInterval(() => {
      for (const root of Object.keys(this.links)) void this.syncNow(root);
    }, this.options.intervalMs ?? 60_000);
    this.timer.unref();
    for (const root of Object.keys(this.links)) void this.syncNow(root);
  }

  /** Checks every linked folder now, for example when the app comes forward. */
  checkAll(): void {
    for (const root of Object.keys(this.links)) void this.syncNow(root);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    for (const runtime of this.runtimes.values()) {
      clearTimeout(runtime.debounce);
    }
  }

  async status(root: string | undefined): Promise<CloudSyncStatus> {
    await this.load();
    if (!root || !this.links[root]) return { linked: false };
    return this.runtime(root).status;
  }

  /**
   * The server's vaults. Failures carry a message the person can act on:
   * an unreachable server usually means Tailscale is off on this Mac, and a
   * refusal means this tailnet login is not on the server's allowlist.
   */
  async listVaults(origin: string) {
    try {
      return await this.client(origin).listVaults();
    } catch (error) {
      throw new Error(cloudListFailureMessage(error), { cause: error });
    }
  }

  async link(
    root: string,
    request: CloudLinkRequest,
  ): Promise<CloudSyncStatus> {
    await this.load();
    const origin = cloudOrigin(request.origin);
    if (!origin || !isValidVaultName(request.vault)) {
      throw new Error("Choose a server address and a cloud vault name.");
    }
    const client = this.client(origin);
    if (request.create) {
      await client.createVault(request.vault);
    } else if (
      !(await client.listVaults()).some((vault) => vault.id === request.vault)
    ) {
      throw new Error("That cloud vault does not exist.");
    }
    this.links[root] = { base: {}, origin, vault: request.vault };
    this.runtimes.delete(root);
    await this.save();
    // The first pass can take minutes on a large folder. Start it without
    // waiting, so the panel shows progress and Stop syncing stays available.
    const runtime = this.runtime(root);
    void this.syncNow(root);
    return runtime.status;
  }

  async unlink(root: string): Promise<CloudSyncStatus> {
    await this.load();
    const runtime = this.runtimes.get(root);
    clearTimeout(runtime?.debounce);
    if (runtime) runtime.rerun = false;
    // Stop a pass in flight after the file it is on, instead of waiting for
    // the whole folder.
    runtime?.abort?.abort();
    await runtime?.running;
    delete this.links[root];
    this.runtimes.delete(root);
    await this.save();
    this.options.onStatus(root, { linked: false });
    return { linked: false };
  }

  /** A local file changed; sync soon, folding bursts of edits together. */
  localChanged(root: string): void {
    if (!this.links[root]) return;
    const runtime = this.runtime(root);
    clearTimeout(runtime.debounce);
    runtime.debounce = setTimeout(
      () => void this.syncNow(root),
      this.options.debounceMs ?? 2_000,
    );
  }

  /**
   * Runs one pass now, or one more right after the pass already running, and
   * resolves once the folder has caught up with that request.
   */
  async syncNow(root: string): Promise<CloudSyncStatus> {
    await this.load();
    if (!this.links[root]) return { linked: false };
    const runtime = this.runtime(root);
    if (runtime.running) runtime.rerun = true;
    else runtime.running = this.passes(root, runtime);
    await runtime.running;
    return this.links[root] ? runtime.status : { linked: false };
  }

  private async passes(root: string, runtime: Runtime): Promise<void> {
    try {
      do {
        runtime.rerun = false;
        await this.pass(root, runtime);
      } while (runtime.rerun && this.links[root]);
    } finally {
      runtime.running = undefined;
    }
  }

  private async pass(root: string, runtime: Runtime): Promise<void> {
    const link = this.links[root];
    if (!link) return;
    try {
      if (!(await stat(root)).isDirectory()) throw new Error("missing");
    } catch {
      this.setStatus(root, runtime, {
        message: "The local folder is missing.",
        state: "error",
      });
      return;
    }
    runtime.abort = new AbortController();
    try {
      const client = this.client(link.origin);
      const [local, reply] = await Promise.all([
        scanSyncManifest(root, runtime.cache),
        client.manifestIfChanged(link.vault, runtime.remote?.etag),
      ]);
      let remote: SyncManifest;
      if (reply.unchanged) {
        remote = runtime.remote!.manifest;
      } else {
        remote = reply.manifest;
        runtime.remote = reply.etag
          ? { etag: reply.etag, manifest: reply.manifest }
          : undefined;
      }
      if (this.links[root] !== link) return;

      const now = new Date().toISOString();
      if (pathsToTransfer(local, remote).length === 0) {
        // Both sides already agree: record it without a visible pass.
        const base = agreedBase(local);
        link.lastSyncedAt = now;
        if (!sameBase(base, link.base)) {
          link.base = base;
          await this.save();
        }
        this.setStatus(root, runtime, {
          lastSyncedAt: now,
          message: undefined,
          progress: undefined,
          state: "idle",
        });
        return;
      }

      this.setStatus(root, runtime, { message: undefined, state: "syncing" });
      const outcome = await syncFolder({
        base: link.base,
        client,
        deviceId: this.options.deviceId,
        localManifest: local,
        localRoot: root,
        onProgress: (progress) =>
          this.setStatus(root, runtime, { progress, state: "syncing" }),
        remoteManifest: remote,
        signal: runtime.abort.signal,
        trash: this.options.trash,
        vault: link.vault,
      });
      // The pass changed the cloud; fetch its manifest in full next time.
      runtime.remote = undefined;
      // The link may have been removed while the pass ran.
      if (this.links[root] !== link) return;
      link.base = outcome.base;
      link.lastSyncedAt = new Date().toISOString();
      if (outcome.changed > 0) link.lastChangeAt = link.lastSyncedAt;
      await this.save();
      this.setStatus(root, runtime, {
        conflicts: outcome.conflicts.length,
        lastChangeAt: link.lastChangeAt,
        lastSyncedAt: link.lastSyncedAt,
        message:
          outcome.failures.length > 0
            ? `${outcome.failures.length} file(s) could not be synced.`
            : undefined,
        progress: undefined,
        state: "idle",
      });
    } catch (error) {
      runtime.remote = undefined;
      this.setStatus(root, runtime, {
        message:
          error instanceof CloudOfflineError
            ? "The cloud server is unreachable. Is Tailscale connected?"
            : error instanceof Error
              ? error.message
              : "Sync failed.",
        progress: undefined,
        state: error instanceof CloudOfflineError ? "offline" : "error",
      });
    }
  }

  private setStatus(
    root: string,
    runtime: Runtime,
    update: Partial<Extract<CloudSyncStatus, { linked: true }>>,
  ): void {
    const link = this.links[root];
    if (!link) return;
    const previous = runtime.status.linked ? runtime.status : undefined;
    runtime.status = {
      conflicts: update.conflicts ?? previous?.conflicts ?? 0,
      lastChangeAt: update.lastChangeAt ?? link.lastChangeAt,
      lastSyncedAt: update.lastSyncedAt ?? link.lastSyncedAt,
      linked: true,
      message: "message" in update ? update.message : previous?.message,
      origin: link.origin,
      progress: "progress" in update ? update.progress : previous?.progress,
      state: update.state ?? previous?.state ?? "idle",
      vault: link.vault,
    };
    this.options.onStatus(root, runtime.status);
  }

  private runtime(root: string): Runtime {
    let runtime = this.runtimes.get(root);
    if (!runtime) {
      const link = this.links[root];
      runtime = {
        cache: new VersionCache(),
        rerun: false,
        status: link
          ? {
              conflicts: 0,
              lastChangeAt: link.lastChangeAt,
              lastSyncedAt: link.lastSyncedAt,
              linked: true,
              origin: link.origin,
              state: "idle",
              vault: link.vault,
            }
          : { linked: false },
      };
      this.runtimes.set(root, runtime);
    }
    return runtime;
  }

  private client(origin: string): CloudSyncClient {
    const valid = cloudOrigin(origin);
    if (!valid) throw new Error("That server address is not allowed.");
    return this.options.clientFor?.(valid) ?? new CloudSyncClient(valid);
  }

  private load(): Promise<void> {
    this.loaded ??= (async () => {
      try {
        const stored = JSON.parse(
          await readFile(this.file, "utf8"),
        ) as LinkFile;
        if (stored.version === 1 && stored.links) this.links = stored.links;
      } catch {
        this.links = {};
      }
    })();
    return this.loaded;
  }

  private save(): Promise<void> {
    const snapshot: LinkFile = { links: this.links, version: 1 };
    this.writes = this.writes
      .catch(() => undefined)
      .then(async () => {
        const temporary = `${this.file}.${randomUUID()}.tmp`;
        await writeFile(temporary, JSON.stringify(snapshot), "utf8");
        await rename(temporary, this.file);
      });
    return this.writes;
  }
}
