import type { MenuItemConstructorOptions } from "electron";
import { describe, expect, it, vi } from "vitest";

import type {
  DesktopShellState,
  MenuCommand,
} from "../../shared/contracts/desktop-shell";
import { type AppMenuOptions, appMenuTemplate } from "./app-menu";

const state: DesktopShellState = {
  canGoBack: true,
  canGoForward: false,
  dirty: false,
  documentKind: "markdown",
  documentPath: "today.md",
  documentTitle: "Today",
  editorMode: "assisted",
  hasVault: true,
  sidebarVisible: true,
  vaultName: "notes",
  viewMode: "preview",
  workspaceView: "document",
};

const build = (overrides: Partial<AppMenuOptions> = {}) => {
  const send = vi.fn<(command: MenuCommand) => void>();
  const template = appMenuTemplate({
    appName: "Brainarium",
    isMac: true,
    isPackaged: true,
    openHelp: () => undefined,
    recentVaults: [{ id: "r1", lastOpenedAt: "", name: "notes" }],
    send,
    state,
    ...overrides,
  });
  return { send, template };
};

const submenuOf = (
  template: MenuItemConstructorOptions[],
  label: string,
): MenuItemConstructorOptions[] => {
  const menu = template.find(
    (item) => item.label === label || item.role === label,
  );
  return (menu?.submenu ?? []) as MenuItemConstructorOptions[];
};

const flatten = (
  items: MenuItemConstructorOptions[],
): MenuItemConstructorOptions[] =>
  items.flatMap((item) => [
    item,
    ...flatten((item.submenu ?? []) as MenuItemConstructorOptions[]),
  ]);

const item = (template: MenuItemConstructorOptions[], label: string) =>
  flatten(template).find((candidate) => candidate.label === label);

describe("application menu", () => {
  it("has the standard macOS menus in order", () => {
    const { template } = build();
    expect(template.map((menu) => menu.label ?? menu.role)).toEqual([
      "Brainarium",
      "File",
      "Edit",
      "View",
      "windowMenu",
      "help",
    ]);
    expect(submenuOf(template, "Brainarium").map((i) => i.role)).toEqual([
      "about",
      undefined,
      "services",
      undefined,
      "hide",
      "hideOthers",
      "unhide",
      undefined,
      "quit",
    ]);
  });

  it("binds the documented accelerators", () => {
    const { template } = build();
    expect(item(template, "Open Vault…")?.accelerator).toBe("CmdOrCtrl+O");
    expect(item(template, "Quick Open…")?.accelerator).toBe("CmdOrCtrl+P");
    expect(item(template, "Save")?.accelerator).toBe("CmdOrCtrl+S");
    expect(item(template, "Find Next")?.accelerator).toBe("CmdOrCtrl+G");
    expect(item(template, "Find Previous")?.accelerator).toBe(
      "Shift+CmdOrCtrl+G",
    );
    expect(item(template, "Graph")?.accelerator).toBe("Alt+CmdOrCtrl+G");
    expect(item(template, "Connections")?.accelerator).toBe(
      "Shift+Alt+CmdOrCtrl+G",
    );
    expect(item(template, "Hide Sidebar")?.accelerator).toBe("Ctrl+Cmd+S");
    expect(item(template, "Back")?.accelerator).toBe("Cmd+[");
    expect(item(template, "Forward")?.accelerator).toBe("Cmd+]");
  });

  it("enables items from the renderer's state", () => {
    const clean = build().template;
    expect(item(clean, "Save")?.enabled).toBe(false);
    expect(item(clean, "Export as PDF…")?.enabled).toBe(true);
    expect(item(clean, "Back")?.enabled).toBe(true);
    expect(item(clean, "Forward")?.enabled).toBe(false);

    const dirty = build({ state: { ...state, dirty: true } }).template;
    expect(item(dirty, "Save")?.enabled).toBe(true);
    expect(item(dirty, "Export as PDF…")?.enabled).toBe(false);

    const empty = build({ state: undefined }).template;
    expect(item(empty, "Open Vault…")?.enabled).toBe(true);
    expect(item(empty, "Quick Open…")?.enabled).toBe(false);
    expect(item(empty, "Find…")?.enabled).toBe(false);
    expect(item(empty, "Show Sidebar") ?? item(empty, "Hide Sidebar")).toEqual(
      expect.objectContaining({ enabled: false }),
    );

    const pdf = build({ state: { ...state, documentKind: "pdf" } }).template;
    expect(item(pdf, "Copy Document Content")?.enabled).toBe(false);
    expect(item(pdf, "Find…")?.enabled).toBe(false);
  });

  it("sends allowlisted commands, including Open Recent", () => {
    const { send, template } = build();
    item(template, "Find Next")?.click?.(
      undefined as never,
      undefined,
      undefined as never,
    );
    item(template, "notes")?.click?.(
      undefined as never,
      undefined,
      undefined as never,
    );
    expect(send.mock.calls).toEqual([
      [{ action: "findNext" }],
      [{ action: "openRecentVault", vaultId: "r1" }],
    ]);
  });

  it("offers View ▸ Appearance as a three-way choice", () => {
    const appearance = (current?: DesktopShellState["appearance"]) => {
      const { send, template } = build({
        state: { ...state, appearance: current },
      });
      const items = (item(template, "Appearance")?.submenu ??
        []) as MenuItemConstructorOptions[];
      return { items, send };
    };
    const { items, send } = appearance();
    expect(
      items.map((entry) => [entry.label, entry.type, entry.checked]),
    ).toEqual([
      ["System", "radio", true],
      ["Light", "radio", false],
      ["Dark", "radio", false],
    ]);
    expect(appearance("dark").items.map((entry) => entry.checked)).toEqual([
      false,
      false,
      true,
    ]);
    items[1]?.click?.(undefined as never, undefined, undefined as never);
    expect(send).toHaveBeenCalledWith({ action: "appearanceLight" });
    // Appearance works before a vault is open.
    const empty = build({ state: undefined }).template;
    expect(
      (
        (item(empty, "Appearance")?.submenu ??
          []) as MenuItemConstructorOptions[]
      ).map((entry) => entry.enabled),
    ).toEqual([true, true, true]);
  });

  it("offers reload and developer tools only in development", () => {
    const roles = (packaged: boolean) =>
      flatten(build({ isPackaged: packaged }).template).map((i) => i.role);
    expect(roles(true)).not.toContain("toggleDevTools");
    expect(roles(true)).not.toContain("reload");
    expect(roles(false)).toEqual(
      expect.arrayContaining(["reload", "forceReload", "toggleDevTools"]),
    );
  });

  it("omits the app menu and uses Alt arrows off macOS", () => {
    const { template } = build({ isMac: false });
    expect(template[0].label).toBe("File");
    expect(item(template, "Back")?.accelerator).toBe("Alt+Left");
    expect(item(template, "Hide Sidebar")?.accelerator).toBe("Ctrl+Shift+L");
  });
});
