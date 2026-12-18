import type { CloudLinkRequest, CloudSyncStatus } from "./cloud-sync";
import type { DesktopShellApi } from "./desktop-shell";
import type {
  BrainariumAppInfo,
  DocumentExportRequest,
  DocumentExportResult,
  DocumentReviewState,
  DocumentSaveInput,
  DocumentSaveResult,
  DocumentTrashResult,
  ImageImportResult,
  MarkdownChangeReview,
  PendingDocumentOpen,
  RecentVault,
  RestoredVaultSession,
  VaultDocumentContent,
  VaultImageContent,
  VaultImageRequest,
  VaultLinkGraph,
  VaultSearchResult,
  VaultSessionState,
  VaultSnapshot,
} from "./vault";

export type ChooseVaultResult =
  { cancelled: true } | { cancelled: false; snapshot: VaultSnapshot };

/**
 * The renderer's entire view of its host. The desktop app implements it over
 * preload IPC; the self-hosted web server implements it over HTTP. Both sides
 * validate arguments with the guards in `./guards` before touching the vault.
 */
export type BrainariumApi = {
  appInfo(): Promise<BrainariumAppInfo>;
  chooseVault(): Promise<ChooseVaultResult>;
  createVault(name: string): Promise<VaultSnapshot>;
  cloudSyncStatus(): Promise<CloudSyncStatus>;
  listCloudVaults(origin: string): Promise<RecentVault[]>;
  linkCloudVault(request: CloudLinkRequest): Promise<CloudSyncStatus>;
  unlinkCloudVault(): Promise<CloudSyncStatus>;
  syncCloudVaultNow(): Promise<CloudSyncStatus>;
  onCloudSyncStatus(callback: (status: CloudSyncStatus) => void): () => void;
  copyDocumentContent(relativePath: string): Promise<void>;
  copyDocumentPath(relativePath: string): Promise<void>;
  moveDocumentToTrash(relativePath: string): Promise<DocumentTrashResult>;
  buildVaultLinkGraph(): Promise<VaultLinkGraph>;
  listRecentVaults(): Promise<RecentVault[]>;
  openRecentVault(id: string): Promise<VaultSnapshot>;
  restoreVaultSession(): Promise<RestoredVaultSession>;
  pendingDocumentOpen(): Promise<PendingDocumentOpen | undefined>;
  onDocumentOpened(callback: (opened: PendingDocumentOpen) => void): () => void;
  saveVaultSession(session: VaultSessionState): Promise<void>;
  onVaultChanged(callback: (snapshot: VaultSnapshot) => void): () => void;
  onVaultGraphChanged(callback: (graph: VaultLinkGraph) => void): () => void;
  openExternalLink(target: string): Promise<void>;
  readLocalImage(request: VaultImageRequest): Promise<VaultImageContent>;
  importImage(sourceRelativePath: string): Promise<ImageImportResult>;
  changeReview(relativePath: string): Promise<MarkdownChangeReview | undefined>;
  markReviewed(relativePath: string): Promise<DocumentReviewState[]>;
  searchVault(query: string): Promise<VaultSearchResult[]>;
  exportDocumentPdf(
    request: DocumentExportRequest,
  ): Promise<DocumentExportResult>;
  markAllReviewed(): Promise<DocumentReviewState[]>;
  reviewStates(): Promise<DocumentReviewState[]>;
  readDocument(relativePath: string): Promise<VaultDocumentContent>;
  saveDocument(input: DocumentSaveInput): Promise<DocumentSaveResult>;
  /** The native window and menu; only the desktop app has one. */
  desktopShell?: DesktopShellApi;
  /**
   * The open vault's id, for the web client's address bar. Only the web
   * client has an address bar; the desktop app leaves this undefined.
   */
  currentVaultId?: () => string | undefined;
};
