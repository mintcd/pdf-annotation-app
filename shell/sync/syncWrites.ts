'use client';

import type { DatabaseOf, SchemaDef, WriteResult } from '@mintcd/sync-engine/database';
import type { AppSchema } from '../../sync.config.ts';
import {
  INITIAL_HIGHLIGHT_COLORS,
  validateHighlightColorInput,
  type HighlightColor,
} from '../../core/domain/highlightColors.ts';
import {
  annotationFromRow,
  buildAnnotationPatch,
  buildAnnotationValues,
  documentFromRow,
  highlightColorFromRow,
  planDocumentUpsert,
  positionFromGeometry,
  serializePdfPosition,
  type AnnotationPatchInput,
  type PdfAnnotationRecord,
  type PdfDocumentRecord,
} from '../../core/domain/records.ts';
import type {
  DocumentDeletePlan,
  GithubDocumentRelinkPlan,
} from '../../core/domain/library.ts';
import type { PdfSelectionGeometry } from '../../core/pdf/geometry.ts';
import type { PdfSource } from '../../core/pdf/source.ts';
import type { AnnotationChange } from '../../core/pdf/viewerState.ts';

export type AppDatabase = DatabaseOf<SchemaDef<AppSchema>>;

export function syncTimestamp(): string {
  return new Date().toISOString();
}

function assertWriteOk(result: WriteResult, action: string): void {
  if (!result.ok) {
    throw new Error(`Failed to ${action}: ${result.reason.kind}`);
  }
}

export async function ensurePdfDocument(
  db: AppDatabase,
  source: PdfSource,
  now = syncTimestamp(),
): Promise<{ readonly row: PdfDocumentRecord; readonly changed: boolean }> {
  const byId = (await db.from('Document').select().whereId(source.documentKey).exec()).rows;
  const byKey = byId.length > 0
    ? byId
    : (await db.from('Document').select().where('sourceKey', '=', source.documentKey).limit(1).exec()).rows;
  const existing = byKey.map(documentFromRow);
  const plan = planDocumentUpsert(source, existing, now);

  if (plan.kind === 'unchanged') {
    return { row: plan.document, changed: false };
  }
  if (plan.kind === 'insert') {
    const result = await db.from('Document').insert(plan.id, plan.values).exec();
    assertWriteOk(result, 'insert document');
    return { row: plan.document, changed: true };
  }

  const result = await db.from('Document').update(plan.patch).whereId(plan.id).exec();
  assertWriteOk(result, 'update document');
  return { row: plan.document, changed: true };
}

export async function updateDocumentTitle(
  db: AppDatabase,
  documentId: string,
  title: string,
  now = syncTimestamp(),
): Promise<void> {
  const result = await db
    .from('Document')
    .update({ title, updatedAt: now })
    .whereId(documentId)
    .exec();
  assertWriteOk(result, 'update document title');
}

export async function touchDocumentUpdatedAt(
  db: AppDatabase,
  documentId: string,
  now = syncTimestamp(),
): Promise<void> {
  const result = await db
    .from('Document')
    .update({ updatedAt: now })
    .whereId(documentId)
    .exec();
  if (!result.ok && result.reason.kind !== 'preconditionFailed') {
    assertWriteOk(result, 'touch document');
  }
}

/**
 * Atomically delete a document together with all referencing annotations
 * inside one guarded transaction (enforced by D1 deferred composite FKs).
 */
export async function deleteDocumentAtomically(
  db: AppDatabase,
  plan: DocumentDeletePlan,
): Promise<void> {
  const result = await db.transaction((tx) => {
    for (const annotationId of plan.annotationIds) {
      tx.from('Annotation').delete().whereId(annotationId);
    }
    tx.from('Document').delete().whereId(plan.documentId);
  });
  assertWriteOk(result, 'delete document');
}

/**
 * Atomically apply a GitHub rename/move document relink plan, migrating or
 * merging annotations inside one transaction under D1 deferred FKs.
 */
