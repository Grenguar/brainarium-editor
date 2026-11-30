import { access, realpath } from "node:fs/promises";
import path from "node:path";

import { RustIndexerService } from "../main/indexer/rust-indexer-service";
import { isPathInside } from "../main/security/vault-paths";
import { relativePathIn, vaultForFile } from "../main/vault/open-target";
import { RecentVaultStore } from "../main/vault/recent-vaults";
import {
  importVaultImage,
  readVaultImage,
  readVaultImageDocument,
} from "../main/vault/vault-image-reader";
import { readVaultPdfDocument } from "../main/vault/vault-pdf-reader";
import {
  readVaultDocument,
  saveVaultDocument,
} from "../main/vault/vault-reader";
import { VaultReviewStore } from "../main/vault/vault-review-store";
import {
  isSupportedVaultDocument,
  scanSingleFile,
  scanVault,
} from "../main/vault/vault-scanner";
import { searchVault } from "../main/vault/vault-search";
import { VaultSessionStore } from "../main/vault/vault-session-state";
import { VaultWatcher } from "../main/vault/vault-watcher";
import {
  isSaveInput,
  isVaultImageRequest,
  isVaultSessionState,
} from "../shared/contracts/guards";
import type {
  DocumentReviewState,
  DocumentSaveResult,
  ImageImportResult,
  MarkdownChangeReview,
  PendingDocumentOpen,
  RecentVault,
  RestoredVaultSession,
  VaultDocumentContent,
  VaultImageContent,
  VaultLinkGraph,
  VaultSearchResult,
  VaultSessionState,
  VaultSnapshot,
} from "../shared/contracts/vault";

export type VaultContextOptions = {
  /** Directory for application data that must never enter a vault. */
  dataDir: string;
  /** Absolute path to the packaged or development `brainarium-indexer`. */
  indexerBin: string;
};

export type VaultContextListener = {
  graphChanged(graph: VaultLinkGraph): void;
  vaultChanged(snapshot: VaultSnapshot): void;
};

const markdownFingerprint = (snapshot: VaultSnapshot): string =>
  snapshot.documents
    .filter((document) => document.kind === "markdown")
    .map(
      (document) =>
        `${document.relativePath}\u0000${document.mtimeMs}\u0000${document.size}`,
    )
    .join("\n");

/** A stored session limited to documents the snapshot still lists. */
const storedStateFor = (
  stored: VaultSessionState,
  snapshot: VaultSnapshot,
): VaultSessionState => {
  const documentPaths = new Set(
    snapshot.documents.map((document) => document.relativePath),
  );
  return {
    activeDocumentPath: documentPaths.has(stored.activeDocumentPath ?? "")
      ? stored.activeDocumentPath
      : undefined,
    scrollPositions: Object.fromEntries(
      Object.entries(stored.scrollPositions).filter(([relativePath]) =>
        documentPaths.has(relativePath),
      ),
    ),
  };
};

/**
 * The one active vault of a Brainarium host, independent of how a renderer
 * reaches it. The Electron main process and the self-hosted web server are
 * both thin adapters over this class (ADR-007), so vault containment, save
 * versioning, watching, review, and graph refresh behave identically.
 *
 * Every method that takes renderer input validates it here, because both
 * transports deliver untrusted values. Nothing in this module may depend on
 * Electron.
 */
export class VaultContext {
  private activeVault: VaultSnapshot | undefined;
  private graphRebuildGeneration = 0;
  private readonly indexer: RustIndexerService;
  private readonly recentVaults: RecentVaultStore;
  private readonly reviews: VaultReviewStore;
  private readonly sessions: VaultSessionStore;
  private readonly watcher: VaultWatcher;

