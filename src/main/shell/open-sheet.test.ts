import type { BrowserWindow } from "electron";
import { describe, expect, it, vi } from "vitest";

import { type OpenDialogHost, showOpenSheet } from "./open-sheet";

const cancelled = { canceled: true, filePaths: [] };

function host() {
  const showOpenDialog = vi.fn(async () => cancelled);
  return {
    host: { showOpenDialog } as unknown as OpenDialogHost,
    showOpenDialog,
  };
}

const window = (destroyed: boolean) =>
  ({ isDestroyed: () => destroyed }) as unknown as BrowserWindow;

describe("open panel ownership", () => {
  it("attaches the panel to the window that asked, so it shows in full screen", async () => {
    const { host: dialog, showOpenDialog } = host();
    const owner = window(false);
    await showOpenSheet(dialog, owner, { properties: ["openDirectory"] });
    expect(showOpenDialog).toHaveBeenCalledWith(owner, {
      properties: ["openDirectory"],
    });
  });

  it("falls back to an app-modal panel when the window is gone", async () => {
    const { host: dialog, showOpenDialog } = host();
    await showOpenSheet(dialog, window(true), { properties: ["openFile"] });
    await showOpenSheet(dialog, null, { properties: ["openFile"] });
    expect(showOpenDialog).toHaveBeenNthCalledWith(1, {
      properties: ["openFile"],
    });
    expect(showOpenDialog).toHaveBeenNthCalledWith(2, {
      properties: ["openFile"],
    });
  });
});
