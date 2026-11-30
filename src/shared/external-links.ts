/**
 * Returns a canonical browser URL only for plain HTTP(S) links. The desktop
 * renderer passes the returned value to main-process shell.openExternal rather
 * than navigating an Electron window; the web client opens it in a new,
 * opener-less browser tab.
 */
export function validatedExternalUrl(value: string): string | undefined {
  if (
    !value ||
    value.trim() !== value ||
    [...value].some((character) => {
      const code = character.charCodeAt(0);
      return code <= 0x1f || code === 0x7f;
    })
  ) {
    return undefined;
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }

  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    !url.hostname ||
    url.username ||
    url.password
  ) {
    return undefined;
  }

  return url.toString();
}
