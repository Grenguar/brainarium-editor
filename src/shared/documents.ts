import type { DocumentKind } from "./contracts/vault";

/**
 * Image and PDF documents are delivered to the renderer as validated bytes, not
 * text, so every action that reads a document's text — copy, export — is
 * unavailable for them. Kept in one place because the exclusion is applied from
 * both the toolbar and the file context menu, and the two must not drift when a
 * new document kind is added.
 */
export const hasTextContent = (kind: DocumentKind): boolean =>
  kind !== "image" && kind !== "pdf";

/**
 * Directories that are never part of a vault: the desktop scanner skips them
 * and folder sync neither uploads nor downloads anything inside them.
 */
export const IGNORED_DIRECTORY_NAMES: ReadonlySet<string> = new Set([
  ".git",
  "node_modules",
]);

const KIND_BY_EXTENSION: ReadonlyMap<string, DocumentKind> = new Map([
  [".md", "markdown"],
  [".markdown", "markdown"],
  [".csv", "csv"],
  [".txt", "text"],
  [".json", "json"],
  [".xml", "xml"],
  [".html", "html"],
  [".htm", "html"],
  [".pdf", "pdf"],
  [".avif", "image"],
  [".gif", "image"],
  [".jpeg", "image"],
  [".jpg", "image"],
  [".png", "image"],
  [".webp", "image"],
]);

/**
 * The kind of document a file name opens as, or undefined when Brainarium
 * does not show that file. Host-independent (no `node:path`) so the renderer,
 * the server, and the sync engine agree on one list.
 */
export const documentKindForName = (
  fileName: string,
): DocumentKind | undefined => {
  const dot = fileName.lastIndexOf(".");
  if (dot <= 0) return undefined;
  return KIND_BY_EXTENSION.get(fileName.slice(dot).toLowerCase());
};
