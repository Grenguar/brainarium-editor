import type { DocumentKind, VaultTreeNode } from "../shared/contracts/vault";

/**
 * The file tree as an outline (WAI-ARIA tree pattern): the rows currently
 * visible, in reading order, and what each navigation key does to them.
 * Pure, so the keyboard model is tested without a DOM.
 */
export type TreeRow = {
  /** Directories have children; files open. */
  expandable: boolean;
  expanded: boolean;
  kind: DocumentKind | "directory";
  /** 1-based, as `aria-level` expects. */
  level: number;
  name: string;
  parentPath?: string;
  path: string;
  posInSet: number;
  setSize: number;
};

export const visibleTreeRows = (
  root: VaultTreeNode,
  expanded: ReadonlySet<string>,
): TreeRow[] => {
  const rows: TreeRow[] = [];
  const visit = (
    node: VaultTreeNode,
    level: number,
    parentPath: string | undefined,
    posInSet: number,
    setSize: number,
  ): void => {
    const isDirectory = node.kind === "directory";
    const isExpanded = isDirectory && expanded.has(node.relativePath);
    rows.push({
      expandable: isDirectory,
      expanded: isExpanded,
      kind: node.kind,
      level,
      name: node.name || "Vault",
      parentPath,
      path: node.relativePath,
      posInSet,
      setSize,
    });
    if (node.kind === "directory" && isExpanded) {
      node.children.forEach((child, index) =>
        visit(
          child,
          level + 1,
          node.relativePath,
          index + 1,
          node.children.length,
        ),
      );
    }
  };
  visit(root, 1, undefined, 1, 1);
  return rows;
};

/** Every directory path in the tree, for "Expand All". */
export const directoryPaths = (
  node: VaultTreeNode,
  within?: string,
): string[] => {
  if (node.kind !== "directory") return [];
  const inside =
    within === undefined ||
    within === "" ||
    node.relativePath === within ||
    node.relativePath.startsWith(`${within}/`);
  const own = inside ? [node.relativePath] : [];
  return [
    ...own,
    ...node.children.flatMap((child) => directoryPaths(child, within)),
  ];
};

/** The folders that contain a path, outermost first, root included. */
export const ancestorPaths = (relativePath: string): string[] => {
  const pieces = relativePath.split("/");
  const ancestors = [""];
  for (let index = 1; index < pieces.length; index += 1) {
    ancestors.push(pieces.slice(0, index).join("/"));
  }
  return ancestors;
};

export type TreeKeyResult =
  | { type: "collapse"; path: string }
  | { type: "expand"; path: string }
  | { type: "focus"; path: string }
  | { type: "open"; path: string }
  | { type: "none" };

const NONE: TreeKeyResult = { type: "none" };

/**
 * What a navigation key does on the focused row:
 *
 * - ↑/↓ move by one visible row; Home/End jump to the first/last.
 * - → opens a closed folder, or moves into an open one.
 * - ← closes an open folder, or moves to the parent folder.
 * - Return opens a file, and opens or closes a folder.
 *
 * Unknown keys, and keys with no effect at the edges, return "none" so the
 * caller leaves the event alone.
 */
export const treeKeyResult = (
  rows: readonly TreeRow[],
  focusedPath: string,
  key: string,
): TreeKeyResult => {
  const index = rows.findIndex((row) => row.path === focusedPath);
  if (index === -1) {
    return rows[0] ? { path: rows[0].path, type: "focus" } : NONE;
  }
  const row = rows[index];
  switch (key) {
    case "ArrowDown": {
      const next = rows[index + 1];
      return next ? { path: next.path, type: "focus" } : NONE;
    }
    case "ArrowUp": {
      const previous = rows[index - 1];
      return previous ? { path: previous.path, type: "focus" } : NONE;
    }
    case "Home":
      return index === 0 ? NONE : { path: rows[0].path, type: "focus" };
    case "End": {
      const last = rows[rows.length - 1];
      return index === rows.length - 1
        ? NONE
        : { path: last.path, type: "focus" };
    }
    case "ArrowRight": {
      if (!row.expandable) return NONE;
      if (!row.expanded) return { path: row.path, type: "expand" };
      const child = rows[index + 1];
      return child?.parentPath === row.path
        ? { path: child.path, type: "focus" }
        : NONE;
    }
    case "ArrowLeft": {
      if (row.expandable && row.expanded) {
        return { path: row.path, type: "collapse" };
      }
      return row.parentPath !== undefined
        ? { path: row.parentPath, type: "focus" }
        : NONE;
    }
    case "Enter":
      if (!row.expandable) return { path: row.path, type: "open" };
      return {
        path: row.path,
        type: row.expanded ? "collapse" : "expand",
      };
    default:
      return NONE;
  }
};

/**
 * Type-ahead: the next row, after the focused one and wrapping around,
 * whose name starts with what was typed. Repeating one letter cycles
 * through the rows that start with it, the way Finder does.
 */
export const typeaheadMatch = (
  rows: readonly TreeRow[],
  focusedPath: string,
  typed: string,
): string | undefined => {
  if (!typed) return undefined;
  const lower = typed.toLocaleLowerCase();
  const repeated = [...lower].every((character) => character === lower[0]);
  const needle = repeated && lower.length > 1 ? lower[0] : lower;
  const start = rows.findIndex((row) => row.path === focusedPath);
  // A fresh single letter, or one repeated, starts after the focused row;
  // a longer prefix may still match the focused row itself.
  const offset = needle.length === 1 ? 1 : 0;
  for (let step = 0; step < rows.length; step += 1) {
    const row = rows[(start + offset + step + rows.length) % rows.length];
    if (row && row.name.toLocaleLowerCase().startsWith(needle)) return row.path;
  }
  return undefined;
};
