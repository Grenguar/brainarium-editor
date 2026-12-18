import type { MenuItemConstructorOptions } from "electron";

import type {
  DesktopShellState,
  MenuAction,
  MenuCommand,
} from "../../shared/contracts/desktop-shell";
import type { RecentVault } from "../../shared/contracts/vault";
import { hasTextContent } from "../../shared/documents";

export type AppMenuOptions = {
  appName: string;
  isMac: boolean;
  /** Reload and the developer tools exist only in development builds. */
  isPackaged: boolean;
  openHelp: () => void;
  recentVaults: readonly RecentVault[];
  send: (command: MenuCommand) => void;
  /** Undefined until the renderer reports, which reads as "no vault open". */
  state: DesktopShellState | undefined;
};

/** Open Recent stays short; the sidebar lists every remembered vault. */
const MAX_RECENT_MENU_ITEMS = 10;

/**
 * Accelerators shown in the menu. The renderer's keydown handler binds the
 * same keys and claims them first, so a key press runs once; the menu item
 * is the discoverable path and the mouse path to the same action.
 */
export const menuAccelerators = (
  isMac: boolean,
): Partial<Record<MenuAction, string>> => ({
  back: isMac ? "Cmd+[" : "Alt+Left",
  copyDocument: "Shift+CmdOrCtrl+C",
  find: "CmdOrCtrl+F",
  findNext: "CmdOrCtrl+G",
  findPrevious: "Shift+CmdOrCtrl+G",
  forward: isMac ? "Cmd+]" : "Alt+Right",
  openVault: "CmdOrCtrl+O",
  quickOpen: "CmdOrCtrl+P",
  save: "CmdOrCtrl+S",
  searchVault: "Shift+CmdOrCtrl+F",
  showChanges: "Shift+CmdOrCtrl+U",
  showConnections: "Shift+Alt+CmdOrCtrl+G",
  showGraph: "Alt+CmdOrCtrl+G",
  toggleRawSource: "Shift+CmdOrCtrl+M",
  toggleReadEdit: "CmdOrCtrl+E",
  toggleSidebar: isMac ? "Ctrl+Cmd+S" : "Ctrl+Shift+L",
});

/**
 * The application menu as a plain template, so it can be checked without
 * Electron. Items are enabled from the renderer's last reported state.
 */
