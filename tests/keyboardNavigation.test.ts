import assert from 'node:assert/strict';
import test from 'node:test';
import { resolvePageArrowNavigation, type PageArrowNavigationInput } from '../core/pdf/keyboardNavigation.ts';

function baseInput(overrides: Partial<PageArrowNavigationInput> = {}): PageArrowNavigationInput {
  return {
    key: 'ArrowRight',
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    defaultPrevented: false,
    isEditableTarget: false,
    hasOpenOverlay: false,
    hasTextSelection: false,
    currentPage: 2,
    totalPages: 5,
    ...overrides,
  };
}

test('resolvePageArrowNavigation steps next and previous page within bounds', () => {
  assert.deepEqual(resolvePageArrowNavigation(baseInput({ key: 'ArrowRight', currentPage: 2 })), {
    kind: 'navigate',
    delta: 1,
    targetPage: 3,
  });
  assert.deepEqual(resolvePageArrowNavigation(baseInput({ key: 'ArrowLeft', currentPage: 2 })), {
    kind: 'navigate',
    delta: -1,
    targetPage: 1,
  });

  // Boundaries and single-page documents do not navigate
  assert.deepEqual(resolvePageArrowNavigation(baseInput({ key: 'ArrowLeft', currentPage: 1 })), {
    kind: 'ignore',
  });
  assert.deepEqual(resolvePageArrowNavigation(baseInput({ key: 'ArrowRight', currentPage: 5, totalPages: 5 })), {
    kind: 'ignore',
  });
  assert.deepEqual(resolvePageArrowNavigation(baseInput({ key: 'ArrowRight', currentPage: 1, totalPages: 1 })), {
    kind: 'ignore',
  });
});

test('resolvePageArrowNavigation ignores modifiers, inputs, open overlays, text selections, and other keys', () => {
  assert.deepEqual(resolvePageArrowNavigation(baseInput({ key: 'ArrowDown' })), { kind: 'ignore' });
  assert.deepEqual(resolvePageArrowNavigation(baseInput({ altKey: true })), { kind: 'ignore' });
  assert.deepEqual(resolvePageArrowNavigation(baseInput({ ctrlKey: true })), { kind: 'ignore' });
  assert.deepEqual(resolvePageArrowNavigation(baseInput({ metaKey: true })), { kind: 'ignore' });
  assert.deepEqual(resolvePageArrowNavigation(baseInput({ shiftKey: true })), { kind: 'ignore' });
  assert.deepEqual(resolvePageArrowNavigation(baseInput({ defaultPrevented: true })), { kind: 'ignore' });
  assert.deepEqual(resolvePageArrowNavigation(baseInput({ isEditableTarget: true })), { kind: 'ignore' });
  assert.deepEqual(resolvePageArrowNavigation(baseInput({ hasOpenOverlay: true })), { kind: 'ignore' });
  assert.deepEqual(resolvePageArrowNavigation(baseInput({ hasTextSelection: true })), { kind: 'ignore' });
});
