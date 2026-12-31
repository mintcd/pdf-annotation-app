import type { PdfRect, PdfSelectionGeometry } from '../pdf/geometry.ts';
import type { PdfSource } from '../pdf/source.ts';
import {
  FALLBACK_HIGHLIGHT_COLOR,
  normalizeHexColor,
  normalizeHighlightColorRow,
  type HighlightColor,
} from './highlightColors.ts';

export type PdfSourceType = 'remote' | 'local';

export type DocumentRowValues = {
  readonly sourceKey: string;
  readonly sourceType: string;
  readonly sourceUrl: string;
  readonly fileName: string;
  readonly title: string;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type AnnotationRowValues = {
  readonly document: string;
  readonly pageIndex: number;
  readonly text: string;
  readonly color: string;
  readonly comment: string;
  readonly position: string;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type HighlightColorRowValues = {
  readonly semantics: string;
};

export type SyncRow<V> = {
  readonly id: string;
  readonly values: V;
};

export type PdfDocumentRecord = {
  readonly id: string;
  readonly sourceKey: string;
  readonly sourceType: PdfSourceType;
  readonly sourceUrl: string | null;
  readonly fileName: string;
  readonly title: string;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type PdfAnnotationRecord = {
  readonly id: string;
  readonly documentId: string;
  readonly pageIndex: number;
  readonly text: string;
  readonly color: string;
  readonly comment: string | null;
  readonly position: string;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type PdfAnnotationPosition = {
  readonly version: 1;
  readonly kind: 'pdf-highlight';
  readonly pageIndex: number;
  readonly rect: PdfRect;
  readonly segmentRects: PdfRect[];
};

export function documentFromRow(row: SyncRow<DocumentRowValues>): PdfDocumentRecord {
  const sourceType: PdfSourceType = row.values.sourceType === 'local' ? 'local' : 'remote';
  const sourceUrl = row.values.sourceUrl.trim();
  return {
    id: row.id,
    sourceKey: row.values.sourceKey,
    sourceType,
    sourceUrl: sourceType === 'remote' && sourceUrl ? sourceUrl : null,
    fileName: row.values.fileName,
    title: row.values.title,
    createdAt: row.values.createdAt,
    updatedAt: row.values.updatedAt,
  };
}

export function annotationFromRow(row: SyncRow<AnnotationRowValues>): PdfAnnotationRecord {
  const comment = row.values.comment;
  return {
    id: row.id,
    documentId: row.values.document,
    pageIndex: row.values.pageIndex,
    text: row.values.text,
    color: normalizeHexColor(row.values.color) ?? FALLBACK_HIGHLIGHT_COLOR,
    comment: comment === '' ? null : comment,
    position: row.values.position,
    createdAt: row.values.createdAt,
    updatedAt: row.values.updatedAt,
  };
}

export function highlightColorFromRow(row: SyncRow<HighlightColorRowValues>): HighlightColor {
  return normalizeHighlightColorRow({ color: row.id, semantics: row.values.semantics });
}

export function documentSourceFields(source: PdfSource): {
  readonly sourceKey: string;
  readonly sourceType: PdfSourceType;
  readonly sourceUrl: string;
  readonly fileName: string;
  readonly title: string;
} {
  return {
    sourceKey: source.documentKey,
    sourceType: source.kind,
    sourceUrl: source.kind === 'remote' ? source.originalUrl : '',
    fileName: source.name,
    title: source.name,
  };
}

export function buildDocumentValues(input: {
  readonly sourceKey: string;
  readonly sourceType: PdfSourceType;
  readonly sourceUrl: string | null;
  readonly fileName: string;
  readonly title: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}): DocumentRowValues {
  return {
    sourceKey: input.sourceKey,
    sourceType: input.sourceType,
    sourceUrl: input.sourceType === 'remote' ? (input.sourceUrl ?? '') : '',
    fileName: input.fileName,
    title: input.title,
    createdAt: input.createdAt,
    updatedAt: input.updatedAt,
  };
}

export function buildAnnotationValues(input: {
  readonly documentId: string;
  readonly pageIndex: number;
  readonly text: string;
  readonly color: string;
  readonly comment: string | null;
  readonly position: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}): AnnotationRowValues {
  return {
    document: input.documentId,
    pageIndex: input.pageIndex,
    text: input.text,
    color: normalizeHexColor(input.color) ?? FALLBACK_HIGHLIGHT_COLOR,
    comment: input.comment ?? '',
    position: input.position,
    createdAt: input.createdAt,
    updatedAt: input.updatedAt,
  };
}

export type AnnotationPatchInput = {
  readonly color?: string;
  readonly comment?: string | null;
  readonly updatedAt: string;
};

export function buildAnnotationPatch(
  existing: AnnotationRowValues,
  changes: AnnotationPatchInput,
): Partial<AnnotationRowValues> | null {
  const patch: { color?: string; comment?: string; updatedAt?: string } = {};

  if (changes.color !== undefined) {
    const normalized = normalizeHexColor(changes.color) ?? FALLBACK_HIGHLIGHT_COLOR;
    if (normalized !== existing.color) patch.color = normalized;
  }

  if (changes.comment !== undefined) {
    const nextComment = changes.comment === null ? '' : changes.comment.trim();
    if (nextComment !== existing.comment) patch.comment = nextComment;
  }

  if (Object.keys(patch).length === 0) return null;
  patch.updatedAt = changes.updatedAt;
  return patch;
}

export type DocumentUpsertPlan =
  | { readonly kind: 'unchanged'; readonly document: PdfDocumentRecord }
  | { readonly kind: 'insert'; readonly id: string; readonly values: DocumentRowValues; readonly document: PdfDocumentRecord }
  | {
      readonly kind: 'update';
      readonly id: string;
      readonly patch: Partial<DocumentRowValues>;
      readonly document: PdfDocumentRecord;
    };

export function planDocumentUpsert(
  source: PdfSource,
  existingDocuments: readonly PdfDocumentRecord[],
  now: string,
): DocumentUpsertPlan {
  const fields = documentSourceFields(source);
  const current = existingDocuments.find(
    (doc) => doc.sourceKey === fields.sourceKey || doc.id === fields.sourceKey,
  );

  if (current) {
    const currentUrl = current.sourceUrl ?? '';
    if (
      current.sourceType !== fields.sourceType
      || currentUrl !== fields.sourceUrl
      || current.fileName !== fields.fileName
    ) {
      const patch: Partial<DocumentRowValues> = {
        sourceKey: fields.sourceKey,
        sourceType: fields.sourceType,
        sourceUrl: fields.sourceUrl,
        fileName: fields.fileName,
        updatedAt: now,
      };
      const updated: PdfDocumentRecord = {
        ...current,
        sourceKey: fields.sourceKey,
        sourceType: fields.sourceType,
        sourceUrl: fields.sourceType === 'remote' && fields.sourceUrl ? fields.sourceUrl : null,
        fileName: fields.fileName,
        updatedAt: now,
      };
      return { kind: 'update', id: current.id, patch, document: updated };
    }
    return { kind: 'unchanged', document: current };
  }

  const values: DocumentRowValues = {
    sourceKey: fields.sourceKey,
    sourceType: fields.sourceType,
    sourceUrl: fields.sourceUrl,
    fileName: fields.fileName,
    title: fields.title,
    createdAt: now,
    updatedAt: now,
  };
  return {
    kind: 'insert',
    id: fields.sourceKey,
    values,
    document: documentFromRow({ id: fields.sourceKey, values }),
  };
}

export function positionFromGeometry(geometry: PdfSelectionGeometry): PdfAnnotationPosition {
  return {
    version: 1,
    kind: 'pdf-highlight',
    pageIndex: geometry.pageIndex,
    rect: geometry.rect,
    segmentRects: geometry.segmentRects,
  };
}

export function serializePdfPosition(position: PdfAnnotationPosition): string {
  return JSON.stringify(position);
}

export function normalizePdfPosition(value: unknown): PdfAnnotationPosition | null {
  let position: unknown = value;
  if (typeof position === 'string') {
    try {
      position = JSON.parse(position);
    } catch {
      return null;
    }
  }

  if (!position || typeof position !== 'object') return null;
  const record = position as Partial<PdfAnnotationPosition>;
  if (
    record.version !== 1
    || record.kind !== 'pdf-highlight'
    || !Number.isInteger(record.pageIndex)
    || (record.pageIndex as number) < 0
    || !isRect(record.rect)
    || !Array.isArray(record.segmentRects)
    || !record.segmentRects.every(isRect)
  ) {
    return null;
  }

  return {
    version: 1,
    kind: 'pdf-highlight',
    pageIndex: record.pageIndex as number,
    rect: record.rect as PdfRect,
    segmentRects: record.segmentRects as PdfRect[],
  };
}

function isRect(value: unknown): value is PdfRect {
  if (!value || typeof value !== 'object') return false;
  const rect = value as PdfRect;
  return isNumber(rect.origin?.x)
    && isNumber(rect.origin?.y)
    && isNumber(rect.size?.width)
    && isNumber(rect.size?.height)
    && rect.size.width >= 0
    && rect.size.height >= 0;
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
