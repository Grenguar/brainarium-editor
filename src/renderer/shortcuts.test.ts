import { describe, expect, it } from "vitest";

import {
  isEditableTarget,
  isTouchOnlyDevice,
  type ShortcutEvent,
  shortcutActionFor,
  shortcutKeys,
  shortcutLabels,
  shortcutPlatform,
  usesPrimaryModifier,
  withShortcut,
} from "./shortcuts";

const MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6)";
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15";
const IPAD_UA =
  "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15";

const press = (
  key: string,
  modifiers: Partial<ShortcutEvent> = {},
): ShortcutEvent => ({
  altKey: false,
  code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : "",
  ctrlKey: false,
  key,
  metaKey: false,
  shiftKey: false,
  ...modifiers,
});

const outside = { isDesktopApp: true, isEditableTarget: false };
const inText = { isDesktopApp: true, isEditableTarget: true };

describe("keyboard shortcut presentation", () => {
  it("uses macOS symbols only on macOS", () => {
    expect(shortcutPlatform(MAC_UA)).toBe("macos");
    expect(shortcutLabels("macos").searchVault).toBe("⇧⌘F");
    expect(shortcutLabels("macos").copyContent).toBe("⇧⌘C");
    expect(shortcutLabels("macos").back).toBe("⌘[");
    expect(shortcutLabels("macos").globalGraph).toBe("⌥⌘G");
    expect(shortcutLabels("macos").connections).toBe("⇧⌥⌘G");
    expect(shortcutLabels("macos").toggleSidebar).toBe("⌃⌘S");
  });

  it("uses Ctrl labels and rejects Meta on Windows and Linux", () => {
    expect(shortcutPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe(
      "other",
    );
    expect(shortcutPlatform("Mozilla/5.0 (X11; Linux x86_64)")).toBe("other");
    expect(shortcutLabels("other").findInFile).toBe("Ctrl+F");
    expect(
      usesPrimaryModifier("other", { ctrlKey: true, metaKey: false }),
    ).toBe(true);
    expect(
      usesPrimaryModifier("other", { ctrlKey: false, metaKey: true }),
    ).toBe(false);
  });

  it("uses Command rather than Control on macOS", () => {
    expect(
      usesPrimaryModifier("macos", { ctrlKey: false, metaKey: true }),
    ).toBe(true);
    expect(
      usesPrimaryModifier("macos", { ctrlKey: true, metaKey: false }),
    ).toBe(false);
  });

  it("shows no hints on touch-only iPhone and iPad", () => {
    expect(isTouchOnlyDevice(IPHONE_UA, { anyFinePointer: false })).toBe(true);
    expect(isTouchOnlyDevice(IPAD_UA, { anyFinePointer: false })).toBe(true);
    // iPadOS asks for desktop sites with a Mac user agent.
    expect(
      isTouchOnlyDevice(MAC_UA, { anyFinePointer: false, maxTouchPoints: 5 }),
    ).toBe(true);
    // An iPad with a trackpad attached is a keyboard device.
    expect(
      isTouchOnlyDevice(IPAD_UA, { anyFinePointer: true, maxTouchPoints: 5 }),
    ).toBe(false);
    expect(isTouchOnlyDevice(MAC_UA, { anyFinePointer: true })).toBe(false);
    expect(isTouchOnlyDevice(MAC_UA)).toBe(false);
    expect(shortcutLabels("macos", { touchOnly: true }).quickOpen).toBe("");
    expect(shortcutKeys("macos", { touchOnly: true }).quickOpen).toBe("");
    expect(shortcutKeys("macos").quickOpen).toBe("Meta+P");
    expect(withShortcut("Quick open", "")).toBe("Quick open");
    expect(withShortcut("Quick open", "⌘P")).toBe("Quick open (⌘P)");
  });
});

describe("keyboard shortcut actions", () => {
  it("navigates with ⌘[ and ⌘] outside text only", () => {
    expect(
      shortcutActionFor(
        "macos",
        press("[", { code: "BracketLeft", metaKey: true }),
        outside,
      ),
    ).toBe("back");
    expect(
      shortcutActionFor(
        "macos",
        press("]", { code: "BracketRight", metaKey: true }),
        outside,
      ),
    ).toBe("forward");
    expect(
      shortcutActionFor(
        "macos",
        press("[", { code: "BracketLeft", metaKey: true }),
        inText,
      ),
    ).toBe(undefined);
  });

  it("leaves ⌥← and ⌥→ to text fields", () => {
    expect(
      shortcutActionFor("macos", press("ArrowLeft", { altKey: true }), inText),
    ).toBe(undefined);
    expect(
      shortcutActionFor("other", press("ArrowRight", { altKey: true }), inText),
    ).toBe(undefined);
    expect(
      shortcutActionFor("macos", press("ArrowLeft", { altKey: true }), outside),
    ).toBe("back");
  });

  it("gives ⌘G to Find and moves Graph and Connections to ⌥", () => {
    expect(
      shortcutActionFor("macos", press("g", { metaKey: true }), outside),
    ).toBe("findNext");
    expect(
      shortcutActionFor(
        "macos",
        press("G", { metaKey: true, shiftKey: true }),
        outside,
      ),
    ).toBe("findPrevious");
    // ⌥ turns the key into a symbol on macOS; the code still says G.
    expect(
      shortcutActionFor(
        "macos",
        press("©", { altKey: true, code: "KeyG", metaKey: true }),
        outside,
      ),
    ).toBe("showGraph");
    expect(
      shortcutActionFor(
        "macos",
        press("˝", {
          altKey: true,
          code: "KeyG",
          metaKey: true,
          shiftKey: true,
        }),
        outside,
      ),
    ).toBe("showConnections");
  });

  it("toggles the sidebar with ⌃⌘S, and ⇧⌘L only in the desktop app", () => {
    expect(
      shortcutActionFor(
        "macos",
        press("s", { ctrlKey: true, metaKey: true }),
        outside,
      ),
    ).toBe("toggleSidebar");
    expect(
      shortcutActionFor(
        "macos",
        press("L", { metaKey: true, shiftKey: true }),
        outside,
      ),
    ).toBe("toggleSidebar");
    expect(
      shortcutActionFor(
        "macos",
        press("L", { metaKey: true, shiftKey: true }),
        {
          isDesktopApp: false,
          isEditableTarget: false,
        },
      ),
    ).toBe(undefined);
    expect(
      shortcutActionFor("macos", press("s", { metaKey: true }), outside),
    ).toBe("save");
  });

  it("keeps the remaining shortcuts", () => {
    const mac = (key: string, shiftKey = false) =>
      shortcutActionFor("macos", press(key, { metaKey: true, shiftKey }), {
        ...outside,
      });
    expect(mac("p")).toBe("quickOpen");
    expect(mac("f")).toBe("find");
    expect(mac("F", true)).toBe("searchVault");
    expect(mac("C", true)).toBe("copyDocument");
    expect(mac("e")).toBe("toggleReadEdit");
    expect(mac("M", true)).toBe("toggleRawSource");
    expect(mac("U", true)).toBe("showChanges");
    expect(mac("o")).toBe("openVault");
    // Plain ⌘C is the selection's; it is never a whole-file copy.
    expect(mac("c")).toBe(undefined);
    expect(
      shortcutActionFor("other", press("g", { metaKey: true }), outside),
    ).toBe(undefined);
    expect(
      shortcutActionFor("other", press("g", { ctrlKey: true }), outside),
    ).toBe("findNext");
  });

  it("recognises text-editing targets", () => {
    const at = (match: boolean, isContentEditable = false) =>
      ({
        closest: () => (match ? {} : null),
        isContentEditable,
      }) as unknown as EventTarget;
    expect(isEditableTarget(at(true))).toBe(true);
    expect(isEditableTarget(at(false, true))).toBe(true);
    expect(isEditableTarget(at(false))).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});
