import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";

import { VaultContext } from "../core/vault-context";
import { isPathInside } from "../main/security/vault-paths";
import {
  isWebRpcMethod,
  WEB_CLIENT_HEADER,
  WEB_CLIENT_HEADER_VALUE,
  WEB_EVENTS_PATH,
  WEB_GRAPH_CHANGED_EVENT,
  WEB_RPC_PATH_PREFIX,
  WEB_VAULT_CHANGED_EVENT,
} from "../shared/contracts/web";
import { decodeWire, encodeWire } from "../shared/wire";
import { SERVER_HOST, type ServerConfig } from "./config";
import { RPC_HANDLERS, webSnapshot } from "./rpc";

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
  ".woff2": "font/woff2",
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

export type BrainariumServer = {
  close(): Promise<void>;
  /** The bound port, which differs from the configured one when it is 0. */
  port: number;
};

/**
 * Starts `brainarium-server` (ADR-007): the web client and its API for one
 * vault, on loopback only, behind a private-network proxy that vouches for
 * the caller.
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
  const eventStreams = new Set<http.ServerResponse>();

  const broadcast = (event: string, value: unknown): void => {
    const frame = `event: ${event}\ndata: ${encodeWire(value)}\n\n`;
    for (const stream of eventStreams) stream.write(frame);
  };

  const vaults = new VaultContext(
    { dataDir: config.dataDir, indexerBin: config.indexerBin },
    {
      graphChanged: (graph) => broadcast(WEB_GRAPH_CHANGED_EVENT, graph),
      vaultChanged: (snapshot) =>
        broadcast(WEB_VAULT_CHANGED_EVENT, webSnapshot(snapshot)),
    },
  );
  await vaults.openVault(config.vaultPath);
  const webRoot = await realpath(config.webRoot);

  const scrubbedMessage = (error: unknown): string => {
    // Filesystem errors name host paths; the client gets a generic message.
    if (!(error instanceof Error) || "code" in error) {
      return "The vault could not complete that request.";
    }
    const rootPath = vaults.active?.rootPath;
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

  const handleRpc = async (
    request: http.IncomingMessage,
    response: http.ServerResponse,
    method: string,
  ): Promise<void> => {
    if (request.method !== "POST") throw new HttpError(405, "Use POST.");
    if (
      request.headers.origin !== config.publicOrigin ||
      request.headers[WEB_CLIENT_HEADER] !== WEB_CLIENT_HEADER_VALUE
    ) {
      throw new HttpError(403, "Forbidden.");
    }
    if (!isWebRpcMethod(method)) {
      throw new HttpError(501, "That action is not available here.");
    }

    let args: unknown[];
    try {
      const body = decodeWire(await readBody(request)) as { args?: unknown };
      if (!Array.isArray(body.args)) throw new Error("args");
      args = body.args;
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, "Malformed request.");
    }

    try {
      const result = await RPC_HANDLERS[method](vaults, args);
      send(response, 200, encodeWire({ result }));
    } catch (error) {
      send(response, 422, encodeWire({ error: scrubbedMessage(error) }));
    }
  };

  const handleEvents = (
    request: http.IncomingMessage,
    response: http.ServerResponse,
  ): void => {
    response.writeHead(200, {
      ...baseHeaders,
      "cache-control": "no-store",
      connection: "keep-alive",
      "content-type": "text/event-stream; charset=utf-8",
      "x-accel-buffering": "no",
    });
    // A (re)connecting client catches up before trusting its open buffer.
    const snapshot = vaults.active;
    if (snapshot) {
      response.write(
        `event: ${WEB_VAULT_CHANGED_EVENT}\ndata: ${encodeWire(webSnapshot(snapshot))}\n\n`,
      );
    }
    eventStreams.add(response);
    const heartbeat = setInterval(
      () => response.write(": heartbeat\n\n"),
      HEARTBEAT_MS,
    );
    request.on("close", () => {
      clearInterval(heartbeat);
      eventStreams.delete(response);
    });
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

    const isHtml = path.extname(filePath) === ".html";
    response.writeHead(200, {
      ...baseHeaders,
      "cache-control": isHtml ? "no-store" : "private, max-age=3600",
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
        const pathname = decodeURIComponent(url.pathname);
        if (pathname === WEB_EVENTS_PATH) {
          if (request.method !== "GET") throw new HttpError(405, "Use GET.");
          handleEvents(request, response);
        } else if (pathname.startsWith(WEB_RPC_PATH_PREFIX)) {
          await handleRpc(
            request,
            response,
            pathname.slice(WEB_RPC_PATH_PREFIX.length),
          );
        } else {
          await handleStatic(request, response, pathname);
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
      vaults.close();
      for (const stream of eventStreams) stream.end();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      // Background review work queues ahead of this, so state is flushed.
      await vaults.reviewStates();
    },
    port,
  };
}