export async function applyGithubDocumentRelinkAtomically(
  db: AppDatabase,
  plan: GithubDocumentRelinkPlan,
): Promise<{ readonly nextSelectedDocumentId?: string }> {
  if (plan.kind === 'none') return {};

  if (plan.kind === 'update-in-place') {
    const result = await db
      .from('Document')
      .update(plan.patch)
      .whereId(plan.documentId)
      .exec();
    assertWriteOk(result, 'update GitHub document');
    return { nextSelectedDocumentId: plan.documentId };
  }

  if (plan.kind === 'merge-into-existing') {
    const result = await db.transaction((tx) => {
      tx.from('Document').update(plan.targetPatch).whereId(plan.targetDocumentId);
      for (const annotationId of plan.annotationIdsToMove) {
        tx.from('Annotation')
          .update({ document: plan.targetDocumentId, updatedAt: plan.now })
          .whereId(annotationId);
      }
      tx.from('Document').delete().whereId(plan.sourceDocumentId);
    });
    assertWriteOk(result, 'merge moved GitHub document');
    return { nextSelectedDocumentId: plan.targetDocumentId };
  }

  const result = await db.transaction((tx) => {
    tx.from('Document').insert(plan.nextDocumentId, plan.nextDocumentValues);
    for (const annotationId of plan.annotationIdsToMove) {
      tx.from('Annotation')
        .update({ document: plan.nextDocumentId, updatedAt: plan.now })
        .whereId(annotationId);
    }
    tx.from('Document').delete().whereId(plan.sourceDocumentId);
  });
  assertWriteOk(result, 'migrate renamed GitHub document');
  return { nextSelectedDocumentId: plan.nextDocumentId };
}

export async function createHighlightsAtomically(
  db: AppDatabase,
  input: {
    readonly documentId: string;
    readonly text: string;
    readonly color: string;
    readonly geometry: readonly PdfSelectionGeometry[];
    readonly now?: string;
    readonly createId?: () => string;
  },
): Promise<PdfAnnotationRecord[]> {
  const now = input.now ?? syncTimestamp();
  const createId = input.createId ?? (() => `annotation_${crypto.randomUUID()}`);

  const created = input.geometry.map((geometry) => {
    const id = createId();
    const values = buildAnnotationValues({
      documentId: input.documentId,
      pageIndex: geometry.pageIndex,
      text: input.text,
      color: input.color,
      comment: null,
      position: serializePdfPosition(positionFromGeometry(geometry)),
      createdAt: now,
      updatedAt: now,
    });
    return { id, values, record: annotationFromRow({ id, values }) };
  });

  const result = await db.transaction((tx) => {
    for (const item of created) {
      tx.from('Annotation').insert(item.id, item.values);
    }
    tx.from('Document').update({ updatedAt: now }).whereId(input.documentId);
  });
  assertWriteOk(result, 'create highlights');
  return created.map((item) => item.record);
}

export async function readAnnotationById(
  db: AppDatabase,
  id: string,
): Promise<PdfAnnotationRecord | undefined> {
  const row = (await db.from('Annotation').select().whereId(id).exec()).rows[0];
  return row ? annotationFromRow(row) : undefined;
}

export async function updateAnnotation(
  db: AppDatabase,
  id: string,
  changes: Omit<AnnotationPatchInput, 'updatedAt'> & { readonly updatedAt?: string },
): Promise<{ readonly before: PdfAnnotationRecord; readonly after: PdfAnnotationRecord } | null> {
  const existing = (await db.from('Annotation').select().whereId(id).exec()).rows[0];
  if (!existing) throw new Error('This annotation no longer exists.');

  const updatedAt = changes.updatedAt ?? syncTimestamp();
  const patch = buildAnnotationPatch(existing.values, { ...changes, updatedAt });
  if (!patch) return null;

  const result = await db.transaction((tx) => {
    tx.from('Annotation').update(patch).whereId(id);
    tx.from('Document').update({ updatedAt }).whereId(existing.values.document);
  });
  assertWriteOk(result, 'update annotation');

  return {
    before: annotationFromRow(existing),
    after: annotationFromRow({ id, values: { ...existing.values, ...patch } }),
  };
}

