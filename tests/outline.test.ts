import assert from 'node:assert/strict';
import test from 'node:test';
import type { PdfOutlineNode } from '../core/pdf/geometry.ts';
import {
  countBookmarks,
  getBookmarkAtPath,
  removeBookmarkAtPath,
  resolveNextSelectedPath,
  updateBookmarkTree,
  validateOutlineDraft,
} from '../core/pdf/outline.ts';

const baseTree: PdfOutlineNode[] = [
  {
    title: 'Chapter 1',
    pageIndex: 0,
    children: [{ title: 'Section 1.1', pageIndex: 1, children: [] }],
  },
  { title: 'Chapter 2', pageIndex: 4, children: [] },
];

test('validateOutlineDraft enforces non-empty title and bounded page numbers', () => {
  assert.equal(
    validateOutlineDraft({ mode: 'sibling', targetPath: null, title: '   ', pageDraft: '1', error: '' }, 5).ok,
    false,
  );
  assert.equal(
    validateOutlineDraft({ mode: 'sibling', targetPath: null, title: 'Intro', pageDraft: '6', error: '' }, 5).ok,
    false,
  );
  const valid = validateOutlineDraft(
    { mode: 'sibling', targetPath: null, title: '  Intro ', pageDraft: '3', error: '' },
    5,
  );
  assert.deepEqual(valid, { ok: true, bookmark: { title: 'Intro', pageIndex: 2, children: [] } });
});

test('immutable outline tree operations add siblings, add children, edit, remove, and count without mutating input', () => {
  assert.equal(countBookmarks(baseTree), 3);

  const withSibling = updateBookmarkTree(
    baseTree,
    { mode: 'sibling', targetPath: [0] },
    { title: 'Interlude', pageIndex: 2, children: [] },
  )!;
  assert.deepEqual(withSibling.map((b) => b.title), ['Chapter 1', 'Interlude', 'Chapter 2']);
  assert.equal(baseTree.length, 2, 'original tree must not be mutated');
  assert.deepEqual(resolveNextSelectedPath({ mode: 'sibling', targetPath: [0] }, baseTree), [1]);

  const withChild = updateBookmarkTree(
    baseTree,
    { mode: 'child', targetPath: [0] },
    { title: 'Section 1.2', pageIndex: 2, children: [] },
  )!;
  assert.equal(getBookmarkAtPath(withChild, [0, 1])?.title, 'Section 1.2');
  assert.deepEqual(resolveNextSelectedPath({ mode: 'child', targetPath: [0] }, baseTree), [0, 1]);

  const edited = updateBookmarkTree(
    withChild,
    { mode: 'edit', targetPath: [0, 1] },
    { title: 'Renamed 1.2', pageIndex: 3, children: [] },
  )!;
  assert.equal(getBookmarkAtPath(edited, [0, 1])?.title, 'Renamed 1.2');
  assert.equal(getBookmarkAtPath(edited, [0, 1])?.pageIndex, 3);

  const removed = removeBookmarkAtPath(edited, [0, 0]);
  assert.equal(countBookmarks(removed), 3);
  assert.equal(getBookmarkAtPath(removed, [0, 0])?.title, 'Renamed 1.2');
});
