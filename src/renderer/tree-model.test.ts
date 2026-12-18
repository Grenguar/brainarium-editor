import { describe, expect, it } from "vitest";

import type { VaultTreeNode } from "../shared/contracts/vault";
import {
  ancestorPaths,
  directoryPaths,
  treeKeyResult,
  typeaheadMatch,
  visibleTreeRows,
} from "./tree-model";

const file = (relativePath: string): VaultTreeNode => ({
  kind: "markdown",
  mtimeMs: 0,
  name: relativePath.slice(relativePath.lastIndexOf("/") + 1),
  relativePath,
  size: 1,
  title: relativePath,
});

const directory = (
  relativePath: string,
  children: VaultTreeNode[],
): VaultTreeNode => ({
  children,
  kind: "directory",
  name: relativePath.slice(relativePath.lastIndexOf("/") + 1),
  relativePath,
});

const tree = directory("", [
  directory("notes", [
    file("notes/alpha.md"),
    directory("notes/deep", [file("notes/deep/beta.md")]),
  ]),
  file("readme.md"),
  file("roadmap.md"),
]);

const paths = (expanded: string[]) =>
  visibleTreeRows(tree, new Set(expanded)).map((row) => row.path);

describe("visible tree rows", () => {
  it("lists only rows inside expanded folders, with ARIA levels and positions", () => {
    expect(paths([""])).toEqual(["", "notes", "readme.md", "roadmap.md"]);
    const rows = visibleTreeRows(tree, new Set(["", "notes"]));
    expect(rows.map((row) => [row.path, row.level])).toEqual([
      ["", 1],
      ["notes", 2],
      ["notes/alpha.md", 3],
      ["notes/deep", 3],
      ["readme.md", 2],
      ["roadmap.md", 2],
    ]);
    const deep = rows.find((row) => row.path === "notes/deep");
    expect(deep).toMatchObject({
      expandable: true,
      expanded: false,
      parentPath: "notes",
      posInSet: 2,
      setSize: 2,
    });
    expect(rows[0].name).toBe("Vault");
  });

  it("finds folders and ancestors for Expand All and revealing a file", () => {
    expect(directoryPaths(tree)).toEqual(["", "notes", "notes/deep"]);
    expect(directoryPaths(tree, "notes")).toEqual(["notes", "notes/deep"]);
    expect(ancestorPaths("notes/deep/beta.md")).toEqual([
      "",
      "notes",
      "notes/deep",
    ]);
    expect(ancestorPaths("readme.md")).toEqual([""]);
  });
});

describe("tree keyboard model", () => {
  const rows = visibleTreeRows(tree, new Set(["", "notes"]));

  it("moves by one row with the arrows and jumps with Home and End", () => {
    expect(treeKeyResult(rows, "notes", "ArrowDown")).toEqual({
      path: "notes/alpha.md",
      type: "focus",
    });
    expect(treeKeyResult(rows, "notes", "ArrowUp")).toEqual({
      path: "",
      type: "focus",
    });
    expect(treeKeyResult(rows, "", "ArrowUp")).toEqual({ type: "none" });
    expect(treeKeyResult(rows, "roadmap.md", "ArrowDown")).toEqual({
      type: "none",
    });
    expect(treeKeyResult(rows, "notes", "Home")).toEqual({
      path: "",
      type: "focus",
    });
    expect(treeKeyResult(rows, "notes", "End")).toEqual({
      path: "roadmap.md",
      type: "focus",
    });
  });

  it("expands then enters a folder with →, and collapses then climbs with ←", () => {
    expect(treeKeyResult(rows, "notes/deep", "ArrowRight")).toEqual({
      path: "notes/deep",
      type: "expand",
    });
    expect(treeKeyResult(rows, "notes", "ArrowRight")).toEqual({
      path: "notes/alpha.md",
      type: "focus",
    });
    expect(treeKeyResult(rows, "notes/alpha.md", "ArrowRight")).toEqual({
      type: "none",
    });
    expect(treeKeyResult(rows, "notes", "ArrowLeft")).toEqual({
      path: "notes",
      type: "collapse",
    });
    expect(treeKeyResult(rows, "notes/alpha.md", "ArrowLeft")).toEqual({
      path: "notes",
      type: "focus",
    });
    expect(treeKeyResult(rows, "", "ArrowLeft")).toEqual({
      path: "",
      type: "collapse",
    });
  });

  it("opens files and toggles folders with Return", () => {
    expect(treeKeyResult(rows, "readme.md", "Enter")).toEqual({
      path: "readme.md",
      type: "open",
    });
    expect(treeKeyResult(rows, "notes", "Enter")).toEqual({
      path: "notes",
      type: "collapse",
    });
    expect(treeKeyResult(rows, "notes/deep", "Enter")).toEqual({
      path: "notes/deep",
      type: "expand",
    });
  });

  it("focuses the first row when the focused row has disappeared", () => {
    expect(treeKeyResult(rows, "gone.md", "ArrowDown")).toEqual({
      path: "",
      type: "focus",
    });
    expect(treeKeyResult([], "gone.md", "ArrowDown")).toEqual({
      type: "none",
    });
  });

  it("selects by typing, cycling on a repeated letter and wrapping", () => {
    expect(typeaheadMatch(rows, "", "r")).toBe("readme.md");
    expect(typeaheadMatch(rows, "readme.md", "r")).toBe("roadmap.md");
    expect(typeaheadMatch(rows, "readme.md", "rr")).toBe("roadmap.md");
    expect(typeaheadMatch(rows, "roadmap.md", "r")).toBe("readme.md");
    expect(typeaheadMatch(rows, "readme.md", "roa")).toBe("roadmap.md");
    expect(typeaheadMatch(rows, "readme.md", "rea")).toBe("readme.md");
    expect(typeaheadMatch(rows, "", "NO")).toBe("notes");
    expect(typeaheadMatch(rows, "", "zzz")).toBeUndefined();
    expect(typeaheadMatch(rows, "", "")).toBeUndefined();
  });
});
