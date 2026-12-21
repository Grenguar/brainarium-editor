import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  type BrainariumServer,
  IDENTITY_HEADER,
  startBrainariumServer,
} from "../server/server";
import {
  CloudOfflineError,
  CloudRequestError,
  CloudSyncClient,
} from "./cloud-sync-client";
import {
  pathsToTransfer,
  type SyncBase,
  syncFolder,
} from "./cloud-sync-engine";

const OWNER = "owner@example.com";
const directories: string[] = [];
const servers: BrainariumServer[] = [];

const temporary = async (prefix: string): Promise<string> => {
  const directory = await mkdtemp(path.join(os.tmpdir(), prefix));
  directories.push(directory);
  return directory;
};

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
  await Promise.all(
    directories
      .splice(0)
      .map((directory) => rm(directory, { force: true, recursive: true })),
  );
});

/** A cloud vault "notes" behind a real server, and an empty local folder. */
async function setup() {
  const root = await temporary("brainarium-cloud-");
  const dataDir = await temporary("brainarium-cloud-data-");
  const webRoot = await temporary("brainarium-cloud-web-");
  await writeFile(path.join(webRoot, "index.html"), "app");
  await mkdir(path.join(root, "notes"));
  const server = await startBrainariumServer({
    allowedLogins: new Set([OWNER]),
    dataDir,
    indexerBin: path.join(dataDir, "missing-indexer"),
    port: 0,
    publicOrigin: "https://brainarium.example.ts.net",
    vaults: { kind: "root", root },
    webRoot,
  });
  servers.push(server);
  const client = new CloudSyncClient(`http://127.0.0.1:${server.port}`, fetch, {
    [IDENTITY_HEADER]: OWNER,
  });
  const local = await temporary("brainarium-local-");
  const cloud = path.join(root, "notes");
  const trashed: string[] = [];
  let base: SyncBase = {};
  const sync = async () => {
    const outcome = await syncFolder({
      base,
      client,
      deviceId: "ABCDEFG",
      localRoot: local,
      now: () => new Date(2026, 10, 30, 21, 5, 9),
      trash: async (absolutePath) => {
        trashed.push(path.relative(local, absolutePath));
        await rm(absolutePath);
      },
      vault: "notes",
    });
    base = outcome.base;
    return outcome;
  };
  return {
    client,
    cloud,
    local,
    sync,
    trashed,
    setBase: (next: SyncBase) => {
      base = next;
    },
  };
}

const put = async (root: string, relativePath: string, text: string) => {
  await mkdir(path.dirname(path.join(root, relativePath)), { recursive: true });
  await writeFile(path.join(root, relativePath), text);
};

const text = (root: string, relativePath: string) =>
  readFile(path.join(root, relativePath), "utf8");