  constructor(
    options: VaultContextOptions,
    private readonly listener: VaultContextListener,
  ) {
    this.indexer = new RustIndexerService(options.indexerBin);
    this.recentVaults = new RecentVaultStore(
      path.join(options.dataDir, "recent-vaults.json"),
    );
    this.reviews = new VaultReviewStore(
      path.join(options.dataDir, "vault-review-v1.json"),
    );
    this.sessions = new VaultSessionStore(
      path.join(options.dataDir, "vault-session.json"),
    );
    this.watcher = new VaultWatcher(async (snapshot) => {
      const previousSnapshot = this.activeVault;
      this.activeVault = snapshot;
      this.listener.vaultChanged(snapshot);
      void this.refreshCachedGraphAfterMarkdownChange(
        previousSnapshot,
        snapshot,
      );
      // Awaited last, so the file tree updates immediately and the watcher
      // still treats a long reconciliation as backpressure on the next pass.
      await this.reviews.reconcile(snapshot);
    });
  }

  get active(): VaultSnapshot | undefined {
    return this.activeVault;
  }

  /** Stops watching. The context can open a vault again afterwards. */
  close(): void {
    this.watcher.stop();
  }

  async openVault(vaultPath: string): Promise<VaultSnapshot> {
    const snapshot = await scanVault(vaultPath);
    await this.recentVaults.remember(snapshot.rootPath);
    await this.sessions.rememberVault(snapshot.rootPath);
    this.activeVault = snapshot;
    this.watcher.start(snapshot);
    // Reconciling reads every Markdown note, so the vault must not wait on it.
    // The review store serializes its own work, so a later `reviewStates`
    // call queues behind this and still sees a full baseline.
    void this.reviews.reconcile(snapshot).catch(() => undefined);
    return snapshot;
  }

  /**
   * Opens one file on its own, with no vault behind it.
   *
   * Deliberately skips everything `openVault` does: the folder is not
   * remembered as a recent vault, it is not watched, and review state is not
   * reconciled against it. That last one matters — reconciling a one-document
   * snapshot against a folder that has been a real vault would prune every
   * other file's review baseline.
   */
  private async openLooseFile(
    resolvedPath: string,
  ): Promise<PendingDocumentOpen | undefined> {
    const snapshot = await scanSingleFile(resolvedPath);
    if (!snapshot) return undefined;
    this.watcher.stop();
    this.activeVault = snapshot;
    return { relativePath: snapshot.documents[0].relativePath, snapshot };
  }

  /** Opens a file the operating system handed to the host. */
  async resolveFileOpen(
    filePath: string,
  ): Promise<PendingDocumentOpen | undefined> {
    let resolvedPath: string;
    try {
      resolvedPath = await realpath(filePath);
    } catch {
      return undefined;
    }
    if (!isSupportedVaultDocument(path.basename(resolvedPath))) {
      return undefined;
    }

    const knownRoots = await Promise.all(
      (await this.recentVaults.paths()).map(async (root) => {
        try {
          return await realpath(root);
        } catch {
          return undefined;
        }
      }),
    );
    const known = vaultForFile(
      knownRoots.filter((root): root is string => root !== undefined),
      resolvedPath,
    );
    // No vault of yours contains it, so read just the file rather than
    // adopting the folder it happens to sit in.
    if (!known) return this.openLooseFile(resolvedPath);

    const snapshot = await this.openVault(known);
    const relativePath = relativePathIn(snapshot.rootPath, resolvedPath);
    // The scanner is the authority on what is readable: a file it skipped, or
    // one outside the resolved root, is not openable however it arrived.
    const listed = snapshot.documents.some(
      (document) => document.relativePath === relativePath,
    );
    return listed ? { relativePath, snapshot } : undefined;
  }

  async restoreSession(): Promise<RestoredVaultSession> {
    const stored = await this.sessions.restore();
    if (!stored.vaultPath) return { scrollPositions: {} };

    try {
      const snapshot = await this.openVault(stored.vaultPath);
      return { ...storedStateFor(stored, snapshot), snapshot };
    } catch {
      // A moved, deleted, or no-longer-readable folder must not block launch.
      await this.sessions.clear();
      return { scrollPositions: {} };
    }
  }

