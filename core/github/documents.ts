export const DEFAULT_GITHUB_DOCUMENTS_OWNER = 'mintcd';
export const DEFAULT_GITHUB_DOCUMENTS_REPO = 'documents';
export const DEFAULT_GITHUB_DOCUMENTS_BRANCH = 'main';
export const DEFAULT_GITHUB_DOCUMENTS_CDN_URL = 'https://cdn.mintcd.dev/';
export const MAX_GITHUB_UPLOAD_BYTES = 100 * 1024 * 1024;

export type GithubDocumentsConfig = {
  readonly owner: string;
  readonly repo: string;
  readonly branch: string;
  readonly cdnUrl: string;
  readonly canUpload: boolean;
};

export type GithubDocumentEntry = {
  readonly type: 'dir' | 'file';
  readonly name: string;
  readonly path: string;
  readonly size: number | null;
  readonly sha: string;
  readonly htmlUrl: string | null;
  readonly downloadUrl: string | null;
  readonly isPdf: boolean;
  readonly cdnUrl: string | null;
};

export type GithubDocumentsListResponse = {
  readonly config: GithubDocumentsConfig;
  readonly path: string;
  readonly entries: GithubDocumentEntry[];
};

export type GithubDocumentsUploadResponse = {
  readonly config: GithubDocumentsConfig;
  readonly name: string;
  readonly path: string;
  readonly htmlUrl: string;
  readonly cdnUrl: string;
  readonly sha: string;
};

export type GithubDocumentsMutationResponse = {
  readonly config: GithubDocumentsConfig;
  readonly action: 'create-folder' | 'rename' | 'move' | 'delete';
  readonly path: string;
  readonly parentPath: string;
  readonly commitSha: string;
};

export type GithubContentItem = {
  readonly type?: unknown;
  readonly name?: unknown;
  readonly path?: unknown;
  readonly size?: unknown;
  readonly sha?: unknown;
  readonly html_url?: unknown;
  readonly download_url?: unknown;
};

export type GithubTreeItemInput = {
  readonly path?: unknown;
  readonly mode?: unknown;
  readonly type?: unknown;
  readonly sha?: unknown;
};

export type NormalizedGithubTreeItem = {
  readonly path: string;
  readonly mode: string;
  readonly type: string;
  readonly sha: string;
};

export type GithubTreeChange = {
  readonly path: string;
  readonly mode?: string;
  readonly type?: 'blob';
  readonly sha?: string | null;
  readonly content?: string;
};

export type GithubEnvInput = {
  readonly GITHUB_DOCUMENTS_TOKEN?: string;
  readonly GITHUB_DOCUMENTS_OWNER?: string;
  readonly GITHUB_DOCUMENTS_REPO?: string;
  readonly GITHUB_DOCUMENTS_BRANCH?: string;
  readonly GITHUB_DOCUMENTS_CDN_URL?: string;
  readonly GITHUB_DOCUMENTS_ALLOWED_USER_ID?: string;
};

export function trimEnvString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

export function resolveGithubDocumentsConfig(env: GithubEnvInput): GithubDocumentsConfig {
  return {
    owner: trimEnvString(env.GITHUB_DOCUMENTS_OWNER, DEFAULT_GITHUB_DOCUMENTS_OWNER),
    repo: trimEnvString(env.GITHUB_DOCUMENTS_REPO, DEFAULT_GITHUB_DOCUMENTS_REPO),
    branch: trimEnvString(env.GITHUB_DOCUMENTS_BRANCH, DEFAULT_GITHUB_DOCUMENTS_BRANCH),
    cdnUrl: trimEnvString(env.GITHUB_DOCUMENTS_CDN_URL, DEFAULT_GITHUB_DOCUMENTS_CDN_URL),
    canUpload: Boolean(trimEnvString(env.GITHUB_DOCUMENTS_TOKEN, '')),
  };
}

export function normalizeGithubPath(value: string): string {
  const trimmed = value.replace(/\\/g, '/').trim();
  if (trimmed === '' || trimmed === '/') return '';

  const parts = trimmed
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.some((part) => part === '.' || part === '..')) {
    throw new Error('GitHub folders cannot include . or .. segments.');
  }

  return parts.join('/');
}

export function joinGithubPath(folder: string, name: string): string {
  const normalizedFolder = normalizeGithubPath(folder);
  const cleanedName = name.replace(/\\/g, '/').split('/').filter(Boolean).at(-1)?.trim() ?? '';
  if (!cleanedName || cleanedName === '.' || cleanedName === '..') {
    throw new Error('Enter a valid file name.');
  }

  return normalizedFolder ? `${normalizedFolder}/${cleanedName}` : cleanedName;
}

export function safeGithubPdfFileName(value: string): string {
  const cleaned = value
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  const name = cleaned || 'document.pdf';
  return name.toLowerCase().endsWith('.pdf') ? name : `${name}.pdf`;
}

