import { pathFromGithubBlobUrl } from '../github/documents.ts';
import { createRemotePdfSource } from '../pdf/source.ts';
import {
  buildDocumentValues,
  normalizePdfPosition,
  type DocumentRowValues,
  type PdfAnnotationRecord,
  type PdfDocumentRecord,
} from './records.ts';

export type LibrarySortBy =
  | 'latestUpdate'
  | 'recentlyAdded'
  | 'mostHighlights'
  | 'title';

export type LibraryGroupBy =
  | 'source'
  | 'date'
  | 'none';

export type LibraryViewMode = 'list' | 'grid';

export type AnnotationSortOption =
  | 'page-order'
  | 'created-desc'
  | 'created-asc'
  | 'modified-desc'
  | 'modified-asc';

export type LibraryFilters = {
  readonly searchQuery?: string;
  readonly hasNoteOnly?: boolean;
  readonly colors?: readonly string[];
};

export type DocumentSummary = PdfDocumentRecord & {
  readonly annotations: PdfAnnotationRecord[];
};

export type DocumentGroup = {
  readonly key: string;
  readonly label: string;
  readonly kind: 'source' | 'date' | 'all';
  readonly annotationCount: number;
  readonly documents: DocumentSummary[];
};

export type DocumentDeletePlan = {
  readonly documentId: string;
  readonly annotationIds: readonly string[];
};

export type SyncBadgeTone = 'danger' | 'warning' | 'success' | 'neutral';

const MS_PER_DAY = 86_400_000;

function parseTimestampMs(value: string | null | undefined): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function latestTimestamp(candidates: readonly (string | null | undefined)[]): string {
  let best = '';
  let bestMs = -Infinity;

  for (const candidate of candidates) {
    if (!candidate) continue;
    const ms = parseTimestampMs(candidate);
    if (!best) {
      best = candidate;
      bestMs = ms;
      continue;
    }
    if (ms > bestMs || (ms === bestMs && candidate.localeCompare(best) > 0)) {
      best = candidate;
      bestMs = ms;
    }
  }

  return best;
}

export function documentHasNote(
  document: Pick<DocumentSummary, 'annotations'>,
): boolean {
  return document.annotations.some((annotation) => Boolean(annotation.comment?.trim()));
}

