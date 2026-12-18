/**
 * Appearance follows the operating system by default. A person can still pin
 * the other appearance; that override is the only thing persisted, so turning
 * it back to match the system returns Brainarium to "follow the system".
 */
export type ThemePreference = "dark" | "light" | "system";
export type ResolvedTheme = "dark" | "light";

export const THEME_STORAGE_KEY = "brainarium.theme";
export const SYSTEM_DARK_QUERY = "(prefers-color-scheme: dark)";

/** Matches --br-bg, so browser chrome blends into the window background. */
export const THEME_COLORS: Record<ResolvedTheme, string> = {
  dark: "#202725",
  light: "#e7e4da",
};

type ReadableStorage = Pick<Storage, "getItem">;
type WritableStorage = Pick<Storage, "removeItem" | "setItem">;

export const readThemePreference = (
  storage: ReadableStorage | undefined,
): ThemePreference => {
  try {
    const stored = storage?.getItem(THEME_STORAGE_KEY);
    return stored === "dark" || stored === "light" ? stored : "system";
  } catch {
    // Storage can be unavailable (private browsing, blocked site data).
    return "system";
  }
};

export const writeThemePreference = (
  storage: WritableStorage | undefined,
  preference: ThemePreference,
): void => {
  try {
    if (preference === "system") storage?.removeItem(THEME_STORAGE_KEY);
    else storage?.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // A theme that does not survive a reload is not worth an error.
  }
};

export const resolveTheme = (
  preference: ThemePreference,
  systemDark: boolean,
): ResolvedTheme =>
  preference === "system" ? (systemDark ? "dark" : "light") : preference;

/**
 * The toggle flips what is on screen. When the result matches the system
 * appearance the override is dropped, so later system changes apply again.
 */
export const toggledThemePreference = (
  preference: ThemePreference,
  systemDark: boolean,
): ThemePreference => {
  const next: ResolvedTheme =
    resolveTheme(preference, systemDark) === "dark" ? "light" : "dark";
  const system: ResolvedTheme = systemDark ? "dark" : "light";
  return next === system ? "system" : next;
};

type ThemeTarget = {
  documentElement: {
    dataset: DOMStringMap;
    style: { colorScheme: string };
  };
  querySelectorAll(selector: string): Iterable<{
    setAttribute(name: string, value: string): void;
  }>;
};

/**
 * Tokens live on the root element so the welcome screen, overlays, and the
 * page background (visible when Safari rubber-bands) share one appearance.
 */
export const applyTheme = (target: ThemeTarget, theme: ResolvedTheme): void => {
  target.documentElement.dataset.theme = theme;
  target.documentElement.style.colorScheme = theme;
  for (const meta of target.querySelectorAll('meta[name="theme-color"]')) {
    meta.setAttribute("content", THEME_COLORS[theme]);
  }
};
