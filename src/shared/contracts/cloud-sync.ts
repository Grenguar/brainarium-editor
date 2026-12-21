import { documentKindForName, IGNORED_DIRECTORY_NAMES } from "../documents";
import { isValidVaultName } from "../vault-names";
import { webVaultPath } from "./web";

/**
 * Desktop folder sync with a cloud vault (ADR-008). The desktop app talks to
 * `brainarium-server` over the tailnet; it never holds AWS credentials.
 */

/** `X-Brainarium-Client` for requests from the desktop app, which send no Origin. */
export const DESKTOP_CLIENT_HEADER_VALUE = "desktop";

/** Carries a file's SHA-256 version on sync downloads. */
export const SYNC_VERSION_HEADER = "x-brainarium-version";

/** Files above this are left out of sync on both sides. */
export const SYNC_MAX_FILE_BYTES = 25 * 1024 * 1024;

export type SyncManifestEntry = {
  path: string;
  size: number;
  /** SHA-256 of the file's bytes, the same version the editor and MCP use. */
  version: string;
};

export type SyncWriteResult =
  | { status: "written"; version: string }
  | { status: "conflict"; current: string | null };

export const syncManifestPath = (vault: string): string =>
  `${webVaultPath(vault)}/sync/manifest`;

export const syncFilePath = (vault: string, relativePath: string): string =>
  `${webVaultPath(vault)}/sync/file?path=${encodeURIComponent(relativePath)}`;

/**
 * Whether a vault-relative directory can hold synced files: every segment is
 * one visible component (no dot directories or `.brainarium`), and none is a
 * directory the vault ignores, such as `node_modules`.
 */
export const isSyncableDirectoryPath = (relativePath: string): boolean =>
  relativePath.length > 0 &&
  relativePath
    .split("/")
    .every(
      (segment) =>
        isValidVaultName(segment) && !IGNORED_DIRECTORY_NAMES.has(segment),
    );

/**
 * Whether a vault-relative file takes part in sync: it sits in a syncable
 * directory, is itself one visible component, and is a file Brainarium shows
 * (a supported document, PDF, or image). Source code, build output, and other
 * files stay on the device they were made on.
 */
export const isSyncablePath = (relativePath: string): boolean => {
  const slash = relativePath.lastIndexOf("/");
  const name = relativePath.slice(slash + 1);
  return (
    (slash === -1 || isSyncableDirectoryPath(relativePath.slice(0, slash))) &&
    isValidVaultName(name) &&
    documentKindForName(name) !== undefined
  );
};

export type CloudSyncState = "idle" | "syncing" | "offline" | "error";

export type CloudSyncStatus =
  | { linked: false }
  | {
      linked: true;
      /** Files saved as `*.sync-conflict-*` copies in the most recent sync. */
      conflicts: number;
      /** When a file last moved in either direction. */
      lastChangeAt?: string;
      /** When both sides were last confirmed to agree. */
      lastSyncedAt?: string;
      message?: string;
      origin: string;
      /** Files settled so far in a pass that copies or removes files. */
      progress?: { done: number; total: number };
      state: CloudSyncState;
      vault: string;
    };

export type CloudLinkRequest = {
  /** Create the cloud vault first, under this name. */
  create: boolean;
  origin: string;
  vault: string;
};

export const isCloudLinkRequest = (
  value: unknown,
): value is CloudLinkRequest => {
  if (!value || typeof value !== "object") return false;
  const request = value as Record<string, unknown>;
  return (
    typeof request.create === "boolean" &&
    typeof request.origin === "string" &&
    typeof request.vault === "string" &&
    isValidVaultName(request.vault)
  );
};

/**
 * The server origin a user typed, normalized, if it is one the desktop app
 * may contact: HTTPS anywhere (in practice a `*.ts.net` name), or plain HTTP
 * only on this machine for local testing.
 */
export const cloudOrigin = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value.trim());
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
      return undefined;
    }
    if (url.username || url.password) return undefined;
    return url.origin;
  } catch {
    return undefined;
  }
};
