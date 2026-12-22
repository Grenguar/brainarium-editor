import type {
  BrowserWindow,
  OpenDialogOptions,
  OpenDialogReturnValue,
} from "electron";

/** The part of Electron's `dialog` module this helper needs. */
export type OpenDialogHost = {
  showOpenDialog(
    window: BrowserWindow,
    options: OpenDialogOptions,
  ): Promise<OpenDialogReturnValue>;
  showOpenDialog(options: OpenDialogOptions): Promise<OpenDialogReturnValue>;
};

/**
 * Shows an open panel as a sheet on the window that asked for it.
 *
 * An unowned panel opens app-modal on the desktop Space, so a full-screen
 * window keeps waiting on a panel the person cannot see and the app looks
 * frozen. A sheet always appears on top of its window.
 */
export function showOpenSheet(
  host: OpenDialogHost,
  owner: BrowserWindow | null | undefined,
  options: OpenDialogOptions,
): Promise<OpenDialogReturnValue> {
  return owner && !owner.isDestroyed()
    ? host.showOpenDialog(owner, options)
    : host.showOpenDialog(options);
}
