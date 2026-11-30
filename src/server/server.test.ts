import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { VaultDocumentContent } from "../shared/contracts/vault";
import { decodeWire, encodeWire } from "../shared/wire";
import { readServerConfig, ServerConfigError } from "./config";
import {
  type BrainariumServer,
  IDENTITY_HEADER,
  startBrainariumServer,
} from "./server";

const ORIGIN = "https://brainarium.example.ts.net";
const OWNER = "owner@example.com";

const temporaryRoots: string[] = [];
const servers: BrainariumServer[] = [];

async function temporaryDirectory(prefix: string): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), prefix));
  temporaryRoots.push(directory);
  return directory;
}

async function startServer(files: Record<string, string>): Promise<{
  port: number;
  vault: string;
}> {
  const vault = await temporaryDirectory("brainarium-server-vault-");
  const dataDir = await temporaryDirectory("brainarium-server-data-");
  const webRoot = await temporaryDirectory("brainarium-server-web-");
  await writeFile(path.join(webRoot, "index.html"), "<!doctype html>app");
  await writeFile(path.join(webRoot, "main.js"), "console.log(1);");
  await writeFile(path.join(dataDir, "secret.json"), "{}");
  for (const [name, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(vault, name)), { recursive: true });
    await writeFile(path.join(vault, name), text);
  }
  const server = await startBrainariumServer({
    allowedLogins: new Set([OWNER]),
    dataDir,
    indexerBin: path.join(dataDir, "missing-indexer"),
    port: 0,
    publicOrigin: ORIGIN,
    vaultPath: vault,
    webRoot,
  });
  servers.push(server);
  return { port: server.port, vault };
}

type Reply = {
  body: string;
  headers: http.IncomingHttpHeaders;
  status: number;
};

function request(
  port: number,
  options: {
    body?: string;
    headers?: Record<string, string>;
    method?: string;
    path: string;
  },
): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const outgoing = http.request(
      {
        headers: options.headers,
        host: "127.0.0.1",
        method: options.method ?? "GET",
        path: options.path,
        port,
      },
      (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => (body += chunk));
        response.on("end", () =>
          resolve({
            body,
            headers: response.headers,
            status: response.statusCode ?? 0,
          }),
        );
      },
    );
    outgoing.on("error", reject);
    outgoing.end(options.body);
  });
}

const trusted = {
  host: new URL(ORIGIN).host,
  [IDENTITY_HEADER]: OWNER,
};

const rpc = (port: number, method: string, args: unknown[] = []) =>
  request(port, {
    body: encodeWire({ args }),
    headers: {
      ...trusted,
      "content-type": "application/json",
      origin: ORIGIN,
      "x-brainarium-client": "web",
    },
    method: "POST",
    path: `/api/rpc/${method}`,
  });

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
  await Promise.all(
    temporaryRoots
      .splice(0)
      .map((directory) => rm(directory, { force: true, recursive: true })),
  );
});

