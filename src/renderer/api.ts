import type { BrainariumApi } from "../shared/contracts/api";
import type { BrainariumCapabilities } from "../shared/contracts/vault";
import { createHttpApi } from "./http-api";

/**
 * The desktop preload bridge when it exists, otherwise the HTTP client for
 * the self-hosted web server (ADR-007). Nothing else in the renderer may
 * reach for `window.brainarium` directly. Tests render components without a
 * window, which selects the HTTP client; it does nothing until called.
 */
const desktopApi =
  typeof window === "undefined" ? undefined : window.brainarium;

export const api: BrainariumApi = desktopApi ?? createHttpApi();

/**
 * What the host can do before `appInfo` answers, so the first paint never
 * offers an action the host will refuse. `appInfo` remains the authority.
 */
export const initialCapabilities: BrainariumCapabilities = {
  chooseVault: desktopApi !== undefined,
  cloudSync: desktopApi !== undefined,
  copyPath: desktopApi !== undefined,
  createVault: false,
  exportPdf: desktopApi !== undefined,
  importImage: desktopApi !== undefined,
  recentVaults: true,
  trash: desktopApi !== undefined,
};
