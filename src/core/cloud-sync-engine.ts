import { isSyncablePath } from "../shared/contracts/cloud-sync";
import { syncConflictCopyPath } from "../shared/sync-conflict";
import {
  CloudOfflineError,
  CloudRequestError,
  type CloudSyncClient,
} from "./cloud-sync-client";
import type { SyncManifestEntry } from "../shared/contracts/cloud-sync";
import {
  deleteSyncFile,
  readSyncFile,
  scanSyncManifest,
  SyncPathError,
  VersionCache,
  writeSyncFile,
} from "./sync-files";

export type SyncManifest = Map<string, SyncManifestEntry>;

/** The version each path had when both sides last agreed. */
export type SyncBase = Record<string, string>;

export type SyncFolderOptions = {
  base: SyncBase;
  client: CloudSyncClient;
  /** Seven base32 characters naming this device in conflict copies. */
  deviceId: string;
  localCache?: VersionCache;
  localRoot: string;
  /** A local scan the caller already made; scanned here when absent. */
  localManifest?: SyncManifest;
  now?: () => Date;
  /** Reports files settled out of those that differ, as the pass goes. */
  onProgress?: (progress: { done: number; total: number }) => void;
  /** The cloud manifest the caller already fetched; fetched here when absent. */
  remoteManifest?: SyncManifest;
  /** Stops the pass before its next file; finished files keep their result. */
  signal?: AbortSignal;
  /** Removes a local file the cloud deleted; the desktop app uses the OS Trash. */
  trash: (absolutePath: string) => Promise<void>;
  vault: string;
};

export type SyncOutcome = {
  base: SyncBase;
  /** Conflict copies written by this pass. */
  conflicts: string[];
  /** Files copied or removed in either direction. */
  changed: number;
  /** Paths that failed for a reason other than being offline. */
  failures: string[];
};

/**
 * The syncable paths whose local and cloud copies differ: the files a pass
 * would copy, remove, or keep both of. Empty means there is nothing to do.
 */
export const pathsToTransfer = (
  local: SyncManifest,
  remote: SyncManifest,
): string[] =>
  [...new Set([...local.keys(), ...remote.keys()])]
    .filter(
      (relativePath) =>
        isSyncablePath(relativePath) &&
        local.get(relativePath)?.version !== remote.get(relativePath)?.version,
    )
    .sort();

/**
 * One pass of desktop folder sync (ADR-008), a three-way comparison of the
 * local folder, the cloud vault, and the last agreed versions:
 *
 * - A file changed on one side only is copied to the other.
 * - A deletion propagates only when the other side still has the last agreed
 *   version; an edit wins over a concurrent delete (OPN-12).
 * - A file changed on both sides keeps the cloud version at its path and the
 *   local text in a `*.sync-conflict-*` copy, which is then uploaded too.
 *
 * Every write on either side is conditional on the version this pass saw, so
 * an edit that lands mid-pass is never overwritten; it is settled next pass.
 */
export async function syncFolder(
  options: SyncFolderOptions,
): Promise<SyncOutcome> {
  const { client, localRoot, vault } = options;
  const now = options.now ?? (() => new Date());
  const [local, remote] = await Promise.all([
    options.localManifest ?? scanSyncManifest(localRoot, options.localCache),
    options.remoteManifest ?? client.manifest(vault),
  ]);
  const total = pathsToTransfer(local, remote).length;
  let done = 0;
  if (total > 0) options.onProgress?.({ done, total });
  const base: SyncBase = { ...options.base };
  const outcome: SyncOutcome = {
    base,
    changed: 0,
    conflicts: [],
    failures: [],
  };

  const upload = async (
    relativePath: string,
    remoteVersion: string | null,
  ): Promise<void> => {
    const file = await readSyncFile(localRoot, relativePath);
    if (!file) return;
    const result = await client.upload(
      vault,
      relativePath,
      file.bytes,
      remoteVersion,
    );
    if (result.status === "written") {
      base[relativePath] = result.version;
      outcome.changed += 1;
    }
  };

  const download = async (
    relativePath: string,
    localVersion: string | null,
  ): Promise<void> => {
    const file = await client.download(vault, relativePath);
    if (!file) return;
    const result = await writeSyncFile(
      localRoot,
      relativePath,
      file.bytes,
      localVersion,
    );
    if (result.status === "written") {
      base[relativePath] = result.version;
      outcome.changed += 1;
    }
  };

  const paths = new Set([
    ...local.keys(),
    ...remote.keys(),
    ...Object.keys(base),
  ]);
  for (const relativePath of [...paths].sort()) {
    if (options.signal?.aborted) break;
    if (!isSyncablePath(relativePath)) {
      // Excluded by the sync rules (for example inside node_modules, or a
      // file kind Brainarium does not show). Stop tracking it without
      // touching either copy, so narrowing the rules never deletes anything.
      delete base[relativePath];
      continue;
    }
    const localVersion = local.get(relativePath)?.version;
    const remoteVersion = remote.get(relativePath)?.version;
    const baseVersion = base[relativePath];
    const differs = localVersion !== remoteVersion;
    try {
      if (localVersion === remoteVersion) {
        if (localVersion === undefined) delete base[relativePath];
        else base[relativePath] = localVersion;
      } else if (remoteVersion === baseVersion) {
        // Only the local copy changed.
        if (localVersion === undefined) {
          const result = await client.remove(
            vault,
            relativePath,
            remoteVersion!,
          );
          if (result.status === "written") {
            delete base[relativePath];
            outcome.changed += 1;
          }
        } else {
          await upload(relativePath, remoteVersion ?? null);
        }
      } else if (localVersion === baseVersion) {
        // Only the cloud copy changed.
        if (remoteVersion === undefined) {
          const result = await deleteSyncFile(
            localRoot,
            relativePath,
            localVersion!,
            options.trash,
          );
          if (result.status === "deleted") {
            delete base[relativePath];
            outcome.changed += 1;
          }
        } else {
          await download(relativePath, localVersion ?? null);
        }
      } else if (remoteVersion === undefined) {
        // Edited here, deleted in the cloud: the edit wins.
        await upload(relativePath, null);
      } else if (localVersion === undefined) {
        // Deleted here, edited in the cloud: the edit wins.
        await download(relativePath, null);
      } else {
        await keepBoth(relativePath, localVersion);
      }
    } catch (error) {
      if (error instanceof CloudOfflineError) throw error;
      if (
        !(error instanceof CloudRequestError) &&
        !(error instanceof SyncPathError)
      ) {
        throw error;
      }
      outcome.failures.push(relativePath);
    }
    if (differs) {
      done += 1;
      options.onProgress?.({ done, total });
    }
  }
  return outcome;

  async function keepBoth(
    relativePath: string,
    localVersion: string,
  ): Promise<void> {
    const mine = await readSyncFile(localRoot, relativePath);
    if (!mine || mine.version !== localVersion) return;
    const copyPath = syncConflictCopyPath(
      relativePath,
      now(),
      options.deviceId,
    );
    const saved = await writeSyncFile(localRoot, copyPath, mine.bytes, null);
    if (saved.status !== "written") return;
    outcome.conflicts.push(copyPath);
    await download(relativePath, localVersion);
    await upload(copyPath, null);
  }
}