export const appMenuTemplate = ({
  appName,
  isMac,
  isPackaged,
  openHelp,
  recentVaults,
  send,
  state,
}: AppMenuOptions): MenuItemConstructorOptions[] => {
  const keys = menuAccelerators(isMac);
  const hasVault = state?.hasVault === true;
  const kind = hasVault ? state?.documentKind : undefined;
  const isMarkdown = kind === "markdown";
  const hasText = kind !== undefined && hasTextContent(kind);
  const dirty = state?.dirty === true;

  const action = (
    label: string,
    id: MenuAction,
    enabled: boolean,
    extra: Partial<MenuItemConstructorOptions> = {},
  ): MenuItemConstructorOptions => ({
    accelerator: keys[id],
    click: () => send({ action: id }),
    enabled,
    id,
    label,
    ...extra,
  });

  const recentItems: MenuItemConstructorOptions[] =
    recentVaults.length > 0
      ? recentVaults.slice(0, MAX_RECENT_MENU_ITEMS).map((recent) => ({
          click: () => send({ action: "openRecentVault", vaultId: recent.id }),
          label: recent.name,
        }))
      : [{ enabled: false, label: "No Recent Vaults" }];

  const appMenu: MenuItemConstructorOptions = {
    label: appName,
    submenu: [
      { label: `About ${appName}`, role: "about" },
      { type: "separator" },
      { role: "services" },
      { type: "separator" },
      { label: `Hide ${appName}`, role: "hide" },
      { role: "hideOthers" },
      { role: "unhide" },
      { type: "separator" },
      { label: `Quit ${appName}`, role: "quit" },
    ],
  };

  const fileMenu: MenuItemConstructorOptions = {
    label: "File",
    submenu: [
      action("Open Vault…", "openVault", true),
      { id: "openRecent", label: "Open Recent", submenu: recentItems },
      { type: "separator" },
      action("Quick Open…", "quickOpen", hasVault),
      { type: "separator" },
      action("Save", "save", isMarkdown && dirty),
      action("Export as PDF…", "exportPdf", hasText && !dirty),
      { type: "separator" },
      { label: "Close Window", role: "close" },
      ...(isMac
        ? []
        : [{ type: "separator" as const }, { role: "quit" as const }]),
    ],
  };

  const editMenu: MenuItemConstructorOptions = {
    label: "Edit",
    submenu: [
      { role: "undo" },
      { role: "redo" },
      { type: "separator" },
      { role: "cut" },
      { role: "copy" },
      { role: "paste" },
      ...(isMac
        ? [{ role: "pasteAndMatchStyle" as const }, { role: "delete" as const }]
        : []),
      { role: "selectAll" },
      { type: "separator" },
      action("Copy Document Content", "copyDocument", hasText),
      { type: "separator" },
      {
        label: "Find",
        submenu: [
          action("Find…", "find", isMarkdown),
          action("Find Next", "findNext", isMarkdown),
          action("Find Previous", "findPrevious", isMarkdown),
          { type: "separator" },
          action("Search Vault…", "searchVault", hasVault),
        ],
      },
      ...(isMac
        ? [
            { type: "separator" as const },
            {
              label: "Speech",
              submenu: [
                { role: "startSpeaking" as const },
                { role: "stopSpeaking" as const },
              ],
            },
          ]
        : []),
    ],
  };

  const sidebarVisible = state?.sidebarVisible !== false;
  const editing = isMarkdown && state?.viewMode === "editor";
  const viewMenu: MenuItemConstructorOptions = {
    label: "View",
    submenu: [
      action(
        sidebarVisible ? "Hide Sidebar" : "Show Sidebar",
        "toggleSidebar",
        hasVault,
      ),
      { type: "separator" },
      action("Edit Mode", "toggleReadEdit", isMarkdown, {
        checked: editing,
        type: "checkbox",
      }),
      action("Raw Markdown Source", "toggleRawSource", isMarkdown, {
        checked: editing && state?.editorMode === "source",
        type: "checkbox",
      }),
      { type: "separator" },
      // Edit ▸ Find carries the shortcut; one key equivalent per action.
      action("Search Vault", "searchVault", hasVault, {
        accelerator: undefined,
      }),
      action("Graph", "showGraph", hasVault, {
        checked: hasVault && state?.workspaceView === "graph",
        type: "checkbox",
      }),
      action("Connections", "showConnections", hasVault, {
        checked: hasVault && state?.workspaceView === "connections",
        type: "checkbox",
      }),
      action("Changes", "showChanges", hasVault, {
        checked: hasVault && state?.workspaceView === "changes",
        type: "checkbox",
      }),
      { type: "separator" },
      action("Back", "back", hasVault && state?.canGoBack === true),
      action("Forward", "forward", hasVault && state?.canGoForward === true),
      { type: "separator" },
      {
        id: "appearance",
        label: "Appearance",
        // Radio items: exactly one is checked, from the renderer's choice
        // (System until it reports otherwise).
        submenu: (
          [
            ["System", "appearanceSystem", "system"],
            ["Light", "appearanceLight", "light"],
            ["Dark", "appearanceDark", "dark"],
          ] as const
        ).map(([label, id, source]) =>
          action(label, id, true, {
            checked: (state?.appearance ?? "system") === source,
            type: "radio",
          }),
        ),
      },
      { type: "separator" },
      { role: "resetZoom" },
      { role: "zoomIn" },
      { role: "zoomOut" },
      { type: "separator" },
      { role: "togglefullscreen" },
      ...(isPackaged
        ? []
        : [
            { type: "separator" as const },
            { role: "reload" as const },
            { role: "forceReload" as const },
            { role: "toggleDevTools" as const },
          ]),
    ],
  };

  const windowMenu: MenuItemConstructorOptions = { role: "windowMenu" };

  const helpMenu: MenuItemConstructorOptions = {
    role: "help",
    submenu: [
      { click: openHelp, label: `${appName} Help` },
      ...(isMac
        ? []
        : [{ type: "separator" as const }, { role: "about" as const }]),
    ],
  };

  return [
    ...(isMac ? [appMenu] : []),
    fileMenu,
    editMenu,
    viewMenu,
    windowMenu,
    helpMenu,
  ];
};
