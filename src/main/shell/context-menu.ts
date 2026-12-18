import type { ContextMenuParams, MenuItemConstructorOptions } from "electron";

export type ContextMenuActions = {
  copyPlainText: (text: string) => void;
  learnSpelling: (word: string) => void;
  lookUp: () => void;
  replaceMisspelling: (word: string) => void;
};

type ContextMenuInput = Pick<
  ContextMenuParams,
  | "dictionarySuggestions"
  | "editFlags"
  | "isEditable"
  | "misspelledWord"
  | "selectionText"
>;

const MAX_SUGGESTIONS = 6;

/** "Look Up “…”" the way AppKit titles it, trimmed to a menu-sized phrase. */
const lookUpLabel = (selection: string): string => {
  const phrase = selection.trim().replace(/\s+/g, " ");
  const short = phrase.length > 24 ? `${phrase.slice(0, 24)}…` : phrase;
  return `Look Up “${short}”`;
};

/**
 * The native context menu for editable text and selected prose. Elsewhere
 * there is nothing useful to offer, so no menu opens; the file tree draws
 * its own menu and cancels the native one.
 */
export const contextMenuTemplate = (
  params: ContextMenuInput,
  actions: ContextMenuActions,
  isMac: boolean,
): MenuItemConstructorOptions[] => {
  const selection = params.selectionText.trim();
  const flags = params.editFlags;
  const items: MenuItemConstructorOptions[] = [];

  if (params.isEditable && params.misspelledWord) {
    const suggestions = params.dictionarySuggestions.slice(0, MAX_SUGGESTIONS);
    if (suggestions.length === 0) {
      items.push({ enabled: false, label: "No Guesses Found" });
    }
    for (const suggestion of suggestions) {
      items.push({
        click: () => actions.replaceMisspelling(suggestion),
        label: suggestion,
      });
    }
    items.push(
      { type: "separator" },
      {
        click: () => actions.learnSpelling(params.misspelledWord),
        label: "Learn Spelling",
      },
      { type: "separator" },
    );
  }

  if (selection && isMac) {
    items.push(
      { click: actions.lookUp, label: lookUpLabel(selection) },
      { type: "separator" },
    );
  }

  if (params.isEditable) {
    items.push(
      { enabled: flags.canCut, role: "cut" },
      { enabled: flags.canCopy, role: "copy" },
      { enabled: flags.canPaste, role: "paste" },
      { type: "separator" },
      { enabled: flags.canSelectAll, role: "selectAll" },
    );
    return items;
  }

  if (!selection) return [];

  // Read-mode prose copies as plain text, matching ⌘C in the reader.
  items.push(
    {
      click: () => actions.copyPlainText(params.selectionText),
      enabled: flags.canCopy,
      label: "Copy",
    },
    { type: "separator" },
    { enabled: flags.canSelectAll, role: "selectAll" },
  );
  return items;
};
