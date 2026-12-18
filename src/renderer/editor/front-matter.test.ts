import { markdown } from "@codemirror/lang-markdown";
import { describe, expect, it } from "vitest";

import { frontMatterExtension } from "./markdown-editor";

const nodeNames = (source: string): string[] => {
  const parser = markdown({ extensions: [frontMatterExtension] }).language
    .parser;
  const names: string[] = [];
  parser.parse(source).iterate({
    enter: (node) => {
      names.push(`${node.name}:${source.slice(node.from, node.to)}`);
    },
  });
  return names;
};

describe("front matter in the editor", () => {
  it("parses leading YAML as front matter, not a setext heading", () => {
    const names = nodeNames(
      "---\ntitle: Welcome\ntags: [a, b]\n---\n\n# Body\n",
    );
    expect(names).toContain(
      "FrontMatter:---\ntitle: Welcome\ntags: [a, b]\n---",
    );
    expect(names).toContain("FrontMatterKey:title");
    expect(names).toContain("FrontMatterKey:tags");
    expect(names.filter((name) => name.startsWith("FrontMatterMark"))).toEqual([
      "FrontMatterMark:---",
      "FrontMatterMark:---",
    ]);
    expect(names.some((name) => name.startsWith("SetextHeading"))).toBe(false);
    expect(names).toContain("ATXHeading1:# Body");
  });

  it("leaves a rule that is not front matter alone", () => {
    expect(nodeNames("Intro\n\n---\ntitle: x\n---\n")).not.toContainEqual(
      expect.stringMatching(/^FrontMatter/),
    );
    const unclosed = nodeNames("---\n\nJust a rule and a paragraph.\n");
    expect(unclosed.some((name) => name.startsWith("FrontMatter"))).toBe(false);
    expect(unclosed).toContain("HorizontalRule:---");
  });
});
