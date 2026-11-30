/**
 * JSON encoding for values that cross the web client's HTTP boundary.
 *
 * Preload IPC carries `Uint8Array` natively through structured clone; JSON
 * does not. Image and PDF bytes are therefore wrapped as base64 under a single
 * reserved key, and no other shape is revived, so arbitrary JSON keeps its
 * meaning.
 */
const BYTES_KEY = "$brainariumBytes";

const toBase64 = (bytes: Uint8Array): string => {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength,
    ).toString("base64");
  }
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
};

const fromBase64 = (encoded: string): Uint8Array => {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(encoded, "base64"));
  }
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
};

export const encodeWire = (value: unknown): string =>
  JSON.stringify(value, (_key, current: unknown) =>
    current instanceof Uint8Array
      ? { [BYTES_KEY]: toBase64(current) }
      : current,
  );

export const decodeWire = (text: string): unknown =>
  JSON.parse(text, (_key, current: unknown) => {
    if (
      current &&
      typeof current === "object" &&
      !Array.isArray(current) &&
      Object.keys(current).length === 1 &&
      typeof (current as Record<string, unknown>)[BYTES_KEY] === "string"
    ) {
      return fromBase64((current as Record<string, string>)[BYTES_KEY]);
    }
    return current;
  });
