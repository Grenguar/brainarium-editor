import { useEffect, useRef } from "react";

/**
 * Swiping the sidebar on touch screens (iPhone and iPad, web client):
 *
 * - From just inside the left edge, swipe right to bring the sidebar in:
 *   the compact drawer follows the finger; a collapsed persistent sidebar
 *   (iPad 700 px and wider) reopens on release.
 * - Swipe left on the open drawer, its scrim, or a persistent sidebar to
 *   put it away.
 *
 * The first few points of the edge belong to Safari's own back swipe, so
 * the zone starts inside them, and the page claims a drag (preventDefault)
 * only once it is clearly horizontal. The decisions are pure functions so
 * they are tested without touch events.
 */

/** Safari's history swipe starts at the very edge; ours starts inside it. */
export const EDGE_SAFARI_RESERVED = 8;
export const EDGE_ZONE = 32;
/** Movement before a drag is judged horizontal or vertical. */
export const AXIS_SLOP = 10;
/** A fling this fast commits regardless of distance (px per ms). */
export const COMMIT_VELOCITY = 0.45;
/** Otherwise this share of the sidebar's width commits. */
export const COMMIT_FRACTION = 0.35;

export type SwipeIntent = "close" | "open";

export type SwipeStart = {
  /** The drawer is open (compact) or the persistent sidebar is shown. */
  sidebarShown: boolean;
  /** The touch began on the sidebar or the drawer's scrim. */
  onSidebar: boolean;
  x: number;
};

/** What a touch could become, judged where it starts. */
export const swipeIntentAt = ({
  onSidebar,
  sidebarShown,
  x,
}: SwipeStart): SwipeIntent | undefined => {
  if (sidebarShown) return onSidebar ? "close" : undefined;
  return x >= EDGE_SAFARI_RESERVED && x <= EDGE_ZONE ? "open" : undefined;
};

/**
 * Whether a drag is ours yet: "claim" once it is clearly horizontal in the
 * intended direction, "release" once it is clearly something else (a
 * scroll, or the wrong way), "wait" while it is too small to tell.
 */
export const swipeAxis = (
  intent: SwipeIntent,
  dx: number,
  dy: number,
): "claim" | "release" | "wait" => {
  if (Math.abs(dx) < AXIS_SLOP && Math.abs(dy) < AXIS_SLOP) return "wait";
  if (Math.abs(dy) * 1.2 >= Math.abs(dx)) return "release";
  const rightward = dx > 0;
  return rightward === (intent === "open") ? "claim" : "release";
};

/** How far the drawer sits from its open position while dragging. */
export const drawerOffset = (
  intent: SwipeIntent,
  dx: number,
  width: number,
): number =>
  intent === "open"
    ? Math.min(0, Math.max(-width, dx - width))
    : Math.min(0, Math.max(-width, dx));

/** On release: does the sidebar end up open or closed? */
export const swipeOutcome = ({
  dx,
  intent,
  velocity,
  width,
}: {
  dx: number;
  intent: SwipeIntent;
  /** Horizontal velocity at release, px per ms, signed. */
  velocity: number;
  width: number;
}): "commit" | "cancel" => {
  const toward = intent === "open" ? 1 : -1;
  if (velocity * toward >= COMMIT_VELOCITY) return "commit";
  if (velocity * toward <= -COMMIT_VELOCITY) return "cancel";
  return dx * toward >= width * COMMIT_FRACTION ? "commit" : "cancel";
};

const SWIPE_EXCLUDED =
  'pre, .vault-graph-canvas, input, textarea, .cm-editor, [role="menu"], dialog';

type Tracking = {
  claimed: boolean;
  dx: number;
  intent: SwipeIntent;
  lastT: number;
  lastX: number;
  startX: number;
  startY: number;
  velocity: number;
  width: number;
};

/**
 * Installs the swipe on touch screens. `drawer` decides between the
 * finger-following compact drawer and the persistent sidebar, which simply
 * shows or hides on release.
 */