describe("syncFolder", () => {
  it("lists only syncable paths whose two copies differ", () => {
    const entry = (path: string, version: string) =>
      [path, { path, size: 1, version }] as const;
    const local = new Map([
      entry("same.md", "a".repeat(64)),
      entry("edited.md", "b".repeat(64)),
      entry("only-here.md", "c".repeat(64)),
      entry("node_modules/x.md", "d".repeat(64)),
    ]);
    const remote = new Map([
      entry("same.md", "a".repeat(64)),
      entry("edited.md", "e".repeat(64)),
      entry("only-there.md", "f".repeat(64)),
    ]);
    expect(pathsToTransfer(local, remote)).toEqual([
      "edited.md",
      "only-here.md",
      "only-there.md",
    ]);
    expect(pathsToTransfer(local, new Map(local))).toEqual([]);
  });

  it("syncs only files Brainarium shows and never enters node_modules", async () => {
    const { cloud, local, sync, trashed } = await setup();
    await put(local, "notes/a.md", "# A\n");
    await put(local, "figures/plot.png", "png");
    await put(local, "code/app.ts", "export {};\n");
    await put(local, "code/node_modules/pkg/README.md", "# Pkg\n");
    await put(cloud, "build.js", "void 0;\n");
    await put(cloud, "node_modules/x/notes.md", "# X\n");

    await sync();

    expect(await text(cloud, "notes/a.md")).toBe("# A\n");
    expect(await text(cloud, "figures/plot.png")).toBe("png");
    await expect(text(cloud, "code/app.ts")).rejects.toThrow();
    await expect(
      text(cloud, "code/node_modules/pkg/README.md"),
    ).rejects.toThrow();
    await expect(text(local, "build.js")).rejects.toThrow();
    await expect(text(local, "node_modules/x/notes.md")).rejects.toThrow();
    expect(trashed).toEqual([]);
  });

  it("stops tracking files the rules exclude without deleting either copy", async () => {
    const { cloud, local, setBase, sync, trashed } = await setup();
    await put(local, "lib/app.ts", "export {};\n");
    await put(cloud, "lib/app.ts", "export {};\n");
    await put(local, "node_modules/pkg/notes.md", "# Pkg\n");
    // A base from a client that synced every file, before the rules narrowed.
    setBase({ "lib/app.ts": "old", "node_modules/pkg/notes.md": "old" });

    const outcome = await sync();

    expect(outcome.base).toEqual({});
    expect(trashed).toEqual([]);
    expect(await text(local, "lib/app.ts")).toBe("export {};\n");
    expect(await text(cloud, "lib/app.ts")).toBe("export {};\n");
    expect(await text(local, "node_modules/pkg/notes.md")).toBe("# Pkg\n");
  });

  it("merges both sides on the first sync without deleting anything", async () => {
    const { cloud, local, sync } = await setup();
    await put(local, "mine.md", "# Mine\n");
    await put(local, "deep/a/b.md", "# Nested\n");
    await put(cloud, "theirs.md", "# Theirs\n");
    await put(local, "same.md", "# Same\n");
    await put(cloud, "same.md", "# Same\n");

    const outcome = await sync();

    expect(outcome.conflicts).toEqual([]);
    expect(await text(cloud, "mine.md")).toBe("# Mine\n");
    expect(await text(cloud, "deep/a/b.md")).toBe("# Nested\n");
    expect(await text(local, "theirs.md")).toBe("# Theirs\n");
    expect((await sync()).changed).toBe(0);
  });

  it("copies one-sided edits and deletions, sending local deletions to the trash", async () => {
    const { cloud, local, sync, trashed } = await setup();
    await put(local, "a.md", "# A\n");
    await put(local, "b.md", "# B\n");
    await sync();

    await put(local, "a.md", "# A, edited here\n");
    await rm(path.join(cloud, "b.md"));
    await sync();

    expect(await text(cloud, "a.md")).toBe("# A, edited here\n");
    expect(await readdir(local)).toEqual(["a.md"]);
    expect(trashed).toEqual(["b.md"]);

    await rm(path.join(local, "a.md"));
    await sync();
    expect(await readdir(cloud)).toEqual([]);
  });

  it("keeps both texts when a file changed on both sides", async () => {
    const { cloud, local, sync } = await setup();
    await put(local, "note.md", "# Base\n");
    await sync();

    await put(local, "note.md", "# Local edit\n");
    await put(cloud, "note.md", "# Cloud edit\n");
    const outcome = await sync();

    const copy = "note.sync-conflict-20261130-210509-ABCDEFG.md";
    expect(outcome.conflicts).toEqual([copy]);
    expect(await text(local, "note.md")).toBe("# Cloud edit\n");
    expect(await text(local, copy)).toBe("# Local edit\n");
    expect(await text(cloud, copy)).toBe("# Local edit\n");
    expect((await sync()).changed).toBe(0);
  });

  it("lets an edit win over a concurrent delete", async () => {
    const { cloud, local, sync } = await setup();
    await put(local, "kept.md", "# One\n");
    await put(local, "restored.md", "# Two\n");
    await sync();

    await put(local, "kept.md", "# One, edited\n");
    await rm(path.join(cloud, "kept.md"));
    await rm(path.join(local, "restored.md"));
    await put(cloud, "restored.md", "# Two, edited\n");
    await sync();

    expect(await text(cloud, "kept.md")).toBe("# One, edited\n");
    expect(await text(local, "restored.md")).toBe("# Two, edited\n");
  });

  it("never syncs hidden files, the graph cache, or paths outside the vault", async () => {
    const { client, cloud, local, sync } = await setup();
    await put(local, ".brainarium/graph-v1.json", "{}");
    await put(local, ".secret.md", "# Hidden\n");
    await put(cloud, ".stfolder/x", "x");
    await sync();

    expect(await readdir(cloud)).toEqual([".stfolder"]);
    expect((await readdir(local)).sort()).toEqual([
      ".brainarium",
      ".secret.md",
    ]);
    await expect(
      client.upload("notes", "../escape.md", new Uint8Array([1]), null),
    ).rejects.toBeInstanceOf(CloudRequestError);
    await expect(
      client.upload("notes", ".brainarium/x.json", new Uint8Array([1]), null),
    ).rejects.toBeInstanceOf(CloudRequestError);
  });

  it("refuses a stale upload instead of overwriting", async () => {
    const { client, local, sync } = await setup();
    await put(local, "note.md", "# Base\n");
    await sync();

    const stale = await client.upload(
      "notes",
      "note.md",
      new TextEncoder().encode("# Stale\n"),
      "0".repeat(64),
    );

    expect(stale.status).toBe("conflict");
  });

  it("reports an unreachable server as offline", async () => {
    const local = await temporary("brainarium-local-");
    const client = new CloudSyncClient("http://127.0.0.1:9");

    await expect(
      syncFolder({
        base: {},
        client,
        deviceId: "ABCDEFG",
        localRoot: local,
        trash: async () => undefined,
        vault: "notes",
      }),
    ).rejects.toBeInstanceOf(CloudOfflineError);
  });
});
