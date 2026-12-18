import { useEffect, useLayoutEffect, useRef, useState } from "react";

export type ContextMenuItem =
  | {
      /** Present for a choice among several (menuitemradio). */
      checked?: boolean;
      destructive?: boolean;
      disabled?: boolean;
      id: string;
      /** `aria-keyshortcuts`, when the action also has a key. */
      keys?: string;
      label: string;
      run: () => void;
      /** Glyph hint shown at the trailing edge, e.g. "⌘⌫". */
      shortcut?: string;
    }
  | { id: string; separator: true };

export type ContextMenuAnchor = { x: number; y: number };

const VIEWPORT_MARGIN = 8;

/**
 * Keeps a menu of the given size inside the viewport: it opens down and to
 * the right of the anchor, and flips or slides back when that would cross
 * an edge. Exported for the unit test.
 */
export const clampMenuPosition = (
  anchor: ContextMenuAnchor,
  size: { height: number; width: number },
  viewport: { height: number; width: number },
  margin = VIEWPORT_MARGIN,
): ContextMenuAnchor => {
  const fitsRight = anchor.x + size.width + margin <= viewport.width;
  const x = fitsRight ? anchor.x : anchor.x - size.width;
  const fitsBelow = anchor.y + size.height + margin <= viewport.height;
  const y = fitsBelow ? anchor.y : anchor.y - size.height;
  const clamp = (value: number, extent: number, total: number): number =>
    Math.max(margin, Math.min(value, total - extent - margin));
  return {
    x: clamp(x, size.width, viewport.width),
    y: clamp(y, size.height, viewport.height),
  };
};

const isAction = (
  item: ContextMenuItem,
): item is Exclude<ContextMenuItem, { separator: true }> =>
  !("separator" in item);

/**
 * A menu opened at a point: a right-click, a long-press, the context-menu
 * key, or a "⋯" button. It follows the WAI-ARIA menu pattern: focus moves
 * to the first item, ↑/↓/Home/End and type-ahead move between items,
 * Return or Space runs one, and Escape or Tab closes the menu and returns
 * focus to whatever opened it.
 */
export const ContextMenu = ({
  anchor,
  heading,
  items,
  label,
  onClose,
  returnFocus,
}: {
  anchor: ContextMenuAnchor;
  /** A short line above the items, such as the file's path. */
  heading?: string;
  items: readonly ContextMenuItem[];
  label: string;
  onClose: () => void;
  /** Receives focus back when the menu closes from the keyboard. */
  returnFocus?: HTMLElement | null;
}): React.JSX.Element => {
  const menuRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [position, setPosition] = useState<ContextMenuAnchor>();
  const hasChecks = items.some(
    (item) => isAction(item) && item.checked !== undefined,
  );

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const visual = window.visualViewport;
    setPosition(
      clampMenuPosition(
        anchor,
        { height: menu.offsetHeight, width: menu.offsetWidth },
        {
          height: visual?.height ?? window.innerHeight,
          width: visual?.width ?? window.innerWidth,
        },
      ),
    );
  }, [anchor.x, anchor.y, items.length]);

  const enabledItems = (): HTMLElement[] =>
    Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>(
        '[role^="menuitem"]:not([aria-disabled="true"])',
      ) ?? [],
    );

  useEffect(() => {
    if (!position) return;
    if (menuRef.current?.contains(document.activeElement)) return;
    const first = enabledItems()[0] ?? menuRef.current;
    first?.focus({ preventScroll: true });
  }, [position]);

  const close = (restoreFocus: boolean): void => {
    onCloseRef.current();
    if (restoreFocus && returnFocus?.isConnected) {
      returnFocus.focus({ preventScroll: true });
    }
  };

  useEffect(() => {
    const dismiss = (event: PointerEvent): void => {
      if (
        event.target instanceof Node &&
        menuRef.current?.contains(event.target)
      ) {
        return;
      }
      onCloseRef.current();
    };
    const onBlur = (): void => onCloseRef.current();
    window.addEventListener("pointerdown", dismiss, true);
    window.addEventListener("blur", onBlur);
    window.addEventListener("resize", onBlur);
    return () => {
      window.removeEventListener("pointerdown", dismiss, true);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("resize", onBlur);
    };
  }, []);

  const moveFocus = (to: "first" | "last" | "next" | "previous"): void => {
    const enabled = enabledItems();
    if (enabled.length === 0) return;
    const current = enabled.indexOf(document.activeElement as HTMLElement);
    const index =
      to === "first"
        ? 0
        : to === "last"
          ? enabled.length - 1
          : to === "next"
            ? (current + 1) % enabled.length
            : (current - 1 + enabled.length) % enabled.length;
    enabled[index]?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    // The global shortcut handler must not also see these keys.
    event.stopPropagation();
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        moveFocus("next");
        return;
      case "ArrowUp":
        event.preventDefault();
        moveFocus("previous");
        return;
      case "Home":
      case "PageUp":
        event.preventDefault();
        moveFocus("first");
        return;
      case "End":
      case "PageDown":
        event.preventDefault();
        moveFocus("last");
        return;
      case "Escape":
        event.preventDefault();
        close(true);
        return;
      case "Tab":
        event.preventDefault();
        close(true);
        return;
      default:
        if (
          event.key.length === 1 &&
          event.key !== " " &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.altKey
        ) {
          const typed = event.key.toLocaleLowerCase();
          const enabled = enabledItems();
          const current = enabled.indexOf(
            document.activeElement as HTMLElement,
          );
          for (let step = 1; step <= enabled.length; step += 1) {
            const candidate = enabled[(current + step) % enabled.length];
            if (
              candidate?.textContent
                ?.trim()
                .toLocaleLowerCase()
                .startsWith(typed)
            ) {
              candidate.focus();
              break;
            }
          }
        }
    }
  };

  return (
    <div
      aria-label={label}
      className="context-menu"
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={onKeyDown}
      ref={menuRef}
      role="menu"
      style={{
        left: `${position?.x ?? anchor.x}px`,
        top: `${position?.y ?? anchor.y}px`,
        visibility: position ? "visible" : "hidden",
      }}
      tabIndex={-1}
    >
      {heading && (
        <p aria-hidden="true" className="context-menu-heading">
          {heading}
        </p>
      )}
      {items.map((item) =>
        isAction(item) ? (
          <button
            aria-checked={item.checked}
            aria-disabled={item.disabled || undefined}
            aria-keyshortcuts={item.keys}
            className={item.destructive ? "menuitem-destructive" : undefined}
            key={item.id}
            role={item.checked === undefined ? "menuitem" : "menuitemradio"}
            tabIndex={-1}
            type="button"
            onClick={() => {
              if (item.disabled) return;
              close(true);
              item.run();
            }}
          >
            {hasChecks && (
              <span className="context-menu-check" aria-hidden="true">
                {item.checked ? "✓" : ""}
              </span>
            )}
            <span className="context-menu-label">{item.label}</span>
            {item.shortcut && <kbd aria-hidden="true">{item.shortcut}</kbd>}
          </button>
        ) : (
          <div
            className="context-menu-separator"
            key={item.id}
            role="separator"
          />
        ),
      )}
    </div>
  );
};

/** Where a menu opened from an element (a button or a focused row) goes. */
export const anchorBelow = (element: Element): ContextMenuAnchor => {
  const rect = element.getBoundingClientRect();
  return { x: rect.left, y: rect.bottom + 4 };
};
