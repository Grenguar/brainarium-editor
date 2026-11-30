const MAX_VAULT_NAME_BYTES = 255;

/**
 * Whether `name` can be a cloud vault (ADR-008): a single, visible path
 * component that S3 Files can map to an object key. Names that fail this are
 * neither listed nor creatable, so a request can never smuggle a path
 * through a vault name.
 */
export const isValidVaultName = (name: string): boolean => {
  if (name.length === 0 || name.trim() !== name) return false;
  if (new TextEncoder().encode(name).length > MAX_VAULT_NAME_BYTES) {
    return false;
  }
  if (name.startsWith(".")) return false;
  if (name.includes("/") || name.includes("\\")) return false;
  // NUL and the other control characters.
  return ![...name].some((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code < 0x20 || code === 0x7f;
  });
};
