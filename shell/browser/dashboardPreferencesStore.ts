import type {
  LibraryGroupBy,
  LibrarySortBy,
  LibraryViewMode,
} from '../../core/domain/library.ts';

export type DashboardPreferences = {
  readonly sortBy: LibrarySortBy;
  readonly groupBy: LibraryGroupBy;
  readonly viewMode: LibraryViewMode;
  readonly collapsedGroupKeys: readonly string[];
  readonly githubStorageOpen: boolean;
};

const PREFERENCES_STORAGE_KEY = 'pdf-annotation:dashboard-preferences:v1';

const DEFAULT_PREFERENCES: DashboardPreferences = {
  sortBy: 'latestUpdate',
  groupBy: 'source',
  viewMode: 'grid',
  collapsedGroupKeys: [],
  githubStorageOpen: false,
};

const VALID_SORT_BY = new Set<LibrarySortBy>([
  'latestUpdate',
  'recentlyAdded',
  'mostHighlights',
  'title',
]);

const VALID_GROUP_BY = new Set<LibraryGroupBy>([
  'source',
  'date',
  'none',
]);

const VALID_VIEW_MODE = new Set<LibraryViewMode>(['list', 'grid']);

export function readDashboardPreferences(): DashboardPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES;

  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<Record<keyof DashboardPreferences, unknown>>;
    const sortBy = VALID_SORT_BY.has(parsed.sortBy as LibrarySortBy)
      ? (parsed.sortBy as LibrarySortBy)
      : DEFAULT_PREFERENCES.sortBy;
    const groupBy = VALID_GROUP_BY.has(parsed.groupBy as LibraryGroupBy)
      ? (parsed.groupBy as LibraryGroupBy)
      : DEFAULT_PREFERENCES.groupBy;
    const viewMode = VALID_VIEW_MODE.has(parsed.viewMode as LibraryViewMode)
      ? (parsed.viewMode as LibraryViewMode)
      : DEFAULT_PREFERENCES.viewMode;
    const collapsedGroupKeys = Array.isArray(parsed.collapsedGroupKeys)
      ? Array.from(
        new Set(
          parsed.collapsedGroupKeys.filter(
            (key): key is string => typeof key === 'string' && key.length > 0,
          ),
        ),
      )
      : DEFAULT_PREFERENCES.collapsedGroupKeys;
    const githubStorageOpen = typeof parsed.githubStorageOpen === 'boolean'
      ? parsed.githubStorageOpen
      : DEFAULT_PREFERENCES.githubStorageOpen;
    return { sortBy, groupBy, viewMode, collapsedGroupKeys, githubStorageOpen };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function writeDashboardPreferences(preferences: DashboardPreferences): void {
  if (typeof window === 'undefined') return;

  try {
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}
