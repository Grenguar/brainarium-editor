import { contextBridge, ipcRenderer, webUtils } from "electron";

import type { BrainariumApi, ChooseVaultResult } from "../shared/contracts/api";
import type {
  CloudLinkRequest,
  CloudSyncStatus,
} from "../shared/contracts/cloud-sync";
import {
  type DesktopShellApi,
  type DesktopShellState,
  type DesktopWindowState,
  type DroppedItemResult,
  type MenuCommand,
  type NativeThemeSource,
  isDesktopWindowState,
  isMenuCommand,
} from "../shared/contracts/desktop-shell";
import type {
  BrainariumAppInfo,
  DocumentExportRequest,
  DocumentExportResult,
  DocumentSaveInput,
  DocumentSaveResult,
  DocumentReviewState,
  DocumentTrashResult,
  RecentVault,
  RestoredVaultSession,
  MarkdownChangeReview,
  PendingDocumentOpen,
  VaultDocumentContent,
  VaultImageContent,
  ImageImportResult,
  VaultImageRequest,
  VaultLinkGraph,
  VaultSearchResult,
  VaultSessionState,
  VaultSnapshot,
} from "../shared/contracts/vault";

/**
 * The native shell. Messages from main are checked again here, so the page
 * only ever sees an allowlisted menu command or a well-formed window state.
 */
const desktopShell: DesktopShellApi = {
  platform: process.platform,
  onMenuCommand: (callback: (command: MenuCommand) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, command: unknown) => {
      if (isMenuCommand(command)) callback(command);
    };
    ipcRenderer.on("shell:menuCommand", listener);
    return () => ipcRenderer.removeListener("shell:menuCommand", listener);
  },
  onWindowState: (
    callback: (state: DesktopWindowState) => void,
  ): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: unknown) => {
      if (isDesktopWindowState(state)) callback(state);
    };
    ipcRenderer.on("shell:windowState", listener);
    return () => ipcRenderer.removeListener("shell:windowState", listener);
  },
  openDroppedItem: (file: File): Promise<DroppedItemResult> => {
    // Only a file the OS dropped has a path; one built in script returns "".
    // The path goes straight to main and never back into the page.
    const droppedPath = (() => {
      try {
        return webUtils.getPathForFile(file);
      } catch {
        return "";
      }
    })();
    if (!droppedPath) return Promise.resolve({ kind: "unsupported" });
    return ipcRenderer.invoke("shell:openDropped", droppedPath);
  },
  setNativeTheme: (source: NativeThemeSource): void => {
    ipcRenderer.send("shell:nativeTheme", source);
  },
  setShellState: (state: DesktopShellState): void => {
    ipcRenderer.send("shell:state", state);
  },
};

