import { describe, expect, it } from "vitest";

import {
  SIDEBAR_STORAGE_KEY,
  initialSidebarState,
  isDrawerOpen,
  isSidebarCollapsed,
  readSidebarCollapsed,
  sidebarReducer,
  writeSidebarCollapsed,
} from "./sidebar-state";

describe("sidebar state", () => {
  it("starts collapsed in a compact window without changing the user choice", () => {
    const state = initialSidebarState(true, false);
    expect(isSidebarCollapsed(state)).toBe(true);
    expect(isDrawerOpen(state)).toBe(false);
    expect(state.userCollapsed).toBe(false);
  });

  it("restores the sidebar when the window grows again", () => {
    let state = initialSidebarState(false, false);
    state = sidebarReducer(state, { compact: true, type: "compact" });
    expect(isSidebarCollapsed(state)).toBe(true);
    state = sidebarReducer(state, { compact: false, type: "compact" });
    expect(isSidebarCollapsed(state)).toBe(false);
  });

  it("keeps a person's collapsed choice across compact round trips", () => {
    let state = initialSidebarState(false, false);
    state = sidebarReducer(state, { type: "toggle" });
    expect(state.userCollapsed).toBe(true);
    state = sidebarReducer(state, { compact: true, type: "compact" });
    state = sidebarReducer(state, { type: "toggle" });
    expect(isDrawerOpen(state)).toBe(true);
    state = sidebarReducer(state, { compact: false, type: "compact" });
    expect(isSidebarCollapsed(state)).toBe(true);
    expect(isDrawerOpen(state)).toBe(false);
  });

  it("closes the drawer after navigation or dismissal only", () => {
    let state = sidebarReducer(initialSidebarState(true, false), {
      type: "toggle",
    });
    expect(isDrawerOpen(state)).toBe(true);
    state = sidebarReducer(state, { type: "navigate" });
    expect(isDrawerOpen(state)).toBe(false);

    const wide = initialSidebarState(false, false);
    expect(sidebarReducer(wide, { type: "navigate" })).toBe(wide);
    expect(sidebarReducer(wide, { type: "dismiss" })).toBe(wide);
  });

  it("reveals the sidebar for commands that need it", () => {
    const compact = sidebarReducer(initialSidebarState(true, false), {
      type: "show",
    });
    expect(isDrawerOpen(compact)).toBe(true);
    const wide = sidebarReducer(initialSidebarState(false, true), {
      type: "show",
    });
    expect(isSidebarCollapsed(wide)).toBe(false);
    const open = initialSidebarState(false, false);
    expect(sidebarReducer(open, { type: "show" })).toBe(open);
  });

  it("persists the wide-window choice", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      removeItem: (key: string) => void values.delete(key),
      setItem: (key: string, value: string) => void values.set(key, value),
    };
    expect(readSidebarCollapsed(storage)).toBe(false);
    writeSidebarCollapsed(storage, true);
    expect(values.get(SIDEBAR_STORAGE_KEY)).toBe("true");
    expect(readSidebarCollapsed(storage)).toBe(true);
    writeSidebarCollapsed(storage, false);
    expect(values.has(SIDEBAR_STORAGE_KEY)).toBe(false);
  });
});