export function safeGithubFolderName(value: string): string {
  const name = value
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  if (!name || name === '.' || name === '..') {
    throw new Error('Enter a valid folder name.');
  }
  return name;
}

export function readGithubEntryType(value: unknown): 'dir' | 'file' {
  if (value === 'dir' || value === 'file') return value;
  throw new Error('GitHub entry type must be file or folder.');
}

export function githubPathName(path: string): string {
  return path.split('/').filter(Boolean).at(-1) ?? '';
}

export function githubParentPath(path: string): string {
  const parts = path.split('/').filter(Boolean);
  parts.pop();
  return parts.join('/');
}

export function assertDirectGithubChild(parentPath: string, entryPath: string): void {
  if (!entryPath) throw new Error('Choose a GitHub file or folder.');
  if (!parentPath) {
    if (!entryPath.includes('/')) return;
    throw new Error('Only direct children of the opened folder can be edited.');
  }

  const prefix = `${parentPath}/`;
  if (!entryPath.startsWith(prefix)) {
    throw new Error('Only direct children of the opened folder can be edited.');
  }

  const relative = entryPath.slice(prefix.length);
  if (!relative || relative.includes('/')) {
    throw new Error('Only direct children of the opened folder can be edited.');
  }
}

export function encodeGithubPath(path: string): string {
  const normalized = normalizeGithubPath(path);
  return normalized.split('/').map(encodeURIComponent).join('/');
}

export function githubRepoApiUrl(config: GithubDocumentsConfig, path: string): string {
  return `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}${path}`;
}

export function githubContentsApiUrl({
  owner,
  path,
  ref,
  repo,
}: {
  owner: string;
  repo: string;
  path: string;
  ref?: string;
}): string {
  const encodedPath = encodeGithubPath(path);
  const url = new URL(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents${encodedPath ? `/${encodedPath}` : ''}`,
  );
  if (ref) url.searchParams.set('ref', ref);
  return url.toString();
}

export function githubBlobUrl({
  branch,
  owner,
  path,
  repo,
}: {
  owner: string;
  repo: string;
  branch: string;
  path: string;
}): string {
  return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/blob/${encodeURIComponent(branch)}/${encodeGithubPath(path)}`;
}

export function githubCdnUrl(blobUrl: string, cdnUrl = DEFAULT_GITHUB_DOCUMENTS_CDN_URL): string {
  const url = new URL(cdnUrl);
  return withRawGithubFileParam(url, blobUrl);
}

export function githubFileCdnUrl(config: GithubDocumentsConfig, path: string): string {
  return githubCdnUrl(
    githubBlobUrl({
      owner: config.owner,
      repo: config.repo,
      branch: config.branch,
      path,
    }),
    config.cdnUrl,
  );
}

export function normalizeGithubCdnUrl(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    const nestedFileUrl = url.searchParams.get('file');
    if (!nestedFileUrl || !pathFromGithubBlobUrl(nestedFileUrl)) return null;

    return withRawGithubFileParam(url, nestedFileUrl);
  } catch {
    return null;
  }
}

export function fileNameFromGithubLikeUrl(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    const nestedFileUrl = url.searchParams.get('file');
    if (nestedFileUrl) return fileNameFromGithubLikeUrl(nestedFileUrl);

    const lastSegment = url.pathname.split('/').filter(Boolean).at(-1);
    if (!lastSegment) return null;

    return decodeURIComponent(lastSegment);
  } catch {
    return null;
  }
}

export function pathFromGithubBlobUrl(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    const nestedFileUrl = url.searchParams.get('file');
    if (nestedFileUrl) return pathFromGithubBlobUrl(nestedFileUrl);
    if (url.hostname !== 'github.com') return null;

    const parts = url.pathname.split('/').filter(Boolean);
    const blobIndex = parts.indexOf('blob');
    if (blobIndex < 0 || parts.length <= blobIndex + 2) return null;

    return parts.slice(blobIndex + 2).map(decodeURIComponent).join('/');
  } catch {
    return null;
  }
}

export function githubEntryFromContent(
  config: GithubDocumentsConfig,
  item: GithubContentItem,
): GithubDocumentEntry | null {
  const type = item.type === 'dir' ? 'dir' : item.type === 'file' ? 'file' : null;
  const name = typeof item.name === 'string' ? item.name : '';
  const path = typeof item.path === 'string' ? item.path : '';
  const sha = typeof item.sha === 'string' ? item.sha : '';
  if (!type || !name || !path || !sha) return null;

  const htmlUrl = typeof item.html_url === 'string'
    ? item.html_url
    : type === 'file'
      ? githubBlobUrl({
        owner: config.owner,
        repo: config.repo,
        branch: config.branch,
        path,
      })
      : null;
  const isPdf = type === 'file' && name.toLowerCase().endsWith('.pdf');

  return {
    type,
    name,
    path,
    size: typeof item.size === 'number' ? item.size : null,
    sha,
    htmlUrl,
    downloadUrl: typeof item.download_url === 'string' ? item.download_url : null,
    isPdf,
    cdnUrl: isPdf && htmlUrl ? githubCdnUrl(htmlUrl, config.cdnUrl) : null,
  };
}

