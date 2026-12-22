import path from "node:path";

import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  nativeImage,
  shell,
} from "electron";
import squirrelStartup from "electron-squirrel-startup";

import { CloudSyncService, deviceIdFor } from "../core/cloud-sync-service";
import { VaultContext } from "../core/vault-context";
import {
  cloudOrigin,
  type CloudSyncStatus,
  isCloudLinkRequest,
} from "../shared/contracts/cloud-sync";
import { isDocumentExportRequest } from "../shared/contracts/guards";
import type {
  BrainariumAppInfo,
  DocumentExportResult,
  DocumentTrashResult,
  PendingDocumentOpen,
} from "../shared/contracts/vault";
import { exportDocumentToPdf } from "./export/document-pdf-export";
import { validatedExternalUrl } from "../shared/external-links";
import { DesktopShell } from "./shell/desktop-shell";
import { showOpenSheet } from "./shell/open-sheet";

declare const MAIN_WINDOW_WEBPACK_ENTRY: string;
declare const MAIN_WINDOW_PRELOAD_WEBPACK_ENTRY: string;

let vaultContext: VaultContext | undefined;
let cloudSyncService: CloudSyncService | undefined;

const appDescription = "A local-first editor for the files you already trust.";
const helpUrl = "https://github.com/Grenguar/brainarium-editor#readme";

const appInfo = (): BrainariumAppInfo => ({
  capabilities: {
    chooseVault: true,
    cloudSync: true,
    copyPath: true,
    createVault: false,
    exportPdf: true,
    importImage: true,
    recentVaults: true,
    trash: true,
  },
  description: appDescription,
  name: app.getName(),
  version: app.getVersion(),
});

/** Replace every clipboard representation so pasted vault data is plain text. */
const copyPlainText = (text: string): void => {
  clipboard.clear();
  clipboard.writeText(text);
};

// Squirrel starts the app only to create or remove its Windows shortcut.
// Quitting immediately keeps normal startup and installer maintenance separate.
if (squirrelStartup) {
  app.quit();
}

/**
 * The vault core needs `app.getPath`, which is only reliable once Electron is
 * ready, so it is created on first use rather than at module load.
 */
const vaults = (): VaultContext => {
  vaultContext ??= new VaultContext(
    {
      dataDir: app.getPath("userData"),
      indexerBin:
        process.env.BRAINARIUM_INDEXER_BIN ??
        (app.isPackaged
          ? path.join(process.resourcesPath, "brainarium-indexer")
          : path.join(
              app.getAppPath(),
              "rust",
              "target",
              "release",
              "brainarium-indexer",
            )),
    },
    {
      graphChanged: (graph) =>
        currentWindow()?.webContents.send("vault:graphChanged", graph),
      vaultChanged: (snapshot) => {
        currentWindow()?.webContents.send("vault:changed", snapshot);
        cloudSync().localChanged(snapshot.rootPath);
      },
    },
  );
  return vaultContext;
};

/**
 * Folder sync with cloud vaults (ADR-008). Status reaches the renderer only
 * for the vault it has open; other linked folders keep syncing quietly.
 */
const cloudSync = (): CloudSyncService => {
  cloudSyncService ??= new CloudSyncService({
    dataDir: app.getPath("userData"),
    deviceId: deviceIdFor(app.getPath("userData")),
    onStatus: (root: string, status: CloudSyncStatus) => {
      if (root === vaults().active?.rootPath) {
        currentWindow()?.webContents.send("cloudSync:status", status);
      }
    },
    trash: (absolutePath) => shell.trashItem(absolutePath),
  });
  return cloudSyncService;
};

const activeVaultRoot = (): string => {
  const root = vaults().active?.rootPath;
  if (!root) throw new Error("Open a vault first.");
  return root;
};

/**
 * The native shell owns the one main window: frame, menu, context menu,
 * appearance, and drops (see `./shell`). The vault core reaches the window
 * only through `currentWindow()`.
 */
const desktopShell = new DesktopShell({
  helpUrl,
  preload: MAIN_WINDOW_PRELOAD_WEBPACK_ENTRY,
  vaults: () => vaults(),
});

