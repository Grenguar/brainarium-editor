import { describe, expect, it, vi } from "vitest";

import { contextMenuTemplate } from "./context-menu";

const flags = {
  canCopy: true,
  canCut: true,
  canDelete: true,
  canEditRichly: false,
  canPaste: true,
  canRedo: false,
  canSelectAll: true,
  canUndo: false,
};

const actions = () => ({
  copyPlainText: vi.fn(),
  learnSpelling: vi.fn(),
  lookUp: vi.fn(),
  replaceMisspelling: vi.fn(),
});

describe("native context menu", () => {
  it("offers spelling, Look Up and editing in editable text", () => {
    const handlers = actions();
    const template = contextMenuTemplate(
      {
        dictionarySuggestions: ["receive", "relieve"],
        editFlags: { ...flags, canPaste: false },
        isEditable: true,
        misspelledWord: "recieve",
        selectionText: "recieve",
      },
      handlers,
      true,
    );
    expect(template.map((item) => item.label ?? item.role ?? "—")).toEqual([
      "receive",
      "relieve",
      "—",
      "Learn Spelling",
      "—",
      "Look Up “recieve”",
      "—",
      "cut",
      "copy",
      "paste",
      "—",
      "selectAll",
    ]);
    expect(template.find((item) => item.role === "paste")?.enabled).toBe(false);
    template[0].click?.(undefined as never, undefined, undefined as never);
    expect(handlers.replaceMisspelling).toHaveBeenCalledWith("receive");
  });

  it("copies selected prose as plain text", () => {
    const handlers = actions();
    const template = contextMenuTemplate(
      {
        dictionarySuggestions: [],
        editFlags: flags,
        isEditable: false,
        misspelledWord: "",
        selectionText: "A quiet place",
      },
      handlers,
      true,
    );
    const copy = template.find((item) => item.label === "Copy");
    copy?.click?.(undefined as never, undefined, undefined as never);
    expect(handlers.copyPlainText).toHaveBeenCalledWith("A quiet place");
    expect(template[0].label).toBe("Look Up “A quiet place”");
  });

  it("opens no menu on plain chrome, and no Look Up off macOS", () => {
    const input = {
      dictionarySuggestions: [],
      editFlags: flags,
      isEditable: false,
      misspelledWord: "",
      selectionText: "",
    };
    expect(contextMenuTemplate(input, actions(), true)).toEqual([]);
    const other = contextMenuTemplate(
      { ...input, selectionText: "words" },
      actions(),
      false,
    );
    expect(other.some((item) => item.label?.startsWith("Look Up"))).toBe(false);
  });
});
