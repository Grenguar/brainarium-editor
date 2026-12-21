import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { VaultDocumentContent } from "../shared/contracts/vault";
import { decodeWire, encodeWire } from "../shared/wire";
import {
  readServerConfig,
  type ServerConfig,
  ServerConfigError,
} from "./config";
import {
  type BrainariumServer,
  IDENTITY_HEADER,
  startBrainariumServer,
  staticCacheControl,
} from "./server";

const ORIGIN = "https://brainarium.example.ts.net";
const OWNER = "owner@example.com";

const temporaryRoots: string[] = [];
const servers: BrainariumServer[] = [];
/** The vault each test server's `rpc` calls address, by port. */
const defaultVaults = new Map<number, string>();

async function temporaryDirectory(prefix: string): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), prefix));
  temporaryRoots.push(directory);
  return directory;
}

async function writeFiles(
  directory: string,
  files: Record<string, string>,
): Promise<void> {
  for (const [name, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(directory, name)), { recursive: true });
    await writeFile(path.join(directory, name), text);
  }
}

async function launch(
  vaults: ServerConfig["vaults"],
  dataDir: string,
): Promise<number> {
  const webRoot = await temporaryDirectory("brainarium-server-web-");
  await writeFile(path.join(webRoot, "index.html"), "<!doctype html>app");
  await writeFile(path.join(webRoot, "main.js"), "console.log(1);");
  await writeFile(
    path.join(webRoot, "main.0123456789abcdef0123.js"),
    "console.log(2);",
  );
  await writeFile(path.join(webRoot, "manifest.webmanifest"), "{}");
  await writeFile(path.join(dataDir, "secret.json"), "{}");
  const server = await startBrainariumServer({
    allowedLogins: new Set([OWNER]),
    dataDir,
    indexerBin: path.join(dataDir, "missing-indexer"),
    port: 0,
    publicOrigin: ORIGIN,
    vaults,
    webRoot,
  });
  servers.push(server);
  return server.port;
}

/** One fixed vault (ADR-007). */
async function startServer(files: Record<string, string>): Promise<{
  port: number;
  vault: string;
}> {
  const vault = await temporaryDirectory("brainarium-server-vault-");
  const dataDir = await temporaryDirectory("brainarium-server-data-");
  await writeFiles(vault, files);
  const port = await launch({ kind: "single", vaultPath: vault }, dataDir);
  defaultVaults.set(port, path.basename(vault));
  return { port, vault };
}

/** A root of vaults (ADR-008), one directory per entry. */
async function startRootServer(
  vaults: Record<string, Record<string, string>>,
): Promise<{ port: number; root: string }> {
  const root = await temporaryDirectory("brainarium-server-root-");
  const dataDir = await temporaryDirectory("brainarium-server-data-");
  for (const [name, files] of Object.entries(vaults)) {
    await mkdir(path.join(root, name));
    await writeFiles(path.join(root, name), files);
  }
  const port = await launch({ kind: "root", root }, dataDir);
  return { port, root };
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

const webPost = (port: number, requestPath: string, args: unknown[]) =>
  request(port, {
    body: encodeWire({ args }),
    headers: {
      ...trusted,
      "content-type": "application/json",
      origin: ORIGIN,
      "x-brainarium-client": "web",
    },
    method: "POST",
    path: requestPath,
  });

const rpc = (
  port: number,
  method: string,
  args: unknown[] = [],
  vault = defaultVaults.get(port) ?? "",
) => webPost(port, `/api/v/${encodeURIComponent(vault)}/rpc/${method}`, args);

const appInfo = (port: number) => webPost(port, "/api/rpc/appInfo", []);

const listVaults = async (port: number): Promise<string[]> => {
  const reply = await request(port, { headers: trusted, path: "/api/vaults" });
  return (decodeWire(reply.body) as { result: { name: string }[] }).result.map(
    (vault) => vault.name,
  );
};

function collectEvents(
  port: number,
  vault: string,
): { stop(): string; until(text: string): Promise<void> } {
  let received = "";
  const waiters: Array<{ resolve(): void; text: string }> = [];
  const stream = http.get({
    headers: trusted,
    host: "127.0.0.1",
    path: `/api/v/${encodeURIComponent(vault)}/events`,
    port,
  });
  stream.on("response", (response) => {
    response.setEncoding("utf8");
    response.on("data", (chunk: string) => {
      received += chunk;
      for (const waiter of waiters) {
        if (received.includes(waiter.text)) waiter.resolve();
      }
    });
  });
  return {
    stop: () => {
      stream.destroy();
      return received;
    },
    until: (text) =>
      new Promise((resolve) => {
        if (received.includes(text)) resolve();
        else waiters.push({ resolve, text });
      }),
  };
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
  defaultVaults.clear();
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
      path: `/api/v/${defaultVaults.get(port)}/rpc/readDocument`,
    });
    const unmarked = await request(port, {
      body,
      headers: { ...trusted, origin: ORIGIN },
      method: "POST",
      path: `/api/v/${defaultVaults.get(port)}/rpc/readDocument`,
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
    const info = decodeWire((await appInfo(port)).body) as {
      result: { capabilities: Record<string, boolean> };
    };
    const { recentVaults, ...hostOnly } = info.result.capabilities;
    expect(recentVaults).toBe(true);
    expect(Object.values(hostOnly)).not.toContain(true);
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

  it("caches only content-hashed bundles for good and serves the manifest", async () => {
    const { port } = await startServer({ "note.md": "# Note\n" });

    const hashed = await request(port, {
      headers: trusted,
      path: "/main.0123456789abcdef0123.js",
    });
    const unhashed = await request(port, {
      headers: trusted,
      path: "/main.js",
    });
    const manifest = await request(port, {
      headers: trusted,
      path: "/manifest.webmanifest",
    });
    const app = await request(port, { headers: trusted, path: "/" });

    expect(hashed.headers["cache-control"]).toBe(
      "private, max-age=31536000, immutable",
    );
    expect(unhashed.headers["cache-control"]).toBe("private, max-age=3600");
    expect(manifest.headers["content-type"]).toBe("application/manifest+json");
    expect(app.headers["cache-control"]).toBe("no-store");
    // Security headers stay on every static response.
    expect(manifest.headers["content-security-policy"]).toContain(
      "default-src 'self'",
    );
    expect(staticCacheControl("icons/icon-192.png")).toBe(
      "private, max-age=3600",
    );
  });

  it("streams the snapshot on connect and again after an external edit", async () => {
    const { port, vault } = await startServer({ "note.md": "# Note\n" });

    const events = collectEvents(port, defaultVaults.get(port) ?? "");
    await new Promise((resolve) => setTimeout(resolve, 100));
    await writeFile(path.join(vault, "added.md"), "# Added\n");
    await events.until("added.md");

    const text = events.stop();
    expect(text.startsWith("event: vault-changed\n")).toBe(true);
    expect(text).not.toContain(vault);
  }, 10_000);
});

