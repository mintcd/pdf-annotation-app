import type { PdfOutlineNode } from './geometry.ts';

export type BookmarkTarget =
  | { readonly type: 'page'; readonly pageIndex: number }
  | { readonly type: 'uri'; readonly uri: string };

export type OutlineDraft = {
  readonly mode: 'sibling' | 'child' | 'edit';
  readonly targetPath: number[] | null;
  readonly title: string;
  readonly pageDraft: string;
  readonly error: string;
};

export function getBookmarkTarget(bookmark: PdfOutlineNode): BookmarkTarget | null {
  if (bookmark.pageIndex !== undefined) return normalizePageTarget(bookmark.pageIndex);
  if (bookmark.uri) return { type: 'uri', uri: bookmark.uri };
  return null;
}

export function createPageBookmark(title: string, pageIndex: number): PdfOutlineNode {
  return {
    title,
    pageIndex,
    children: [],
  };
}

export function validateOutlineDraft(
  draft: OutlineDraft,
  totalPages: number,
):
  | { readonly ok: true; readonly bookmark: PdfOutlineNode }
  | { readonly ok: false; readonly error: string } {
  const pageCount = Math.max(totalPages, 1);
  const title = draft.title.trim();
  const pageNumber = Number.parseInt(draft.pageDraft, 10);
  if (!title) {
    return { ok: false, error: 'Enter an outline name.' };
  }
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pageCount) {
    return { ok: false, error: `Enter a page from 1 to ${pageCount}.` };
  }
  return { ok: true, bookmark: createPageBookmark(title, pageNumber - 1) };
}

export function updateBookmarkTree(
  bookmarks: readonly PdfOutlineNode[],
  draft: Pick<OutlineDraft, 'mode' | 'targetPath'>,
  bookmark: PdfOutlineNode,
): PdfOutlineNode[] | null {
  if (draft.mode === 'sibling') {
    if (!draft.targetPath) return [...cloneBookmarks(bookmarks), cloneBookmark(bookmark)];
    return insertBookmarkSibling(bookmarks, draft.targetPath, bookmark);
  }

  if (draft.mode === 'child') {
    if (!draft.targetPath) return null;
    return insertBookmarkChild(bookmarks, draft.targetPath, bookmark);
  }

  if (!draft.targetPath) return null;
  return replaceBookmarkAtPath(bookmarks, draft.targetPath, (current) => ({
    ...current,
    title: bookmark.title,
    pageIndex: bookmark.pageIndex,
    uri: undefined,
  }));
}

export function insertBookmarkSibling(
  bookmarks: readonly PdfOutlineNode[],
  path: readonly number[],
  bookmark: PdfOutlineNode,
): PdfOutlineNode[] {
  if (path.length === 1) {
    const next = cloneBookmarks(bookmarks);
    next.splice(path[0] + 1, 0, cloneBookmark(bookmark));
    return next;
  }

  return replaceBookmarkAtPath(bookmarks, path.slice(0, -1), (parent) => {
    const childIndex = path[path.length - 1];
    const children = cloneBookmarks(parent.children ?? []);
    children.splice(childIndex + 1, 0, cloneBookmark(bookmark));
    return { ...parent, children };
  });
}

export function insertBookmarkChild(
  bookmarks: readonly PdfOutlineNode[],
  path: readonly number[],
  bookmark: PdfOutlineNode,
): PdfOutlineNode[] {
  return replaceBookmarkAtPath(bookmarks, path, (parent) => ({
    ...parent,
    children: [...cloneBookmarks(parent.children ?? []), cloneBookmark(bookmark)],
  }));
}

export function replaceBookmarkAtPath(
  bookmarks: readonly PdfOutlineNode[],
  path: readonly number[],
  update: (bookmark: PdfOutlineNode) => PdfOutlineNode,
): PdfOutlineNode[] {
  return bookmarks.map((bookmark, index) => {
    if (index !== path[0]) return cloneBookmark(bookmark);
    if (path.length === 1) return update(cloneBookmark(bookmark));

    return {
      ...cloneBookmark(bookmark),
      children: replaceBookmarkAtPath(bookmark.children ?? [], path.slice(1), update),
    };
  });
}

export function removeBookmarkAtPath(
  bookmarks: readonly PdfOutlineNode[],
  path: readonly number[],
): PdfOutlineNode[] {
  if (path.length === 1) {
    return cloneBookmarks(bookmarks).filter((_, index) => index !== path[0]);
  }

  return replaceBookmarkAtPath(bookmarks, path.slice(0, -1), (parent) => ({
    ...parent,
    children: removeBookmarkAtPath(parent.children ?? [], [path[path.length - 1]]),
  }));
}

export function getBookmarkAtPath(
  bookmarks: readonly PdfOutlineNode[],
  path: readonly number[],
): PdfOutlineNode | null {
  let currentList: readonly PdfOutlineNode[] = bookmarks;
  let current: PdfOutlineNode | undefined;

  for (const index of path) {
    current = currentList[index];
    if (!current) return null;
    currentList = current.children ?? [];
  }

  return current ?? null;
}

export function resolveNextSelectedPath(
  draft: Pick<OutlineDraft, 'mode' | 'targetPath'>,
  previousBookmarks: readonly PdfOutlineNode[],
): number[] | null {
  if (draft.mode === 'edit') return draft.targetPath ? [...draft.targetPath] : null;
  if (!draft.targetPath) return [previousBookmarks.length];
  if (draft.mode === 'child') {
    const target = getBookmarkAtPath(previousBookmarks, draft.targetPath);
    return [...draft.targetPath, target?.children?.length ?? 0];
  }

  return [
    ...draft.targetPath.slice(0, -1),
    draft.targetPath[draft.targetPath.length - 1] + 1,
  ];
}

export function cloneBookmarks(bookmarks: readonly PdfOutlineNode[]): PdfOutlineNode[] {
  return bookmarks.map(cloneBookmark);
}

export function cloneBookmark(bookmark: PdfOutlineNode): PdfOutlineNode {
  return {
    ...bookmark,
    children: cloneBookmarks(bookmark.children),
  };
}

export function getTargetTitle(target: BookmarkTarget): string {
  if (target.type === 'uri') return target.uri;
  return `Go to page ${target.pageIndex + 1}`;
}

export function pathsEqual(left: readonly number[], right: readonly number[] | null): boolean {
  return !!right && left.length === right.length && left.every((value, index) => value === right[index]);
}

export function countBookmarks(bookmarks: readonly PdfOutlineNode[]): number {
  return bookmarks.reduce((count, bookmark) => count + 1 + countBookmarks(bookmark.children ?? []), 0);
}

function normalizePageTarget(pageIndex: number): BookmarkTarget | null {
  if (!Number.isInteger(pageIndex) || pageIndex < 0) return null;
  return { type: 'page', pageIndex };
}
