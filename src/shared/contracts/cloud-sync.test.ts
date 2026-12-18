import { describe, expect, it } from "vitest";

import { isSyncableDirectoryPath, isSyncablePath } from "./cloud-sync";

describe("isSyncablePath", () => {
  it("accepts documents, PDFs, and images in visible folders", () => {
    for (const relativePath of [
      "note.md",
      "deep/a/b.markdown",
      "data/queue.csv",
      "notes/log.txt",
      "config.json",
      "feed.xml",
      "card.htm",
      "papers/x.pdf",
      "images/Plot.PNG",
      "note.sync-conflict-20261130-210509-ABCDEFG.md",
    ]) {
      expect(isSyncablePath(relativePath), relativePath).toBe(true);
    }
  });

  it("rejects code, ignored folders, hidden paths, and odd names", () => {
    for (const relativePath of [
      "",
      "src/app.ts",
      "build/bundle.js",
      "Makefile",
      "node_modules/pkg/README.md",
      "a/node_modules/b.md",
      ".git/notes.md",
      ".brainarium/graph-v1.json",
      "notes/.draft.md",
      "a//b.md",
      "../escape.md",
    ]) {
      expect(isSyncablePath(relativePath), relativePath).toBe(false);
    }
  });

  it("walks visible folders but not ignored ones", () => {
    expect(isSyncableDirectoryPath("notes/2026")).toBe(true);
    expect(isSyncableDirectoryPath("code/node_modules")).toBe(false);
    expect(isSyncableDirectoryPath(".git")).toBe(false);
    expect(isSyncableDirectoryPath("")).toBe(false);
  });
});
