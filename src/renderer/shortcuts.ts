import type { MenuAction } from "../shared/contracts/desktop-shell";

export type ShortcutPlatform = "macos" | "other";

export type ShortcutName =
  | "back"
  | "changes"
  | "connections"
  | "copyContent"
  | "findInFile"
  | "findNext"
  | "findPrevious"
  | "fitPage"
  | "forward"
  | "globalGraph"
  | "insertBlock"
  | "quickOpen"
  | "searchVault"
  | "toggleEditorMode"
  | "toggleReadEdit"
  | "toggleSidebar"
  | "zoomIn"
  | "zoomOut";

/** Glyph hints for tooltips and `<kbd>`; empty where no keyboard is likely. */
export type ShortcutLabels = Record<ShortcutName, string>;

/** `aria-keyshortcuts` values (WAI-ARIA key names), empty when hidden. */
export type ShortcutKeys = Record<ShortcutName, string>;

/** What the device tells us about its input, for deciding on hints. */
export type InputEnvironment = {
  /** `matchMedia("(any-pointer: fine)")`: a mouse or trackpad is present. */
  anyFinePointer?: boolean;
  maxTouchPoints?: number;
};

const isIPhone = (userAgent: string): boolean =>
  /\b(iPhone|iPod)\b/.test(userAgent);

/** iPadOS reports a Mac user agent by default; touch points give it away. */
const isIPad = (userAgent: string, environment: InputEnvironment): boolean =>
  /\biPad\b/.test(userAgent) ||
  (/Macintosh/.test(userAgent) && (environment.maxTouchPoints ?? 0) > 1);

export const shortcutPlatform = (userAgent: string): ShortcutPlatform =>
  /macintosh|mac os x|mac_powerpc|iphone|ipad|ipod/i.test(userAgent)
    ? "macos"
    : "other";

/**
 * Shortcut hints are noise on a device with no keyboard: an iPhone always,
 * an iPad unless a trackpad or mouse is attached, and any other device
 * whose only pointer is a finger.
 */
export const isTouchOnlyDevice = (
  userAgent: string,
  environment: InputEnvironment = {},
): boolean => {
  if (isIPhone(userAgent)) return true;
  if (isIPad(userAgent, environment))
    return environment.anyFinePointer !== true;
  return environment.anyFinePointer === false;
};

export const usesPrimaryModifier = (
  platform: ShortcutPlatform,
  event: Pick<KeyboardEvent, "ctrlKey" | "metaKey">,
): boolean =>
  platform === "macos"
    ? event.metaKey && !event.ctrlKey
    : event.ctrlKey && !event.metaKey;

const MAC_LABELS: ShortcutLabels = {
  back: "⌘[",
  changes: "⇧⌘U",
  connections: "⇧⌥⌘G",
  copyContent: "⇧⌘C",
  findInFile: "⌘F",
  findNext: "⌘G",
  findPrevious: "⇧⌘G",
  fitPage: "⌘0",
  forward: "⌘]",
  globalGraph: "⌥⌘G",
  insertBlock: "⇧⌘I",
  quickOpen: "⌘P",
  searchVault: "⇧⌘F",
  toggleEditorMode: "⇧⌘M",
  toggleReadEdit: "⌘E",
  toggleSidebar: "⌃⌘S",
  zoomIn: "⌘+",
  zoomOut: "⌘−",
};

const OTHER_LABELS: ShortcutLabels = {
  back: "Alt+←",
  changes: "Ctrl+Shift+U",
  connections: "Ctrl+Shift+Alt+G",
  copyContent: "Ctrl+Shift+C",
  findInFile: "Ctrl+F",
  findNext: "Ctrl+G",
  findPrevious: "Ctrl+Shift+G",
  fitPage: "Ctrl+0",
  forward: "Alt+→",
  globalGraph: "Ctrl+Alt+G",
  insertBlock: "Ctrl+Shift+I",
  quickOpen: "Ctrl+P",
  searchVault: "Ctrl+Shift+F",
  toggleEditorMode: "Ctrl+Shift+M",
  toggleReadEdit: "Ctrl+E",
  toggleSidebar: "Ctrl+Shift+L",
  zoomIn: "Ctrl++",
  zoomOut: "Ctrl+−",
};

const MAC_KEYS: ShortcutKeys = {
  back: "Meta+BracketLeft",
  changes: "Meta+Shift+U",
  connections: "Meta+Shift+Alt+G",
  copyContent: "Meta+Shift+C",
  findInFile: "Meta+F",
  findNext: "Meta+G",
  findPrevious: "Meta+Shift+G",
  fitPage: "Meta+0",
  forward: "Meta+BracketRight",
  globalGraph: "Meta+Alt+G",
  insertBlock: "Meta+Shift+I",
  quickOpen: "Meta+P",
  searchVault: "Meta+Shift+F",
  toggleEditorMode: "Meta+Shift+M",
  toggleReadEdit: "Meta+E",
  toggleSidebar: "Control+Meta+S",
  zoomIn: "Meta+Plus",
  zoomOut: "Meta+Minus",
};