describe("brainarium-server with a vaults root", () => {
  it("lists visible directories only and keeps vaults apart", async () => {
    const { port, root } = await startRootServer({
      ".hidden": { "secret.md": "# Hidden\n" },
      notes: { "note.md": "# Notes\n" },
      work: { "plan.md": "# Work\n" },
    });
    await writeFile(path.join(root, "loose.md"), "# Loose\n");
    await symlink(path.join(root, "notes"), path.join(root, "linked"));

    expect(await listVaults(port)).toEqual(["notes", "work"]);
    expect((await rpc(port, "readDocument", ["note.md"], "notes")).status).toBe(
      200,
    );
    const crossed = await rpc(port, "readDocument", ["note.md"], "work");
    expect(crossed.status).toBe(422);
    expect(crossed.body).not.toContain(root);
  });

  it("answers unlisted, hidden, linked, or escaping vault names with 404", async () => {
    const { port, root } = await startRootServer({
      ".hidden": { "secret.md": "# Hidden\n" },
      notes: { "note.md": "# Notes\n" },
    });
    await symlink(path.join(root, "notes"), path.join(root, "linked"));

    for (const vault of ["missing", ".hidden", "linked", "..", "notes/.."]) {
      const reply = await rpc(port, "restoreVaultSession", [], vault);
      expect(reply.status).toBe(404);
      expect(reply.body).not.toContain(root);
    }
  });

  it("creates a vault only under a valid, unused name", async () => {
    const { port, root } = await startRootServer({ notes: {} });
    const create = (name: unknown) => webPost(port, "/api/vaults", [name]);

    expect((await create("Journal")).status).toBe(200);
    for (const name of [
      "../outside",
      ".hidden",
      "a/b",
      "",
      " pad",
      "notes",
      7,
    ]) {
      expect((await create(name)).status).toBe(400);
    }
    const foreign = await request(port, {
      body: encodeWire({ args: ["Other"] }),
      headers: { ...trusted, origin: "https://evil.example" },
      method: "POST",
      path: "/api/vaults",
    });
    expect(foreign.status).toBe(403);
    expect(await listVaults(port)).toEqual(["Journal", "notes"]);
    expect((await rpc(port, "restoreVaultSession", [], "Journal")).status).toBe(
      200,
    );
    const info = decodeWire((await appInfo(port)).body) as {
      result: { capabilities: { createVault: boolean } };
    };
    expect(info.result.capabilities.createVault).toBe(true);
    expect(root).not.toBe("");
  });

  it("refuses to create vaults when serving one fixed vault", async () => {
    const { port } = await startServer({ "note.md": "# Note\n" });

    expect((await webPost(port, "/api/vaults", ["Other"])).status).toBe(400);
  });

  it("streams each vault's changes only to its own subscribers", async () => {
    const { port, root } = await startRootServer({
      notes: { "note.md": "# Notes\n" },
      work: { "plan.md": "# Work\n" },
    });
    const notes = collectEvents(port, "notes");
    const work = collectEvents(port, "work");
    await Promise.all([notes.until("note.md"), work.until("plan.md")]);

    await writeFile(path.join(root, "notes", "added.md"), "# Added\n");
    await notes.until("added.md");
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(notes.stop()).toContain("added.md");
    expect(work.stop()).not.toContain("added.md");
  }, 10_000);
});

