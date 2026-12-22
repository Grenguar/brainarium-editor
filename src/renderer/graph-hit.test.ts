import { describe, expect, it } from "vitest";

import { type LabelBox, noteAtLabel } from "./graph-hit";

const box = (key: string, left: number, top: number): LabelBox => ({
  bottom: top + 16,
  key,
  left,
  right: left + 120,
  top,
});

describe("graph label hit-testing", () => {
  it("opens the note whose readable title was clicked", () => {
    const boxes = [box("notes/a.md", 10, 10), box("notes/b.md", 10, 40)];
    expect(noteAtLabel(boxes, 90, 18)).toBe("notes/a.md");
    expect(noteAtLabel(boxes, 90, 50)).toBe("notes/b.md");
  });

  it("prefers the label drawn on top when two overlap", () => {
    const boxes = [box("notes/under.md", 10, 10), box("notes/over.md", 60, 14)];
    expect(noteAtLabel(boxes, 80, 20)).toBe("notes/over.md");
  });

  it("finds nothing between labels", () => {
    expect(noteAtLabel([box("notes/a.md", 10, 10)], 300, 300)).toBeUndefined();
  });
});
