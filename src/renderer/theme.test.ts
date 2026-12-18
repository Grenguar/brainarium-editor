import { describe, expect, it } from "vitest";

import {
  THEME_COLORS,
  THEME_STORAGE_KEY,
  applyTheme,
  readThemePreference,
  resolveTheme,
  THEME_PREFERENCES,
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

  it("offers System, Light, and Dark in that order", () => {
    expect(THEME_PREFERENCES).toEqual(["system", "light", "dark"]);
  });

  it("keeps an explicit choice even when it matches the system", () => {
    // In Electron prefers-color-scheme follows nativeTheme, so "the system"
    // can be the forced value; Light must stay Light, not fall back.
    const storage = memoryStorage();
    writeThemePreference(storage, "light");
    expect(storage.values.get(THEME_STORAGE_KEY)).toBe("light");
    expect(readThemePreference(storage)).toBe("light");
    expect(resolveTheme(readThemePreference(storage), false)).toBe("light");
    writeThemePreference(storage, "dark");
    expect(readThemePreference(storage)).toBe("dark");
  });

  it("returns to following the system when System is chosen", () => {
    const storage = memoryStorage({ [THEME_STORAGE_KEY]: "dark" });
    writeThemePreference(storage, "system");
    expect(storage.values.has(THEME_STORAGE_KEY)).toBe(false);
    expect(readThemePreference(storage)).toBe("system");
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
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
