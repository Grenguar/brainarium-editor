/**
 * Appearance is a three-way choice: System (the default), Light, or Dark.
 * System is stored as the absence of a value, so a person who never chose
 * keeps following the operating system; Light and Dark are kept as chosen,
 * even when they happen to match the system today.
 */
export type ThemePreference = "dark" | "light" | "system";

/** The choices in the order menus list them. */
export const THEME_PREFERENCES: readonly ThemePreference[] = [
  "system",
  "light",
  "dark",
];

export const THEME_PREFERENCE_LABELS: Record<ThemePreference, string> = {
  dark: "Dark",
  light: "Light",
  system: "System",
};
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