describe("brainarium-server", () => {
  it("refuses requests without an allowlisted identity", async () => {
    const { port } = await startServer({ "note.md": "# Note\n" });

    const anonymous = await request(port, {
      headers: { host: trusted.host },
      path: "/",
    });
    const stranger = await request(port, {
      headers: { ...trusted, [IDENTITY_HEADER]: "someone@example.com" },
      path: "/",
    });
    const owner = await request(port, { headers: trusted, path: "/" });

    expect(anonymous.status).toBe(403);
    expect(stranger.status).toBe(403);
    expect(owner.status).toBe(200);
    expect(owner.body).toBe("<!doctype html>app");
    expect(owner.headers["content-security-policy"]).toContain(
      "frame-ancestors 'none'",
    );
  });

  it("refuses a rebinding Host even with a forged identity", async () => {
    const { port } = await startServer({ "note.md": "# Note\n" });

    const reply = await request(port, {
      headers: { ...trusted, host: `evil.example:${port}` },
      path: "/",
    });

    expect(reply.status).toBe(403);
  });

  it("refuses cross-origin or unmarked API calls", async () => {
    const { port } = await startServer({ "note.md": "# Note\n" });
    const body = encodeWire({ args: ["note.md"] });

    const foreign = await request(port, {
      body,
      headers: {
        ...trusted,
        origin: "https://evil.example",
        "x-brainarium-client": "web",
      },
      method: "POST",
      path: "/api/rpc/readDocument",
    });
    const unmarked = await request(port, {
      body,
      headers: { ...trusted, origin: ORIGIN },
      method: "POST",
      path: "/api/rpc/readDocument",
    });

    expect(foreign.status).toBe(403);
    expect(unmarked.status).toBe(403);
  });

  it("reads, saves, and reports a stale save as a conflict", async () => {
    const { port, vault } = await startServer({ "note.md": "# Base\n" });

    const read = decodeWire(
      (await rpc(port, "readDocument", ["note.md"])).body,
    ) as {
      result: VaultDocumentContent;
    };
    await writeFile(path.join(vault, "note.md"), "# Agent edit\n");
    const saved = decodeWire(
      (
        await rpc(port, "saveDocument", [
          {
            baseVersion: read.result.version,
            relativePath: "note.md",
            text: "# Mine\n",
          },
        ])
      ).body,
    ) as { result: { status: string } };

    expect(read.result.text).toBe("# Base\n");
    expect(saved.result.status).toBe("conflict");
  });

  it("keeps vault and host paths out of reach and out of replies", async () => {
    const { port, vault } = await startServer({ "note.md": "# Note\n" });

    for (const relativePath of [
      "../secret.json",
      ".brainarium/graph-v1.json",
      path.join(vault, "note.md"),
    ]) {
      const reply = await rpc(port, "readDocument", [relativePath]);
      expect(reply.status).toBe(422);
      expect(reply.body).not.toContain(vault);
    }

    const restored = await rpc(port, "restoreVaultSession");
    expect(restored.status).toBe(200);
    expect(restored.body).not.toContain(vault);
    expect(restored.body).toContain("note.md");
  });

  it("answers host-only actions as unavailable", async () => {
    const { port } = await startServer({ "note.md": "# Note\n" });

    expect((await rpc(port, "moveDocumentToTrash", ["note.md"])).status).toBe(
      501,
    );
    expect((await rpc(port, "chooseVault")).status).toBe(501);
    const info = decodeWire((await rpc(port, "appInfo")).body) as {
      result: { capabilities: Record<string, boolean> };
    };
    expect(Object.values(info.result.capabilities)).not.toContain(true);
  });

  it("serves only the web bundle and falls back to the app", async () => {
    const { port } = await startServer({ "note.md": "# Note\n" });

    const script = await request(port, { headers: trusted, path: "/main.js" });
    const deepLink = await request(port, {
      headers: trusted,
      path: "/notes/today",
    });
    const escape = await request(port, {
      headers: trusted,
      path: "/..%2f..%2fsecret.json",
    });

    expect(script.headers["content-type"]).toContain("text/javascript");
    expect(deepLink.body).toBe("<!doctype html>app");
    expect(escape.status).toBe(404);
  });

  it("streams the snapshot on connect and again after an external edit", async () => {
    const { port, vault } = await startServer({ "note.md": "# Note\n" });

    const events: string[] = [];
    const stream = http.get({
      headers: trusted,
      host: "127.0.0.1",
      path: "/api/events",
      port,
    });
    const seen = new Promise<void>((resolve) => {
      stream.on("response", (response) => {
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          events.push(chunk);
          if (events.join("").includes("added.md")) resolve();
        });
      });
    });

    await new Promise((resolve) => setTimeout(resolve, 100));
    await writeFile(path.join(vault, "added.md"), "# Added\n");
    await seen;
    stream.destroy();

    const text = events.join("");
    expect(text.startsWith("event: vault-changed\n")).toBe(true);
    expect(text).not.toContain(vault);
  }, 10_000);
});

describe("readServerConfig", () => {
  const base = {
    BRAINARIUM_ALLOWED_LOGINS: OWNER,
    BRAINARIUM_PUBLIC_ORIGIN: ORIGIN,
    BRAINARIUM_SERVER_DATA: "/srv/brainarium-data",
    BRAINARIUM_VAULT: "/srv/vault",
  };
  const defaults = { indexerBin: "/bin/indexer", webRoot: "/srv/web" };

  it("reads a complete configuration", () => {
    const config = readServerConfig(base, defaults);
    expect(config.port).toBe(4477);
    expect(config.publicOrigin).toBe(ORIGIN);
    expect([...config.allowedLogins]).toEqual([OWNER]);
  });

  it("rejects unsafe or incomplete configurations", () => {
    for (const environment of [
      { ...base, BRAINARIUM_ALLOWED_LOGINS: " , " },
      { ...base, BRAINARIUM_PUBLIC_ORIGIN: "http://brainarium.example" },
      { ...base, BRAINARIUM_SERVER_DATA: "/srv/vault/.brainarium" },
      { ...base, BRAINARIUM_SERVER_PORT: "70000" },
      { ...base, BRAINARIUM_VAULT: "" },
    ]) {
      expect(() => readServerConfig(environment, defaults)).toThrow(
        ServerConfigError,
      );
    }
  });
});