  /**
   * The stored session for an already open vault, limited to documents it
   * still lists. A host that serves one fixed vault uses this instead of
   * `restoreSession`, which may switch vaults.
   */
  async restoredState(snapshot: VaultSnapshot): Promise<VaultSessionState> {
    const stored = await this.sessions.restore();
    if (stored.vaultPath !== snapshot.rootPath) return { scrollPositions: {} };
    return storedStateFor(stored, snapshot);
  }

  async saveSession(session: unknown): Promise<void> {
    const activeVault = this.activeVault;
    if (!activeVault || !isVaultSessionState(session)) {
      throw new Error("No valid vault session is available.");
    }
    const documentPaths = new Set(
      activeVault.documents.map((document) => document.relativePath),
    );
    if (
      (session.activeDocumentPath &&
        !documentPaths.has(session.activeDocumentPath)) ||
      Object.keys(session.scrollPositions).some(
        (relativePath) => !documentPaths.has(relativePath),
      )
    ) {
      throw new Error("Vault session paths must be active vault documents.");
    }
    await this.sessions.rememberSession(activeVault.rootPath, session);
  }

  listRecent(): Promise<RecentVault[]> {
    return this.recentVaults.list();
  }

  async openRecent(id: unknown): Promise<VaultSnapshot> {
    if (typeof id !== "string") {
      throw new Error("Choose a valid recent vault.");
    }
    const vaultPath = await this.recentVaults.pathFor(id);
    if (!vaultPath) {
      throw new Error("That recent vault is no longer available.");
    }
    return this.openVault(vaultPath);
  }

  async saveDocument(input: unknown): Promise<DocumentSaveResult> {
    const activeVault = this.activeVault;
    if (!activeVault || !isSaveInput(input)) {
      throw new Error("No valid document save is available.");
    }
    const result = await saveVaultDocument(activeVault, input);
    if (result.status === "saved") {
      await this.reviews.recordReviewedText(
        activeVault.rootPath,
        result.document.relativePath,
        result.document.text,
      );
    }
    return result;
  }

  async reviewStates(): Promise<DocumentReviewState[]> {
    return this.activeVault
      ? this.reviews.states(this.activeVault.rootPath)
      : [];
  }

  async changeReview(
    relativePath: unknown,
  ): Promise<MarkdownChangeReview | undefined> {
    const activeVault = this.activeVault;
    if (!activeVault || typeof relativePath !== "string") {
      throw new Error("Open a Markdown document before viewing its changes.");
    }
    const document = activeVault.documents.find(
      (candidate) => candidate.relativePath === relativePath,
    );
    if (document?.kind !== "markdown") return undefined;
    return this.reviews.review(activeVault.rootPath, relativePath);
  }

  async markReviewed(relativePath: unknown): Promise<DocumentReviewState[]> {
    if (!this.activeVault || typeof relativePath !== "string") {
      throw new Error("Open a Markdown document before marking it reviewed.");
    }
    return this.reviews.markReviewed(this.activeVault.rootPath, relativePath);
  }

  async markAllReviewed(): Promise<DocumentReviewState[]> {
    if (!this.activeVault) {
      throw new Error("Open a vault before marking its changes reviewed.");
    }
    return this.reviews.markAllReviewed(this.activeVault.rootPath);
  }

  /**
   * Resolves a scanned vault file for a destructive host action such as the
   * Trash.
   *
   * The vault's own document list is the allowlist, and the path is
   * re-resolved and re-checked for containment afterwards, so a symlink
   * swapped in after the scan cannot redirect the action outside the vault.
   */
  async resolveListedDocument(
    relativePath: unknown,
  ): Promise<{ absolutePath: string } | undefined> {
    const activeVault = this.activeVault;
    if (!activeVault || typeof relativePath !== "string") {
      throw new Error("Open a vault before moving a file to the Trash.");
    }
    const listed = activeVault.documents.some(
      (candidate) => candidate.relativePath === relativePath,
    );
    if (!listed) return undefined;

    const rootPath = await realpath(activeVault.rootPath);
    let absolutePath: string;
    try {
      absolutePath = await realpath(path.join(rootPath, relativePath));
    } catch {
      return undefined;
    }
    return isPathInside(rootPath, absolutePath) ? { absolutePath } : undefined;
  }

