import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { frontMatterEnd, searchSnippet, searchVault } from "./vault-search";
import { scanVault } from "./vault-scanner";

const roots: string[] = [];
afterEach(async () =>
  Promise.all(
    roots.splice(0).map((root) => rm(root, { force: true, recursive: true })),
  ),
);

describe("searchVault", () => {
  it("finds supported document text and returns bounded snippets", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "brainarium-search-"));
    roots.push(root);
    await writeFile(
      path.join(root, "alpha.md"),
      "# Alpha\nA useful needle appears twice: needle.",
    );
    await writeFile(path.join(root, "other.txt"), "No match.");

    const results = await searchVault(await scanVault(root), "needle");

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      matches: 2,
      relativePath: "alpha.md",
      title: "alpha",
    });
  });
});

describe("search snippets", () => {
  const note = [
    "---",
    "title: Paper queue",
    "tags: [reading, needle-in-yaml]",
    "---",
    "",
    "# Reading list",
    "The body mentions the needle once.",
  ].join("\n");

  it("takes the snippet from the body, never the YAML front matter", () => {
    expect(frontMatterEnd(note)).toBe(note.indexOf("\n# Reading"));
    const snippet = searchSnippet(note, "markdown", "needle once");
    expect(snippet).toContain("The body mentions the needle once.");
    expect(snippet).not.toContain("---");
    expect(snippet).not.toContain("title:");
  });

  it("shows the start of the body when only the front matter matched", () => {
    expect(searchSnippet(note, "markdown", "needle-in-yaml")).toBe(
      "# Reading list The body mentions the needle once.",
    );
  });

  it("leaves other files and notes without front matter alone", () => {
    expect(searchSnippet("---\nnot: yaml\n", "text", "not")).toBe(
      "--- not: yaml",
    );
    expect(frontMatterEnd("# No front matter\n---\n")).toBe(0);
    expect(searchSnippet("a\r\n---\r\nb", "markdown", "b")).toBe("a --- b");
  });

  it("strips front matter from vault search results", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "brainarium-search-"));
    roots.push(root);
    await writeFile(path.join(root, "queue.md"), note);
    const [result] = await searchVault(await scanVault(root), "needle");
    expect(result).toMatchObject({ matches: 2, relativePath: "queue.md" });
    expect(result?.snippet).not.toMatch(/^---|title:/);
  });
});
