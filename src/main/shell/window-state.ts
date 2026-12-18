import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";

export type Rectangle = { height: number; width: number; x: number; y: number };

export type StoredWindowState = {
  bounds: Rectangle;
  isFullScreen: boolean;
  isMaximized: boolean;
};

export type WindowSizeLimits = {
  defaultHeight: number;
  defaultWidth: number;
  minHeight: number;
  minWidth: number;
};

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

export const parseWindowState = (
  value: unknown,
): StoredWindowState | undefined => {
  if (!value || typeof value !== "object") return undefined;
  const state = value as Record<string, unknown>;
  const bounds = state.bounds as Record<string, unknown> | undefined;
  if (
    !bounds ||
    typeof bounds !== "object" ||
    !["x", "y", "width", "height"].every((key) => isFiniteNumber(bounds[key]))
  ) {
    return undefined;
  }
  return {
    bounds: {
      height: Math.round(bounds.height as number),
      width: Math.round(bounds.width as number),
      x: Math.round(bounds.x as number),
      y: Math.round(bounds.y as number),
    },
    isFullScreen: state.isFullScreen === true,
    isMaximized: state.isMaximized === true,
  };
};

const overlapArea = (a: Rectangle, b: Rectangle): number => {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
};

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), Math.max(min, max));

/**
 * Where the window should open. A saved frame is kept on the display it
 * mostly overlaps, shrunk to fit that display and nudged fully onto it. A
 * frame on a display that is gone opens at the default size, centred by the
 * system, instead of off screen.
 */
export const restoredBounds = (
  saved: Rectangle | undefined,
  workAreas: readonly Rectangle[],
  limits: WindowSizeLimits,
): Rectangle | Pick<Rectangle, "height" | "width"> => {
  const primary = workAreas[0];
  const fallback = {
    height: primary
      ? Math.min(limits.defaultHeight, primary.height)
      : limits.defaultHeight,
    width: primary
      ? Math.min(limits.defaultWidth, primary.width)
      : limits.defaultWidth,
  };
  if (!saved) return fallback;

  let best: Rectangle | undefined;
  let bestArea = 0;
  for (const area of workAreas) {
    const overlap = overlapArea(saved, area);
    if (overlap > bestArea) {
      best = area;
      bestArea = overlap;
    }
  }
  if (!best) return fallback;

  const width = Math.min(Math.max(saved.width, limits.minWidth), best.width);
  const height = Math.min(
    Math.max(saved.height, limits.minHeight),
    best.height,
  );
  return {
    height,
    width,
    x: clamp(saved.x, best.x, best.x + best.width - width),
    y: clamp(saved.y, best.y, best.y + best.height - height),
  };
};

/** Window geometry kept in userData; never vault content. */
export class WindowStateStore {
  private pending: StoredWindowState | undefined;
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly storagePath: string) {}

  static in(dataDir: string): WindowStateStore {
    return new WindowStateStore(path.join(dataDir, "window-state.json"));
  }

  /** Read synchronously: the window needs its frame before it exists. */
  load(): StoredWindowState | undefined {
    try {
      return parseWindowState(
        JSON.parse(readFileSync(this.storagePath, "utf8")),
      );
    } catch {
      return undefined;
    }
  }

  /** Coalesces the stream of move and resize events into one write. */
  schedule(state: StoredWindowState): void {
    this.pending = state;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), 400);
  }

  /** For window close, when the app may quit before a promise settles. */
  flushSync(): void {
    clearTimeout(this.timer);
    const state = this.pending;
    this.pending = undefined;
    if (!state) return;
    try {
      const temporary = `${this.storagePath}.${process.pid}.tmp`;
      writeFileSync(temporary, JSON.stringify(state), "utf8");
      renameSync(temporary, this.storagePath);
    } catch {
      // Window geometry is a convenience; failing to keep it must not matter.
    }
  }

  async flush(): Promise<void> {
    clearTimeout(this.timer);
    const state = this.pending;
    this.pending = undefined;
    if (!state) return;
    try {
      await mkdir(path.dirname(this.storagePath), { recursive: true });
      const temporary = `${this.storagePath}.${process.pid}.tmp`;
      await writeFile(temporary, JSON.stringify(state), "utf8");
      await rename(temporary, this.storagePath);
    } catch {
      // Window geometry is a convenience; failing to keep it must not matter.
    }
  }
}
