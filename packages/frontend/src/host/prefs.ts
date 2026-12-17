export type ActiveFolderView =
  | { kind: 'all' }
  | { kind: 'unassigned' }
  | { kind: 'folder'; folderId: string }
  | { kind: 'smart-group'; groupId: string };

export type StageViewMode = 'auto' | 'split' | 'list' | 'map';
export type SidebarSectionId = 'pinned' | 'folders' | 'smart';
export type ResizableColumnKey =
  | 'workflow'
  | 'relations'
  | 'tags'
  | 'folder'
  | 'status'
  | 'actions';
export type ColumnWidths = Partial<Record<ResizableColumnKey, number>>;

export interface ViewPreferences {
  expandedFolderIds: string[];
  collapsedSections: SidebarSectionId[];
  stageMode: StageViewMode;
  showArchived: boolean;
  sortBy: 'updatedAt' | 'name';
  dismissedFallbackVersions: string[];
  sidebarWidth: number;
  columnWidths: ColumnWidths;
  showDataTables: boolean;
  showCredentials: boolean;
}

const PREFS_KEY = 'n8n-fm:prefs:v1';

export const DEFAULT_SIDEBAR_WIDTH = 262;
export const SIDEBAR_WIDTH_BOUNDS = { min: 200, max: 480 } as const;

export const DEFAULT_COLUMN_WIDTHS: Record<ResizableColumnKey, number> = {
  workflow: 260,
  relations: 128,
  tags: 160,
  folder: 148,
  status: 96,
  actions: 128,
};

export const COLUMN_WIDTH_BOUNDS: Record<ResizableColumnKey, { min: number; max: number }> = {
  workflow: { min: 150, max: 720 },
  relations: { min: 80, max: 320 },
  tags: { min: 90, max: 420 },
  folder: { min: 100, max: 360 },
  status: { min: 76, max: 180 },
  actions: { min: 108, max: 240 },
};

const RESIZABLE_COLUMN_KEYS: readonly ResizableColumnKey[] = [
  'workflow',
  'relations',
  'tags',
  'folder',
  'status',
  'actions',
];

export function clampSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_SIDEBAR_WIDTH;
  const rounded = Math.round(width);
  return Math.min(SIDEBAR_WIDTH_BOUNDS.max, Math.max(SIDEBAR_WIDTH_BOUNDS.min, rounded));
}

export function clampColumnWidth(column: ResizableColumnKey, width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_COLUMN_WIDTHS[column];
  const bounds = COLUMN_WIDTH_BOUNDS[column];
  const rounded = Math.round(width);
  return Math.min(bounds.max, Math.max(bounds.min, rounded));
}

export const DEFAULT_PREFS: ViewPreferences = {
  expandedFolderIds: [],
  collapsedSections: [],
  stageMode: 'auto',
  showArchived: false,
  sortBy: 'updatedAt',
  dismissedFallbackVersions: [],
  sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
  columnWidths: {},
  showDataTables: false,
  showCredentials: false,
};

const VALID_STAGE_MODES = new Set<StageViewMode>(['auto', 'split', 'list', 'map']);
const VALID_SECTIONS = new Set<SidebarSectionId>(['pinned', 'folders', 'smart']);

function createDefaultPrefs(): ViewPreferences {
  return {
    ...DEFAULT_PREFS,
    expandedFolderIds: [],
    collapsedSections: [],
    dismissedFallbackVersions: [],
    columnWidths: {},
  };
}

function normalizeColumnWidths(raw: unknown): ColumnWidths {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const record = raw as Record<string, unknown>;
  const normalized: ColumnWidths = {};
  for (const col of RESIZABLE_COLUMN_KEYS) {
    const val = record[col];
    if (typeof val === 'number' && Number.isFinite(val)) {
      normalized[col] = clampColumnWidth(col, val);
    }
  }
  return normalized;
}

export function loadPrefs(): ViewPreferences {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return createDefaultPrefs();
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
      sidebarWidth:
        typeof parsed.sidebarWidth === 'number'
          ? clampSidebarWidth(parsed.sidebarWidth)
          : DEFAULT_SIDEBAR_WIDTH,
      columnWidths: normalizeColumnWidths(parsed.columnWidths),
      showDataTables: Boolean(parsed.showDataTables),
      showCredentials: Boolean(parsed.showCredentials),
    };
  } catch {
    return createDefaultPrefs();
  }
}

export function savePrefs(next: ViewPreferences): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or disabled localStorage errors
  }
}
