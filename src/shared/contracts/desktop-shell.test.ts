import { describe, expect, it } from "vitest";

import {
  type DesktopShellState,
  isDesktopShellState,
  isDesktopWindowState,
  isMenuAction,
  isMenuCommand,
  isNativeThemeSource,
} from "./desktop-shell";

const state: DesktopShellState = {
  canGoBack: false,
  canGoForward: true,
  dirty: true,
  documentKind: "markdown",
  documentPath: "notes/today.md",
  documentTitle: "Today",
  editorMode: "assisted",
  hasVault: true,
  sidebarVisible: true,
  vaultName: "notes",
  viewMode: "editor",
  workspaceView: "document",
};

describe("desktop shell messages", () => {
  it("accepts only allowlisted menu commands", () => {
    expect(isMenuAction("findNext")).toBe(true);
    expect(isMenuAction("toggleDevTools")).toBe(false);
    expect(
      ["appearanceSystem", "appearanceLight", "appearanceDark"].every(
        isMenuAction,
      ),
    ).toBe(true);
    expect(isMenuCommand({ action: "showGraph" })).toBe(true);
    expect(isMenuCommand({ action: "openRecentVault", vaultId: "abc" })).toBe(
      true,
    );
    expect(isMenuCommand({ action: "openRecentVault" })).toBe(false);
    expect(isMenuCommand({ action: "openRecentVault", vaultId: "" })).toBe(
      false,
    );
    expect(isMenuCommand({ action: "showGraph", extra: true })).toBe(false);
    expect(isMenuCommand({ action: "reload" })).toBe(false);
    expect(isMenuCommand("showGraph")).toBe(false);
  });

  it("checks the renderer's shell state field by field", () => {
    expect(isDesktopShellState(state)).toBe(true);
    expect(
      isDesktopShellState({
        ...state,
        documentKind: undefined,
        documentPath: undefined,
        documentTitle: undefined,
        vaultName: undefined,
      }),
    ).toBe(true);
    expect(isDesktopShellState({ ...state, appearance: "system" })).toBe(true);
    expect(isDesktopShellState({ ...state, appearance: "sepia" })).toBe(false);
    expect(isDesktopShellState({ ...state, dirty: "yes" })).toBe(false);
    expect(isDesktopShellState({ ...state, documentKind: "exe" })).toBe(false);
    expect(isDesktopShellState({ ...state, workspaceView: "settings" })).toBe(
      false,
    );
    expect(isDesktopShellState({ ...state, absolutePath: "/etc" })).toBe(false);
    expect(
      isDesktopShellState({ ...state, documentTitle: "x".repeat(600) }),
    ).toBe(false);
    expect(isDesktopShellState([state])).toBe(false);
  });

  it("checks appearance and window state", () => {
    expect(["system", "light", "dark"].every(isNativeThemeSource)).toBe(true);
    expect(isNativeThemeSource("night")).toBe(false);
    expect(isDesktopWindowState({ fullScreen: true })).toBe(true);
    expect(isDesktopWindowState({ fullScreen: 1 })).toBe(false);
  });
});
