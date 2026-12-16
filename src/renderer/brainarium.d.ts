import type { BrainariumApi } from "../shared/contracts/api";

declare global {
  interface Window {
    brainarium: BrainariumApi;
  }
}

export {};