export function documentDistinctColors(
  annotations: readonly Pick<PdfAnnotationRecord, 'color'>[],
): string[] {
  const counts = new Map<string, number>();
  for (const annotation of annotations) {
    const color = annotation.color.trim().toLowerCase();
    if (!color) continue;
    counts.set(color, (counts.get(color) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .map(([color]) => color);
}

export function highlightTint(color?: string, opacity = 0.14): string {
  const match = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(color?.trim() ?? '');
  if (!match) return `rgba(147, 197, 253, ${opacity})`;
  const [, red, green, blue] = match;
  return `rgba(${Number.parseInt(red, 16)}, ${Number.parseInt(green, 16)}, ${Number.parseInt(blue, 16)}, ${opacity})`;
}

export function composeDocumentSummaries(
  documents: readonly PdfDocumentRecord[],
  annotations: readonly PdfAnnotationRecord[],
): DocumentSummary[] {
  const byDoc = new Map<string, PdfAnnotationRecord[]>();
  for (const annotation of annotations) {
    const list = byDoc.get(annotation.documentId);
    if (list) list.push(annotation);
    else byDoc.set(annotation.documentId, [annotation]);
  }

  return documents
    .map((document) => {
      const docAnnotations = [...(byDoc.get(document.id) ?? [])].sort((left, right) => {
        if (left.pageIndex !== right.pageIndex) return left.pageIndex - right.pageIndex;
        return left.createdAt.localeCompare(right.createdAt);
      });
      const latestActivityAt = latestTimestamp([
        document.updatedAt,
        document.createdAt,
        ...docAnnotations.map((annotation) => annotation.updatedAt || annotation.createdAt),
      ]);
      return {
        ...document,
        updatedAt: latestActivityAt || document.updatedAt,
        annotations: docAnnotations,
      };
    })
    .sort((left, right) => compareDocumentSummaries(left, right, 'latestUpdate'));
}

export function compareDocumentSummaries(
  left: DocumentSummary,
  right: DocumentSummary,
  sortBy: LibrarySortBy,
): number {
  const byLatest =
    parseTimestampMs(right.updatedAt) - parseTimestampMs(left.updatedAt)
    || right.updatedAt.localeCompare(left.updatedAt);
  const byId = left.id.localeCompare(right.id);

  switch (sortBy) {
    case 'latestUpdate':
      return byLatest || byId;
    case 'recentlyAdded': {
      const byCreated =
        parseTimestampMs(right.createdAt) - parseTimestampMs(left.createdAt)
        || right.createdAt.localeCompare(left.createdAt);
      return byCreated || byLatest || byId;
    }
    case 'mostHighlights':
      return (right.annotations.length - left.annotations.length) || byLatest || byId;
    case 'title': {
      const byTitle = left.title.localeCompare(right.title, undefined, { sensitivity: 'base' });
      return byTitle || byLatest || byId;
    }
  }
}

export function sortDocumentSummaries(
  documents: readonly DocumentSummary[],
  sortBy: LibrarySortBy,
): DocumentSummary[] {
  return [...documents].sort((left, right) => compareDocumentSummaries(left, right, sortBy));
}

export function filterDocumentSummaries(
  documents: readonly DocumentSummary[],
  rawQuery: string,
): DocumentSummary[] {
  return filterDocumentSummariesWithOptions(documents, { searchQuery: rawQuery });
}

export function filterDocumentSummariesWithOptions(
  documents: readonly DocumentSummary[],
  filters: LibraryFilters,
): DocumentSummary[] {
  const query = filters.searchQuery?.trim().toLowerCase() ?? '';
  const colorFilterSet = filters.colors && filters.colors.length > 0
    ? new Set(filters.colors.map((color) => color.trim().toLowerCase()))
    : null;

  return documents.filter((document) => {
    if (filters.hasNoteOnly && !documentHasNote(document)) return false;

    if (colorFilterSet) {
      const matchesColor = document.annotations.some((annotation) =>
        colorFilterSet.has(annotation.color.trim().toLowerCase()),
      );
      if (!matchesColor) return false;
    }

    if (!query) return true;

    return (
      document.title.toLowerCase().includes(query)
      || document.fileName.toLowerCase().includes(query)
      || Boolean(document.sourceUrl?.toLowerCase().includes(query))
      || document.annotations.some((annotation) => (
        annotation.text.toLowerCase().includes(query)
        || Boolean(annotation.comment?.toLowerCase().includes(query))
      ))
    );
  });
}

export function sortAnnotationsForSidebar(
  annotations: readonly PdfAnnotationRecord[],
): PdfAnnotationRecord[] {
  return [...annotations].sort((left, right) => {
    if (left.pageIndex !== right.pageIndex) return left.pageIndex - right.pageIndex;
    const leftY = normalizePdfPosition(left.position)?.rect.origin.y ?? 0;
    const rightY = normalizePdfPosition(right.position)?.rect.origin.y ?? 0;
    return leftY - rightY || left.createdAt.localeCompare(right.createdAt);
  });
}

export function sortAnnotationsForModal(
  annotations: readonly PdfAnnotationRecord[],
  sortOption: AnnotationSortOption,
): PdfAnnotationRecord[] {
  if (sortOption === 'page-order') {
    return sortAnnotationsForSidebar(annotations);
  }

  const sorted = [...annotations];
  switch (sortOption) {
    case 'created-asc':
      return sorted.sort((left, right) =>
        parseTimestampMs(left.createdAt) - parseTimestampMs(right.createdAt)
        || left.createdAt.localeCompare(right.createdAt),
      );
    case 'created-desc':
      return sorted.sort((left, right) =>
        parseTimestampMs(right.createdAt) - parseTimestampMs(left.createdAt)
        || right.createdAt.localeCompare(left.createdAt),
      );
    case 'modified-asc':
      return sorted.sort((left, right) =>
        parseTimestampMs(left.updatedAt) - parseTimestampMs(right.updatedAt)
        || left.updatedAt.localeCompare(right.updatedAt),
      );
    case 'modified-desc':
      return sorted.sort((left, right) =>
        parseTimestampMs(right.updatedAt) - parseTimestampMs(left.updatedAt)
        || right.updatedAt.localeCompare(left.updatedAt),
      );
  }
}

export function documentRemoteUrl(document: Pick<PdfDocumentRecord, 'sourceType' | 'sourceUrl'>): string | null {
  return document.sourceType === 'remote' ? document.sourceUrl : null;
}

export function toAbsoluteHttpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    return new URL(trimmed).href;
  } catch {
    try {
      return new URL(`https://${trimmed}`).href;
    } catch {
      return null;
    }
  }
}

export function remotePdfOpenHref(rawUrl: string, annotationId?: string): string {
  const source = createRemotePdfSource(rawUrl);
  const params = new URLSearchParams({ url: source.originalUrl });
  if (annotationId) params.set('annotation', annotationId);
  return `/?${params.toString()}`;
}

export function safeRemotePdfOpenHref(rawUrl: string | null): string | null {
  if (!rawUrl) return null;
  try {
    return remotePdfOpenHref(rawUrl);
  } catch {
    return null;
  }
}

export function documentLocation(
  document: Pick<PdfDocumentRecord, 'sourceType' | 'sourceUrl' | 'fileName'>,
): { readonly host: string; readonly path: string } {
  const url = documentRemoteUrl(document);
  if (!url) return { host: 'Local PDFs', path: document.fileName };

  const githubPath = pathFromGithubBlobUrl(url);
  if (githubPath) {
    return { host: 'mintcd/documents', path: githubPath };
  }

  try {
    const parsed = new URL(url);
    return {
      host: parsed.hostname.replace(/^www\./, ''),
      path: `${parsed.pathname}${parsed.search}` || '/',
    };
  } catch {
    return { host: 'Remote PDFs', path: url };
  }
}

type DateBucketKey = 'today' | 'yesterday' | 'last7Days' | 'last30Days' | 'older';

const DATE_BUCKET_ORDER: readonly { readonly key: DateBucketKey; readonly label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'last7Days', label: 'Last 7 days' },
  { key: 'last30Days', label: 'Last 30 days' },
  { key: 'older', label: 'Older' },
];

