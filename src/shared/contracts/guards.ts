import type {
  DocumentExportRequest,
  DocumentSaveInput,
  VaultImageRequest,
  VaultSessionState,
} from "./vault";

/**
 * Runtime checks for values that cross from a renderer into a host, whether
 * over preload IPC or HTTP. A renderer is untrusted input either way, so every
 * host validates with these before touching the vault.
 */
export function isSaveInput(value: unknown): value is DocumentSaveInput {
  if (!value || typeof value !== "object") return false;
  const input = value as Record<string, unknown>;
  return ["baseVersion", "relativePath", "text"].every(
    (key) => typeof input[key] === "string",
  );
}

export function isDocumentExportRequest(
  value: unknown,
): value is DocumentExportRequest {
  if (!value || typeof value !== "object") return false;
  return typeof (value as Record<string, unknown>).relativePath === "string";
}

export function isVaultImageRequest(
  value: unknown,
): value is VaultImageRequest {
  if (!value || typeof value !== "object") return false;
  const request = value as Record<string, unknown>;
  return ["assetPath", "sourceRelativePath"].every(
    (key) => typeof request[key] === "string",
  );
}

export function isVaultSessionState(
  value: unknown,
): value is VaultSessionState {
  if (!value || typeof value !== "object") return false;
  const session = value as Record<string, unknown>;
  if (
    (session.activeDocumentPath !== undefined &&
      typeof session.activeDocumentPath !== "string") ||
    !session.scrollPositions ||
    typeof session.scrollPositions !== "object" ||
    Array.isArray(session.scrollPositions)
  ) {
    return false;
  }
  return Object.entries(
    session.scrollPositions as Record<string, unknown>,
  ).every(
    ([relativePath, offset]) =>
      relativePath.length > 0 &&
      typeof offset === "number" &&
      Number.isFinite(offset) &&
      offset >= 0,
  );
}