export const useSidebarSwipe = ({
  compact,
  enabled,
  onHide,
  onShow,
  shown,
  sidebar,
}: {
  compact: boolean;
  enabled: boolean;
  onHide: () => void;
  onShow: () => void;
  shown: boolean;
  sidebar: () => HTMLElement | null;
}): void => {
  const state = useRef({ compact, onHide, onShow, shown, sidebar });
  state.current = { compact, onHide, onShow, shown, sidebar };

  useEffect(() => {
    if (!enabled) return;
    let tracking: Tracking | undefined;
    const reducedMotion = (): boolean =>
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

    const place = (element: HTMLElement, offset: number): void => {
      element.style.transition = "none";
      element.style.transform = `translateX(${offset}px)`;
    };

    const settle = (element: HTMLElement, open: boolean, done: () => void) => {
      // Let React hide a closed drawer before the inline offset goes, so
      // it never flashes back open for a frame.
      const finish = (): void => {
        done();
        window.requestAnimationFrame(() => {
          element.style.transition = "";
          element.style.transform = "";
        });
      };
      if (reducedMotion()) {
        finish();
        return;
      }
      element.style.transition = "transform 180ms ease-out";
      element.style.transform = open ? "translateX(0)" : "translateX(-100%)";
      window.setTimeout(finish, 190);
    };

    const onStart = (event: TouchEvent): void => {
      if (event.touches.length !== 1) return;
      const touch = event.touches[0];
      const element = state.current.sidebar();
      const target = event.target instanceof Element ? event.target : null;
      const onSidebar = Boolean(
        target?.closest(".vault-sidebar, .sidebar-scrim"),
      );
      // Scrolling code, the graph canvas, fields, and menus keep their touches.
      if (target?.closest(SWIPE_EXCLUDED)) return;
      const intent = swipeIntentAt({
        onSidebar,
        sidebarShown: state.current.shown,
        x: touch.clientX,
      });
      if (!intent) return;
      tracking = {
        claimed: false,
        dx: 0,
        intent,
        lastT: event.timeStamp,
        lastX: touch.clientX,
        startX: touch.clientX,
        startY: touch.clientY,
        velocity: 0,
        width:
          element?.getBoundingClientRect().width ||
          Math.min(320, window.innerWidth - 48),
      };
    };

    const onMove = (event: TouchEvent): void => {
      if (!tracking) return;
      const touch = event.touches[0];
      if (!touch) return;
      const dx = touch.clientX - tracking.startX;
      const dy = touch.clientY - tracking.startY;
      if (!tracking.claimed) {
        const axis = swipeAxis(tracking.intent, dx, dy);
        if (axis === "release") {
          tracking = undefined;
          return;
        }
        if (axis === "wait") return;
        tracking.claimed = true;
        if (tracking.intent === "open" && state.current.compact) {
          const element = state.current.sidebar();
          if (element) place(element, -tracking.width);
          state.current.onShow();
        }
      }
      event.preventDefault();
      const elapsed = Math.max(1, event.timeStamp - tracking.lastT);
      tracking.velocity = (touch.clientX - tracking.lastX) / elapsed;
      tracking.lastT = event.timeStamp;
      tracking.lastX = touch.clientX;
      tracking.dx = dx;
      if (state.current.compact) {
        const element = state.current.sidebar();
        if (element) {
          place(element, drawerOffset(tracking.intent, dx, tracking.width));
        }
      }
    };

    const onEnd = (): void => {
      const current = tracking;
      tracking = undefined;
      if (!current?.claimed) return;
      const outcome = swipeOutcome({
        dx: current.dx,
        intent: current.intent,
        velocity: current.velocity,
        width: current.width,
      });
      const open = (current.intent === "open") === (outcome === "commit");
      const element = state.current.sidebar();
      if (state.current.compact && element) {
        settle(element, open, () => {
          if (!open) state.current.onHide();
        });
        return;
      }
      if (open) state.current.onShow();
      else state.current.onHide();
    };

    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [enabled]);
};
