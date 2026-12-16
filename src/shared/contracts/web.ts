import type { BrainariumApi } from "./api";

/**
 * The HTTP protocol between the web client and `brainarium-server`
 * (ADR-007, ADR-008). Every call is a `POST` with an encoded
 * `{ args: [...] }` body and an encoded `{ result }` or `{ error }` reply.
 *
 * - `POST /api/rpc/appInfo` describes the server.
 * - `GET /api/vaults` lists vaults; `POST /api/vaults` creates one.
 * - `POST /api/v/<vault>/rpc/<method>` calls a method on one vault.
 * - `GET /api/v/<vault>/events` streams that vault's changes.
 */
export const WEB_APP_INFO_PATH = "/api/rpc/appInfo";
export const WEB_VAULTS_PATH = "/api/vaults";

/** The URL prefix of one vault's API; the name is one encoded segment. */
export const webVaultPath = (vault: string): string =>
  `/api/v/${encodeURIComponent(vault)}`;

/** Required on every state-changing request, alongside a matching Origin. */
export const WEB_CLIENT_HEADER = "x-brainarium-client";
export const WEB_CLIENT_HEADER_VALUE = "web";

export const WEB_VAULT_CHANGED_EVENT = "vault-changed";
export const WEB_GRAPH_CHANGED_EVENT = "graph-changed";

/**
 * Methods the server answers for a vault. Everything else is the client's
 * own work or unavailable on the web.
 */
export const WEB_RPC_METHODS = [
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
