/**
 * Recognizes the conflict copies Syncthing writes beside a file when two
 * devices changed it concurrently:
 * `<base>.sync-conflict-<YYYYMMDD>-<HHMMSS>-<device>.<ext>`, where `<ext>` is
 * the original's last extension (possibly none) and `<device>` is the first
 * seven characters of the writing device's ID.
 *
 * Brainarium only labels these copies (OPN-10). It never merges or deletes
 * them: the owner decides which text survives.
 */
export type SyncConflictCopy = {
  /** The device that wrote the conflict copy, as Syncthing's short ID. */
  deviceId: string;
  /** The vault-relative path of the file this is a conflicting copy of. */
  originalRelativePath: string;
  /** When the conflict was detected, as `YYYY-MM-DD HH:MM:SS` local time. */
  timestamp: string;
};

const SYNC_CONFLICT_NAME =
  /^(.+)\.sync-conflict-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-([A-Z2-7]{7})(\.[^./]+)?$/;

export const parseSyncConflictCopy = (
  relativePath: string,
): SyncConflictCopy | undefined => {
  const slash = relativePath.lastIndexOf("/");
  const directory = slash === -1 ? "" : relativePath.slice(0, slash + 1);
  const match = SYNC_CONFLICT_NAME.exec(relativePath.slice(slash + 1));
  if (!match) return undefined;

  const [, base, year, month, day, hour, minute, second, deviceId, extension] =
    match;
  return {
    deviceId,
    originalRelativePath: `${directory}${base}${extension ?? ""}`,
    timestamp: `${year}-${month}-${day} ${hour}:${minute}:${second}`,
  };
};

const pad = (value: number): string => String(value).padStart(2, "0");

/**
 * The path for a conflict copy of `relativePath`, in Syncthing's format so
 * `parseSyncConflictCopy` and the tree badge recognize it. Desktop folder sync
 * (ADR-008) writes one when a file changed on both sides since the last sync.
 */
export const syncConflictCopyPath = (
  relativePath: string,
  at: Date,
  deviceId: string,
): string => {
  if (!/^[A-Z2-7]{7}$/.test(deviceId)) {
    throw new Error("A conflict copy needs a 7-character base32 device id.");
  }
  const slash = relativePath.lastIndexOf("/");
  const directory = slash === -1 ? "" : relativePath.slice(0, slash + 1);
  const name = relativePath.slice(slash + 1);
  const dot = name.lastIndexOf(".");
  const [base, extension] =
    dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  const stamp =
    `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-` +
    `${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`;
  return `${directory}${base}.sync-conflict-${stamp}-${deviceId}${extension}`;
};
