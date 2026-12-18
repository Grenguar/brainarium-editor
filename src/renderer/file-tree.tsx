import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { VaultTreeNode } from "../shared/contracts/vault";
import { parseSyncConflictCopy } from "../shared/sync-conflict";
import {
  ContextMenu,
  anchorBelow,
  clampMenuPosition,
  type ContextMenuAnchor,
  type ContextMenuItem,
} from "./context-menu";
import {
  ancestorPaths,
  directoryPaths,
  treeKeyResult,
  typeaheadMatch,
  visibleTreeRows,
  type TreeRow,
} from "./tree-model";

/** What Space shows for a file, Quick Look style. */
export type TreePreview = {
  detail: string;
  excerpt?: string;
  /** Source formats (CSV, JSON, XML, HTML) read better in a fixed font. */
  monospace?: boolean;
  title: string;
};

type PreviewState = {
  anchor: ContextMenuAnchor;
  path: string;
  preview?: TreePreview;
  status: "error" | "loading" | "ready";
};

type MenuState = {
  anchor: ContextMenuAnchor;
  returnFocus: HTMLElement | null;
  row: TreeRow;
};

const LONG_PRESS_MS = 500;
const LONG_PRESS_SLOP = 10;
const TYPEAHEAD_RESET_MS = 700;

const fileIcon = (kind: TreeRow["kind"]): string =>
  kind === "image"
    ? "▧"
    : kind === "csv"
      ? "▦"
      : kind === "json"
        ? "{}"
        : kind === "xml" || kind === "html"
          ? "<>"
          : "⌁";

const PdfGlyph = (): React.JSX.Element => (
  <svg aria-hidden="true" className="ui-icon" fill="none" viewBox="0 0 24 24">
    <path d="M6 3.75h8.2L18 7.55v12.7H6zM14 3.75v4h4" />
    <path d="M8.2 15.8h1.35a1.25 1.25 0 0 0 0-2.5H8.2v4M12.1 17.3v-4h1.15a2 2 0 1 1 0 4zM16.15 17.3v-4h2.2M16.15 15.25h1.8" />
  </svg>
);

/**
 * The vault's files as a real outline (WAI-ARIA tree): one tab stop, arrow
 * keys to move, open, and close folders, Return to open, type-ahead, Space
 * for a quick preview, the context-menu key or Shift+F10 for actions, and
 * ⌘⌫ (Delete elsewhere) to move a file to the Trash where the host can.
 * On touch screens every row also has a visible "⋯" button and a long
 * press, both opening the same menu as a right-click.
 */
