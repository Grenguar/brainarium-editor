import { describe, expect, it } from "vitest";

import { clampMenuPosition } from "./context-menu";

const viewport = { height: 800, width: 1200 };
const size = { height: 200, width: 220 };

describe("context menu placement", () => {
  it("opens down and to the right of the pointer when it fits", () => {
    expect(clampMenuPosition({ x: 100, y: 120 }, size, viewport)).toEqual({
      x: 100,
      y: 120,
    });
  });

  it("flips left and up near the right and bottom edges", () => {
    expect(clampMenuPosition({ x: 1150, y: 760 }, size, viewport)).toEqual({
      x: 930,
      y: 560,
    });
  });

  it("stays inside a viewport smaller than the menu", () => {
    expect(
      clampMenuPosition(
        { x: 300, y: 10 },
        { height: 900, width: 220 },
        { height: 600, width: 390 },
      ),
    ).toEqual({ x: 80, y: 8 });
    expect(clampMenuPosition({ x: -40, y: -40 }, size, viewport)).toEqual({
      x: 8,
      y: 8,
    });
  });
});
