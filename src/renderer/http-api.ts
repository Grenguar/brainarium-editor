import type { BrainariumApi } from "../shared/contracts/api";
import {
  WEB_CLIENT_HEADER,
  WEB_CLIENT_HEADER_VALUE,
  WEB_EVENTS_PATH,
  WEB_GRAPH_CHANGED_EVENT,
  WEB_RPC_PATH_PREFIX,
  WEB_VAULT_CHANGED_EVENT,
  type WebRpcMethod,
} from "../shared/contracts/web";
import type { VaultLinkGraph, VaultSnapshot } from "../shared/contracts/vault";
import { validatedExternalUrl } from "../shared/external-links";
import { decodeWire, encodeWire } from "../shared/wire";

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

/**
 * The renderer's API over HTTP, for the self-hosted web server (ADR-007).
 *
 * Identity comes from the private-network proxy in front of the server, so
 * requests carry no credentials of their own. Host-integrated actions that
 * the server reports as unavailable reject rather than pretending to work.
 */
export const createHttpApi = (): BrainariumApi => {
  const rpc = async <T>(
    method: WebRpcMethod,
    ...args: unknown[]
  ): Promise<T> => {
    const response = await fetch(`${WEB_RPC_PATH_PREFIX}${method}`, {
      body: encodeWire({ args }),
      credentials: "same-origin",
      headers: {
        "content-type": "application/json",
        [WEB_CLIENT_HEADER]: WEB_CLIENT_HEADER_VALUE,
      },
      method: "POST",
    });
    const body = decodeWire(await response.text()) as {
      error?: string;
      result?: T;
    };
    if (!response.ok) {
      throw new Error(body.error ?? `Request failed (${response.status}).`);
    }
    return body.result as T;
  };

  const vaultListeners = new Set<Listener<VaultSnapshot>>();
  const graphListeners = new Set<Listener<VaultLinkGraph>>();
  let events: EventSource | undefined;

  // One stream serves every subscriber. The server sends the current snapshot
  // whenever a stream (re)connects, so a client that slept or lost the network
  // catches up before it trusts an open buffer again.
  const ensureEvents = (): void => {
    if (events) return;
    events = new EventSource(WEB_EVENTS_PATH);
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

  const subscribe = <T>(
    listeners: Set<Listener<T>>,
    callback: Listener<T>,
  ): (() => void) => {
    listeners.add(callback);
    ensureEvents();
    return () => listeners.delete(callback);
  };

  const api: BrainariumApi = {
    appInfo: () => rpc("appInfo"),
    buildVaultLinkGraph: () => rpc("buildVaultLinkGraph"),
    changeReview: (relativePath) => rpc("changeReview", relativePath),
    chooseVault: () => unavailable("Choosing a vault"),
    copyDocumentContent: (relativePath) =>
      writeClipboard(
        api.readDocument(relativePath).then((document) => document.text),
      ),
    copyDocumentPath: () => unavailable("Copying a file path"),
    exportDocumentPdf: () => unavailable("PDF export"),
    importImage: () => unavailable("Image import"),
    listRecentVaults: async () => [],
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
    openRecentVault: () => unavailable("Opening a recent vault"),
    pendingDocumentOpen: async () => undefined,
    readDocument: (relativePath) => rpc("readDocument", relativePath),
    readLocalImage: (request) => rpc("readLocalImage", request),
    restoreVaultSession: () => rpc("restoreVaultSession"),
    reviewStates: () => rpc("reviewStates"),
    saveDocument: (input) => rpc("saveDocument", input),
    saveVaultSession: (session) => rpc("saveVaultSession", session),
    searchVault: (query) => rpc("searchVault", query),
  };
  return api;
};