export function compareGithubEntries(left: GithubDocumentEntry, right: GithubDocumentEntry): number {
  if (left.type !== right.type) return left.type === 'dir' ? -1 : 1;
  return left.name.localeCompare(right.name, undefined, { sensitivity: 'base' });
}

export function normalizeGithubTreeItem(item: GithubTreeItemInput): NormalizedGithubTreeItem | null {
  const path = typeof item.path === 'string' ? item.path : '';
  const mode = typeof item.mode === 'string' ? item.mode : '';
  const type = typeof item.type === 'string' ? item.type : '';
  const sha = typeof item.sha === 'string' ? item.sha : '';
  if (!path || !mode || !type || !sha) return null;
  return { path, mode, type, sha };
}

export function planGithubRenameTreeChanges(input: {
  readonly currentTree: readonly NormalizedGithubTreeItem[];
  readonly entryPath: string;
  readonly entryType: 'dir' | 'file';
  readonly nextPath: string;
}): { readonly ok: true; readonly changes: GithubTreeChange[] } | { readonly ok: false; readonly status: 404; readonly error: string } {
  const changes: GithubTreeChange[] = [];

  if (input.entryType === 'file') {
    const file = input.currentTree.find((item) => item.path === input.entryPath && item.type === 'blob');
    if (!file) {
      return { ok: false, status: 404, error: 'GitHub file was not found.' };
    }
    changes.push({ path: input.nextPath, mode: file.mode, type: 'blob', sha: file.sha });
    changes.push({ path: input.entryPath, mode: file.mode, type: 'blob', sha: null });
    return { ok: true, changes };
  }

  const oldPrefix = `${input.entryPath}/`;
  const moved = input.currentTree.filter((item) => item.type === 'blob' && item.path.startsWith(oldPrefix));
  if (moved.length === 0) {
    return { ok: false, status: 404, error: 'GitHub folder was not found or is empty.' };
  }

  for (const item of moved) {
    changes.push({
      path: `${input.nextPath}/${item.path.slice(oldPrefix.length)}`,
      mode: item.mode,
      type: 'blob',
      sha: item.sha,
    });
  }
  for (const item of moved) {
    changes.push({
      path: item.path,
      mode: item.mode,
      type: 'blob',
      sha: null,
    });
  }
  return { ok: true, changes };
}

export function planGithubDeleteTreeChanges(input: {
  readonly currentTree: readonly NormalizedGithubTreeItem[];
  readonly entryPath: string;
  readonly entryType: 'dir' | 'file';
}): { readonly ok: true; readonly changes: GithubTreeChange[] } | { readonly ok: false; readonly status: 404; readonly error: string } {
  const changes: GithubTreeChange[] = [];

  if (input.entryType === 'file') {
    const file = input.currentTree.find((item) => item.path === input.entryPath && item.type === 'blob');
    if (!file) {
      return { ok: false, status: 404, error: 'GitHub file was not found.' };
    }
    changes.push({ path: input.entryPath, mode: file.mode, type: 'blob', sha: null });
    return { ok: true, changes };
  }

  const oldPrefix = `${input.entryPath}/`;
  const deleted = input.currentTree.filter((item) => item.type === 'blob' && item.path.startsWith(oldPrefix));
  if (deleted.length === 0) {
    return { ok: false, status: 404, error: 'GitHub folder was not found or is empty.' };
  }
  for (const item of deleted) {
    changes.push({ path: item.path, mode: item.mode, type: 'blob', sha: null });
  }
  return { ok: true, changes };
}

export function githubBreadcrumbs(path: string, rootLabel: string): { readonly label: string; readonly path: string }[] {
  const parts = path.split('/').filter(Boolean);
  const crumbs = [{ label: rootLabel, path: '' }];
  let current = '';

  for (const part of parts) {
    current = current ? `${current}/${part}` : part;
    crumbs.push({ label: part, path: current });
  }

  return crumbs;
}

function withRawGithubFileParam(url: URL, rawFileUrl: string): string {
  const fileUrl = new URL(rawFileUrl);
  fileUrl.hash = '';

  const nextUrl = new URL(url);
  nextUrl.hash = '';
  const queryParts = nextUrl.search
    .slice(1)
    .split('&')
    .filter(Boolean)
    .filter((part) => queryKey(part) !== 'file');

  queryParts.push(`file=${fileUrl.toString()}`);
  nextUrl.search = queryParts.join('&');
  return nextUrl.toString();
}

function queryKey(part: string): string {
  const key = part.split('=', 1)[0]?.replace(/\+/g, ' ') ?? '';
  try {
    return decodeURIComponent(key);
  } catch {
    return key;
  }
}
