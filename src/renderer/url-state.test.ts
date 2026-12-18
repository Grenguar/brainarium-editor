import { describe, expect, it } from "vitest";

import {
  documentTitleFor,
  historyMethodFor,
  noteLocationSearch,
  readNoteLocation,
  sameNoteLocation,
} from "./url-state";

describe("note location in the address bar", () => {
  it("round-trips a vault and a nested path with spaces and unicode", () => {
    const search = noteLocationSearch({
      path: "02-study/paper notes/Ünïcode & co.md",
      vault: "demo",
    });
    expect(search).toBe(
      "?vault=demo&path=02-study%2Fpaper+notes%2F%C3%9Cn%C3%AFcode+%26+co.md",
    );
    expect(readNoteLocation(search)).toEqual({
      path: "02-study/paper notes/Ünïcode & co.md",
      vault: "demo",
    });
  });

  it("keeps parameters that belong to someone else", () => {
    expect(
      noteLocationSearch({ path: "a.md", vault: "work" }, "?utm=x&path=old"),
    ).toBe("?utm=x&vault=work&path=a.md");
    expect(noteLocationSearch({}, "?vault=work&path=a.md")).toBe("");
  });

  it("ignores a path without a vault and values with control characters", () => {
    expect(readNoteLocation("?path=a.md")).toEqual({});
    expect(readNoteLocation("?vault=demo&path=a%0Ab.md")).toEqual({
      vault: "demo",
    });
    expect(readNoteLocation("")).toEqual({});
    expect(readNoteLocation(`?vault=${"v".repeat(300)}`)).toEqual({});
  });

  it("pushes new notes and replaces when returning to one", () => {
    const welcome = { path: "01-welcome.md", vault: "demo" };
    const queue = { path: "03-data/paper-queue.csv", vault: "demo" };
    expect(historyMethodFor(welcome, queue, "record")).toBe("push");
    expect(historyMethodFor(welcome, queue, "restore")).toBe("replace");
    expect(historyMethodFor(welcome, welcome, "record")).toBe("none");
    // The first note after load replaces the bare vault entry.
    expect(historyMethodFor({ vault: "demo" }, welcome, "record")).toBe(
      "replace",
    );
    expect(sameNoteLocation({}, { path: undefined, vault: undefined })).toBe(
      true,
    );
  });
});

describe("document title", () => {
  it("names the note, then the vault, then the app", () => {
    expect(
      documentTitleFor({
        appName: "Brainarium",
        documentTitle: "Welcome",
        vaultName: "demo",
      }),
    ).toBe("Welcome – demo – Brainarium");
    expect(documentTitleFor({ appName: "Brainarium", vaultName: "demo" })).toBe(
      "demo – Brainarium",
    );
    expect(documentTitleFor({ appName: "Brainarium" })).toBe("Brainarium");
  });
});
