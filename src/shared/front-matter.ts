/**
 * Where a Markdown note's leading YAML front matter ends, or 0 when it has
 * none. Search snippets and quick previews start after it: front matter is
 * metadata, not prose. The source itself is never changed.
 */
export const frontMatterEnd = (text: string): number => {
  const match = /^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(
    text,
  );
  return match ? match[0].length : 0;
};
