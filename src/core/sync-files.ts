import { createHash, randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

import {
  isSyncableDirectoryPath,
  isSyncablePath,
  SYNC_MAX_FILE_BYTES,
  type SyncManifestEntry,
  type SyncWriteResult,
} from "../shared/contracts/cloud-sync";

/**
 * The file operations both ends of folder sync run on their own copy of a
 * vault (ADR-008): the server on the cloud vault, the desktop app on the
 * linked folder. Every path is vault-relative, checked with `isSyncablePath`,
 * and resolved without following symlinks, so sync can never reach outside
 * the folder or into hidden state.
 */

export const versionOf = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");

type CachedVersion = { mtimeMs: number; size: number; version: string };

/** Remembers versions by modification time and size, so a rescan only hashes changed files. */
export class VersionCache {
  private readonly entries = new Map<string, CachedVersion>();

  async versionOf(
    absolutePath: string,
    mtimeMs: number,
    size: number,
  ): Promise<string> {
    const cached = this.entries.get(absolutePath);
    if (cached && cached.mtimeMs === mtimeMs && cached.size === size) {
      return cached.version;
    }
    const version = versionOf(await readFile(absolutePath));
    this.entries.set(absolutePath, { mtimeMs, size, version });
    return version;
  }
}

/** Every syncable regular file under `root`, by vault-relative path. */
export async function scanSyncManifest(
  root: string,
  cache = new VersionCache(),
): Promise<Map<string, SyncManifestEntry>> {
  const manifest = new Map<string, SyncManifestEntry>();
  const walk = async (directory: string, prefix: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
      const absolutePath = path.join(directory, entry.name);
      // Dirents never follow symlinks, so links are skipped outright.
      if (entry.isDirectory()) {
        if (isSyncableDirectoryPath(relativePath)) {
          await walk(absolutePath, relativePath);
        }
      } else if (entry.isFile() && isSyncablePath(relativePath)) {
        try {
          const stats = await lstat(absolutePath);
          if (stats.size > SYNC_MAX_FILE_BYTES) continue;
          manifest.set(relativePath, {
            path: relativePath,
            size: stats.size,
            version: await cache.versionOf(
              absolutePath,
              stats.mtimeMs,
              stats.size,
            ),
          });
        } catch {
          // Removed mid-scan; the next pass settles it.
        }
      }
    }
  };
  await walk(root, "");
  return manifest;
}

export class SyncPathError extends Error {
  constructor() {
    super("That path cannot be synced.");
  }
}

/**
 * The absolute path for `relativePath`, after checking that no existing
 * component is a symlink or a non-directory parent.
 */
async function resolveSyncPath(
  root: string,
  relativePath: string,
): Promise<string> {
  if (!isSyncablePath(relativePath)) throw new SyncPathError();
  const segments = relativePath.split("/");
  let current = root;
  for (const [index, segment] of segments.entries()) {
    current = path.join(current, segment);
    const isLast = index === segments.length - 1;
    try {
      const stats = await lstat(current);
      if (stats.isSymbolicLink()) throw new SyncPathError();
      if (!isLast && !stats.isDirectory()) throw new SyncPathError();
      if (isLast && !stats.isFile()) throw new SyncPathError();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") break;
      throw error;
    }
  }
  return path.join(root, ...segments);
}

const currentVersion = async (absolutePath: string): Promise<string | null> => {
  try {
    return versionOf(await readFile(absolutePath));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
};

/** One write at a time per file, within this process. */
const fileQueues = new Map<string, Promise<unknown>>();

const serialized = <T>(key: string, work: () => Promise<T>): Promise<T> => {
  const previous = fileQueues.get(key) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(work);
  fileQueues.set(key, next);
  const settle = (): void => {
    if (fileQueues.get(key) === next) fileQueues.delete(key);
  };
  next.then(settle, settle);
  return next;
};

export async function readSyncFile(
  root: string,
  relativePath: string,
): Promise<{ bytes: Uint8Array; version: string } | undefined> {
  const absolutePath = await resolveSyncPath(root, relativePath);
  try {
    const bytes = await readFile(absolutePath);
    return { bytes, version: versionOf(bytes) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

/**
 * Writes `bytes` only if the file is still at `baseVersion` (`null`: only if
 * it does not exist). The version is checked again just before an atomic
 * rename, so a concurrent writer is reported as a conflict, not overwritten.
 */
export function writeSyncFile(
  root: string,
  relativePath: string,
  bytes: Uint8Array,
  baseVersion: string | null,
): Promise<SyncWriteResult> {
  if (bytes.byteLength > SYNC_MAX_FILE_BYTES) {
    return Promise.reject(new SyncPathError());
  }
  return serialized(`${root}\u0000${relativePath}`, async () => {
    const absolutePath = await resolveSyncPath(root, relativePath);
    const before = await currentVersion(absolutePath);
    if (before !== baseVersion) return { current: before, status: "conflict" };

    await mkdirInside(root, path.dirname(relativePath));
    const temporaryPath = path.join(
      path.dirname(absolutePath),
      `.${path.basename(absolutePath)}.${randomUUID()}.sync-tmp`,
    );
    await writeFile(temporaryPath, bytes, { flag: "wx" });
    try {
      const latest = await currentVersion(absolutePath);
      if (latest !== baseVersion) {
        return { current: latest, status: "conflict" } as const;
      }
      await rename(temporaryPath, absolutePath);
    } finally {
      await rm(temporaryPath, { force: true });
    }
    return { status: "written", version: versionOf(bytes) } as const;
  });
}

/** Removes the file only if it is still at `baseVersion`. */
export function deleteSyncFile(
  root: string,
  relativePath: string,
  baseVersion: string,
  remove: (absolutePath: string) => Promise<void> = (absolutePath) =>
    rm(absolutePath),
): Promise<
  { status: "deleted" } | { current: string | null; status: "conflict" }
> {
  return serialized(`${root}\u0000${relativePath}`, async () => {
    const absolutePath = await resolveSyncPath(root, relativePath);
    const before = await currentVersion(absolutePath);
    if (before !== baseVersion) return { current: before, status: "conflict" };
    await remove(absolutePath);
    return { status: "deleted" } as const;
  });
}

/** Creates each missing parent, refusing to pass through a symlink. */
async function mkdirInside(root: string, relativeDirectory: string) {
  if (relativeDirectory === "." || relativeDirectory === "") return;
  let current = root;
  for (const segment of relativeDirectory.split("/")) {
    current = path.join(current, segment);
    try {
      const stats = await lstat(current);
      if (!stats.isDirectory() || stats.isSymbolicLink()) {
        throw new SyncPathError();
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      await mkdir(current).catch((mkdirError: NodeJS.ErrnoException) => {
        if (mkdirError.code !== "EEXIST") throw mkdirError;
      });
    }
  }
}