function classifyDateBucket(timestampMs: number, nowMs: number): DateBucketKey {
  if (!timestampMs) return 'older';
  const nowDate = new Date(nowMs);
  const startOfToday = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
  ).getTime();

  if (timestampMs >= startOfToday) return 'today';
  if (timestampMs >= startOfToday - MS_PER_DAY) return 'yesterday';
  if (timestampMs >= startOfToday - 6 * MS_PER_DAY) return 'last7Days';
  if (timestampMs >= startOfToday - 29 * MS_PER_DAY) return 'last30Days';
  return 'older';
}

export function groupDocumentSummaries(
  documents: readonly DocumentSummary[],
  groupBy: LibraryGroupBy,
  sortBy: LibrarySortBy,
  nowMs: number,
): DocumentGroup[] {
  if (documents.length === 0) return [];

  if (groupBy === 'none') {
    const sorted = sortDocumentSummaries(documents, sortBy);
    return [
      {
        key: 'all',
        label: 'All PDFs',
        kind: 'all',
        annotationCount: sorted.reduce((sum, doc) => sum + doc.annotations.length, 0),
        documents: sorted,
      },
    ];
  }

  if (groupBy === 'date') {
    const buckets = new Map<DateBucketKey, DocumentSummary[]>();
    for (const document of documents) {
      const targetTs = sortBy === 'recentlyAdded' ? document.createdAt : document.updatedAt;
      const bucket = classifyDateBucket(parseTimestampMs(targetTs), nowMs);
      const list = buckets.get(bucket);
      if (list) list.push(document);
      else buckets.set(bucket, [document]);
    }

    const groups: DocumentGroup[] = [];
    for (const def of DATE_BUCKET_ORDER) {
      const bucketDocs = buckets.get(def.key);
      if (!bucketDocs || bucketDocs.length === 0) continue;
      const sorted = sortDocumentSummaries(bucketDocs, sortBy);
      groups.push({
        key: `date:${def.key}`,
        label: def.label,
        kind: 'date',
        annotationCount: sorted.reduce((sum, doc) => sum + doc.annotations.length, 0),
        documents: sorted,
      });
    }
    return groups;
  }

  // Source grouping
  const bySource = new Map<string, { key: string; label: string; documents: DocumentSummary[] }>();

  for (const document of documents) {
    const url = documentRemoteUrl(document);
    let key = 'local';
    let label = 'Local PDFs';

    if (url) {
      const githubPath = pathFromGithubBlobUrl(url);
      if (githubPath) {
        key = 'github:mintcd/documents';
        label = 'mintcd/documents';
      } else {
        try {
          const parsed = new URL(url);
          key = parsed.origin;
          label = parsed.hostname.replace(/^www\./, '');
        } catch {
          key = 'remote';
          label = 'Remote PDFs';
        }
      }
    }

    const existing = bySource.get(key);
    if (existing) existing.documents.push(document);
    else bySource.set(key, { key, label, documents: [document] });
  }

  const groups: DocumentGroup[] = Array.from(bySource.values()).map((entry) => {
    const sorted = sortDocumentSummaries(entry.documents, sortBy);
    return {
      key: entry.key,
      label: entry.label,
      kind: 'source',
      annotationCount: sorted.reduce((sum, doc) => sum + doc.annotations.length, 0),
      documents: sorted,
    };
  });

  const maxTimestamp = (group: DocumentGroup, field: 'updatedAt' | 'createdAt'): number =>
    group.documents.reduce((max, doc) => Math.max(max, parseTimestampMs(doc[field])), 0);

  return groups.sort((left, right) => {
    if (left.key === 'local') return 1;
    if (right.key === 'local') return -1;
    const byLabel = left.label.localeCompare(right.label, undefined, { sensitivity: 'base' });
    switch (sortBy) {
      case 'latestUpdate':
        return (maxTimestamp(right, 'updatedAt') - maxTimestamp(left, 'updatedAt')) || byLabel;
      case 'recentlyAdded':
        return (maxTimestamp(right, 'createdAt') - maxTimestamp(left, 'createdAt')) || byLabel;
      case 'mostHighlights':
        return (
          (right.annotationCount - left.annotationCount)
          || (maxTimestamp(right, 'updatedAt') - maxTimestamp(left, 'updatedAt'))
          || byLabel
        );
      case 'title':
        return byLabel;
    }
  });
}

