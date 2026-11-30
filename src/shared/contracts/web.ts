import type { BrainariumApi } from "./api";

/**
 * The HTTP protocol between the web client and `brainarium-server`
 * (ADR-007). Each RPC is `POST /api/rpc/<method>` with an encoded
 * `{ args: [...] }` body and an encoded `{ result }` or `{ error }` reply.
 */
export const WEB_RPC_PATH_PREFIX = "/api/rpc/";
export const WEB_EVENTS_PATH = "/api/events";

/** Required on every state-changing request, alongside a matching Origin. */
export const WEB_CLIENT_HEADER = "x-brainarium-client";
export const WEB_CLIENT_HEADER_VALUE = "web";

export const WEB_VAULT_CHANGED_EVENT = "vault-changed";
export const WEB_GRAPH_CHANGED_EVENT = "graph-changed";

/** Methods the server answers. Everything else is the client's own work. */
export const WEB_RPC_METHODS = [
  "appInfo",
  "buildVaultLinkGraph",
  "changeReview",
  "markAllReviewed",
  "markReviewed",
  "readDocument",
  "readLocalImage",
  "restoreVaultSession",
  "reviewStates",
  "saveDocument",
  "saveVaultSession",
  "searchVault",
] as const satisfies ReadonlyArray<keyof BrainariumApi>;

export type WebRpcMethod = (typeof WEB_RPC_METHODS)[number];

export const isWebRpcMethod = (value: string): value is WebRpcMethod =>
  (WEB_RPC_METHODS as readonly string[]).includes(value);
