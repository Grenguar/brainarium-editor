/**
 * The web client's address bar mirrors the open note, so a reload, a shared
 * link on the same tailnet, and the browser's Back and Forward all land on
 * the same note. The desktop app has no address bar and leaves this alone.
 *
 *   /?vault=<vault id>&path=<vault-relative path>
 *
 * The values are only hints: the vault must be one the server lists and the
 * path one the vault's own document list contains, or they are ignored.
 */
export type NoteLocation = {
  path?: string;
  vault?: string;
};

const VAULT_PARAM = "vault";
const PATH_PARAM = "path";
/** Vault-relative paths are bounded the same way the shell state is. */
const MAX_PATH_LENGTH = 4096;
const MAX_VAULT_LENGTH = 256;

const clean = (value: string | null, maxLength: number): string | undefined => {
  if (!value || value.length > maxLength) return undefined;
  // Control characters never belong in a vault path or id.
  if ([...value].some((character) => character.charCodeAt(0) < 0x20)) {
    return undefined;
  }
  return value;
};

export const readNoteLocation = (search: string): NoteLocation => {
  const params = new URLSearchParams(search);
  const vault = clean(params.get(VAULT_PARAM), MAX_VAULT_LENGTH);
  const path = clean(params.get(PATH_PARAM), MAX_PATH_LENGTH);
  return {
    ...(vault ? { vault } : {}),
    ...(vault && path ? { path } : {}),
  };
};

/**
 * The query string for a location, keeping any parameters that belong to
 * someone else. Returns "" when nothing is open, so the URL stays clean.
 */
export const noteLocationSearch = (
  location: NoteLocation,
  currentSearch = "",
): string => {
  const params = new URLSearchParams(currentSearch);
  params.delete(VAULT_PARAM);
  params.delete(PATH_PARAM);
  if (location.vault) {
    params.set(VAULT_PARAM, location.vault);
    if (location.path) params.set(PATH_PARAM, location.path);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
};

export const sameNoteLocation = (
  left: NoteLocation,
  right: NoteLocation,
): boolean =>
  (left.vault ?? "") === (right.vault ?? "") &&
  (left.path ?? "") === (right.path ?? "");

/**
 * A new note gets its own history entry; returning to a note (the in-app
 * Back and Forward, a restored session, the browser's own popstate)
 * replaces the current one, so the two histories never fork.
 */
export const historyMethodFor = (
  current: NoteLocation,
  next: NoteLocation,
  navigation: "record" | "restore",
): "push" | "replace" | "none" => {
  if (sameNoteLocation(current, next)) return "none";
  if (navigation === "restore" || !current.path) return "replace";
  return "push";
};

/** "Note – Vault – Brainarium", trimmed to what is open. */
export const documentTitleFor = ({
  appName,
  documentTitle,
  vaultName,
}: {
  appName: string;
  documentTitle?: string;
  vaultName?: string;
}): string =>
  [documentTitle, vaultName, appName]
    .filter((part): part is string => Boolean(part))
    .join(" – ");