export const FileTree = ({
  activePath,
  changedPaths,
  directoryCounts,
  label,
  loadPreview,
  menuItemsFor,
  onOpen,
  onTrash,
  root,
  trashShortcut,
}: {
  activePath?: string;
  changedPaths: ReadonlySet<string>;
  directoryCounts: ReadonlyMap<string, number>;
  label: string;
  loadPreview: (relativePath: string) => Promise<TreePreview>;
  /** The host's actions for a row; folders also get Expand/Collapse All. */
  menuItemsFor: (row: TreeRow) => ContextMenuItem[];
  onOpen: (relativePath: string) => void;
  /** Present only where the host can move files to the Trash. */
  onTrash?: (relativePath: string) => void;
  root: VaultTreeNode;
  trashShortcut?: {
    keys: string;
    label: string;
    matches: (event: React.KeyboardEvent) => boolean;
  };
}): React.JSX.Element => {
  const baseId = useId();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(
    () =>
      new Set([
        "",
        ...[...directoryCounts.entries()]
          .filter(([, count]) => count > 0)
          .map(([path]) => path),
      ]),
  );
  const [focusedPath, setFocusedPath] = useState(activePath ?? "");
  const [menu, setMenu] = useState<MenuState>();
  const [preview, setPreview] = useState<PreviewState>();
  const itemRefs = useRef(new Map<string, HTMLLIElement>());
  const focusRequest = useRef(false);
  const typeahead = useRef({ text: "", timer: 0 });
  const longPress = useRef<{
    fired: boolean;
    timer: number;
    x: number;
    y: number;
  }>({ fired: false, timer: 0, x: 0, y: 0 });
  const previewRef = useRef<HTMLDivElement>(null);
  const [previewPosition, setPreviewPosition] = useState<ContextMenuAnchor>();

  const rows = useMemo(() => visibleTreeRows(root, expanded), [root, expanded]);
  const rowIndex = useMemo(
    () => new Map(rows.map((row, index) => [row.path, index])),
    [rows],
  );

  // A folder that gains changes opens, as before; so do the folders around
  // a file opened from elsewhere (quick open, the graph, a link).
  useEffect(() => {
    const changed = [...directoryCounts.entries()]
      .filter(([path, count]) => count > 0 && !expanded.has(path))
      .map(([path]) => path);
    if (changed.length) {
      setExpanded((current) => new Set([...current, ...changed]));
    }
  }, [directoryCounts]);

  useEffect(() => {
    if (!activePath) return;
    const ancestors = ancestorPaths(activePath);
    setExpanded((current) =>
      ancestors.every((path) => current.has(path))
        ? current
        : new Set([...current, ...ancestors]),
    );
    if (!itemRefs.current.get(focusedPath)?.contains(document.activeElement)) {
      setFocusedPath(activePath);
    }
  }, [activePath]);

  /** The one row in the tab order: the focused row, or its closest visible folder. */
  const tabbablePath = (() => {
    if (rowIndex.has(focusedPath)) return focusedPath;
    const visibleAncestor = ancestorPaths(focusedPath)
      .reverse()
      .find((path) => rowIndex.has(path));
    return visibleAncestor ?? rows[0]?.path ?? "";
  })();

  useEffect(() => {
    if (!focusRequest.current) return;
    focusRequest.current = false;
    itemRefs.current.get(tabbablePath)?.focus();
  }, [tabbablePath, rows]);

  const focusRow = (path: string): void => {
    focusRequest.current = true;
    setFocusedPath(path);
    // Already focused state: focus now, the effect will not rerun.
    if (path === tabbablePath) itemRefs.current.get(path)?.focus();
  };

  const setOpen = (path: string, open: boolean): void => {
    setExpanded((current) => {
      if (current.has(path) === open) return current;
      const next = new Set(current);
      if (open) next.add(path);
      else next.delete(path);
      return next;
    });
  };

  const expandAll = (within: string): void =>
    setExpanded(
      (current) => new Set([...current, ...directoryPaths(root, within)]),
    );

  const collapseAll = (within: string): void => {
    setExpanded((current) => {
      const next = new Set(current);
      for (const path of directoryPaths(root, within)) next.delete(path);
      // The vault root stays open; collapsing it would hide everything.
      next.add("");
      return next;
    });
    if (focusedPath.startsWith(within ? `${within}/` : "")) {
      focusRow(within);
    }
  };

  const openMenu = (
    row: TreeRow,
    anchor: ContextMenuAnchor,
    returnFocus: HTMLElement | null,
  ): void => {
    setPreview(undefined);
    setMenu({ anchor, returnFocus, row });
  };

  const menuItems = (row: TreeRow): ContextMenuItem[] => {
    const host = menuItemsFor(row);
    if (!row.expandable) return host;
    return [
      {
        id: "expand-all",
        label: "Expand All",
        run: () => expandAll(row.path),
      },
      {
        id: "collapse-all",
        label: "Collapse All",
        run: () => collapseAll(row.path),
      },
      ...(host.length
        ? [{ id: "folder-separator", separator: true as const }]
        : []),
      ...host,
    ];
  };

  const showPreview = (row: TreeRow): void => {
    const element = itemRefs.current.get(row.path);
    const target = element?.querySelector(".tree-row") ?? element;
    if (!target) return;
    // Beside the row, so the focused file stays visible; on a narrow
    // screen the clamp moves it back over the content instead.
    const rect = target.getBoundingClientRect();
    const anchor = { x: rect.right + 8, y: rect.top };
    setPreview({ anchor, path: row.path, status: "loading" });
    void loadPreview(row.path)
      .then((loaded) =>
        setPreview((current) =>
          current?.path === row.path
            ? { ...current, preview: loaded, status: "ready" }
            : current,
        ),
      )
      .catch(() =>
        setPreview((current) =>
          current?.path === row.path
            ? { ...current, status: "error" }
            : current,
        ),
      );
  };

  // Quick preview follows the focused file, like Quick Look follows the
  // selection; moving onto a folder closes it.
  useEffect(() => {
    if (!preview || preview.path === focusedPath) return;
    const row = rows[rowIndex.get(focusedPath) ?? -1];
    if (row && !row.expandable) showPreview(row);
    else setPreview(undefined);
  }, [focusedPath]);

  useLayoutEffect(() => {
    const element = previewRef.current;
    if (!preview || !element) {
      setPreviewPosition(undefined);
      return;
    }
    setPreviewPosition(
      clampMenuPosition(
        preview.anchor,
        { height: element.offsetHeight, width: element.offsetWidth },
        { height: window.innerHeight, width: window.innerWidth },
      ),
    );
  }, [preview]);

  useEffect(() => {
    if (!preview) return;
    const dismiss = (event: PointerEvent): void => {
      if (
        event.target instanceof Node &&
        previewRef.current?.contains(event.target)
      ) {
        return;
      }
      setPreview(undefined);
    };
    window.addEventListener("pointerdown", dismiss, true);
    return () => window.removeEventListener("pointerdown", dismiss, true);
  }, [preview !== undefined]);

  const activate = (row: TreeRow): void => {
    if (row.expandable) setOpen(row.path, !row.expanded);
    else onOpen(row.path);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLUListElement>): void => {
    const element = (event.target as HTMLElement).closest<HTMLElement>(
      '[role="treeitem"]',
    );
    // Keys pressed on the row's own "⋯" button belong to that button.
    if (!element || element !== event.target) return;
    const path = element.dataset.path ?? "";
    const row = rows[rowIndex.get(path) ?? -1];
    if (!row) return;

    if (
      event.key === "ContextMenu" ||
      (event.key === "F10" && event.shiftKey)
    ) {
      event.preventDefault();
      event.stopPropagation();
      openMenu(
        row,
        anchorBelow(element.querySelector(".tree-row") ?? element),
        element,
      );
      return;
    }
    if (onTrash && !row.expandable && trashShortcut?.matches(event)) {
      event.preventDefault();
      event.stopPropagation();
      onTrash(row.path);
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    if (event.key === "Escape" && preview) {
      event.preventDefault();
      event.stopPropagation();
      setPreview(undefined);
      return;
    }
    if (event.key === " ") {
      event.preventDefault();
      if (row.expandable) return;
      if (preview?.path === row.path) setPreview(undefined);
      else showPreview(row);
      return;
    }
    const result = treeKeyResult(rows, path, event.key);
    if (result.type !== "none") {
      event.preventDefault();
      event.stopPropagation();
      if (result.type === "focus") focusRow(result.path);
      else if (result.type === "expand") setOpen(result.path, true);
      else if (result.type === "collapse") setOpen(result.path, false);
      else onOpen(result.path);
      return;
    }
    if (event.key.length === 1) {
      const state = typeahead.current;
      window.clearTimeout(state.timer);
      state.text += event.key;
      state.timer = window.setTimeout(() => {
        state.text = "";
      }, TYPEAHEAD_RESET_MS);
      const match = typeaheadMatch(rows, path, state.text);
      if (match) {
        event.preventDefault();
        focusRow(match);
      }
    }
  };

  const startLongPress = (
    event: React.PointerEvent<HTMLElement>,
    row: TreeRow,
  ): void => {
    if (event.pointerType === "mouse") return;
    const state = longPress.current;
    window.clearTimeout(state.timer);
    state.fired = false;
    state.x = event.clientX;
    state.y = event.clientY;
    const item = event.currentTarget.closest<HTMLElement>('[role="treeitem"]');
    state.timer = window.setTimeout(() => {
      state.fired = true;
      openMenu(row, { x: state.x, y: state.y }, item);
    }, LONG_PRESS_MS);
  };

  const cancelLongPress = (): void => {
    window.clearTimeout(longPress.current.timer);
  };

  const moveLongPress = (event: React.PointerEvent<HTMLElement>): void => {
    const state = longPress.current;
    if (
      Math.hypot(event.clientX - state.x, event.clientY - state.y) >
      LONG_PRESS_SLOP
    ) {
      window.clearTimeout(state.timer);
    }
  };

  const renderNode = (node: VaultTreeNode): React.JSX.Element | null => {
    const index = rowIndex.get(node.relativePath);
    const row = index === undefined ? undefined : rows[index];
    if (!row) return null;
    const itemId = `${baseId}-${index}`;
    const isDirectory = node.kind === "directory";
    const changedCount = isDirectory
      ? (directoryCounts.get(node.relativePath) ?? 0)
      : 0;
    const isChanged = !isDirectory && changedPaths.has(node.relativePath);
    const hasStatus =
      isChanged || (changedCount > 0 && node.relativePath !== "");
    const conflict = !isDirectory && parseSyncConflictCopy(node.relativePath);
    const isActive = activePath === node.relativePath;

    return (
      <li
        aria-describedby={hasStatus ? `${itemId}-status` : undefined}
        aria-expanded={isDirectory ? row.expanded : undefined}
        aria-labelledby={`${itemId}-label`}
        aria-level={row.level}
        aria-posinset={row.posInSet}
        aria-selected={isActive}
        aria-setsize={row.setSize}
        className="tree-item"
        data-path={node.relativePath}
        key={node.relativePath}
        ref={(element) => {
          if (element) itemRefs.current.set(node.relativePath, element);
          else itemRefs.current.delete(node.relativePath);
        }}
        role="treeitem"
        tabIndex={node.relativePath === tabbablePath ? 0 : -1}
        onFocus={(event) => {
          if (event.target === event.currentTarget) {
            setFocusedPath(node.relativePath);
          }
        }}
      >
        <div
          aria-current={isActive ? "page" : undefined}
          className={`tree-row ${isDirectory ? "tree-directory" : "tree-file"}`}
          onClick={(event) => {
            if (longPress.current.fired) {
              longPress.current.fired = false;
              event.preventDefault();
              return;
            }
            setFocusedPath(node.relativePath);
            activate(row);
          }}
          onContextMenu={(event) => {
            event.preventDefault();
            cancelLongPress();
            setFocusedPath(node.relativePath);
            if (menu?.row.path === node.relativePath) return;
            openMenu(
              row,
              { x: event.clientX, y: event.clientY },
              itemRefs.current.get(node.relativePath) ?? null,
            );
          }}
          onPointerCancel={cancelLongPress}
          onPointerDown={(event) => startLongPress(event, row)}
          onPointerLeave={cancelLongPress}
          onPointerMove={moveLongPress}
          onPointerUp={cancelLongPress}
        >
          {isDirectory ? (
            <span aria-hidden="true" className="tree-chevron">
              {row.expanded ? "⌄" : "›"}
            </span>
          ) : node.kind === "pdf" ? (
            <PdfGlyph />
          ) : (
            <span aria-hidden="true" className="tree-icon">
              {fileIcon(node.kind)}
            </span>
          )}
          <span className="tree-label" id={`${itemId}-label`}>
            {row.name}
          </span>
          {conflict && (
            <span
              className="tree-sync-conflict"
              title="A sync tool kept this copy because two devices changed the file at once."
            >
              Conflict copy
            </span>
          )}
          {isChanged && <span aria-hidden="true" className="tree-change-dot" />}
          {changedCount > 0 && node.relativePath !== "" && (
            <span aria-hidden="true" className="tree-change-count">
              {changedCount}
            </span>
          )}
          {hasStatus && (
            <span className="visually-hidden" id={`${itemId}-status`}>
              {isChanged
                ? "Changed since reviewed"
                : `${changedCount} changed since reviewed`}
            </span>
          )}
          <button
            aria-haspopup="menu"
            aria-label={`More actions for ${row.name}`}
            className="tree-row-more"
            tabIndex={-1}
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              openMenu(
                row,
                anchorBelow(event.currentTarget),
                itemRefs.current.get(node.relativePath) ?? null,
              );
            }}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <svg
              aria-hidden="true"
              className="ui-icon"
              fill="none"
              viewBox="0 0 24 24"
            >
              <path d="M6 12h.01M12 12h.01M18 12h.01" strokeWidth="3" />
            </svg>
          </button>
        </div>
        {isDirectory && row.expanded && node.children.length > 0 && (
          <ul role="group">{node.children.map(renderNode)}</ul>
        )}
      </li>
    );
  };

  return (
    <>
      <ul
        aria-label={label}
        className="file-tree"
        onKeyDown={onKeyDown}
        role="tree"
      >
        {renderNode(root)}
      </ul>
      {menu && (
        <ContextMenu
          anchor={menu.anchor}
          heading={menu.row.path || menu.row.name}
          items={menuItems(menu.row)}
          label={`Actions for ${menu.row.path || menu.row.name}`}
          onClose={() => setMenu(undefined)}
          returnFocus={menu.returnFocus}
        />
      )}
      {preview && (
        <div
          aria-label="Quick preview"
          aria-live="polite"
          className="tree-preview"
          ref={previewRef}
          role="region"
          style={{
            left: `${previewPosition?.x ?? preview.anchor.x}px`,
            top: `${previewPosition?.y ?? preview.anchor.y}px`,
            visibility: previewPosition ? "visible" : "hidden",
          }}
        >
          {preview.status === "loading" ? (
            <p className="tree-preview-detail">Loading preview…</p>
          ) : preview.status === "error" || !preview.preview ? (
            <p className="tree-preview-detail">
              Brainarium could not preview this file.
            </p>
          ) : (
            <>
              <p className="tree-preview-title">{preview.preview.title}</p>
              <p className="tree-preview-detail">{preview.preview.detail}</p>
              {preview.preview.excerpt && (
                <p
                  className={`tree-preview-excerpt${
                    preview.preview.monospace ? " is-source" : ""
                  }`}
                >
                  {preview.preview.excerpt}
                </p>
              )}
            </>
          )}
          <p className="tree-preview-hint" aria-hidden="true">
            Space or Escape to close · Return to open
          </p>
        </div>
      )}
    </>
  );
};
