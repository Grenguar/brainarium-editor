/**
 * Script-driven scrolling ignores the CSS `scroll-behavior` override, so it
 * asks the reduce-motion preference directly.
 */
export const preferredScrollBehavior = (): ScrollBehavior =>
  globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ? "auto"
    : "smooth";