describe("brainarium-server folder sync API", () => {
  const syncRequest = (
    port: number,
    method: string,
    requestPath: string,
    headers: Record<string, string>,
    body?: string,
  ) =>
    request(port, {
      body,
      headers: { ...trusted, ...headers },
      method,
      path: requestPath,
    });

  it("accepts the desktop app and rejects forged or unmarked writes", async () => {
    const { port, root } = await startRootServer({
      notes: { "note.md": "# Note\n" },
    });
    const write = "/api/v/notes/sync/file?path=new.md&base=none";

    const unmarked = await syncRequest(port, "PUT", write, {}, "x");
    const foreign = await syncRequest(
      port,
      "PUT",
      write,
      { origin: "https://evil.example", "x-brainarium-client": "desktop" },
      "x",
    );
    const desktop = await syncRequest(
      port,
      "PUT",
      write,
      { "x-brainarium-client": "desktop" },
      "# New\n",
    );
    const anonymous = await request(port, {
      headers: { host: trusted.host, "x-brainarium-client": "desktop" },
      path: "/api/v/notes/sync/manifest",
    });

    expect(unmarked.status).toBe(403);
    expect(foreign.status).toBe(403);
    expect(desktop.status).toBe(200);
    expect(anonymous.status).toBe(403);
    const manifest = decodeWire(
      (await syncRequest(port, "GET", "/api/v/notes/sync/manifest", {})).body,
    ) as { result: { path: string }[] };
    expect(manifest.result.map((entry) => entry.path).sort()).toEqual([
      "new.md",
      "note.md",
    ]);
    expect(root).not.toBe("");
  });

  it("answers an unchanged manifest with 304 and its ETag", async () => {
    const { port } = await startRootServer({
      notes: { "note.md": "# Note\n" },
    });
    const desktop = { "x-brainarium-client": "desktop" };
    const first = await syncRequest(
      port,
      "GET",
      "/api/v/notes/sync/manifest",
      desktop,
    );
    const etag = first.headers.etag as string;
    expect(first.status).toBe(200);
    expect(etag).toMatch(/^"[0-9a-f]{64}"$/);

    const again = await syncRequest(port, "GET", "/api/v/notes/sync/manifest", {
      ...desktop,
      "if-none-match": etag,
    });
    expect(again.status).toBe(304);
    expect(again.body).toBe("");

    await syncRequest(
      port,
      "PUT",
      "/api/v/notes/sync/file?path=new.md&base=none",
      desktop,
      "# New\n",
    );
    const changed = await syncRequest(
      port,
      "GET",
      "/api/v/notes/sync/manifest",
      { ...desktop, "if-none-match": etag },
    );
    expect(changed.status).toBe(200);
    expect(changed.headers.etag).not.toBe(etag);
  });

  it("refuses paths outside the vault and stale bases", async () => {
    const { port } = await startRootServer({ notes: { "note.md": "# A\n" } });
    const desktop = { "x-brainarium-client": "desktop" };

    for (const bad of ["../x.md", ".brainarium/graph-v1.json", "a//b.md"]) {
      const reply = await syncRequest(
        port,
        "PUT",
        `/api/v/notes/sync/file?path=${encodeURIComponent(bad)}&base=none`,
        desktop,
        "x",
      );
      expect(reply.status).toBe(400);
    }
    const stale = await syncRequest(
      port,
      "PUT",
      `/api/v/notes/sync/file?path=note.md&base=${"0".repeat(64)}`,
      desktop,
      "# B\n",
    );
    expect(stale.status).toBe(409);
    const missingBase = await syncRequest(
      port,
      "DELETE",
      "/api/v/notes/sync/file?path=note.md",
      desktop,
    );
    expect(missingBase.status).toBe(400);
  });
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
    expect(config.vaults).toEqual({ kind: "single", vaultPath: "/srv/vault" });

    const rooted = readServerConfig(
      { ...base, BRAINARIUM_VAULT: "", BRAINARIUM_VAULTS_ROOT: "/data/vaults" },
      defaults,
    );
    expect(rooted.vaults).toEqual({ kind: "root", root: "/data/vaults" });
  });

  it("rejects unsafe or incomplete configurations", () => {
    for (const environment of [
      { ...base, BRAINARIUM_ALLOWED_LOGINS: " , " },
      { ...base, BRAINARIUM_PUBLIC_ORIGIN: "http://brainarium.example" },
      { ...base, BRAINARIUM_SERVER_DATA: "/srv/vault/.brainarium" },
      { ...base, BRAINARIUM_SERVER_PORT: "70000" },
      { ...base, BRAINARIUM_VAULT: "" },
      { ...base, BRAINARIUM_VAULTS_ROOT: "/data/vaults" },
      {
        ...base,
        BRAINARIUM_SERVER_DATA: "/srv/vault-root/state",
        BRAINARIUM_VAULT: "",
        BRAINARIUM_VAULTS_ROOT: "/srv/vault-root",
      },
    ]) {
      expect(() => readServerConfig(environment, defaults)).toThrow(
        ServerConfigError,
      );
    }
  });
});