const OTHER_KEYS: ShortcutKeys = {
  back: "Alt+ArrowLeft",
  changes: "Control+Shift+U",
  connections: "Control+Shift+Alt+G",
  copyContent: "Control+Shift+C",
  findInFile: "Control+F",
  findNext: "Control+G",
  findPrevious: "Control+Shift+G",
  fitPage: "Control+0",
  forward: "Alt+ArrowRight",
  globalGraph: "Control+Alt+G",
  insertBlock: "Control+Shift+I",
  quickOpen: "Control+P",
  searchVault: "Control+Shift+F",
  toggleEditorMode: "Control+Shift+M",
  toggleReadEdit: "Control+E",
  toggleSidebar: "Control+Shift+L",
  zoomIn: "Control+Plus",
  zoomOut: "Control+Minus",
};

const blank = <T extends Record<string, string>>(source: T): T =>
  Object.fromEntries(Object.keys(source).map((key) => [key, ""])) as T;

export const shortcutLabels = (
  platform: ShortcutPlatform,
  options: { touchOnly?: boolean } = {},
): ShortcutLabels => {
  const labels = platform === "macos" ? MAC_LABELS : OTHER_LABELS;
  return options.touchOnly ? blank(labels) : labels;
};

export const shortcutKeys = (
  platform: ShortcutPlatform,
  options: { touchOnly?: boolean } = {},
): ShortcutKeys => {
  const keys = platform === "macos" ? MAC_KEYS : OTHER_KEYS;
  return options.touchOnly ? blank(keys) : keys;
};

/** "Quick open (⌘P)", or just "Quick open" when there is no hint to show. */
export const withShortcut = (label: string, shortcut: string): string =>
  shortcut ? `${label} (${shortcut})` : label;

/**
 * True when a key press belongs to text editing: form fields, editable
 * content, and the CodeMirror editor, which binds ⌘[ and ⌥← itself.
 */
export const isEditableTarget = (target: EventTarget | null): boolean => {
  const element = target as Partial<HTMLElement> | null;
  if (!element || typeof element.closest !== "function") return false;
  if (element.isContentEditable) return true;
  return (
    element.closest(
      'input, textarea, select, [contenteditable]:not([contenteditable="false"]), .cm-editor',
    ) !== null
  );
};

export type ShortcutEvent = Pick<
  KeyboardEvent,
  "altKey" | "code" | "ctrlKey" | "key" | "metaKey" | "shiftKey"
>;

export type ShortcutContext = {
  /** The desktop app keeps ⇧⌘L; browsers own it (Safari's sidebar). */
  isDesktopApp: boolean;
  isEditableTarget: boolean;
};

/** Layout-independent letter: ⌥ turns event.key into a symbol on macOS. */
const letterOf = (event: ShortcutEvent): string =>
  /^Key[A-Z]$/.test(event.code ?? "")
    ? event.code.slice(3).toLowerCase()
    : event.key.toLowerCase();

/**
 * Maps a key press to the action its menu item runs. Undefined means the
 * page leaves the key alone, so native text editing and the menu keep it.
 */
export const shortcutActionFor = (
  platform: ShortcutPlatform,
  event: ShortcutEvent,
  context: ShortcutContext,
): MenuAction | undefined => {
  const { altKey, ctrlKey, metaKey, shiftKey } = event;

  // ⌥←/⌥→ move by word in text; only outside text are they Back/Forward.
  if (altKey && !ctrlKey && !metaKey && !shiftKey) {
    if (context.isEditableTarget) return undefined;
    if (event.key === "ArrowLeft") return "back";
    if (event.key === "ArrowRight") return "forward";
    return undefined;
  }

  const letter = letterOf(event);

  if (platform === "macos" && ctrlKey && metaKey && !altKey && !shiftKey) {
    return letter === "s" ? "toggleSidebar" : undefined;
  }

  if (!usesPrimaryModifier(platform, event)) return undefined;

  if (platform === "macos" && !altKey && !shiftKey) {
    // In text ⌘[ and ⌘] shift lines; the editor binds them.
    const bracket =
      event.code === "BracketLeft" || event.key === "["
        ? "back"
        : event.code === "BracketRight" || event.key === "]"
          ? "forward"
          : undefined;
    if (bracket) return context.isEditableTarget ? undefined : bracket;
  }

  if (altKey) {
    if (letter === "g") return shiftKey ? "showConnections" : "showGraph";
    return undefined;
  }

  if (shiftKey) {
    switch (letter) {
      case "c":
        return "copyDocument";
      case "f":
        return "searchVault";
      case "g":
        return "findPrevious";
      case "l":
        return context.isDesktopApp || platform === "other"
          ? "toggleSidebar"
          : undefined;
      case "m":
        return "toggleRawSource";
      case "u":
        return "showChanges";
      default:
        return undefined;
    }
  }

  switch (letter) {
    case "e":
      return "toggleReadEdit";
    case "f":
      return "find";
    case "g":
      return "findNext";
    case "o":
      return "openVault";
    case "p":
      return "quickOpen";
    case "s":
      return "save";
    default:
      return undefined;
  }
};
