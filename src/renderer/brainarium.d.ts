import type { BrainariumApi } from "../shared/contracts/api";

declare global {
  interface Window {
    /** Present only in the desktop app; use `./api` instead. */
    brainarium?: BrainariumApi;
  }
}

export {};