function currentWindow() {
  return desktopShell.mainWindow;
}

const createWindow = (): void => {
  const window = desktopShell.createWindow(MAIN_WINDOW_WEBPACK_ENTRY);
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => {
    event.preventDefault();
  });
};

ipcMain.handle("vault:choose", async (event): Promise<unknown> => {
  const owner = BrowserWindow.fromWebContents(event.sender);
  const result = await showOpenSheet(dialog, owner, {
    buttonLabel: "Open vault",
    // createDirectory adds New Folder on macOS, so a new vault starts here.
    properties: ["openDirectory", "createDirectory"],
    title: "Choose a Brainarium vault",
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { cancelled: true };
  }

  const snapshot = await vaults().openVault(result.filePaths[0]);
  desktopShell.refreshMenu();
  return { cancelled: false, snapshot };
});

/**
 * macOS delivers a double-clicked file through `open-file`, which can fire
 * before the app is ready and before any window exists. Paths are queued and
 * handed over when the renderer asks for them, so an opened file wins over the
 * restored session deterministically instead of racing it.
 */
const pendingOpenPaths: string[] = [];
let rendererReady = false;

app.on("open-file", (event, filePath) => {
  event.preventDefault();
  pendingOpenPaths.push(filePath);
  void deliverPendingOpen();
});

async function deliverPendingOpen(): Promise<void> {
  if (!rendererReady || !currentWindow()) return;
  for (const filePath of pendingOpenPaths.splice(0)) {
    const opened = await vaults().resolveFileOpen(filePath);
    if (opened)
      currentWindow()?.webContents.send("vault:openedDocument", opened);
  }
}

ipcMain.handle(
  "vault:pendingOpen",
  async (): Promise<PendingDocumentOpen | undefined> => {
    rendererReady = true;
    for (const filePath of pendingOpenPaths.splice(0)) {
      const opened = await vaults().resolveFileOpen(filePath);
      if (opened) return opened;
    }
    return undefined;
  },
);

ipcMain.handle("app:info", (): BrainariumAppInfo => appInfo());

ipcMain.handle("cloudSync:status", () =>
  cloudSync().status(vaults().active?.rootPath),
);

ipcMain.handle("cloudSync:listVaults", (_event, origin: unknown) => {
  const valid = cloudOrigin(origin);
  if (!valid) throw new Error("That server address is not allowed.");
  return cloudSync().listVaults(valid);
});

ipcMain.handle("cloudSync:link", (_event, request: unknown) => {
  if (!isCloudLinkRequest(request)) {
    throw new Error("Choose a server address and a cloud vault name.");
  }
  return cloudSync().link(activeVaultRoot(), request);
});

ipcMain.handle("cloudSync:unlink", () => cloudSync().unlink(activeVaultRoot()));

ipcMain.handle("cloudSync:syncNow", () =>
  cloudSync().syncNow(activeVaultRoot()),
);

ipcMain.handle("vault:restoreSession", () => vaults().restoreSession());

ipcMain.handle("vault:saveSession", (_event, session: unknown) =>
  vaults().saveSession(session),
);

ipcMain.handle("vault:listRecent", () => vaults().listRecent());

ipcMain.handle("vault:openRecent", async (_event, id: unknown) => {
  const snapshot = await vaults().openRecent(id);
  desktopShell.refreshMenu();
  return snapshot;
});

ipcMain.handle("document:save", (_event, input: unknown) =>
  vaults().saveDocument(input),
);

ipcMain.handle("vault:reviewStates", () => vaults().reviewStates());

ipcMain.handle("document:changeReview", (_event, relativePath: unknown) =>
  vaults().changeReview(relativePath),
);

ipcMain.handle("document:markReviewed", (_event, relativePath: unknown) =>
  vaults().markReviewed(relativePath),
);

ipcMain.handle(
  "document:exportPdf",
  async (_event, request: unknown): Promise<DocumentExportResult> => {
    const activeVault = vaults().active;
    if (!activeVault || !isDocumentExportRequest(request)) {
      throw new Error("Open a document before exporting it to PDF.");
    }
    return exportDocumentToPdf(
      activeVault,
      request.relativePath,
      currentWindow(),
    );
  },
);

ipcMain.handle("vault:markAllReviewed", () => vaults().markAllReviewed());

/**
 * Moves one scanned vault file to the Trash. The core resolves and re-checks
 * the path against the vault's own document list. Nothing is ever unlinked:
 * `shell.trashItem` keeps the action recoverable, and the watcher reconciles
 * the tree and the open document on its own.
 */
ipcMain.handle(
  "document:moveToTrash",
  async (_event, relativePath: unknown): Promise<DocumentTrashResult> => {
    const target = await vaults().resolveListedDocument(relativePath);
    const requested = relativePath as string;
    if (!target) return { relativePath: requested, status: "missing" };
    await shell.trashItem(target.absolutePath);
    return { relativePath: requested, status: "trashed" };
  },
);

ipcMain.handle("vault:linkGraph", () => vaults().linkGraph());

ipcMain.handle("vault:search", (_event, query: unknown) =>
  vaults().search(query),
);

ipcMain.handle("document:read", (_event, relativePath: unknown) =>
  vaults().readDocument(relativePath),
);

ipcMain.handle("document:readLocalImage", (_event, request: unknown) =>
  vaults().readLocalImage(request),
);

ipcMain.handle(
  "document:importImage",
  async (event, sourceRelativePath: unknown): Promise<unknown> => {
    if (!vaults().active || typeof sourceRelativePath !== "string") {
      throw new Error("Open a Markdown note before moving an image.");
    }
    const owner = BrowserWindow.fromWebContents(event.sender);
    const result = await showOpenSheet(dialog, owner, {
      filters: [
        {
          extensions: ["avif", "gif", "jpeg", "jpg", "png", "webp"],
          name: "Images",
        },
      ],
      properties: ["openFile"],
      title: "Move image into this vault",
    });
    if (result.canceled || result.filePaths.length === 0) {
      throw new Error("Image selection was cancelled.");
    }
    return vaults().importImage(sourceRelativePath, result.filePaths[0]);
  },
);

ipcMain.handle(
  "document:openExternal",
  async (_event, target: unknown): Promise<void> => {
    if (typeof target !== "string") {
      throw new Error("A valid external link is required.");
    }
    const url = validatedExternalUrl(target);
    if (!url) {
      throw new Error("That external link is not allowed.");
    }
    await shell.openExternal(url);
  },
);

ipcMain.handle(
  "document:copyContent",
  async (_event, relativePath: unknown): Promise<void> => {
    copyPlainText(await vaults().documentText(relativePath));
  },
);

ipcMain.handle(
  "document:copyPath",
  async (_event, relativePath: unknown): Promise<void> => {
    copyPlainText(vaults().documentHostPath(relativePath));
  },
);

// Packaged builds take the dock icon from the .app bundle (packagerConfig.icon).
// `electron-forge start` runs the bare Electron binary, so set it by hand in dev.
const applyDevDockIcon = () => {
  if (process.platform !== "darwin" || app.isPackaged || !app.dock) {
    return;
  }
  const image = nativeImage.createFromPath(
    path.join(app.getAppPath(), "assets", "icon-1024.png"),
  );
  if (!image.isEmpty()) {
    app.dock.setIcon(image);
  }
};

app.whenReady().then(() => {
  applyDevDockIcon();
  // macOS prints `version` in parentheses after the application version and
  // falls back to the bundle's build number, which is the same 0.x.y; an
  // empty string keeps the panel to a single "Version 0.x.y".
  app.setAboutPanelOptions({
    applicationName: app.getName(),
    applicationVersion: app.getVersion(),
    copyright: "Copyright © 2026 Brainarium contributors",
    version: "",
  });
  vaults();
  void cloudSync().start();
  // Coming back to the app is when edits made on another device matter;
  // an unchanged cloud costs one 304.
  app.on("browser-window-focus", () => cloudSync().checkAll());
  desktopShell.install();
  createWindow();

  app.on("activate", () => {
    if (!currentWindow()) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("before-quit", () => {
  cloudSyncService?.stop();
  vaultContext?.close();
});
