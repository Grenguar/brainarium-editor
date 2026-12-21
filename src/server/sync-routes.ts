import { createHash } from "node:crypto";
import type http from "node:http";

import {
  deleteSyncFile,
  readSyncFile,
  scanSyncManifest,
  SyncPathError,
  VersionCache,
  writeSyncFile,
} from "../core/sync-files";
import { SYNC_MAX_FILE_BYTES } from "../shared/contracts/cloud-sync";

/** What a sync route answers; the server turns it into a response. */
export type SyncReply =
  | { etag?: string; json: unknown; status: number }
  | { etag: string; status: 304 }
  | { bytes: Uint8Array; status: 200; version: string };

/**
 * A strong ETag for a manifest: it changes exactly when a path or a version
 * does, so an unchanged vault answers 304 and the desktop app skips the pass.
 */
export const manifestEtag = (
  entries: readonly { path: string; version: string }[],
): string => {
  const hash = createHash("sha256");
  for (const entry of [...entries].sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
  )) {
    hash.update(`${entry.path}\u0000${entry.version}\n`);
  }
  return `"${hash.digest("hex")}"`;
};

const VERSION = /^[0-9a-f]{64}$/;

const readRawBody = async (
  request: http.IncomingMessage,
): Promise<Uint8Array | undefined> => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > SYNC_MAX_FILE_BYTES) return undefined;
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
};

/** `base=none` or a version; anything else is not a valid precondition. */
const baseFrom = (value: string | null): string | null | undefined => {
  if (value === "none") return null;
  return value && VERSION.test(value) ? value : undefined;
};

/**
 * The desktop folder-sync API for one vault (ADR-008):
 * `GET sync/manifest`, and `GET`, `PUT`, `DELETE sync/file?path=&base=`.
 * The caller has already authorized the request and resolved `root` from the
 * server's own vault listing.
 */
export class SyncRoutes {
  private readonly caches = new Map<string, VersionCache>();

  async handle(
    request: http.IncomingMessage,
    root: string,
    action: string,
    query: URLSearchParams,
  ): Promise<SyncReply> {
    try {
      return await this.route(request, root, action, query);
    } catch (error) {
      if (error instanceof SyncPathError) {
        return { json: { error: error.message }, status: 400 };
      }
      throw error;
    }
  }

  private async route(
    request: http.IncomingMessage,
    root: string,
    action: string,
    query: URLSearchParams,
  ): Promise<SyncReply> {
    if (action === "manifest" && request.method === "GET") {
      let cache = this.caches.get(root);
      if (!cache) {
        cache = new VersionCache();
        this.caches.set(root, cache);
      }
      const entries = [...(await scanSyncManifest(root, cache)).values()];
      const etag = manifestEtag(entries);
      if (request.headers["if-none-match"] === etag) {
        return { etag, status: 304 };
      }
      return { etag, json: { result: entries }, status: 200 };
    }
    if (action !== "file") {
      return { json: { error: "Not found." }, status: 404 };
    }

    const relativePath = query.get("path") ?? "";
    if (request.method === "GET") {
      const file = await readSyncFile(root, relativePath);
      return file
        ? { bytes: file.bytes, status: 200, version: file.version }
        : { json: { error: "Not found." }, status: 404 };
    }

    const base = baseFrom(query.get("base"));
    if (base === undefined) {
      return { json: { error: "Give a base version." }, status: 400 };
    }
    if (request.method === "PUT") {
      const bytes = await readRawBody(request);
      if (!bytes) return { json: { error: "File too large." }, status: 413 };
      const result = await writeSyncFile(root, relativePath, bytes, base);
      return result.status === "written"
        ? { json: { result: { version: result.version } }, status: 200 }
        : { json: { current: result.current, error: "Changed." }, status: 409 };
    }
    if (request.method === "DELETE" && base !== null) {
      const result = await deleteSyncFile(root, relativePath, base);
      return result.status === "deleted"
        ? { json: { result: {} }, status: 200 }
        : { json: { current: result.current, error: "Changed." }, status: 409 };
    }
    return { json: { error: "Method not allowed." }, status: 405 };
  }
}