export function groupDocumentsBySource(documents: readonly DocumentSummary[]): DocumentGroup[] {
  return groupDocumentSummaries(documents, 'source', 'latestUpdate', 0);
}

export function buildDocumentDeletePlan(document: DocumentSummary): DocumentDeletePlan {
  return {
    documentId: document.id,
    annotationIds: document.annotations.map((annotation) => annotation.id),
  };
}

export type GithubDocumentRelinkPlan =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'update-in-place';
      readonly documentId: string;
      readonly patch: Partial<DocumentRowValues>;
      readonly annotationCount: number;
    }
  | {
      readonly kind: 'merge-into-existing';
      readonly sourceDocumentId: string;
      readonly targetDocumentId: string;
      readonly targetPatch: Partial<DocumentRowValues>;
      readonly annotationIdsToMove: readonly string[];
      readonly annotationCount: number;
      readonly now: string;
    }
  | {
      readonly kind: 'migrate-to-new-id';
      readonly sourceDocumentId: string;
      readonly nextDocumentId: string;
      readonly nextDocumentValues: DocumentRowValues;
      readonly annotationIdsToMove: readonly string[];
      readonly annotationCount: number;
      readonly now: string;
    };

/**
 * Pure reconciliation planner for when a tracked GitHub PDF is renamed or moved.
 * Decides whether to update in place, merge into an existing target document, or
 * migrate to a new document key and re-parent all referencing annotations atomically.
 */
