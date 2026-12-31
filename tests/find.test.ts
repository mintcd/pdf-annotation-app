import assert from 'node:assert/strict';
import test from 'node:test';
import {
  INITIAL_PDF_FIND_SNAPSHOT,
  PDFJS_FIND_STATE,
  extractInitialFindQuery,
  formatFindMatchSummary,
  mapPdfJsFindState,
  resolveFindShortcut,
} from '../core/pdf/find.ts';

test('mapPdfJsFindState normalizes PDF.js find state codes and match counts', () => {
  assert.deepEqual(
    mapPdfJsFindState({
      stateCode: PDFJS_FIND_STATE.FOUND,
      query: '   ',
      current: 1,
      total: 3,
    }),
    INITIAL_PDF_FIND_SNAPSHOT,
  );

  assert.deepEqual(
    mapPdfJsFindState({
      stateCode: PDFJS_FIND_STATE.PENDING,
      query: 'vertical',
      current: 0,
      total: 0,
    }),
    { status: 'searching', current: 0, total: 0, query: 'vertical' },
  );

  assert.deepEqual(
    mapPdfJsFindState({
      stateCode: PDFJS_FIND_STATE.FOUND,
      query: 'vertical',
      current: 2,
      total: 5,
    }),
    { status: 'found', current: 2, total: 5, query: 'vertical' },
  );

  assert.deepEqual(
    mapPdfJsFindState({
      stateCode: PDFJS_FIND_STATE.WRAPPED,
      query: 'vertical',
      current: 1,
      total: 5,
    }),
    { status: 'wrapped', current: 1, total: 5, query: 'vertical' },
  );

  assert.deepEqual(
    mapPdfJsFindState({
      stateCode: PDFJS_FIND_STATE.NOT_FOUND,
      query: 'missing',
      current: 0,
      total: 0,
    }),
    { status: 'not-found', current: 0, total: 0, query: 'missing' },
  );
});

test('formatFindMatchSummary produces concise status labels', () => {
  assert.equal(formatFindMatchSummary(INITIAL_PDF_FIND_SNAPSHOT), '');
  assert.equal(
    formatFindMatchSummary({ status: 'searching', current: 0, total: 0, query: 'abc' }),
    'Searching...',
  );
  assert.equal(
    formatFindMatchSummary({ status: 'not-found', current: 0, total: 0, query: 'abc' }),
    'No matches',
  );
  assert.equal(
    formatFindMatchSummary({ status: 'found', current: 2, total: 7, query: 'abc' }),
    '2 / 7',
  );
});

test('extractInitialFindQuery accepts short single-line selections and rejects long/multiline text', () => {
  assert.equal(extractInitialFindQuery('  Any   vertical  '), 'Any vertical');
  assert.equal(extractInitialFindQuery('line one\nline two'), '');
  assert.equal(extractInitialFindQuery('x'.repeat(121)), '');
  assert.equal(extractInitialFindQuery('   '), '');
});

test('resolveFindShortcut detects Ctrl/Cmd+F, Ctrl/Cmd+G, and F3 cleanly', () => {
  assert.equal(
    resolveFindShortcut({
      key: 'f',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      isFindOpen: false,
    }),
    'open',
  );
  assert.equal(
    resolveFindShortcut({
      key: 'F',
      ctrlKey: false,
      metaKey: true,
      altKey: false,
      shiftKey: false,
      isFindOpen: true,
    }),
    'open',
  );
  assert.equal(
    resolveFindShortcut({
      key: 'g',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      isFindOpen: true,
    }),
    'next',
  );
  assert.equal(
    resolveFindShortcut({
      key: 'g',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: true,
      isFindOpen: true,
    }),
    'previous',
  );
  assert.equal(
    resolveFindShortcut({
      key: 'F3',
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      isFindOpen: false,
    }),
    null,
  );
  assert.equal(
    resolveFindShortcut({
      key: 'F3',
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: true,
      isFindOpen: true,
    }),
    'previous',
  );
});