  async linkGraph(): Promise<VaultLinkGraph> {
    if (!this.activeVault) {
      throw new Error("Open a vault before viewing its graph.");
    }
    return this.indexer.build(this.activeVault);
  }

  async search(query: unknown): Promise<VaultSearchResult[]> {
    if (!this.activeVault || typeof query !== "string") {
      throw new Error("Open a vault and enter a search query.");
    }
    return searchVault(this.activeVault, query);
  }

  async readDocument(relativePath: unknown): Promise<VaultDocumentContent> {
    const activeVault = this.activeVault;
    if (typeof relativePath !== "string" || !activeVault) {
      throw new Error("No active vault document is available.");
    }
    const document = activeVault.documents.find(
      (candidate) => candidate.relativePath === relativePath,
    );
    if (document?.kind === "image") {
      return readVaultImageDocument(activeVault, relativePath);
    }
    if (document?.kind === "pdf") {
      return readVaultPdfDocument(activeVault, relativePath);
    }
    return readVaultDocument(activeVault, relativePath);
  }

  async readLocalImage(request: unknown): Promise<VaultImageContent> {
    if (!this.activeVault || !isVaultImageRequest(request)) {
      throw new Error("No valid local image request is available.");
    }
    return readVaultImage(this.activeVault, request);
  }

  /**
   * Moves an image the host's own file picker selected into the vault. The
   * source path must come from the host, never from a renderer.
   */
  async importImage(
    sourceRelativePath: unknown,
    selectedImagePath: string,
  ): Promise<ImageImportResult> {
    if (!this.activeVault || typeof sourceRelativePath !== "string") {
      throw new Error("Open a Markdown note before moving an image.");
    }
    return importVaultImage(
      this.activeVault,
      sourceRelativePath,
      selectedImagePath,
    );
  }

  /** The current text of a listed text document, re-read from disk. */
  async documentText(relativePath: unknown): Promise<string> {
    const activeVault = this.activeVault;
    if (typeof relativePath !== "string" || !activeVault) {
      throw new Error("No active vault document is available.");
    }
    const selected = activeVault.documents.find(
      (document) => document.relativePath === relativePath,
    );
    if (selected?.kind === "pdf" || selected?.kind === "image") {
      throw new Error("This document has no text content to copy.");
    }
    return (await readVaultDocument(activeVault, relativePath)).text;
  }

  /** The host path of a listed document, for hosts that may reveal one. */
  documentHostPath(relativePath: unknown): string {
    const activeVault = this.activeVault;
    if (typeof relativePath !== "string" || !activeVault) {
      throw new Error("No active vault document is available.");
    }
    const document = activeVault.documents.find(
      (candidate) => candidate.relativePath === relativePath,
    );
    if (!document) {
      throw new Error("That document is no longer in the active vault.");
    }
    return path.join(activeVault.rootPath, document.relativePath);
  }

  private async refreshCachedGraphAfterMarkdownChange(
    previousSnapshot: VaultSnapshot | undefined,
    nextSnapshot: VaultSnapshot,
  ): Promise<void> {
    if (
      !previousSnapshot ||
      previousSnapshot.rootPath !== nextSnapshot.rootPath ||
      markdownFingerprint(previousSnapshot) ===
        markdownFingerprint(nextSnapshot)
    ) {
      return;
    }

    try {
      await access(
        path.join(nextSnapshot.rootPath, ".brainarium", "graph-v1.json"),
      );
    } catch {
      return;
    }

    const generation = ++this.graphRebuildGeneration;
    try {
      const graph = await this.indexer.build(nextSnapshot);
      if (
        generation === this.graphRebuildGeneration &&
        this.activeVault?.rootPath === nextSnapshot.rootPath
      ) {
        this.listener.graphChanged(graph);
      }
    } catch {
      // The tree refresh still succeeds if an optional derived graph cannot.
    }
  }
}
