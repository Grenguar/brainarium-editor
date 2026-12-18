import { describe, expect, it } from "vitest";

import {
  THEME_COLORS,
  THEME_STORAGE_KEY,
  applyTheme,
  readThemePreference,
  resolveTheme,
  toggledThemePreference,
  writeThemePreference,
} from "./theme";

const memoryStorage = (initial: Record<string, string> = {}) => {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => void values.delete(key),
    setItem: (key: string, value: string) => void values.set(key, value),
    values,
  };
};

describe("theme preference", () => {
  it("follows the system until the person overrides it", () => {
    expect(readThemePreference(memoryStorage())).toBe("system");
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
  });

  it("ignores unknown or unreadable stored values", () => {
    expect(
      readThemePreference(memoryStorage({ [THEME_STORAGE_KEY]: "sepia" })),
    ).toBe("system");
    expect(
      readThemePreference({
        getItem: () => {
          throw new Error("blocked");
        },
      }),
    ).toBe("system");
    expect(readThemePreference(undefined)).toBe("system");
  });

  it("persists only an override", () => {
    const storage = memoryStorage();
    writeThemePreference(storage, "dark");
    expect(readThemePreference(storage)).toBe("dark");
    writeThemePreference(storage, "system");
    expect(storage.values.has(THEME_STORAGE_KEY)).toBe(false);
  });

  it("toggles what is on screen and drops an override that matches the system", () => {
    expect(toggledThemePreference("system", false)).toBe("dark");
    expect(toggledThemePreference("dark", false)).toBe("system");
    expect(toggledThemePreference("system", true)).toBe("light");
    expect(toggledThemePreference("light", true)).toBe("system");
  });

  it("applies tokens, color-scheme, and browser chrome colour", () => {
    const metas = [new Map<string, string>(), new Map<string, string>()];
    const target = {
      documentElement: { dataset: {}, style: { colorScheme: "" } },
      querySelectorAll: () =>
        metas.map((meta) => ({
          setAttribute: (name: string, value: string) => meta.set(name, value),
        })),
    };
    applyTheme(target, "dark");
    expect(target.documentElement.dataset).toEqual({ theme: "dark" });
    expect(target.documentElement.style.colorScheme).toBe("dark");
    expect(metas.map((meta) => meta.get("content"))).toEqual([
      THEME_COLORS.dark,
      THEME_COLORS.dark,
    ]);
  });
});
