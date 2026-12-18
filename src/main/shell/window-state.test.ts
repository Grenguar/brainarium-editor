import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  parseWindowState,
  restoredBounds,
  WindowStateStore,
} from "./window-state";

const limits = {
  defaultHeight: 900,
  defaultWidth: 1440,
  minHeight: 600,
  minWidth: 960,
};
const laptop = { height: 1095, width: 1728, x: 0, y: 25 };
const external = { height: 1415, width: 2560, x: 1728, y: -200 };

describe("window frame restoration", () => {
  it("keeps a frame that fits its display", () => {
    const saved = { height: 800, width: 1200, x: 100, y: 80 };
    expect(restoredBounds(saved, [laptop], limits)).toEqual(saved);
  });

  it("moves a frame back onto the display it mostly overlaps", () => {
    expect(
      restoredBounds(
        { height: 900, width: 1400, x: 1500, y: 600 },
        [laptop, external],
        limits,
      ),
    ).toEqual({ height: 900, width: 1400, x: 1728, y: 315 });
  });

  it("shrinks a frame larger than its display", () => {
    expect(
      restoredBounds(
        { height: 4000, width: 5000, x: 0, y: 25 },
        [laptop],
        limits,
      ),
    ).toEqual({ height: 1095, width: 1728, x: 0, y: 25 });
  });

  it("falls back to the default size when the display is gone", () => {
    expect(
      restoredBounds(
        { height: 900, width: 1400, x: 5000, y: 0 },
        [laptop],
        limits,
      ),
    ).toEqual({ height: 900, width: 1440 });
    expect(restoredBounds(undefined, [laptop], limits)).toEqual({
      height: 900,
      width: 1440,
    });
  });

  it("rejects malformed saved state", () => {
    expect(parseWindowState({ bounds: { x: 1, y: 2, width: "w" } })).toBe(
      undefined,
    );
    expect(
      parseWindowState({
        bounds: { height: 600.4, width: 960, x: 0, y: 0 },
        isMaximized: true,
      }),
    ).toEqual({
      bounds: { height: 600, width: 960, x: 0, y: 0 },
      isFullScreen: false,
      isMaximized: true,
    });
  });

  it("writes and reads the frame from userData", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "brainarium-win-"));
    const store = WindowStateStore.in(directory);
    expect(store.load()).toBe(undefined);
    const state = {
      bounds: { height: 700, width: 1000, x: 10, y: 40 },
      isFullScreen: true,
      isMaximized: false,
    };
    store.schedule(state);
    await store.flush();
    expect(
      JSON.parse(
        await readFile(path.join(directory, "window-state.json"), "utf8"),
      ),
    ).toEqual(state);
    expect(store.load()).toEqual(state);
  });
});
