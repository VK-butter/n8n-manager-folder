export type ActiveFolderView =
  | { kind: 'all' }
  | { kind: 'unassigned' }
  | { kind: 'folder'; folderId: string }
  | { kind: 'smart-group'; groupId: string };

export type StageViewMode = 'auto' | 'split' | 'list' | 'map';
export type SidebarSectionId = 'pinned' | 'folders' | 'smart';

export interface ViewPreferences {
  expandedFolderIds: string[];
  collapsedSections: SidebarSectionId[];
  stageMode: StageViewMode;
  showArchived: boolean;
  sortBy: 'updatedAt' | 'name';
  dismissedFallbackVersions: string[];
}

const PREFS_KEY = 'n8n-fm:prefs:v1';

const DEFAULT_PREFS: ViewPreferences = {
  expandedFolderIds: [],
  collapsedSections: [],
  stageMode: 'auto',
  showArchived: false,
  sortBy: 'updatedAt',
  dismissedFallbackVersions: [],
};

const VALID_STAGE_MODES = new Set<StageViewMode>(['auto', 'split', 'list', 'map']);
const VALID_SECTIONS = new Set<SidebarSectionId>(['pinned', 'folders', 'smart']);

export function loadPrefs(): ViewPreferences {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<ViewPreferences>;
    return {
      expandedFolderIds: Array.isArray(parsed.expandedFolderIds) ? parsed.expandedFolderIds : [],
      collapsedSections: Array.isArray(parsed.collapsedSections)
        ? parsed.collapsedSections.filter((s): s is SidebarSectionId => VALID_SECTIONS.has(s))
        : [],
      stageMode:
        parsed.stageMode && VALID_STAGE_MODES.has(parsed.stageMode) ? parsed.stageMode : 'auto',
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