export function planGithubDocumentRelink(
  documents: readonly DocumentSummary[],
  input: {
    readonly oldPath: string;
    readonly oldUrl: string;
    readonly nextPath: string;
    readonly nextUrl: string;
    readonly now: string;
  },
): GithubDocumentRelinkPlan {
  const oldSource = createRemotePdfSource(input.oldUrl);
  const nextSource = createRemotePdfSource(input.nextUrl);
  const current = documents.find((document) => {
    const url = documentRemoteUrl(document);
    return document.id === oldSource.documentKey
      || document.sourceKey === oldSource.documentKey
      || document.sourceUrl === oldSource.originalUrl
      || Boolean(url && pathFromGithubBlobUrl(url) === input.oldPath);
  });
  if (!current) return { kind: 'none' };

  const annotationCount = current.annotations.length;
  const annotationIdsToMove = current.annotations.map((annotation) => annotation.id);

  if (current.id === nextSource.documentKey) {
    return {
      kind: 'update-in-place',
      documentId: current.id,
      patch: {
        sourceKey: nextSource.documentKey,
        sourceType: 'remote',
        sourceUrl: nextSource.originalUrl,
        fileName: nextSource.name,
        title: nextSource.name,
        updatedAt: input.now,
      },
      annotationCount,
    };
  }

  const existingTarget = documents.find((document) => {
    if (document.id === current.id) return false;
    const url = documentRemoteUrl(document);
    return document.id === nextSource.documentKey
      || document.sourceKey === nextSource.documentKey
      || document.sourceUrl === nextSource.originalUrl
      || Boolean(url && pathFromGithubBlobUrl(url) === input.nextPath);
  });

  if (existingTarget) {
    return {
      kind: 'merge-into-existing',
      sourceDocumentId: current.id,
      targetDocumentId: existingTarget.id,
      targetPatch: {
        sourceKey: nextSource.documentKey,
        sourceType: 'remote',
        sourceUrl: nextSource.originalUrl,
        fileName: nextSource.name,
        title: nextSource.name,
        updatedAt: input.now,
      },
      annotationIdsToMove,
      annotationCount,
      now: input.now,
    };
  }

  return {
    kind: 'migrate-to-new-id',
    sourceDocumentId: current.id,
    nextDocumentId: nextSource.documentKey,
    nextDocumentValues: buildDocumentValues({
      sourceKey: nextSource.documentKey,
      sourceType: 'remote',
      sourceUrl: nextSource.originalUrl,
      fileName: nextSource.name,
      title: nextSource.name,
      createdAt: current.createdAt,
      updatedAt: input.now,
    }),
    annotationIdsToMove,
    annotationCount,
    now: input.now,
  };
}

export function syncPresentation(input: {
  readonly state: 'idle' | 'syncing' | 'offline' | 'error';
  readonly ready: boolean;
  readonly pendingCount: number;
  readonly isOnline: boolean;
  readonly hasError: boolean;
}): { readonly label: string; readonly tone: SyncBadgeTone } {
  const hasError = input.hasError || input.state === 'error';
  const busy = !input.ready || input.state === 'syncing';
  const queued = input.pendingCount > 0;
  const offline = !input.isOnline || input.state === 'offline';

  const label = hasError
    ? 'error'
    : !input.ready
      ? 'opening'
      : input.state === 'syncing'
        ? 'syncing'
        : queued
          ? offline ? 'offline · changes queued' : 'changes queued'
          : offline
            ? 'offline'
            : 'synced';

  const tone: SyncBadgeTone = hasError
    ? 'danger'
    : busy || queued
      ? 'warning'
      : offline
        ? 'neutral'
        : 'success';

  return { label, tone };
}

export function formatUpdatedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Recently updated';

  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function formatCompactUpdatedAt(value: string, nowMs: number): string {
  const date = new Date(value);
  const timeMs = date.getTime();
  if (Number.isNaN(timeMs)) return 'Recent';

  const diffMs = nowMs - timeMs;
  if (diffMs >= 0) {
    const minutes = Math.floor(diffMs / 60_000);
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d ago`;
  }

  const nowYear = new Date(nowMs).getFullYear();
  if (date.getFullYear() === nowYear) {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
    }).format(date);
  }

  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function formatFileSize(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'PDF';
  if (value < 1024) return `${value} B`;
  const units = ['KB', 'MB', 'GB'];
  let size = value / 1024;
  let unitIndex = 0;

  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }

  return `${size.toFixed(size >= 10 ? 0 : 1)} ${units[unitIndex]}`;
}
