import type { BrainariumApi } from "../shared/contracts/api";
import {
  WEB_APP_INFO_PATH,
  WEB_CLIENT_HEADER,
  WEB_CLIENT_HEADER_VALUE,
  WEB_GRAPH_CHANGED_EVENT,
  WEB_VAULT_CHANGED_EVENT,
  WEB_VAULTS_PATH,
  webVaultPath,
  type WebRpcMethod,
} from "../shared/contracts/web";
import type {
  RecentVault,
  RestoredVaultSession,
  VaultLinkGraph,
  VaultSnapshot,
} from "../shared/contracts/vault";
import { validatedExternalUrl } from "../shared/external-links";
import { decodeWire, encodeWire } from "../shared/wire";
import { readNoteLocation } from "./url-state";

const unavailable = (action: string): Promise<never> =>
  Promise.reject(new Error(`${action} is not available in the web client.`));

/**
 * Writes text the browser way. Safari only lets a page write to the
 * clipboard during the user's gesture, so the text is handed over as a
 * pending item where `ClipboardItem` exists instead of after the read
 * resolves.
 */
const writeClipboard = async (text: Promise<string>): Promise<void> => {
  if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/plain": text.then(
          (value) => new Blob([value], { type: "text/plain" }),
        ),
      }),
    ]);
    return;
  }
  await navigator.clipboard.writeText(await text);
};

type Listener<T> = (value: T) => void;

/** The last vault this browser opened, so a reload returns to it. */
const SELECTED_VAULT_KEY = "brainarium.web.vault";

const storedVault = (): string | undefined => {
  try {
    return window.localStorage.getItem(SELECTED_VAULT_KEY) ?? undefined;
  } catch {
    return undefined;
  }
};

const storeVault = (vault: string | undefined): void => {
  try {
    if (vault) window.localStorage.setItem(SELECTED_VAULT_KEY, vault);
    else window.localStorage.removeItem(SELECTED_VAULT_KEY);
  } catch {
    // Private windows may refuse storage; the next load asks again.
  }
};

class HttpApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * The renderer's API over HTTP, for the self-hosted web server (ADR-007)
 * and its cloud vaults (ADR-008). One vault is open at a time; its name
 * scopes every vault call and the event stream.
 *
 * Identity comes from the private-network proxy in front of the server, so
 * requests carry no credentials of their own. Host-integrated actions that
 * the server reports as unavailable reject rather than pretending to work.
 */
