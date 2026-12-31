import { normalizePdfPosition, type PdfAnnotationRecord } from '../domain/records.ts';

export type PersistenceStatus = 'loading' | 'synced' | 'syncing' | 'queued' | 'error';

export type AnnotationChange = {
  readonly before: PdfAnnotationRecord | null;
  readonly after: PdfAnnotationRecord | null;
};

export type PageHistory = {
  readonly entries: readonly number[];
  readonly index: number;
};

export type UndoRedoState = {
  readonly past: readonly (readonly AnnotationChange[])[];
  readonly future: readonly (readonly AnnotationChange[])[];
};

export const MAX_PAGE_HISTORY = 50;
export const MAX_UNDO_HISTORY = 50;

export const INITIAL_PAGE_HISTORY: PageHistory = Object.freeze({
  entries: Object.freeze([]),
  index: -1,
});

export const INITIAL_UNDO_REDO_STATE: UndoRedoState = Object.freeze({
  past: Object.freeze([]),
  future: Object.freeze([]),
});

export function recordPageJump(
  current: PageHistory,
  fromPage: number,
  toPage: number,
): PageHistory {
  if (fromPage === toPage) return current;
  const entries = current.entries.slice(0, current.index + 1);
  if (entries.at(-1) !== fromPage) entries.push(fromPage);
  entries.push(toPage);
  const bounded = entries.slice(-MAX_PAGE_HISTORY);
  return { entries: bounded, index: bounded.length - 1 };
}

export function stepPageHistory(
  current: PageHistory,
  direction: -1 | 1,
): { readonly next: PageHistory; readonly targetPage: number | null } {
  const index = current.index + direction;
  const target = current.entries[index];
  if (target === undefined) return { next: current, targetPage: null };
  return {
    next: { entries: current.entries, index },
    targetPage: target,
  };
}

export function canStepPageHistory(current: PageHistory): {
  readonly canJumpBack: boolean;
  readonly canJumpForward: boolean;
} {
  return {
    canJumpBack: current.index > 0,
    canJumpForward: current.index >= 0 && current.index < current.entries.length - 1,
  };
}

/**
 * Canonical annotation content key ignoring `updatedAt` so undo/redo can
 * detect whether another device or tab modified or deleted an annotation.
 */
export function annotationContentKey(row: PdfAnnotationRecord | null | undefined): string {
  if (!row) return 'absent';
  return JSON.stringify([
    row.id,
    row.documentId,
    row.pageIndex,
    row.text,
    row.createdAt,
    row.color,
    row.comment,
    normalizePdfPosition(row.position) ?? row.position,
  ]);
}

export function pushUndoBatch(
  state: UndoRedoState,
  batch: readonly AnnotationChange[],
): UndoRedoState {
  if (batch.length === 0) return state;
  return {
    past: [...state.past, batch].slice(-MAX_UNDO_HISTORY),
    future: [],
  };
}

export type HistoryReplayPlan =
  | { readonly kind: 'empty' }
  | { readonly kind: 'conflict'; readonly clearedState: UndoRedoState; readonly message: string }
  | {
      readonly kind: 'apply';
      readonly changesToWrite: readonly AnnotationChange[];
      readonly nextState: UndoRedoState;
    };

export function planHistoryReplay(input: {
  readonly state: UndoRedoState;
  readonly redo: boolean;
  readonly currentById: ReadonlyMap<string, PdfAnnotationRecord | undefined>;
  readonly now: string;
}): HistoryReplayPlan {
  const origin = input.redo ? input.state.future : input.state.past;
  const batch = origin.at(-1);
  if (!batch) return { kind: 'empty' };

  const changedElsewhere = batch.some(({ before, after }) => {
    const expected = input.redo ? before : after;
    const target = after ?? before;
    if (!target) return false;
    return annotationContentKey(input.currentById.get(target.id)) !== annotationContentKey(expected);
  });

  if (changedElsewhere) {
    return {
      kind: 'conflict',
      clearedState: INITIAL_UNDO_REDO_STATE,
      message: 'This annotation changed elsewhere. Undo history was cleared to preserve the current annotation.',
    };
  }

  const changesToWrite: AnnotationChange[] = batch.map(({ before, after }) => {
    const row = input.redo ? after : before;
    return {
      before: input.redo ? before : after,
      after: row ? { ...row, updatedAt: input.now } : null,
    };
  });

  const remainingOrigin = origin.slice(0, -1);
  const nextState: UndoRedoState = input.redo
    ? { past: [...input.state.past, batch], future: remainingOrigin }
    : { past: remainingOrigin, future: [...input.state.future, batch] };

  return { kind: 'apply', changesToWrite, nextState };
}

export function derivePersistenceStatus(input: {
  readonly hasError: boolean;
  readonly ready: boolean;
  readonly hasDocumentRow: boolean;
  readonly syncState: 'idle' | 'syncing' | 'offline' | 'error';
  readonly pendingCount: number;
  readonly isOnline: boolean;
}): PersistenceStatus {
  if (input.hasError || input.syncState === 'error') return 'error';
  if (!input.ready || !input.hasDocumentRow) return 'loading';
  if (input.syncState === 'syncing') return 'syncing';
  if (!input.isOnline || input.syncState === 'offline' || input.pendingCount > 0) return 'queued';
  return 'synced';
}
