import assert from 'node:assert/strict';
import test from 'node:test';
import type { PdfAnnotationRecord } from '../core/domain/records.ts';
import {
  INITIAL_PAGE_HISTORY,
  INITIAL_UNDO_REDO_STATE,
  annotationContentKey,
  canStepPageHistory,
  derivePersistenceStatus,
  planHistoryReplay,
  pushUndoBatch,
  recordPageJump,
  stepPageHistory,
} from '../core/pdf/viewerState.ts';

const ann = (overrides: Partial<PdfAnnotationRecord> = {}): PdfAnnotationRecord => ({
  id: 'a1',
  documentId: 'doc1',
  pageIndex: 0,
  text: 'hello',
  color: '#87ceeb',
  comment: null,
  position: JSON.stringify({
    version: 1,
    kind: 'pdf-highlight',
    pageIndex: 0,
    rect: { origin: { x: 1, y: 2 }, size: { width: 10, height: 5 } },
    segmentRects: [],
  }),
  createdAt: '2026-10-18T10:00:00.000Z',
  updatedAt: '2026-10-18T10:00:00.000Z',
  ...overrides,
});

test('page jump history records branches and steps back/forward cleanly', () => {
  let history = recordPageJump(INITIAL_PAGE_HISTORY, 1, 5);
  history = recordPageJump(history, 5, 12);
  assert.deepEqual(history.entries, [1, 5, 12]);
  assert.deepEqual(canStepPageHistory(history), { canJumpBack: true, canJumpForward: false });

  const back1 = stepPageHistory(history, -1);
  assert.equal(back1.targetPage, 5);
  assert.deepEqual(canStepPageHistory(back1.next), { canJumpBack: true, canJumpForward: true });

  const branched = recordPageJump(back1.next, 5, 20);
  assert.deepEqual(branched.entries, [1, 5, 20]);
});

test('undo/redo replay ignores updatedAt differences and detects external conflicts', () => {
  const before = ann({ color: '#87ceeb' });
  const after = ann({ color: '#90ee90', updatedAt: '2026-10-18T10:01:00.000Z' });
  assert.equal(
    annotationContentKey(after),
    annotationContentKey({ ...after, updatedAt: '2026-10-18T11:00:00.000Z' }),
  );

  const state = pushUndoBatch(INITIAL_UNDO_REDO_STATE, [{ before, after }]);
  const undoPlan = planHistoryReplay({
    state,
    redo: false,
    currentById: new Map([['a1', { ...after, updatedAt: '2026-10-18T10:05:00.000Z' }]]),
    now: '2026-10-18T10:10:00.000Z',
  });
  assert.equal(undoPlan.kind, 'apply');
  if (undoPlan.kind === 'apply') {
    assert.equal(undoPlan.changesToWrite[0].after?.color, '#87ceeb');
    assert.equal(undoPlan.changesToWrite[0].after?.updatedAt, '2026-10-18T10:10:00.000Z');
  }

  const conflictPlan = planHistoryReplay({
    state,
    redo: false,
    currentById: new Map([['a1', { ...after, comment: 'edited on another device' }]]),
    now: '2026-10-18T10:10:00.000Z',
  });
  assert.equal(conflictPlan.kind, 'conflict');
  if (conflictPlan.kind === 'conflict') {
    assert.equal(conflictPlan.clearedState.past.length, 0);
    assert.equal(conflictPlan.clearedState.future.length, 0);
  }
});

test('derivePersistenceStatus distinguishes error, loading, syncing, queued, and synced', () => {
  assert.equal(derivePersistenceStatus({ hasError: true, ready: true, hasDocumentRow: true, syncState: 'idle', pendingCount: 0, isOnline: true }), 'error');
  assert.equal(derivePersistenceStatus({ hasError: false, ready: false, hasDocumentRow: true, syncState: 'idle', pendingCount: 0, isOnline: true }), 'loading');
  assert.equal(derivePersistenceStatus({ hasError: false, ready: true, hasDocumentRow: true, syncState: 'syncing', pendingCount: 1, isOnline: true }), 'syncing');
  assert.equal(derivePersistenceStatus({ hasError: false, ready: true, hasDocumentRow: true, syncState: 'idle', pendingCount: 2, isOnline: true }), 'queued');
  assert.equal(derivePersistenceStatus({ hasError: false, ready: true, hasDocumentRow: true, syncState: 'offline', pendingCount: 0, isOnline: false }), 'queued');
  assert.equal(derivePersistenceStatus({ hasError: false, ready: true, hasDocumentRow: true, syncState: 'idle', pendingCount: 0, isOnline: true }), 'synced');
});
