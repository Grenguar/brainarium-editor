/**
 * The sidebar has two independent states:
 *
 * - `userCollapsed` is the person's choice for windows wide enough to keep the
 *   sidebar beside the document. It is persisted.
 * - `drawerOpen` applies only in compact windows, where the sidebar is an
 *   overlay drawer. It always starts closed and closes after navigation.
 *
 * Keeping them apart means shrinking a window never overwrites the person's
 * choice, and growing it again restores the sidebar they had.
 */
export const COMPACT_SIDEBAR_QUERY = "(max-width: 699px)";
export const SIDEBAR_STORAGE_KEY = "brainarium.sidebar-collapsed";

export type SidebarState = {
  compact: boolean;
  drawerOpen: boolean;
  userCollapsed: boolean;
};

export type SidebarAction =
  | { type: "compact"; compact: boolean }
  | { type: "dismiss" }
  | { type: "navigate" }
  | { type: "show" }
  | { type: "toggle" };

export const initialSidebarState = (
  compact: boolean,
  userCollapsed: boolean,
): SidebarState => ({ compact, drawerOpen: false, userCollapsed });

export const sidebarReducer = (
  state: SidebarState,
  action: SidebarAction,
): SidebarState => {
  switch (action.type) {
    case "compact":
      if (state.compact === action.compact) return state;
      return { ...state, compact: action.compact, drawerOpen: false };
    case "toggle":
      return state.compact
        ? { ...state, drawerOpen: !state.drawerOpen }
        : { ...state, userCollapsed: !state.userCollapsed };
    case "show":
      // A command that needs the sidebar (vault search) reveals it.
      if (state.compact) {
        return state.drawerOpen ? state : { ...state, drawerOpen: true };
      }
      return state.userCollapsed ? { ...state, userCollapsed: false } : state;
    case "dismiss":
    case "navigate":
      return state.drawerOpen ? { ...state, drawerOpen: false } : state;
  }
};

export const isSidebarCollapsed = (state: SidebarState): boolean =>
  state.compact ? !state.drawerOpen : state.userCollapsed;

export const isDrawerOpen = (state: SidebarState): boolean =>
  state.compact && state.drawerOpen;

export const readSidebarCollapsed = (
  storage: Pick<Storage, "getItem"> | undefined,
): boolean => {
  try {
    return storage?.getItem(SIDEBAR_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
};

export const writeSidebarCollapsed = (
  storage: Pick<Storage, "removeItem" | "setItem"> | undefined,
  collapsed: boolean,
): void => {
  try {
    if (collapsed) storage?.setItem(SIDEBAR_STORAGE_KEY, "true");
    else storage?.removeItem(SIDEBAR_STORAGE_KEY);
  } catch {
    // Layout preference is a convenience only.
  }
};