export const createHttpApi = (): BrainariumApi => {
  const call = async <T>(
    path: string,
    args: unknown[] = [],
    method: "GET" | "POST" = "POST",
  ): Promise<T> => {
    const response = await fetch(path, {
      ...(method === "POST" ? { body: encodeWire({ args }) } : {}),
      credentials: "same-origin",
      headers: {
        "content-type": "application/json",
        [WEB_CLIENT_HEADER]: WEB_CLIENT_HEADER_VALUE,
      },
      method,
    });
    const body = decodeWire(await response.text()) as {
      error?: string;
      result?: T;
    };
    if (!response.ok) {
      throw new HttpApiError(
        response.status,
        body.error ?? `Request failed (${response.status}).`,
      );
    }
    return body.result as T;
  };

  let vault: string | undefined;

  const rpc = <T>(method: WebRpcMethod, ...args: unknown[]): Promise<T> => {
    if (!vault) return Promise.reject(new Error("No vault is open."));
    return call<T>(`${webVaultPath(vault)}/rpc/${method}`, args);
  };

  const vaultListeners = new Set<Listener<VaultSnapshot>>();
  const graphListeners = new Set<Listener<VaultLinkGraph>>();
  let events: EventSource | undefined;

  // One stream serves every subscriber of the open vault. The server sends
  // the current snapshot whenever a stream (re)connects, so a client that
  // slept or lost the network catches up before it trusts an open buffer.
  const ensureEvents = (): void => {
    if (events || !vault) return;
    if (vaultListeners.size === 0 && graphListeners.size === 0) return;
    events = new EventSource(`${webVaultPath(vault)}/events`);
    events.addEventListener(WEB_VAULT_CHANGED_EVENT, (event) => {
      const snapshot = decodeWire((event as MessageEvent<string>).data);
      for (const listener of vaultListeners) {
        listener(snapshot as VaultSnapshot);
      }
    });
    events.addEventListener(WEB_GRAPH_CHANGED_EVENT, (event) => {
      const graph = decodeWire((event as MessageEvent<string>).data);
      for (const listener of graphListeners) {
        listener(graph as VaultLinkGraph);
      }
    });
  };

  const selectVault = (next: string | undefined): void => {
    if (next === vault) return;
    events?.close();
    events = undefined;
    vault = next;
    storeVault(next);
    ensureEvents();
  };

  const listVaults = (): Promise<RecentVault[]> =>
    call<RecentVault[]>(WEB_VAULTS_PATH, [], "GET");

  const openVault = async (id: string): Promise<VaultSnapshot> => {
    selectVault(id);
    const restored = await rpc<RestoredVaultSession>("restoreVaultSession");
    if (!restored.snapshot) throw new Error("That vault is unavailable.");
    return restored.snapshot;
  };

  /**
   * Reopens the vault this browser used last when it still exists, or the
   * only vault when there is just one. Otherwise the welcome screen lists
   * the vaults to choose from.
   */
  const restoreVaultSession = async (): Promise<RestoredVaultSession> => {
    if (!vault) {
      const vaults = await listVaults();
      const listed = (id: string | undefined): id is string =>
        id !== undefined && vaults.some((vault) => vault.id === id);
      // A link or reload names its vault in the address bar; otherwise
      // the vault this browser used last, or the only one there is.
      const fromAddress = readNoteLocation(window.location.search).vault;
      const remembered = storedVault();
      const choice = listed(fromAddress)
        ? fromAddress
        : listed(remembered)
          ? remembered
          : vaults.length === 1
            ? vaults[0]?.id
            : undefined;
      if (!choice) return { scrollPositions: {} };
      selectVault(choice);
    }
    try {
      return await rpc<RestoredVaultSession>("restoreVaultSession");
    } catch (error) {
      if (error instanceof HttpApiError && error.status === 404) {
        selectVault(undefined);
        return { scrollPositions: {} };
      }
      throw error;
    }
  };

  const subscribe = <T>(
    listeners: Set<Listener<T>>,
    callback: Listener<T>,
  ): (() => void) => {
    listeners.add(callback);
    ensureEvents();
    return () => listeners.delete(callback);
  };

  const api: BrainariumApi = {
    appInfo: () => call(WEB_APP_INFO_PATH),
    buildVaultLinkGraph: () => rpc("buildVaultLinkGraph"),
    changeReview: (relativePath) => rpc("changeReview", relativePath),
    chooseVault: () => unavailable("Choosing a vault"),
    copyDocumentContent: (relativePath) =>
      writeClipboard(
        api.readDocument(relativePath).then((document) => document.text),
      ),
    cloudSyncStatus: async () => ({ linked: false }),
    copyDocumentPath: () => unavailable("Copying a file path"),
    currentVaultId: () => vault,
    linkCloudVault: () => unavailable("Cloud sync"),
    listCloudVaults: () => unavailable("Cloud sync"),
    onCloudSyncStatus: () => () => undefined,
    syncCloudVaultNow: () => unavailable("Cloud sync"),
    unlinkCloudVault: () => unavailable("Cloud sync"),
    createVault: async (name) => {
      const created = await call<RecentVault>(WEB_VAULTS_PATH, [name]);
      return openVault(created.id);
    },
    exportDocumentPdf: () => unavailable("PDF export"),
    importImage: () => unavailable("Image import"),
    listRecentVaults: listVaults,
    markAllReviewed: () => rpc("markAllReviewed"),
    markReviewed: (relativePath) => rpc("markReviewed", relativePath),
    moveDocumentToTrash: () => unavailable("Moving a file to the Trash"),
    onDocumentOpened: () => () => undefined,
    onVaultChanged: (callback) => subscribe(vaultListeners, callback),
    onVaultGraphChanged: (callback) => subscribe(graphListeners, callback),
    openExternalLink: async (target) => {
      const url = validatedExternalUrl(target);
      if (!url) throw new Error("That external link is not allowed.");
      window.open(url, "_blank", "noopener,noreferrer");
    },
    openRecentVault: openVault,
    pendingDocumentOpen: async () => undefined,
    readDocument: (relativePath) => rpc("readDocument", relativePath),
    readLocalImage: (request) => rpc("readLocalImage", request),
    restoreVaultSession,
    reviewStates: () => rpc("reviewStates"),
    saveDocument: (input) => rpc("saveDocument", input),
    saveVaultSession: (session) => rpc("saveVaultSession", session),
    searchVault: (query) => rpc("searchVault", query),
  };
  return api;
};
