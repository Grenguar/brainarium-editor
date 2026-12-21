import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";

import type { VaultContext } from "../core/vault-context";
import { isPathInside } from "../main/security/vault-paths";
import {
  isWebRpcMethod,
  WEB_APP_INFO_PATH,
  WEB_CLIENT_HEADER,
  WEB_CLIENT_HEADER_VALUE,
  WEB_GRAPH_CHANGED_EVENT,
  WEB_VAULT_CHANGED_EVENT,
  WEB_VAULTS_PATH,
} from "../shared/contracts/web";
import {
  DESKTOP_CLIENT_HEADER_VALUE,
  SYNC_VERSION_HEADER,
} from "../shared/contracts/cloud-sync";
import { decodeWire, encodeWire } from "../shared/wire";
import { SERVER_HOST, type ServerConfig } from "./config";
import { RPC_HANDLERS, webAppInfo, webSnapshot } from "./rpc";
import { SyncRoutes } from "./sync-routes";
import {
  VaultNameError,
  VaultNotFoundError,
  VaultRegistry,
} from "./vault-registry";

/** The identity header Tailscale `serve` sets after authenticating a peer. */
export const IDENTITY_HEADER = "tailscale-user-login";

const MAX_BODY_BYTES = 8 * 1024 * 1024;
const HEARTBEAT_MS = 25_000;

/**
 * The renderer's own policy, narrowed for the browser: no WebSocket or
 * plain-HTTP connections, and the page may not be framed.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

const CONTENT_TYPES: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
};

/**
 * Webpack names bundles `name.<contenthash>.js`; a new build always gets a
 * new name, so those files can be cached for good. Everything else (icons,
 * the manifest) keeps a short lifetime so an update shows up promptly.
 */
const CONTENT_HASHED_ASSET = /\.[0-9a-f]{16,}\.(?:css|js|mjs)$/;

export const staticCacheControl = (fileName: string): string => {
  if (path.extname(fileName) === ".html") return "no-store";
  return CONTENT_HASHED_ASSET.test(path.basename(fileName))
    ? "private, max-age=31536000, immutable"
    : "private, max-age=3600";
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const baseHeaders = {
  "content-security-policy": CONTENT_SECURITY_POLICY,
  "cross-origin-opener-policy": "same-origin",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
};

const send = (
  response: http.ServerResponse,
  status: number,
  body: string,
  contentType = "application/json; charset=utf-8",
): void => {
  response.writeHead(status, {
    ...baseHeaders,
    "cache-control": "no-store",
    "content-type": contentType,
  });
  response.end(body);
};

const readBody = async (request: http.IncomingMessage): Promise<string> => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "Request too large.");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
};

/**
 * Splits a raw request path into decoded segments. Decoding each segment on
 * its own keeps an encoded `/` inside a vault name from becoming a separator.
 */
const pathSegments = (rawPathname: string): string[] => {
  try {
    return rawPathname.split("/").slice(1).map(decodeURIComponent);
  } catch {
    throw new HttpError(400, "Malformed path.");
  }
};

export type BrainariumServer = {
  close(): Promise<void>;
  /** The bound port, which differs from the configured one when it is 0. */
  port: number;
};

/**
 * Starts `brainarium-server` (ADR-007, ADR-008): the web client and its API
 * for one vault or a root of vaults, on loopback only, behind a
 * private-network proxy that vouches for the caller.
 *
 * Every request must carry an allowlisted identity and the public host; every
 * state-changing request must also carry the public origin and the client
 * marker header. A rebinding page or another site therefore cannot drive the
 * API from a browser even though the port is reachable on the host.
 */