const api: BrainariumApi = {
  desktopShell,
  appInfo: (): Promise<BrainariumAppInfo> => ipcRenderer.invoke("app:info"),
  chooseVault: (): Promise<ChooseVaultResult> =>
    ipcRenderer.invoke("vault:choose"),
  cloudSyncStatus: (): Promise<CloudSyncStatus> =>
    ipcRenderer.invoke("cloudSync:status"),
  listCloudVaults: (origin: string): Promise<RecentVault[]> =>
    ipcRenderer.invoke("cloudSync:listVaults", origin),
  linkCloudVault: (request: CloudLinkRequest): Promise<CloudSyncStatus> =>
    ipcRenderer.invoke("cloudSync:link", request),
  unlinkCloudVault: (): Promise<CloudSyncStatus> =>
    ipcRenderer.invoke("cloudSync:unlink"),
  syncCloudVaultNow: (): Promise<CloudSyncStatus> =>
    ipcRenderer.invoke("cloudSync:syncNow"),
  onCloudSyncStatus: (
    callback: (status: CloudSyncStatus) => void,
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      status: CloudSyncStatus,
    ) => callback(status);
    ipcRenderer.on("cloudSync:status", listener);
    return () => ipcRenderer.removeListener("cloudSync:status", listener);
  },
  createVault: (): Promise<VaultSnapshot> =>
    Promise.reject(
      new Error("Creating a cloud vault is not available in the desktop app."),
    ),
  readDocument: (relativePath: string): Promise<VaultDocumentContent> =>
    ipcRenderer.invoke("document:read", relativePath),
  changeReview: (
    relativePath: string,
  ): Promise<MarkdownChangeReview | undefined> =>
    ipcRenderer.invoke("document:changeReview", relativePath),
  markReviewed: (relativePath: string): Promise<DocumentReviewState[]> =>
    ipcRenderer.invoke("document:markReviewed", relativePath),
  readLocalImage: (request: VaultImageRequest): Promise<VaultImageContent> =>
    ipcRenderer.invoke("document:readLocalImage", request),
  importImage: (sourceRelativePath: string): Promise<ImageImportResult> =>
    ipcRenderer.invoke("document:importImage", sourceRelativePath),
  openExternalLink: (target: string): Promise<void> =>
    ipcRenderer.invoke("document:openExternal", target),
  saveDocument: (input: DocumentSaveInput): Promise<DocumentSaveResult> =>
    ipcRenderer.invoke("document:save", input),
  buildVaultLinkGraph: (): Promise<VaultLinkGraph> =>
    ipcRenderer.invoke("vault:linkGraph"),
  copyDocumentContent: (relativePath: string): Promise<void> =>
    ipcRenderer.invoke("document:copyContent", relativePath),
  copyDocumentPath: (relativePath: string): Promise<void> =>
    ipcRenderer.invoke("document:copyPath", relativePath),
  moveDocumentToTrash: (relativePath: string): Promise<DocumentTrashResult> =>
    ipcRenderer.invoke("document:moveToTrash", relativePath),
  listRecentVaults: (): Promise<RecentVault[]> =>
    ipcRenderer.invoke("vault:listRecent"),
  openRecentVault: (id: string): Promise<VaultSnapshot> =>
    ipcRenderer.invoke("vault:openRecent", id),
  restoreVaultSession: (): Promise<RestoredVaultSession> =>
    ipcRenderer.invoke("vault:restoreSession"),
  pendingDocumentOpen: (): Promise<PendingDocumentOpen | undefined> =>
    ipcRenderer.invoke("vault:pendingOpen"),
  onDocumentOpened: (
    callback: (opened: PendingDocumentOpen) => void,
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      opened: PendingDocumentOpen,
    ) => callback(opened);
    ipcRenderer.on("vault:openedDocument", listener);
    return () => ipcRenderer.removeListener("vault:openedDocument", listener);
  },
  saveVaultSession: (session: VaultSessionState): Promise<void> =>
    ipcRenderer.invoke("vault:saveSession", session),
  onVaultChanged: (
    callback: (snapshot: VaultSnapshot) => void,
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      snapshot: VaultSnapshot,
    ) => callback(snapshot);
    ipcRenderer.on("vault:changed", listener);
    return () => ipcRenderer.removeListener("vault:changed", listener);
  },
  onVaultGraphChanged: (
    callback: (graph: VaultLinkGraph) => void,
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      graph: VaultLinkGraph,
    ) => callback(graph);
    ipcRenderer.on("vault:graphChanged", listener);
    return () => ipcRenderer.removeListener("vault:graphChanged", listener);
  },
  searchVault: (query: string): Promise<VaultSearchResult[]> =>
    ipcRenderer.invoke("vault:search", query),
  reviewStates: (): Promise<DocumentReviewState[]> =>
    ipcRenderer.invoke("vault:reviewStates"),
  markAllReviewed: (): Promise<DocumentReviewState[]> =>
    ipcRenderer.invoke("vault:markAllReviewed"),
  exportDocumentPdf: (
    request: DocumentExportRequest,
  ): Promise<DocumentExportResult> =>
    ipcRenderer.invoke("document:exportPdf", request),
};

contextBridge.exposeInMainWorld("brainarium", api);
