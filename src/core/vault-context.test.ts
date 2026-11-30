import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { VaultSnapshot } from "../shared/contracts/vault";
import { VaultContext } from "./vault-context";

const temporaryRoots: string[] = [];
const contexts: VaultContext[] = [];

async function temporaryDirectory(prefix: string): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), prefix));
  temporaryRoots.push(directory);
  return directory;
}

async function openContext(files: Record<string, string>): Promise<{
  context: VaultContext;
  root: string;
  snapshots: VaultSnapshot[];
}> {
  const root = await temporaryDirectory("brainarium-core-vault-");
  const dataDir = await temporaryDirectory("brainarium-core-data-");
  for (const [name, text] of Object.entries(files)) {
    await writeFile(path.join(root, name), text);
  }
  const snapshots: VaultSnapshot[] = [];
  const context = new VaultContext(
    { dataDir, indexerBin: path.join(dataDir, "missing-indexer") },
    {
      graphChanged: () => undefined,
      vaultChanged: (snapshot) => snapshots.push(snapshot),
    },
  );
  contexts.push(context);
  await context.openVault(root);
  return { context, root, snapshots };
}

afterEach(async () => {
  for (const context of contexts.splice(0)) {
    context.close();
    // Review reconciliation runs in the background after opening; it queues
    // ahead of this call, so the data directory is idle before removal.
    await context.reviewStates();
  }
  await Promise.all(
    temporaryRoots
      .splice(0)
      .map((directory) => rm(directory, { force: true, recursive: true })),
  );
});

describe("VaultContext", () => {
  it("reads a listed document and saves against its version", async () => {
    const { context } = await openContext({ "note.md": "# Before\n" });

    const read = await context.readDocument("note.md");
    const saved = await context.saveDocument({
      baseVersion: read.version,
      relativePath: "note.md",
      text: "# After\n",
    });

    expect(saved.status).toBe("saved");
    expect((await context.readDocument("note.md")).text).toBe("# After\n");
  });

  it("reports a conflict when another writer changed the file first", async () => {
    const { context, root } = await openContext({ "note.md": "# Base\n" });
    const read = await context.readDocument("note.md");

    await writeFile(path.join(root, "note.md"), "# Agent edit\n");
    const result = await context.saveDocument({
      baseVersion: read.version,
      relativePath: "note.md",
      text: "# Mine\n",
    });

    expect(result.status).toBe("conflict");
  });

  it("rejects malformed renderer input before touching the vault", async () => {
    const { context } = await openContext({ "note.md": "# Note\n" });

    await expect(context.saveDocument({ relativePath: 1 })).rejects.toThrow(
      "No valid document save",
    );
    await expect(context.readDocument(undefined)).rejects.toThrow(
      "No active vault document",
    );
    await expect(
      context.saveSession({ scrollPositions: { "../outside.md": 0 } }),
    ).rejects.toThrow("must be active vault documents");
  });

  it("resolves only listed documents for destructive host actions", async () => {
    const { context, root } = await openContext({ "note.md": "# Note\n" });

    expect(await context.resolveListedDocument("../outside.md")).toBe(
      undefined,
    );
    expect(
      await context.resolveListedDocument(".brainarium/graph-v1.json"),
    ).toBe(undefined);
    expect(await context.resolveListedDocument("note.md")).toEqual({
      absolutePath: path.join(await realpath(root), "note.md"),
    });
  });

  it("restores the stored session for the vault it serves", async () => {
    const { context } = await openContext({
      "a.md": "# A\n",
      "b.md": "# B\n",
    });
    await context.saveSession({
      activeDocumentPath: "b.md",
      scrollPositions: { "a.md": 12 },
    });

    const active = context.active;
    if (!active) throw new Error("expected an open vault");
    expect(await context.restoredState(active)).toEqual({
      activeDocumentPath: "b.md",
      scrollPositions: { "a.md": 12 },
    });
  });

  it("tells its listener when a file changes on disk", async () => {
    const { root, snapshots } = await openContext({ "note.md": "# Note\n" });

    await writeFile(path.join(root, "added.md"), "# Added\n");

    await vi.waitFor(
      () =>
        expect(
          snapshots.some((snapshot) =>
            snapshot.documents.some(
              (document) => document.relativePath === "added.md",
            ),
          ),
        ).toBe(true),
      { interval: 50, timeout: 5000 },
    );
  });
});
