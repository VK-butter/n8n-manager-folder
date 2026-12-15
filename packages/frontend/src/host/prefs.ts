export type ActiveFolderView =
  | { kind: 'all' }
  | { kind: 'unassigned' }
  | { kind: 'folder'; folderId: string }
  | { kind: 'smart-group'; groupId: string };

export interface ViewPreferences {
  expandedFolderIds: string[];
  pluginHidden: boolean;
  showArchived: boolean;
  sortBy: 'updatedAt' | 'name';
  dismissedFallbackVersions: string[];
}

const PREFS_KEY = 'n8n-fm:prefs:v1';
const PENDING_VIEW_KEY = 'n8n-fm:pending-view:v1';

const DEFAULT_PREFS: ViewPreferences = {
  expandedFolderIds: [],
  pluginHidden: false,
  showArchived: false,
  sortBy: 'updatedAt',
  dismissedFallbackVersions: [],
};

export function loadPrefs(): ViewPreferences {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<ViewPreferences>;
    return {
      expandedFolderIds: Array.isArray(parsed.expandedFolderIds) ? parsed.expandedFolderIds : [],
      pluginHidden: Boolean(parsed.pluginHidden),
      showArchived: Boolean(parsed.showArchived),
      sortBy: parsed.sortBy === 'name' ? 'name' : 'updatedAt',
      dismissedFallbackVersions: Array.isArray(parsed.dismissedFallbackVersions)
        ? parsed.dismissedFallbackVersions
        : [],
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(next: ViewPreferences): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or disabled localStorage errors
  }
}

export function savePendingView(view: ActiveFolderView | null): void {
  try {
    if (!view) {
      window.sessionStorage.removeItem(PENDING_VIEW_KEY);
    } else {
      window.sessionStorage.setItem(PENDING_VIEW_KEY, JSON.stringify(view));
    }
  } catch {
    // Ignore
  }
}

export function consumePendingView(): ActiveFolderView | null {
  try {
    const raw = window.sessionStorage.getItem(PENDING_VIEW_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(PENDING_VIEW_KEY);
    return JSON.parse(raw) as ActiveFolderView;
  } catch {
    return null;
  }
}
