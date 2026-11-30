import { describe, expect, it } from "vitest";

import { parseSyncConflictCopy, syncConflictCopyPath } from "./sync-conflict";

describe("parseSyncConflictCopy", () => {
  it("recognizes a conflict copy and names its original", () => {
    expect(
      parseSyncConflictCopy(
        "notes/daily.sync-conflict-20261129-213004-ABCDEF2.md",
      ),
    ).toEqual({
      deviceId: "ABCDEF2",
      originalRelativePath: "notes/daily.md",
      timestamp: "2026-11-29 21:30:04",
    });
  });

  it("keeps earlier dots in the base and handles a root-level file", () => {
    expect(
      parseSyncConflictCopy(
        "v1.2 plan.sync-conflict-20260101-000000-QWERTY7.md",
      )?.originalRelativePath,
    ).toBe("v1.2 plan.md");
  });

  it("handles an original without an extension", () => {
    expect(
      parseSyncConflictCopy("README.sync-conflict-20260101-000000-QWERTY7")
        ?.originalRelativePath,
    ).toBe("README");
  });

  it("ignores ordinary names and near misses", () => {
    for (const name of [
      "notes/daily.md",
      "sync-conflict.md",
      "a.sync-conflict-2026-ABCDEF2.md",
      "a.sync-conflict-20261129-213004-abcdef2.md",
      "a.sync-conflict-20261129-213004-ABCDEF1.md",
      ".sync-conflict-20261129-213004-ABCDEF2.md",
    ]) {
      expect(parseSyncConflictCopy(name)).toBeUndefined();
    }
  });
});

describe("syncConflictCopyPath", () => {
  it("writes names the parser reads back", () => {
    const at = new Date(2026, 10, 30, 9, 5, 7);
    for (const original of ["note.md", "dir/sub/plan.csv", "README"]) {
      const copy = syncConflictCopyPath(original, at, "ABCDEFG");
      expect(parseSyncConflictCopy(copy)).toEqual({
        deviceId: "ABCDEFG",
        originalRelativePath: original,
        timestamp: "2026-11-30 09:05:07",
      });
    }
    expect(() => syncConflictCopyPath("a.md", at, "abc")).toThrow();
  });
});
