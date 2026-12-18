import type { DocumentKind, PendingDocumentOpen, VaultSnapshot } from "./vault";

/**
 * The native desktop shell around the renderer: the application menu, the
 * window title and proxy icon, the native appearance, and dropped files.
 *
 * Everything here crosses the preload bridge in one direction or the other,
 * so each message has a guard and both ends check it. The web client has no
 * shell; `BrainariumApi.desktopShell` is absent there.
 */

/**
 * Commands the application menu can ask the renderer to run. The renderer
 * runs the same function its keyboard shortcut runs, so a menu item and its
 * shortcut can never drift apart.
 */
export const MENU_ACTIONS = [
  "appearanceDark",
  "appearanceLight",
  "appearanceSystem",
  "back",
  "copyDocument",
  "exportPdf",
  "find",
  "findNext",
  "findPrevious",
  "forward",
  "openVault",
  "quickOpen",
  "save",
  "searchVault",
  "showChanges",
  "showConnections",
  "showGraph",
  "toggleRawSource",
  "toggleReadEdit",
  "toggleSidebar",
] as const;

export type MenuAction = (typeof MENU_ACTIONS)[number];

export const isMenuAction = (value: unknown): value is MenuAction =>
  typeof value === "string" &&
  (MENU_ACTIONS as readonly string[]).includes(value);

/** What the main process sends the renderer when a menu item is chosen. */
export type MenuCommand =
  { action: MenuAction } | { action: "openRecentVault"; vaultId: string };

export const isMenuCommand = (value: unknown): value is MenuCommand => {
  if (!value || typeof value !== "object") return false;
  const command = value as Record<string, unknown>;
  if (command.action === "openRecentVault") {
    return (
      typeof command.vaultId === "string" &&
      command.vaultId.length > 0 &&
      command.vaultId.length <= 256 &&
      Object.keys(command).length === 2
    );
  }
  return isMenuAction(command.action) && Object.keys(command).length === 1;
};

export const WORKSPACE_VIEWS = [
  "changes",
  "connections",
  "document",
  "graph",
] as const;

export type WorkspaceView = (typeof WORKSPACE_VIEWS)[number];

/**
 * The renderer's state as far as the menu and the window chrome care. Paths
 * are vault-relative; the main process resolves the proxy-icon path itself
 * against the active vault's document list.
 */
export type DesktopShellState = {
  /** View ▸ Appearance shows the in-app System/Light/Dark choice. */
  appearance?: NativeThemeSource;
  canGoBack: boolean;
  canGoForward: boolean;
  /** Markdown with unsaved edits: enables File ▸ Save and the close dot. */
  dirty: boolean;
  documentKind?: DocumentKind;
  documentPath?: string;
  documentTitle?: string;
  editorMode: "assisted" | "source";
  hasVault: boolean;
  sidebarVisible: boolean;
  vaultName?: string;
  viewMode: "editor" | "preview";
  workspaceView: WorkspaceView;
};

const DOCUMENT_KINDS: readonly DocumentKind[] = [
  "csv",
  "html",
  "image",
  "json",
  "markdown",
  "pdf",
  "text",
  "xml",
];

const SHELL_STATE_KEYS = new Set([
  "appearance",
  "canGoBack",
  "canGoForward",
  "dirty",
  "documentKind",
  "documentPath",
  "documentTitle",
  "editorMode",
  "hasVault",
  "sidebarVisible",
  "vaultName",
  "viewMode",
  "workspaceView",
]);

const optionalText = (value: unknown, maxLength: number): boolean =>
  value === undefined ||
  (typeof value === "string" && value.length <= maxLength);

export const isDesktopShellState = (
  value: unknown,
): value is DesktopShellState => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const state = value as Record<string, unknown>;
  if (Object.keys(state).some((key) => !SHELL_STATE_KEYS.has(key))) {
    return false;
  }
  return (
    (state.appearance === undefined || isNativeThemeSource(state.appearance)) &&
    typeof state.canGoBack === "boolean" &&
    typeof state.canGoForward === "boolean" &&
    typeof state.dirty === "boolean" &&
    typeof state.hasVault === "boolean" &&
    typeof state.sidebarVisible === "boolean" &&
    (state.editorMode === "assisted" || state.editorMode === "source") &&
    (state.viewMode === "editor" || state.viewMode === "preview") &&
    (WORKSPACE_VIEWS as readonly unknown[]).includes(state.workspaceView) &&
    (state.documentKind === undefined ||
      DOCUMENT_KINDS.includes(state.documentKind as DocumentKind)) &&
    optionalText(state.documentPath, 4096) &&
    optionalText(state.documentTitle, 512) &&
    optionalText(state.vaultName, 512)
  );
};

/** The in-app appearance choice the native window follows. */
export type NativeThemeSource = "dark" | "light" | "system";

export const isNativeThemeSource = (
  value: unknown,
): value is NativeThemeSource =>
  value === "dark" || value === "light" || value === "system";

/** Window chrome state the renderer lays out around (traffic lights). */
export type DesktopWindowState = { fullScreen: boolean };

export const isDesktopWindowState = (
  value: unknown,
): value is DesktopWindowState =>
  !!value &&
  typeof value === "object" &&
  typeof (value as Record<string, unknown>).fullScreen === "boolean";

/** The outcome of dropping one item from Finder onto the window. */
export type DroppedItemResult =
  | { kind: "vault"; snapshot: VaultSnapshot }
  | { kind: "document"; opened: PendingDocumentOpen }
  | { kind: "unsupported" };

/**
 * The shell as the renderer sees it. Every method is fire-and-forget or
 * returns validated data; none exposes a path the person did not choose.
 */
export type DesktopShellApi = {
  /** `process.platform` of the host, for platform-specific window chrome. */
  readonly platform: string;
  onMenuCommand(callback: (command: MenuCommand) => void): () => void;
  onWindowState(callback: (state: DesktopWindowState) => void): () => void;
  /**
   * Opens a file or folder dropped from Finder. The preload resolves the
   * path itself, so the page never handles host paths, and files the page
   * built in script have no path and are refused.
   */
  openDroppedItem(file: File): Promise<DroppedItemResult>;
  setNativeTheme(source: NativeThemeSource): void;
  setShellState(state: DesktopShellState): void;
};
