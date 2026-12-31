import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertDirectGithubChild,
  compareGithubEntries,
  githubBreadcrumbs,
  normalizeGithubCdnUrl,
  normalizeGithubPath,
  pathFromGithubBlobUrl,
  planGithubDeleteTreeChanges,
  planGithubRenameTreeChanges,
  resolveGithubDocumentsConfig,
} from '../core/github/documents.ts';
import {
  clearGithubDocumentsReplicaFolders,
  folderSnapshotFromGithubReplica,
  mergeGithubDocumentsFetch,
  normalizeGithubDocumentsReplica,
} from '../core/github/replica.ts';

test('GitHub path normalization and direct-child guards reject traversal and nested targets', () => {
  assert.equal(normalizeGithubPath(' /papers\\2026/ '), 'papers/2026');
  assert.throws(() => normalizeGithubPath('../secret'));
  assert.throws(() => normalizeGithubPath('a/./b'));

  assertDirectGithubChild('', 'a.pdf');
  assertDirectGithubChild('papers', 'papers/a.pdf');
  assert.throws(() => assertDirectGithubChild('', 'papers/a.pdf'));
  assert.throws(() => assertDirectGithubChild('papers', 'other/a.pdf'));
  assert.throws(() => assertDirectGithubChild('papers', 'papers/sub/a.pdf'));
});

test('GitHub rename and delete tree planners compute exact blob mutations for files and folders', () => {
  const tree = [
    { path: 'papers/a.pdf', mode: '100644', type: 'blob', sha: 'sha-a' },
    { path: 'papers/sub/b.pdf', mode: '100644', type: 'blob', sha: 'sha-b' },
    { path: 'other/c.pdf', mode: '100644', type: 'blob', sha: 'sha-c' },
  ];

  const fileRename = planGithubRenameTreeChanges({
    currentTree: tree,
    entryPath: 'papers/a.pdf',
    entryType: 'file',
    nextPath: 'papers/renamed.pdf',
  });
  assert.equal(fileRename.ok, true);
  if (fileRename.ok) {
    assert.deepEqual(fileRename.changes, [
      { path: 'papers/renamed.pdf', mode: '100644', type: 'blob', sha: 'sha-a' },
      { path: 'papers/a.pdf', mode: '100644', type: 'blob', sha: null },
    ]);
  }

  const folderRename = planGithubRenameTreeChanges({
    currentTree: tree,
    entryPath: 'papers',
    entryType: 'dir',
    nextPath: 'archive',
  });
  assert.equal(folderRename.ok, true);
  if (folderRename.ok) {
    assert.equal(folderRename.changes.length, 4);
    assert.equal(folderRename.changes[0].path, 'archive/a.pdf');
    assert.equal(folderRename.changes[1].path, 'archive/sub/b.pdf');
    assert.equal(folderRename.changes[2].sha, null);
    assert.equal(folderRename.changes[3].sha, null);
  }

  const folderDelete = planGithubDeleteTreeChanges({
    currentTree: tree,
    entryPath: 'papers',
    entryType: 'dir',
  });
  assert.equal(folderDelete.ok, true);
  if (folderDelete.ok) {
    assert.deepEqual(folderDelete.changes.map((c) => [c.path, c.sha]), [
      ['papers/a.pdf', null],
      ['papers/sub/b.pdf', null],
    ]);
  }

  const missing = planGithubDeleteTreeChanges({
    currentTree: tree,
    entryPath: 'missing.pdf',
    entryType: 'file',
  });
  assert.equal(missing.ok, false);
});

test('GitHub CDN URL helpers, breadcrumbs, sorting, and replica cache merge deterministically', () => {
  const cdn = 'https://cdn.mintcd.dev/?file=https://github.com/mintcd/documents/blob/main/dir/a%20b.pdf#page=1';
  assert.equal(pathFromGithubBlobUrl(cdn), 'dir/a b.pdf');
  assert.equal(
    normalizeGithubCdnUrl(cdn),
    'https://cdn.mintcd.dev/?file=https://github.com/mintcd/documents/blob/main/dir/a%20b.pdf',
  );
  assert.deepEqual(githubBreadcrumbs('a/b', 'documents'), [
    { label: 'documents', path: '' },
    { label: 'a', path: 'a' },
    { label: 'b', path: 'a/b' },
  ]);

  const config = resolveGithubDocumentsConfig({});
  assert.equal(config.canUpload, false);

  const entries = [
    { type: 'file' as const, name: 'b.pdf', path: 'b.pdf', size: 10, sha: '1', htmlUrl: null, downloadUrl: null, isPdf: true, cdnUrl: null },
    { type: 'dir' as const, name: 'z', path: 'z', size: null, sha: '2', htmlUrl: null, downloadUrl: null, isPdf: false, cdnUrl: null },
  ].sort(compareGithubEntries);
  assert.equal(entries[0].type, 'dir');

  const merged = mergeGithubDocumentsFetch(null, { config, path: 'papers', entries }, '2026-10-18T12:00:00Z');
  assert.equal(folderSnapshotFromGithubReplica(merged, '/papers/')?.entries.length, 2);
  assert.ok(normalizeGithubDocumentsReplica(JSON.parse(JSON.stringify(merged))));
  const cleared = clearGithubDocumentsReplicaFolders(merged, '2026-10-18T13:00:00Z')!;
  assert.equal(folderSnapshotFromGithubReplica(cleared, 'papers'), null);
});
