import { stat } from "node:fs/promises";
import path from "node:path";

import {
  app,
  BrowserWindow,
  clipboard,
  ipcMain,
  Menu,
  nativeTheme,
  screen,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from "electron";

import type { VaultContext } from "../../core/vault-context";
import {
  type DesktopShellState,
  type DroppedItemResult,
  type MenuCommand,
  isDesktopShellState,
  isNativeThemeSource,
} from "../../shared/contracts/desktop-shell";
import { appMenuTemplate } from "./app-menu";
import { contextMenuTemplate } from "./context-menu";
import { restoredBounds, WindowStateStore } from "./window-state";

const isMac = process.platform === "darwin";

/** Solid window colours for platforms without a vibrant sidebar. */
const LIGHT_BACKGROUND = "#e7e4da";
const DARK_BACKGROUND = "#202725";

const SIZE_LIMITS = {
  defaultHeight: 900,
  defaultWidth: 1440,
  minHeight: 600,
  minWidth: 960,
};

export type DesktopShellOptions = {
  helpUrl: string;
  preload: string;
  vaults: () => VaultContext;
};

/**
 * The native shell around the one main window: frame, menu, context menu,
 * appearance, and drops. Every renderer message is checked for its sender
 * and its shape before it changes anything.
 */
export class DesktopShell {
  private window: BrowserWindow | undefined;
  private state: DesktopShellState | undefined;
  private menuKey = "";
  private windowState: WindowStateStore | undefined;

  constructor(private readonly options: DesktopShellOptions) {}

  get mainWindow(): BrowserWindow | undefined {
    return this.window;
  }

  /** Registers IPC once; windows come and go on macOS. */
  install(): void {
    ipcMain.on("shell:state", (event, state: unknown) => {
      if (!this.fromMainWindow(event) || !isDesktopShellState(state)) return;
      this.applyState(state);
    });
    ipcMain.on("shell:nativeTheme", (event, source: unknown) => {
      if (!this.fromMainWindow(event) || !isNativeThemeSource(source)) return;
      nativeTheme.themeSource = source;
      if (!isMac) this.window?.setBackgroundColor(this.solidBackground());
    });
    ipcMain.handle(
      "shell:openDropped",
      (event, droppedPath: unknown): Promise<DroppedItemResult> =>
        this.fromMainWindow(event)
          ? this.openDropped(droppedPath)
          : Promise.resolve({ kind: "unsupported" }),
    );
    void this.rebuildMenu();
  }

  createWindow(entry: string): BrowserWindow {
    this.windowState ??= WindowStateStore.in(app.getPath("userData"));
    const saved = this.windowState.load();
    const workAreas = [
      screen.getPrimaryDisplay().workArea,
      ...screen
        .getAllDisplays()
        .filter((display) => display.id !== screen.getPrimaryDisplay().id)
        .map((display) => display.workArea),
    ];
    const frame = restoredBounds(saved?.bounds, workAreas, SIZE_LIMITS);

    const window = new BrowserWindow({
      ...frame,
      minHeight: SIZE_LIMITS.minHeight,
      minWidth: SIZE_LIMITS.minWidth,
      // Shown on ready-to-show so the first frame is the painted app.
      show: false,
      title: app.getName(),
      ...(isMac
        ? {
            // The vibrant material is the background until the page paints.
            backgroundColor: "#00000000",
            titleBarStyle: "hiddenInset" as const,
            trafficLightPosition: { x: 18, y: 18 },
            vibrancy: "sidebar" as const,
            visualEffectState: "followWindow" as const,
          }
        : { backgroundColor: this.solidBackground() }),
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        preload: this.options.preload,
        sandbox: true,
        spellcheck: true,
      },
    });
    this.window = window;

    window.once("ready-to-show", () => {
      if (saved?.isMaximized && !saved.isFullScreen) window.maximize();
      window.show();
      if (saved?.isFullScreen) window.setFullScreen(true);
    });

    const remember = (): void => {
      if (window.isDestroyed()) return;
      this.windowState?.schedule({
        bounds: window.getNormalBounds(),
        isFullScreen: window.isFullScreen(),
        isMaximized: window.isMaximized(),
      });
    };
    window.on("resize", remember);
    window.on("move", remember);
    window.on("maximize", remember);
    window.on("unmaximize", remember);

    const sendWindowState = (): void => {
      if (window.isDestroyed()) return;
      window.webContents.send("shell:windowState", {
        fullScreen: window.isFullScreen(),
      });
    };
    window.on("enter-full-screen", () => {
      sendWindowState();
      remember();
    });
    window.on("leave-full-screen", () => {
      sendWindowState();
      remember();
    });
    window.webContents.on("did-finish-load", sendWindowState);

    window.on("close", () => {
      remember();
      this.windowState?.flushSync();
    });
    window.on("closed", () => {
      if (this.window === window) this.window = undefined;
      this.state = undefined;
      void this.rebuildMenu();
    });

    window.webContents.on("context-menu", (_event, params) => {
      const template = contextMenuTemplate(
        params,
        {
          copyPlainText: (text) => {
            clipboard.clear();
            clipboard.writeText(text);
          },
          learnSpelling: (word) =>
            window.webContents.session.addWordToSpellCheckerDictionary(word),
          lookUp: () => window.webContents.showDefinitionForSelection(),
          replaceMisspelling: (word) =>
            window.webContents.replaceMisspelling(word),
        },
        isMac,
      );
      if (template.length > 0) {
        Menu.buildFromTemplate(template).popup({ window });
      }
    });

    void window.loadURL(entry);
    return window;
  }

  /** Called after main opens a vault on its own, so Open Recent is current. */
  refreshMenu(): void {
    void this.rebuildMenu(true);
  }

  private fromMainWindow(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
    return (
      this.window !== undefined &&
      !this.window.isDestroyed() &&
      event.sender === this.window.webContents
    );
  }

  private solidBackground(): string {
    return nativeTheme.shouldUseDarkColors ? DARK_BACKGROUND : LIGHT_BACKGROUND;
  }

  private send(command: MenuCommand): void {
    const window = this.window ?? BrowserWindow.getAllWindows()[0];
    if (!window || window.isDestroyed()) return;
    window.webContents.send("shell:menuCommand", command);
  }

  private applyState(state: DesktopShellState): void {
    const previous = this.state;
    this.state = state;
    const window = this.window;
    if (window && !window.isDestroyed()) {
      window.setTitle(state.documentTitle ?? state.vaultName ?? app.getName());
      if (isMac) {
        window.setRepresentedFilename(this.hostPathFor(state));
        window.setDocumentEdited(state.dirty);
      }
    }
    // Open Recent can only change when the open vault does.
    void this.rebuildMenu(previous?.vaultName !== state.vaultName);
  }

  /** The proxy-icon path, only ever for a document the vault lists. */
  private hostPathFor(state: DesktopShellState): string {
    if (!state.documentPath) return "";
    try {
      return this.options.vaults().documentHostPath(state.documentPath);
    } catch {
      return "";
    }
  }

  private recentVaults: Awaited<ReturnType<VaultContext["listRecent"]>> = [];

  private async rebuildMenu(refreshRecents = true): Promise<void> {
    if (refreshRecents) {
      try {
        this.recentVaults = await this.options.vaults().listRecent();
      } catch {
        this.recentVaults = [];
      }
    }
    const key = JSON.stringify([this.state, this.recentVaults]);
    if (key === this.menuKey) return;
    this.menuKey = key;
    Menu.setApplicationMenu(
      Menu.buildFromTemplate(
        appMenuTemplate({
          appName: app.getName(),
          isMac,
          isPackaged: app.isPackaged,
          openHelp: () => void shell.openExternal(this.options.helpUrl),
          recentVaults: this.recentVaults,
          send: (command) => this.send(command),
          state: this.state,
        }),
      ),
    );
  }

  /**
   * A folder dropped from Finder opens as a vault; a supported file opens
   * the way a double-clicked one does. The path came from the OS drop, via
   * the preload, and is checked again here.
   */
  private async openDropped(droppedPath: unknown): Promise<DroppedItemResult> {
    if (
      typeof droppedPath !== "string" ||
      droppedPath.length === 0 ||
      droppedPath.length > 4096 ||
      !path.isAbsolute(droppedPath)
    ) {
      return { kind: "unsupported" };
    }
    try {
      const info = await stat(droppedPath);
      if (info.isDirectory()) {
        const snapshot = await this.options.vaults().openVault(droppedPath);
        this.refreshMenu();
        return { kind: "vault", snapshot };
      }
      if (info.isFile()) {
        const opened = await this.options.vaults().resolveFileOpen(droppedPath);
        if (!opened) return { kind: "unsupported" };
        this.refreshMenu();
        return { kind: "document", opened };
      }
    } catch {
      // Unreadable or vanished between the drop and now.
    }
    return { kind: "unsupported" };
  }
}
