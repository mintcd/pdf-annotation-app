import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeHexColor,
  validateHighlightColorInput,
} from '../core/domain/highlightColors.ts';
import {
  buildDocumentDeletePlan,
  composeDocumentSummaries,
  filterDocumentSummaries,
  groupDocumentsBySource,
  planGithubDocumentRelink,
  syncPresentation,
  toAbsoluteHttpUrl,
} from '../core/domain/library.ts';
import {
  buildAnnotationPatch,
  planDocumentUpsert,
  type PdfAnnotationRecord,
  type PdfDocumentRecord,
} from '../core/domain/records.ts';
import { parseLatexToken } from '../core/pdf/latex.ts';
import { createRemotePdfSource } from '../core/pdf/source.ts';

test('highlight color normalization and duplicate validation work purely', () => {
  assert.equal(normalizeHexColor('#ABC'), '#aabbcc');
  assert.equal(normalizeHexColor('123456'), '#123456');
  assert.equal(normalizeHexColor('nope'), null);

  const dup = validateHighlightColorInput(
    { color: '#87CEEB', semantics: 'Other' },
    [{ color: '#87ceeb', semantics: 'Reference' }],
    null,
  );
  assert.equal(dup.ok, false);

  const selfEdit = validateHighlightColorInput(
    { color: '#87CEEB', semantics: 'Updated' },
    [{ color: '#87ceeb', semantics: 'Reference' }],
    '#87ceeb',
  );
  assert.deepEqual(selfEdit, { ok: true, color: '#87ceeb', semantics: 'Updated' });
});

test('buildAnnotationPatch produces minimal diffs and skips no-op edits', () => {
  const existing = {
    document: 'd1',
    pageIndex: 0,
    text: 'hello',
    color: '#87ceeb',
    comment: 'note',
    position: '{}',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
  assert.equal(buildAnnotationPatch(existing, { color: '#87CEEB', updatedAt: '2026-01-02T00:00:00Z' }), null);
  assert.deepEqual(
    buildAnnotationPatch(existing, { comment: '  updated  ', updatedAt: '2026-01-02T00:00:00Z' }),
    { comment: 'updated', updatedAt: '2026-01-02T00:00:00Z' },
  );
  assert.deepEqual(
    buildAnnotationPatch(existing, { comment: null, updatedAt: '2026-01-02T00:00:00Z' }),
    { comment: '', updatedAt: '2026-01-02T00:00:00Z' },
  );
});

test('planDocumentUpsert inserts missing documents and updates changed metadata', () => {
  const source = createRemotePdfSource('https://example.com/papers/a.pdf#page=2');
  const inserted = planDocumentUpsert(source, [], '2026-10-18T00:00:00Z');
  assert.equal(inserted.kind, 'insert');

  const unchanged = planDocumentUpsert(source, [inserted.document], '2026-10-18T01:00:00Z');
  assert.equal(unchanged.kind, 'unchanged');

  const staleDoc: PdfDocumentRecord = { ...inserted.document, fileName: 'old.pdf' };
  const updated = planDocumentUpsert(source, [staleDoc], '2026-10-18T02:00:00Z');
  assert.equal(updated.kind, 'update');
});

test('library composition, search, grouping, delete plan, and GitHub relink plans work purely', () => {
  const oldUrl = 'https://cdn.mintcd.dev/?file=https://github.com/mintcd/documents/blob/main/a.pdf';
  const nextUrl = 'https://cdn.mintcd.dev/?file=https://github.com/mintcd/documents/blob/main/folder/b.pdf';
  const oldSource = createRemotePdfSource(oldUrl);
  const nextSource = createRemotePdfSource(nextUrl);

  const docs: PdfDocumentRecord[] = [
    {
      id: oldSource.documentKey,
      sourceKey: oldSource.documentKey,
      sourceType: 'remote',
      sourceUrl: oldSource.originalUrl,
      fileName: 'a.pdf',
      title: 'Alpha Paper',
      createdAt: '2026-10-01T00:00:00Z',
      updatedAt: '2026-10-02T00:00:00Z',
    },
    {
      id: 'sha256-1234',
      sourceKey: 'sha256-1234',
      sourceType: 'local',
      sourceUrl: null,
      fileName: 'local.pdf',
      title: 'Local Notes',
      createdAt: '2026-10-01T00:00:00Z',
      updatedAt: '2026-10-01T00:00:00Z',
    },
  ];
  const anns: PdfAnnotationRecord[] = [
    {
      id: 'ann-1',
      documentId: oldSource.documentKey,
      pageIndex: 2,
      text: 'Categorical schema',
      color: '#87ceeb',
      comment: 'Deferred foreign keys',
      position: '{}',
      createdAt: '2026-10-02T00:00:00Z',
      updatedAt: '2026-10-02T00:00:00Z',
    },
  ];

  const summaries = composeDocumentSummaries(docs, anns);
  assert.equal(summaries[0].id, oldSource.documentKey);
  assert.equal(filterDocumentSummaries(summaries, 'deferred').length, 1);
  assert.equal(groupDocumentsBySource(summaries).map((g) => g.label).join(','), 'mintcd/documents,Local PDFs');
  assert.deepEqual(buildDocumentDeletePlan(summaries[0]), {
    documentId: oldSource.documentKey,
    annotationIds: ['ann-1'],
  });

  const migratePlan = planGithubDocumentRelink(summaries, {
    oldPath: 'a.pdf',
    oldUrl,
    nextPath: 'folder/b.pdf',
    nextUrl,
    now: '2026-10-03T00:00:00Z',
  });
  assert.equal(migratePlan.kind, 'migrate-to-new-id');
  if (migratePlan.kind === 'migrate-to-new-id') {
    assert.equal(migratePlan.nextDocumentId, nextSource.documentKey);
    assert.deepEqual(migratePlan.annotationIdsToMove, ['ann-1']);
  }

  const withTarget = composeDocumentSummaries(
    [
      ...docs,
      {
        id: nextSource.documentKey,
        sourceKey: nextSource.documentKey,
        sourceType: 'remote',
        sourceUrl: nextSource.originalUrl,
        fileName: 'b.pdf',
        title: 'b.pdf',
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-01T00:00:00Z',
      },
    ],
    anns,
  );
  const mergePlan = planGithubDocumentRelink(withTarget, {
    oldPath: 'a.pdf',
    oldUrl,
    nextPath: 'folder/b.pdf',
    nextUrl,
    now: '2026-10-03T00:00:00Z',
  });
  assert.equal(mergePlan.kind, 'merge-into-existing');

  assert.equal(toAbsoluteHttpUrl('example.com/a.pdf'), 'https://example.com/a.pdf');
  assert.equal(syncPresentation({ state: 'idle', ready: true, pendingCount: 0, isOnline: true, hasError: false }).label, 'synced');
  assert.deepEqual(parseLatexToken('$x^2$'), { displayMode: false, source: 'x^2' });
  assert.deepEqual(parseLatexToken('$$x^2$$'), { displayMode: true, source: 'x^2' });
});
