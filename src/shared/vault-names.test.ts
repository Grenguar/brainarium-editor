import { describe, expect, it } from "vitest";

import { isValidVaultName } from "./vault-names";

describe("isValidVaultName", () => {
  it("accepts one visible path component", () => {
    for (const name of ["notes", "Work 2026", "Заметки", "a.b-c_d"]) {
      expect(isValidVaultName(name)).toBe(true);
    }
  });

  it("rejects separators, dots, padding, control bytes, and long names", () => {
    for (const name of [
      "",
      ".",
      "..",
      ".hidden",
      "a/b",
      "a\\b",
      "a\u0000b",
      "tab\there",
      " leading",
      "trailing ",
      "я".repeat(128),
    ]) {
      expect(isValidVaultName(name)).toBe(false);
    }
  });
});
