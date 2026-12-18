import { describe, expect, it } from "vitest";

import type { VaultDocument } from "../../shared/contracts/vault";
import { resolveMarkdownLink, resolveWikiLink } from "./link-resolver";

const documents: VaultDocument[] = [
  {
    kind: "markdown",
    mtimeMs: 0,
    name: "Start.md",
    relativePath: "notes/Start.md",
    size: 0,
    title: "Start",
  },
  {
    kind: "markdown",
    mtimeMs: 0,
    name: "Topic.md",
    relativePath: "notes/Topic.md",
    size: 0,
    title: "Topic",
  },
  {
    kind: "markdown",
    mtimeMs: 0,
    name: "Topic.md",
    relativePath: "archive/Topic.md",
    size: 0,
    title: "Topic",
  },
  {
    kind: "markdown",
    mtimeMs: 0,
    name: "unique.md",
    relativePath: "unique.md",
    size: 0,
    title: "One of a kind",
  },
  {
    kind: "csv",
    mtimeMs: 0,
    name: "paper-queue.csv",
    relativePath: "03-data/paper-queue.csv",
    size: 0,
    title: "paper-queue",
  },
  {
    kind: "json",
    mtimeMs: 0,
    name: "both.json",
    relativePath: "03-data/both.json",
    size: 0,
    title: "both",
  },
  {
    kind: "csv",
    mtimeMs: 0,
    name: "both.csv",
    relativePath: "03-data/both.csv",
    size: 0,
    title: "both",
  },
];

describe("Markdown link resolution", () => {
  it("uses exact source-relative paths before a vault-relative path", () => {
    expect(
      resolveWikiLink(documents, "notes/Start.md", "Topic#section"),
    ).toEqual({
      fragment: "section",
      relativePath: "notes/Topic.md",
      status: "resolved",
    });
    expect(
      resolveWikiLink(documents, "notes/Start.md", "archive/Topic"),
    ).toMatchObject({ relativePath: "archive/Topic.md", status: "resolved" });
  });

  it("only uses a title or basename when exactly one note matches", () => {
    expect(resolveWikiLink(documents, "notes/Start.md", "Topic")).toMatchObject(
      {
        relativePath: "notes/Topic.md",
        status: "resolved",
      },
    );
    expect(
      resolveWikiLink(documents, "notes/Start.md", "unique"),
    ).toMatchObject({
      relativePath: "unique.md",
      status: "resolved",
    });
    expect(
      resolveWikiLink(documents, "notes/Start.md", "One of a kind"),
    ).toMatchObject({
      relativePath: "unique.md",
      status: "resolved",
    });
  });

  it("does not guess ordinary Markdown links by title", () => {
    expect(
      resolveMarkdownLink(documents, "notes/Start.md", "One of a kind"),
    ).toEqual({ status: "missing" });
    expect(
      resolveMarkdownLink(documents, "notes/Start.md", "../unique.md"),
    ).toEqual({
      relativePath: "unique.md",
      status: "resolved",
    });
  });

  it("links to other supported files, such as a CSV table", () => {
    // 01-welcome.md in the demo vault: [[03-data/paper-queue|Paper queue]].
    expect(
      resolveWikiLink(documents, "01-welcome.md", "03-data/paper-queue"),
    ).toEqual({
      fragment: undefined,
      relativePath: "03-data/paper-queue.csv",
      status: "resolved",
    });
    expect(
      resolveWikiLink(documents, "01-welcome.md", "03-data/paper-queue.csv"),
    ).toMatchObject({ relativePath: "03-data/paper-queue.csv" });
    expect(
      resolveMarkdownLink(
        documents,
        "notes/Start.md",
        "../03-data/paper-queue.csv",
      ),
    ).toMatchObject({ relativePath: "03-data/paper-queue.csv" });
    expect(resolveWikiLink(documents, "01-welcome.md", "03-data/both")).toEqual(
      {
        candidates: ["03-data/both.csv", "03-data/both.json"],
        status: "ambiguous",
      },
    );
    // A bare title never reaches a non-note file.
    expect(resolveWikiLink(documents, "01-welcome.md", "paper-queue")).toEqual({
      status: "missing",
    });
  });

  it("rejects malformed and out-of-vault paths", () => {
    expect(resolveWikiLink(documents, "notes/Start.md", "%zz")).toEqual({
      status: "missing",
    });
    expect(
      resolveWikiLink(documents, "notes/Start.md", "../../secret"),
    ).toEqual({
      status: "missing",
    });
  });
});
