import {
  DESKTOP_CLIENT_HEADER_VALUE,
  SYNC_VERSION_HEADER,
  syncFilePath,
  syncManifestPath,
  type SyncManifestEntry,
  type SyncWriteResult,
} from "../shared/contracts/cloud-sync";
import { WEB_CLIENT_HEADER, WEB_VAULTS_PATH } from "../shared/contracts/web";
import type { RecentVault } from "../shared/contracts/vault";
import { decodeWire, encodeWire } from "../shared/wire";

/** The server could not be reached: offline, asleep, or off the tailnet. */
export class CloudOfflineError extends Error {}

/** The server answered with an error the sync cannot work around. */
export class CloudRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type Fetch = typeof fetch;

/**
 * The desktop side of the folder-sync API (ADR-008). Identity comes from the
 * tailnet: `tailscale serve` vouches for this device, so requests carry only
 * the desktop marker header and never a credential of their own.
 */
export class CloudSyncClient {
  constructor(
    private readonly origin: string,
    private readonly fetchImpl: Fetch = fetch,
    /** Extra headers, for tests that stand in for the identity proxy. */
    private readonly extraHeaders: Record<string, string> = {},
  ) {}

  listVaults(): Promise<RecentVault[]> {
    return this.json<RecentVault[]>(WEB_VAULTS_PATH, { method: "GET" });
  }

  createVault(name: string): Promise<RecentVault> {
    return this.json<RecentVault>(WEB_VAULTS_PATH, {
      body: encodeWire({ args: [name] }),
      method: "POST",
    });
  }

  async manifest(vault: string): Promise<Map<string, SyncManifestEntry>> {
    const reply = await this.manifestIfChanged(vault);
    if (reply.unchanged) throw new CloudRequestError(304, "Not modified.");
    return reply.manifest;
  }

  /**
   * The cloud manifest, unless it still matches `etag`: the server then
   * answers 304 with no body, so checking an unchanged vault costs one small
   * request. Servers without ETag support always send the manifest.
   */
  async manifestIfChanged(
    vault: string,
    etag?: string,
  ): Promise<
    | { unchanged: true }
    | {
        etag?: string;
        manifest: Map<string, SyncManifestEntry>;
        unchanged: false;
      }
  > {
    const response = await this.request(
      syncManifestPath(vault),
      { method: "GET" },
      etag ? { "if-none-match": etag } : {},
    );
    if (etag && response.status === 304) return { unchanged: true };
    if (!response.ok) throw await this.failure(response);
    const entries = (
      decodeWire(await response.text()) as { result: SyncManifestEntry[] }
    ).result;
    return {
      etag: response.headers.get("etag") ?? undefined,
      manifest: new Map(entries.map((entry) => [entry.path, entry])),
      unchanged: false,
    };
  }

  async download(
    vault: string,
    relativePath: string,
  ): Promise<{ bytes: Uint8Array; version: string } | undefined> {
    const response = await this.request(syncFilePath(vault, relativePath), {
      method: "GET",
    });
    if (response.status === 404) return undefined;
    if (!response.ok) throw await this.failure(response);
    return {
      bytes: new Uint8Array(await response.arrayBuffer()),
      version: response.headers.get(SYNC_VERSION_HEADER) ?? "",
    };
  }

  upload(
    vault: string,
    relativePath: string,
    bytes: Uint8Array,
    base: string | null,
  ): Promise<SyncWriteResult> {
    return this.precondition(
      `${syncFilePath(vault, relativePath)}&base=${base ?? "none"}`,
      { body: new Uint8Array(bytes), method: "PUT" },
      (result: { version: string }) => ({
        status: "written",
        version: result.version,
      }),
    );
  }

  remove(
    vault: string,
    relativePath: string,
    base: string,
  ): Promise<SyncWriteResult> {
    return this.precondition(
      `${syncFilePath(vault, relativePath)}&base=${base}`,
      { method: "DELETE" },
      () => ({ status: "written", version: "" }),
    );
  }

  private async precondition<T>(
    path: string,
    init: RequestInit,
    written: (result: T) => SyncWriteResult,
  ): Promise<SyncWriteResult> {
    const response = await this.request(path, init);
    const body = decodeWire(await response.text()) as {
      current?: string | null;
      error?: string;
      result?: T;
    };
    if (response.status === 409) {
      return { current: body.current ?? null, status: "conflict" };
    }
    if (!response.ok) {
      throw new CloudRequestError(response.status, body.error ?? "Failed.");
    }
    return written(body.result as T);
  }

  private async json<T>(path: string, init: RequestInit): Promise<T> {
    const response = await this.request(path, init);
    if (!response.ok) throw await this.failure(response);
    return (decodeWire(await response.text()) as { result: T }).result;
  }

  private async request(
    path: string,
    init: RequestInit,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    try {
      return await this.fetchImpl(`${this.origin}${path}`, {
        ...init,
        headers: {
          "content-type":
            init.method === "PUT"
              ? "application/octet-stream"
              : "application/json",
          [WEB_CLIENT_HEADER]: DESKTOP_CLIENT_HEADER_VALUE,
          ...headers,
          ...this.extraHeaders,
        },
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      throw new CloudOfflineError(
        error instanceof Error ? error.message : "The server is unreachable.",
      );
    }
  }

  private async failure(response: Response): Promise<CloudRequestError> {
    let message = `The server answered ${response.status}.`;
    try {
      const body = decodeWire(await response.text()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // Not JSON; keep the status message.
    }
    return new CloudRequestError(response.status, message);
  }
}
