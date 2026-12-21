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

import type { CloudSyncStatus } from "../shared/contracts/cloud-sync";
import {
  type BrainariumServer,
  IDENTITY_HEADER,
  startBrainariumServer,
} from "../server/server";
import { CloudSyncClient } from "./cloud-sync-client";
import {
  CLOUD_FORBIDDEN_MESSAGE,
  CLOUD_UNREACHABLE_MESSAGE,
  CloudSyncService,
  cloudListFailureMessage,
  deviceIdFor,
} from "./cloud-sync-service";

const OWNER = "owner@example.com";
const directories: string[] = [];
const servers: BrainariumServer[] = [];
const services: CloudSyncService[] = [];

const temporary = async (prefix: string): Promise<string> => {
  const directory = await mkdtemp(path.join(os.tmpdir(), prefix));
  directories.push(directory);
  return directory;
};

afterEach(async () => {
  for (const service of services.splice(0)) service.stop();
  await Promise.all(servers.splice(0).map((server) => server.close()));
  await Promise.all(
    directories
      .splice(0)
      .map((directory) => rm(directory, { force: true, recursive: true })),
  );
});

async function setup() {
  const root = await temporary("brainarium-cloud-");
  const serverData = await temporary("brainarium-server-data-");
  const webRoot = await temporary("brainarium-web-");
  await writeFile(path.join(webRoot, "index.html"), "app");
  const server = await startBrainariumServer({
    allowedLogins: new Set([OWNER]),
    dataDir: serverData,
    indexerBin: path.join(serverData, "missing-indexer"),
    port: 0,
    publicOrigin: "https://brainarium.example.ts.net",
    vaults: { kind: "root", root },
    webRoot,
  });
  servers.push(server);
  const origin = `http://127.0.0.1:${server.port}`;
  const statuses: CloudSyncStatus[] = [];
  const service = new CloudSyncService({
    clientFor: (target) =>
      new CloudSyncClient(target, fetch, { [IDENTITY_HEADER]: OWNER }),
    dataDir: await temporary("brainarium-app-data-"),
    debounceMs: 10,
    deviceId: deviceIdFor("test"),
    onStatus: (_root, status) => statuses.push(status),
    trash: (absolutePath) => rm(absolutePath),
  });
  services.push(service);
  const local = await temporary("brainarium-local-");
  return { local, origin, root, service, statuses };
}

