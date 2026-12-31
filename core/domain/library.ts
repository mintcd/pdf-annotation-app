import { pathFromGithubBlobUrl } from '../github/documents.ts';
import { createRemotePdfSource } from '../pdf/source.ts';
import {
  buildDocumentValues,
  normalizePdfPosition,
  type DocumentRowValues,
  type PdfAnnotationRecord,
  type PdfDocumentRecord,
} from './records.ts';

export type DocumentSummary = PdfDocumentRecord & {
  readonly annotations: PdfAnnotationRecord[];
};

export type DocumentGroup = {
  readonly key: string;
  readonly label: string;
  readonly documents: DocumentSummary[];
};

export type DocumentDeletePlan = {
  readonly documentId: string;
  readonly annotationIds: readonly string[];
};

export type SyncBadgeTone = 'danger' | 'warning' | 'success' | 'neutral';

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
    .map((document) => ({
      ...document,
      annotations: [...(byDoc.get(document.id) ?? [])].sort((left, right) => {
        if (left.pageIndex !== right.pageIndex) return left.pageIndex - right.pageIndex;
        return left.createdAt.localeCompare(right.createdAt);
      }),
    }))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

export function filterDocumentSummaries(
  documents: readonly DocumentSummary[],
  rawQuery: string,
): DocumentSummary[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [...documents];

  return documents.filter((document) => (
    document.title.toLowerCase().includes(query)
    || document.fileName.toLowerCase().includes(query)
    || Boolean(document.sourceUrl?.toLowerCase().includes(query))
    || document.annotations.some((annotation) => (
      annotation.text.toLowerCase().includes(query)
      || Boolean(annotation.comment?.toLowerCase().includes(query))
    ))
  ));
}

export function sortAnnotationsForSidebar(
  annotations: readonly PdfAnnotationRecord[],
): PdfAnnotationRecord[] {
  return [...annotations].sort((left, right) => {
    if (left.pageIndex !== right.pageIndex) return left.pageIndex - right.pageIndex;
    const leftY = normalizePdfPosition(left.position)?.rect.origin.y ?? 0;
    const rightY = normalizePdfPosition(right.position)?.rect.origin.y ?? 0;
    return leftY - rightY;
  });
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

export function groupDocumentsBySource(documents: readonly DocumentSummary[]): DocumentGroup[] {
  const groups = new Map<string, { key: string; label: string; documents: DocumentSummary[] }>();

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

    const existing = groups.get(key);
    if (existing) existing.documents.push(document);
    else groups.set(key, { key, label, documents: [document] });
  }

  return Array.from(groups.values())
    .map((group) => ({
      ...group,
      documents: [...group.documents].sort((left, right) => (
        right.updatedAt.localeCompare(left.updatedAt)
        || left.title.localeCompare(right.title)
      )),
    }))
    .sort((left, right) => {
      if (left.key === 'local') return 1;
      if (right.key === 'local') return -1;
      return left.label.localeCompare(right.label);
    });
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