export async function startBrainariumServer(
  config: ServerConfig,
): Promise<BrainariumServer> {
  // The proxy may forward the public Host or rewrite it to the loopback
  // target. A DNS-rebinding page arrives with its own hostname instead, so
  // anything else is refused. Filled in once the port is bound.
  const allowedHosts = new Set([new URL(config.publicOrigin).host]);
  const eventStreams = new Map<string, Set<http.ServerResponse>>();

  const broadcast = (vault: string, event: string, value: unknown): void => {
    const frame = `event: ${event}\ndata: ${encodeWire(value)}\n\n`;
    for (const stream of eventStreams.get(vault) ?? []) stream.write(frame);
  };

  const registry = new VaultRegistry(
    config.vaults,
    { dataDir: config.dataDir, indexerBin: config.indexerBin },
    {
      graphChanged: (vault, graph) =>
        broadcast(vault, WEB_GRAPH_CHANGED_EVENT, graph),
      vaultChanged: (vault, snapshot) =>
        broadcast(vault, WEB_VAULT_CHANGED_EVENT, webSnapshot(snapshot, vault)),
    },
    (vault) => (eventStreams.get(vault)?.size ?? 0) > 0,
  );
  // A single fixed vault opens at start, so a bad path fails fast.
  if (config.vaults.kind === "single") {
    const [only] = await registry.list();
    if (only) await registry.context(only.name);
  }
  const webRoot = await realpath(config.webRoot);

  const scrubbedMessage = async (
    error: unknown,
    vault: string,
  ): Promise<string> => {
    // Filesystem errors name host paths; the client gets a generic message.
    if (!(error instanceof Error) || "code" in error) {
      return "The vault could not complete that request.";
    }
    const rootPath = await registry.rootPathOf(vault);
    return rootPath
      ? error.message.split(rootPath).join("<vault>")
      : error.message;
  };

  const authorize = (request: http.IncomingMessage): void => {
    const login = request.headers[IDENTITY_HEADER];
    if (typeof login !== "string" || !config.allowedLogins.has(login)) {
      throw new HttpError(403, "Forbidden.");
    }
    if (!allowedHosts.has(request.headers.host ?? "")) {
      throw new HttpError(403, "Forbidden.");
    }
  };

  /**
   * A state change from the browser (public origin plus the web marker) or
   * from the desktop app, which sends no Origin and the desktop marker. A
   * browser always sends Origin on such requests and cannot add the marker
   * cross-site without a preflight this server never grants.
   */
  const requireStateChange = (request: http.IncomingMessage): void => {
    const client = request.headers[WEB_CLIENT_HEADER];
    const origin = request.headers.origin;
    const allowed =
      origin === undefined
        ? client === DESKTOP_CLIENT_HEADER_VALUE
        : origin === config.publicOrigin && client === WEB_CLIENT_HEADER_VALUE;
    if (!allowed) throw new HttpError(403, "Forbidden.");
  };

  /** A browser `POST`: the public origin plus the client marker header. */
  const requireWebPost = (request: http.IncomingMessage): void => {
    if (request.method !== "POST") throw new HttpError(405, "Use POST.");
    if (
      request.headers.origin !== config.publicOrigin ||
      request.headers[WEB_CLIENT_HEADER] !== WEB_CLIENT_HEADER_VALUE
    ) {
      throw new HttpError(403, "Forbidden.");
    }
  };

  const readArgs = async (
    request: http.IncomingMessage,
  ): Promise<unknown[]> => {
    try {
      const body = decodeWire(await readBody(request)) as { args?: unknown };
      if (!Array.isArray(body.args)) throw new Error("args");
      return body.args;
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, "Malformed request.");
    }
  };

  const vaultContext = async (vault: string): Promise<VaultContext> => {
    try {
      return await registry.context(vault);
    } catch (error) {
      if (error instanceof VaultNotFoundError) {
        throw new HttpError(404, error.message);
      }
      throw new HttpError(500, "That vault could not be opened.");
    }
  };

  const handleVaults = async (
    request: http.IncomingMessage,
    response: http.ServerResponse,
  ): Promise<void> => {
    if (request.method === "GET") {
      send(response, 200, encodeWire({ result: await registry.list() }));
      return;
    }
    if (request.method !== "POST") throw new HttpError(405, "Use POST.");
    requireStateChange(request);
    const [name] = await readArgs(request);
    if (typeof name !== "string") throw new HttpError(400, "Name a vault.");
    try {
      send(response, 200, encodeWire({ result: await registry.create(name) }));
    } catch (error) {
      if (error instanceof VaultNameError) {
        throw new HttpError(400, error.message);
      }
      throw error;
    }
  };

  const handleRpc = async (
    request: http.IncomingMessage,
    response: http.ServerResponse,
    vault: string,
    method: string,
  ): Promise<void> => {
    requireWebPost(request);
    if (!isWebRpcMethod(method)) {
      throw new HttpError(501, "That action is not available here.");
    }
    const args = await readArgs(request);
    const context = await vaultContext(vault);
    try {
      const result = await RPC_HANDLERS[method](context, args, vault);
      send(response, 200, encodeWire({ result }));
    } catch (error) {
      send(
        response,
        422,
        encodeWire({ error: await scrubbedMessage(error, vault) }),
      );
    }
  };

  const handleEvents = async (
    request: http.IncomingMessage,
    response: http.ServerResponse,
    vault: string,
  ): Promise<void> => {
    if (request.method !== "GET") throw new HttpError(405, "Use GET.");
    const context = await vaultContext(vault);
    response.writeHead(200, {
      ...baseHeaders,
      "cache-control": "no-store",
      connection: "keep-alive",
      "content-type": "text/event-stream; charset=utf-8",
      "x-accel-buffering": "no",
    });
    // A (re)connecting client catches up before trusting its open buffer.
    const snapshot = context.active;
    if (snapshot) {
      response.write(
        `event: ${WEB_VAULT_CHANGED_EVENT}\ndata: ${encodeWire(webSnapshot(snapshot, vault))}\n\n`,
      );
    }
    let streams = eventStreams.get(vault);
    if (!streams) {
      streams = new Set();
      eventStreams.set(vault, streams);
    }
    streams.add(response);
    const heartbeat = setInterval(
      () => response.write(": heartbeat\n\n"),
      HEARTBEAT_MS,
    );
    request.on("close", () => {
      clearInterval(heartbeat);
      streams.delete(response);
    });
  };

  const syncRoutes = new SyncRoutes();

  const handleSync = async (
    request: http.IncomingMessage,
    response: http.ServerResponse,
    vault: string,
    action: string,
    query: URLSearchParams,
  ): Promise<void> => {
    if (request.method !== "GET") requireStateChange(request);
    const root = (await vaultContext(vault)).active?.rootPath;
    if (!root) throw new HttpError(404, "Not found.");
    const reply = await syncRoutes.handle(request, root, action, query);
    if ("bytes" in reply) {
      response.writeHead(200, {
        ...baseHeaders,
        "cache-control": "no-store",
        "content-type": "application/octet-stream",
        [SYNC_VERSION_HEADER]: reply.version,
      });
      response.end(reply.bytes);
      return;
    }
    if (!("json" in reply)) {
      response.writeHead(304, {
        ...baseHeaders,
        "cache-control": "no-store",
        etag: reply.etag,
      });
      response.end();
      return;
    }
    if (reply.etag) response.setHeader("etag", reply.etag);
    send(response, reply.status, encodeWire(reply.json));
  };

  /** `/api/v/<vault>/rpc/<method>`, `/events`, and `/sync/<action>`. */
  const handleVaultApi = async (
    request: http.IncomingMessage,
    response: http.ServerResponse,
    segments: string[],
    query: URLSearchParams,
  ): Promise<void> => {
    const [vault, kind, method, ...rest] = segments;
    if (!vault || rest.length > 0) throw new HttpError(404, "Not found.");
    if (kind === "rpc" && method) {
      await handleRpc(request, response, vault, method);
    } else if (kind === "events" && method === undefined) {
      await handleEvents(request, response, vault);
    } else if (kind === "sync" && method) {
      await handleSync(request, response, vault, method, query);
    } else {
      throw new HttpError(404, "Not found.");
    }
  };

  const handleStatic = async (
    request: http.IncomingMessage,
    response: http.ServerResponse,
    pathname: string,
  ): Promise<void> => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      throw new HttpError(405, "Method not allowed.");
    }
    let filePath = path.join(webRoot, pathname);
    let isFile: boolean;
    try {
      filePath = await realpath(filePath);
      isFile =
        isPathInside(webRoot, filePath) && (await stat(filePath)).isFile();
    } catch {
      isFile = false;
    }
    // The client is a single page: unknown paths load the app itself.
    if (!isFile) {
      if (path.extname(pathname)) throw new HttpError(404, "Not found.");
      filePath = path.join(webRoot, "index.html");
    }

    response.writeHead(200, {
      ...baseHeaders,
      "cache-control": staticCacheControl(filePath),
      "content-type":
        CONTENT_TYPES[path.extname(filePath)] ?? "application/octet-stream",
    });
    if (request.method === "HEAD") {
      response.end();
      return;
    }
    createReadStream(filePath).pipe(response);
  };

  const server = http.createServer((request, response) => {
    void (async () => {
      try {
        authorize(request);
        const url = new URL(request.url ?? "/", "http://placeholder");
        const segments = pathSegments(url.pathname);
        if (url.pathname === WEB_APP_INFO_PATH) {
          requireWebPost(request);
          send(
            response,
            200,
            encodeWire({ result: webAppInfo(registry.canCreate) }),
          );
        } else if (url.pathname === WEB_VAULTS_PATH) {
          await handleVaults(request, response);
        } else if (segments[0] === "api" && segments[1] === "v") {
          await handleVaultApi(
            request,
            response,
            segments.slice(2),
            url.searchParams,
          );
        } else if (segments[0] === "api") {
          throw new HttpError(404, "Not found.");
        } else {
          await handleStatic(request, response, segments.join("/"));
        }
      } catch (error) {
        if (response.headersSent) {
          response.destroy();
          return;
        }
        const status = error instanceof HttpError ? error.status : 500;
        const message =
          error instanceof HttpError ? error.message : "Internal error.";
        send(response, status, encodeWire({ error: message }));
      }
    })();
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(config.port, SERVER_HOST, () => resolve());
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  allowedHosts.add(`${SERVER_HOST}:${port}`);
  allowedHosts.add(`localhost:${port}`);

  return {
    close: async () => {
      for (const streams of eventStreams.values()) {
        for (const stream of streams) stream.end();
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await registry.close();
    },
    port,
  };
}
