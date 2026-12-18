import type {
  VaultSearchResult,
  VaultSnapshot,
} from "../../shared/contracts/vault";

import { frontMatterEnd } from "../../shared/front-matter";
import { readVaultDocument } from "./vault-reader";

const SNIPPET_BEFORE = 72;
const SNIPPET_AFTER = 128;

export { frontMatterEnd };

/**
 * The text around the first match, on one line. A note's front matter is
 * metadata, not prose: the snippet comes from the body, and when only the
 * front matter matched it shows the start of the body instead of raw YAML.
 */
export const searchSnippet = (
  text: string,
  kind: VaultSearchResult["kind"],
  normalizedQuery: string,
): string => {
  const bodyStart = kind === "markdown" ? frontMatterEnd(text) : 0;
  const body = text.slice(bodyStart);
  const found = body.toLocaleLowerCase().indexOf(normalizedQuery);
  const first = found === -1 ? 0 : found;
  const start = Math.max(0, first - SNIPPET_BEFORE);
  const end = Math.min(
    body.length,
    first + normalizedQuery.length + SNIPPET_AFTER,
  );
  return body.slice(start, end).replace(/\s+/g, " ").trim();
};

export async function searchVault(
  snapshot: VaultSnapshot,
  query: string,
): Promise<VaultSearchResult[]> {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!normalizedQuery) return [];
  const results = await Promise.all(
    snapshot.documents
      .filter(
        (document) => document.kind !== "image" && document.kind !== "pdf",
      )
      .map(async (document) => {
        const content = await readVaultDocument(
          snapshot,
          document.relativePath,
        );
        const haystack = content.text.toLocaleLowerCase();
        const first = haystack.indexOf(normalizedQuery);
        if (first === -1) return undefined;
        let matches = 0;
        let from = first;
        while (from !== -1) {
          matches += 1;
          from = haystack.indexOf(
            normalizedQuery,
            from + normalizedQuery.length,
          );
        }
        return {
          kind: document.kind,
          matches,
          relativePath: document.relativePath,
          snippet: searchSnippet(content.text, document.kind, normalizedQuery),
          title: document.title,
        };
      }),
  );
  return results
    .filter((result): result is VaultSearchResult => Boolean(result))
    .sort(
      (left, right) =>
        right.matches - left.matches ||
        left.relativePath.localeCompare(right.relativePath),
    )
    .slice(0, 50);
}
