import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { VaultNotFoundError, VaultRegistry } from "./vault-registry";

const temporaryRoots: string[] = [];
const registries: VaultRegistry[] = [];

async function setup(idleMs?: number) {
  const root = await mkdtemp(path.join(os.tmpdir(), "brainarium-registry-"));
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "brainarium-data-"));
  temporaryRoots.push(root, dataDir);
  await mkdir(path.join(root, "notes"));
  await writeFile(path.join(root, "notes", "note.md"), "# Note\n");
  const registry = new VaultRegistry(
    { kind: "root", root },
    { dataDir, idleMs, indexerBin: path.join(dataDir, "missing-indexer") },
    { graphChanged: () => undefined, vaultChanged: () => undefined },
  );
  registries.push(registry);
  return { dataDir, registry, root };
}

afterEach(async () => {
  await Promise.all(registries.splice(0).map((registry) => registry.close()));
  await Promise.all(
    temporaryRoots
      .splice(0)
      .map((directory) => rm(directory, { force: true, recursive: true })),
  );
});

describe("VaultRegistry", () => {
  it("opens each listed vault once, with its own data directory", async () => {
    const { dataDir, registry } = await setup();

    const [first, second] = await Promise.all([
      registry.context("notes"),
      registry.context("notes"),
    ]);

    expect(first).toBe(second);
    expect(
      first.active?.documents.map((document) => document.relativePath),
    ).toEqual(["note.md"]);
    await first.saveSession({
      activeDocumentPath: "note.md",
      scrollPositions: {},
    });
    const session = await stat(
      path.join(dataDir, "vaults", "notes", "vault-session.json"),
    );
    expect(session.isFile()).toBe(true);
  });

  it("rejects names that are not listed", async () => {
    const { registry } = await setup();

    await expect(registry.context("../notes")).rejects.toBeInstanceOf(
      VaultNotFoundError,
    );
    await expect(registry.context("missing")).rejects.toBeInstanceOf(
      VaultNotFoundError,
    );
    // A failed lookup is not cached as an open vault.
    expect(await registry.rootPathOf("missing")).toBeUndefined();
  });

  it("closes an idle vault and reopens it on the next use", async () => {
    const { registry } = await setup(50);

    const opened = await registry.context("notes");
    await new Promise((resolve) => setTimeout(resolve, 200));
    const reopened = await registry.context("notes");

    expect(reopened).not.toBe(opened);
  });
});
