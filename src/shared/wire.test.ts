import { describe, expect, it } from "vitest";

import { decodeWire, encodeWire } from "./wire";

describe("wire encoding", () => {
  it("round-trips nested bytes", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255]);
    const decoded = decodeWire(
      encodeWire({ image: { bytes, mimeType: "image/png" }, text: "" }),
    ) as { image: { bytes: Uint8Array } };

    expect(decoded.image.bytes).toBeInstanceOf(Uint8Array);
    expect([...decoded.image.bytes]).toEqual([0, 1, 2, 250, 255]);
  });

  it("round-trips a subarray without its parent buffer", () => {
    const parent = new Uint8Array([9, 9, 1, 2, 9]);
    const decoded = decodeWire(encodeWire(parent.subarray(2, 4)));

    expect([...(decoded as Uint8Array)]).toEqual([1, 2]);
  });

  it("leaves ordinary JSON alone", () => {
    const value = {
      $brainariumBytes: 1,
      list: [1, "two"],
      nested: { a: null },
    };
    expect(decodeWire(encodeWire(value))).toEqual(value);
  });
});