describe("CloudSyncService", () => {
  it("creates a cloud vault for a folder, syncs it, and remembers the link", async () => {
    const { local, origin, root, service } = await setup();
    await writeFile(path.join(local, "note.md"), "# Note\n");

    const linked = await service.link(local, {
      create: true,
      origin,
      vault: "Journal",
    });

    // Linking returns at once; the first pass runs in the background.
    expect(linked).toMatchObject({ linked: true, vault: "Journal" });
    expect(await service.syncNow(local)).toMatchObject({ state: "idle" });
    expect(await readFile(path.join(root, "Journal", "note.md"), "utf8")).toBe(
      "# Note\n",
    );

    await writeFile(path.join(root, "Journal", "cloud.md"), "# Cloud\n");
    await service.syncNow(local);
    expect(await readFile(path.join(local, "cloud.md"), "utf8")).toBe(
      "# Cloud\n",
    );

    expect((await service.unlink(local)).linked).toBe(false);
    expect((await service.status(local)).linked).toBe(false);
  });

  it("stops a long first pass as soon as the folder is unlinked", async () => {
    const { local, origin, root } = await setup();
    const slow = new CloudSyncService({
      clientFor: (target) =>
        new (class extends CloudSyncClient {
          override async upload(
            ...args: Parameters<CloudSyncClient["upload"]>
          ) {
            await new Promise((resolve) => setTimeout(resolve, 25));
            return super.upload(...args);
          }
        })(target, fetch, { [IDENTITY_HEADER]: OWNER }),
      dataDir: await temporary("brainarium-app-data-"),
      deviceId: deviceIdFor("slow"),
      onStatus: () => undefined,
      trash: (absolutePath) => rm(absolutePath),
    });
    services.push(slow);
    for (let index = 0; index < 60; index += 1) {
      await writeFile(path.join(local, `note-${index}.md`), `# ${index}\n`);
    }

    await slow.link(local, { create: true, origin, vault: "Big" });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const started = Date.now();
    expect((await slow.unlink(local)).linked).toBe(false);

    expect(Date.now() - started).toBeLessThan(1_000);
    expect((await readdir(path.join(root, "Big"))).length).toBeLessThan(60);
    expect((await slow.status(local)).linked).toBe(false);
  });

  it("refuses unknown vaults and disallowed server addresses", async () => {
    const { local, origin, service } = await setup();

    await expect(
      service.link(local, { create: false, origin, vault: "missing" }),
    ).rejects.toThrow("does not exist");
    await expect(
      service.link(local, {
        create: true,
        origin: "http://brainarium.example.com",
        vault: "x",
      }),
    ).rejects.toThrow();
    expect((await service.status(local)).linked).toBe(false);
  });

  it("reports offline without losing the link", async () => {
    const { local, origin, root, service, statuses } = await setup();
    await mkdir(path.join(root, "notes"));
    await service.link(local, { create: false, origin, vault: "notes" });
    await Promise.all(servers.splice(0).map((server) => server.close()));

    const status = await service.syncNow(local);

    expect(status).toMatchObject({ linked: true, state: "offline" });
    // An empty folder never had anything to copy, so it never showed a pass.
    expect(
      statuses.some((seen) => seen.linked && seen.state === "syncing"),
    ).toBe(false);
  });

  it("checks quietly when nothing changed and shows progress when files move", async () => {
    const { local, origin, root, service, statuses } = await setup();
    await mkdir(path.join(root, "notes"));
    await writeFile(path.join(local, "a.md"), "# A\n");
    await writeFile(path.join(local, "b.md"), "# B\n");
    await service.link(local, { create: false, origin, vault: "notes" });
    const first = await service.syncNow(local);
    expect(first).toMatchObject({ state: "idle" });
    expect(first.linked && first.lastChangeAt).toBeTruthy();
    const progress = statuses.flatMap((seen) =>
      seen.linked && seen.progress ? [seen.progress] : [],
    );
    expect(progress.at(-1)).toEqual({ done: 2, total: 2 });

    // Nothing changed on either side: several checks, none of them visible.
    statuses.length = 0;
    await service.syncNow(local);
    await service.syncNow(local);
    expect(statuses.every((seen) => seen.linked && seen.state === "idle")).toBe(
      true,
    );
    const lastChangeAt = first.linked ? first.lastChangeAt : undefined;
    const quiet = await service.syncNow(local);
    expect(quiet.linked && quiet.lastChangeAt).toBe(lastChangeAt);

    // An edit made in the cloud is picked up by the next check.
    await writeFile(path.join(root, "notes", "a.md"), "# A, edited\n");
    statuses.length = 0;
    await service.syncNow(local);
    expect(await readFile(path.join(local, "a.md"), "utf8")).toBe(
      "# A, edited\n",
    );
    expect(
      statuses.some((seen) => seen.linked && seen.state === "syncing"),
    ).toBe(true);
  });

  it("derives a stable base32 device id", () => {
    expect(deviceIdFor("a")).toMatch(/^[A-Z2-7]{7}$/);
    expect(deviceIdFor("a")).toBe(deviceIdFor("a"));
    expect(deviceIdFor("a")).not.toBe(deviceIdFor("b"));
  });

  it("explains an unreachable server and a refused login when listing vaults", async () => {
    const { origin } = await setup();
    const stranger = new CloudSyncService({
      clientFor: (target) =>
        new CloudSyncClient(target, fetch, {
          [IDENTITY_HEADER]: "stranger@example.com",
        }),
      dataDir: await temporary("brainarium-app-data-"),
      deviceId: deviceIdFor("stranger"),
      onStatus: () => undefined,
      trash: (absolutePath) => rm(absolutePath),
    });
    services.push(stranger);
    await expect(stranger.listVaults(origin)).rejects.toThrow(
      CLOUD_FORBIDDEN_MESSAGE,
    );
    const offline = new CloudSyncService({
      clientFor: (target) =>
        new CloudSyncClient(target, () =>
          Promise.reject(new TypeError("fetch failed")),
        ),
      dataDir: await temporary("brainarium-app-data-"),
      deviceId: deviceIdFor("offline"),
      onStatus: () => undefined,
      trash: (absolutePath) => rm(absolutePath),
    });
    services.push(offline);
    await expect(offline.listVaults(origin)).rejects.toThrow(
      CLOUD_UNREACHABLE_MESSAGE,
    );
    expect(cloudListFailureMessage(new Error("plain"))).toBe("plain");
  });
});
