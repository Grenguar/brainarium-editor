import { useEffect, useRef } from "react";

import {
  type DesktopShellState,
  type MenuCommand,
  type NativeThemeSource,
  isNativeThemeSource,
} from "../shared/contracts/desktop-shell";
import type {
  PendingDocumentOpen,
  VaultSnapshot,
} from "../shared/contracts/vault";
import { api } from "./api";

/** The native shell, present only in the desktop app. */
export const desktopShell = api.desktopShell;

/** Where the in-app appearance choice is kept (System, Light, or Dark). */
const THEME_PREFERENCE_KEY = "brainarium.theme";

const storedThemePreference = (): NativeThemeSource | undefined => {
  try {
    const stored = window.localStorage.getItem(THEME_PREFERENCE_KEY);
    return isNativeThemeSource(stored) ? stored : undefined;
  } catch {
    return undefined;
  }
};

/**
 * Marks the document for desktop window chrome before the first paint, so
 * the traffic-light inset and the vibrant sidebar never jump into place.
 */
export const installWindowChrome = (): void => {
  if (!desktopShell || typeof document === "undefined") return;
  const root = document.documentElement;
  root.classList.add("is-electron", `platform-${desktopShell.platform}`);
  if (desktopShell.platform !== "darwin") return;
  // A fixed strip the window can be dragged by. It sits outside React's
  // root, first in the body, so interactive controls under it (marked
  // no-drag in CSS) are carved back out of the drag region.
  if (!document.querySelector(".window-drag-strip")) {
    const strip = document.createElement("div");
    strip.className = "window-drag-strip";
    strip.setAttribute("aria-hidden", "true");
    document.body.prepend(strip);
  }
};

export type DesktopShellHandlers = {
  /** Runs a menu command; the same functions the keyboard shortcuts run. */
  onCommand: (command: MenuCommand) => void;
  /** Asks before replacing an unsaved draft; false cancels. */
  confirmLeave: () => boolean;
  /** Shows a vault main has just opened (a dropped folder). */
  showVault: (snapshot: VaultSnapshot) => void;
  /** Shows a document main has just opened (a dropped file). */
  showDocument: (opened: PendingDocumentOpen) => void;
  reportError: (message: string) => void;
};

/**
 * Connects the renderer to the native shell: menu commands in, menu and
 * window state out, appearance, full screen, and items dropped from Finder.
 * Does nothing in the web client.
 */
export function useDesktopShell(
  handlers: DesktopShellHandlers,
  state: DesktopShellState,
  /** The in-app appearance choice; falls back to the stored preference. */
  theme?: string,
): void {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(
    () =>
      desktopShell?.onMenuCommand((command) =>
        handlersRef.current.onCommand(command),
      ),
    [],
  );

  useEffect(
    () =>
      desktopShell?.onWindowState(({ fullScreen }) => {
        document.documentElement.classList.toggle("is-fullscreen", fullScreen);
      }),
    [],
  );

  const stateKey = JSON.stringify(state);
  useEffect(() => {
    desktopShell?.setShellState(state);
  }, [stateKey]);

  useEffect(() => {
    const source = isNativeThemeSource(theme)
      ? theme
      : (storedThemePreference() ?? "system");
    desktopShell?.setNativeTheme(source);
  }, [theme]);

  useEffect(() => {
    if (!desktopShell) return;
    const shell = desktopShell;
    const carriesFiles = (event: DragEvent): boolean =>
      event.dataTransfer?.types.includes("Files") === true;
    const onDragOver = (event: DragEvent): void => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    };
    const onDrop = (event: DragEvent): void => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      const file = event.dataTransfer?.files[0];
      if (!file) return;
      // A file opens the way a double-clicked one does, which asks about
      // unsaved work itself; a folder replaces the vault, so ask first.
      const isFolder =
        event.dataTransfer?.items[0]?.webkitGetAsEntry()?.isDirectory === true;
      if (isFolder && !handlersRef.current.confirmLeave()) return;
      void shell
        .openDroppedItem(file)
        .then((result) => {
          const latest = handlersRef.current;
          if (result.kind === "vault") latest.showVault(result.snapshot);
          else if (result.kind === "document")
            latest.showDocument(result.opened);
          else
            latest.reportError(
              "Brainarium opens a folder as a vault, or a Markdown, CSV, text, JSON, XML, HTML, PDF, or image file.",
            );
        })
        .catch(() =>
          handlersRef.current.reportError(
            "Brainarium could not open the dropped item.",
          ),
        );
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
    };
  }, []);
}
