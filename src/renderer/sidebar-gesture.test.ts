import { describe, expect, it } from "vitest";

import {
  drawerOffset,
  swipeAxis,
  swipeIntentAt,
  swipeOutcome,
} from "./sidebar-gesture";

describe("sidebar swipe decisions", () => {
  it("opens only from just inside the left edge, leaving Safari its back swipe", () => {
    const hidden = { onSidebar: false, sidebarShown: false };
    expect(swipeIntentAt({ ...hidden, x: 2 })).toBeUndefined();
    expect(swipeIntentAt({ ...hidden, x: 12 })).toBe("open");
    expect(swipeIntentAt({ ...hidden, x: 32 })).toBe("open");
    expect(swipeIntentAt({ ...hidden, x: 120 })).toBeUndefined();
  });

  it("closes only from the shown sidebar or the drawer's scrim", () => {
    expect(swipeIntentAt({ onSidebar: true, sidebarShown: true, x: 200 })).toBe(
      "close",
    );
    expect(
      swipeIntentAt({ onSidebar: false, sidebarShown: true, x: 12 }),
    ).toBeUndefined();
  });

  it("claims a drag only once it is clearly horizontal and the right way", () => {
    expect(swipeAxis("open", 4, 3)).toBe("wait");
    expect(swipeAxis("open", 30, 4)).toBe("claim");
    expect(swipeAxis("open", 20, 30)).toBe("release");
    expect(swipeAxis("open", -30, 2)).toBe("release");
    expect(swipeAxis("close", -30, 5)).toBe("claim");
    expect(swipeAxis("close", 30, 5)).toBe("release");
    // A diagonal that is mostly vertical is a scroll.
    expect(swipeAxis("close", -20, 18)).toBe("release");
  });

  it("follows the finger within the drawer's width", () => {
    expect(drawerOffset("open", 0, 300)).toBe(-300);
    expect(drawerOffset("open", 120, 300)).toBe(-180);
    expect(drawerOffset("open", 500, 300)).toBe(0);
    expect(drawerOffset("close", -120, 300)).toBe(-120);
    expect(drawerOffset("close", 50, 300)).toBe(0);
    expect(drawerOffset("close", -900, 300)).toBe(-300);
  });

  it("commits past a third of the width or on a fling, and a fling back cancels", () => {
    const width = 300;
    expect(swipeOutcome({ dx: 60, intent: "open", velocity: 0.1, width })).toBe(
      "cancel",
    );
    expect(
      swipeOutcome({ dx: 120, intent: "open", velocity: 0.1, width }),
    ).toBe("commit");
    expect(swipeOutcome({ dx: 40, intent: "open", velocity: 0.8, width })).toBe(
      "commit",
    );
    expect(
      swipeOutcome({ dx: 200, intent: "open", velocity: -0.6, width }),
    ).toBe("cancel");
    expect(
      swipeOutcome({ dx: -150, intent: "close", velocity: 0, width }),
    ).toBe("commit");
    expect(
      swipeOutcome({ dx: -40, intent: "close", velocity: -0.9, width }),
    ).toBe("commit");
    expect(
      swipeOutcome({ dx: -40, intent: "close", velocity: 0.1, width }),
    ).toBe("cancel");
  });
});