export async function deleteAnnotation(
  db: AppDatabase,
  id: string,
  now = syncTimestamp(),
): Promise<PdfAnnotationRecord | undefined> {
  const existing = (await db.from('Annotation').select().whereId(id).exec()).rows[0];
  if (!existing) return undefined;

  const result = await db.transaction((tx) => {
    tx.from('Annotation').delete().whereId(id);
    tx.from('Document').update({ updatedAt: now }).whereId(existing.values.document);
  });
  assertWriteOk(result, 'delete annotation');
  return annotationFromRow(existing);
}

export async function applyAnnotationChangesAtomically(
  db: AppDatabase,
  documentId: string,
  changes: readonly AnnotationChange[],
  now = syncTimestamp(),
): Promise<void> {
  const result = await db.transaction((tx) => {
    for (const { before, after } of changes) {
      if (after && before) {
        tx.from('Annotation')
          .update(
            buildAnnotationValues({
              documentId: after.documentId,
              pageIndex: after.pageIndex,
              text: after.text,
              color: after.color,
              comment: after.comment,
              position: after.position,
              createdAt: after.createdAt,
              updatedAt: after.updatedAt,
            }),
          )
          .whereId(after.id);
      } else if (after) {
        tx.from('Annotation').insert(
          after.id,
          buildAnnotationValues({
            documentId: after.documentId,
            pageIndex: after.pageIndex,
            text: after.text,
            color: after.color,
            comment: after.comment,
            position: after.position,
            createdAt: after.createdAt,
            updatedAt: after.updatedAt,
          }),
        );
      } else if (before) {
        tx.from('Annotation').delete().whereId(before.id);
      }
    }
    tx.from('Document').update({ updatedAt: now }).whereId(documentId);
  });
  assertWriteOk(result, 'apply annotation history');
}

export async function upsertHighlightColor(
  db: AppDatabase,
  input: HighlightColor,
  previousColor?: string,
): Promise<HighlightColor> {
  const validated = validateHighlightColorInput(input);
  if (!validated.ok) throw new Error(validated.error);

  const existing = (await db.from('HighlightColor').select().whereId(validated.color).exec()).rows[0];
  if (previousColor && previousColor !== validated.color) {
    const result = await db.transaction((tx) => {
      if (existing) {
        tx.from('HighlightColor').update({ semantics: validated.semantics }).whereId(validated.color);
      } else {
        tx.from('HighlightColor').insert(validated.color, { semantics: validated.semantics });
      }
      tx.from('HighlightColor').delete().whereId(previousColor);
    });
    assertWriteOk(result, 'replace highlight color');
  } else if (existing) {
    const result = await db
      .from('HighlightColor')
      .update({ semantics: validated.semantics })
      .whereId(validated.color)
      .exec();
    assertWriteOk(result, 'update highlight color');
  } else {
    const result = await db
      .from('HighlightColor')
      .insert(validated.color, { semantics: validated.semantics })
      .exec();
    assertWriteOk(result, 'insert highlight color');
  }

  return highlightColorFromRow({ id: validated.color, values: { semantics: validated.semantics } });
}

export async function deleteHighlightColor(
  db: AppDatabase,
  color: string,
): Promise<void> {
  const result = await db.from('HighlightColor').delete().whereId(color).exec();
  assertWriteOk(result, 'delete highlight color');
}

export async function seedDefaultHighlightColors(db: AppDatabase): Promise<void> {
  const result = await db.transaction((tx) => {
    for (const item of INITIAL_HIGHLIGHT_COLORS) {
      tx.from('HighlightColor').insert(item.color, { semantics: item.semantics });
    }
  });
  // Ignore conflict if another device already seeded defaults concurrently.
  if (!result.ok && result.reason.kind !== 'preconditionFailed') {
    assertWriteOk(result, 'seed default highlight colors');
  }
}
