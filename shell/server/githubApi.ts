import {
  compareGithubEntries,
  githubBlobUrl,
  githubCdnUrl,
  githubContentsApiUrl,
  githubEntryFromContent,
  githubRepoApiUrl,
  normalizeGithubTreeItem,
  planGithubDeleteTreeChanges,
  planGithubRenameTreeChanges,
  type GithubContentItem,
  type GithubDocumentEntry,
  type GithubDocumentsConfig,
  type GithubTreeChange,
  type GithubTreeItemInput,
  type NormalizedGithubTreeItem,
} from '../../core/github/documents.ts';

const GITHUB_API_VERSION = '2022-11-28';

export class GithubDocumentsError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
  ) {
    super(message);
  }
}

type GithubUploadResult = {
  content?: {
    name?: unknown;
    path?: unknown;
    sha?: unknown;
    html_url?: unknown;
  };
};

type GithubRefResult = { object?: { sha?: unknown } };
type GithubCommitResult = { sha?: unknown; tree?: { sha?: unknown } };
type GithubTreeResult = { sha?: unknown; tree?: unknown; truncated?: unknown };
type GithubBlobResult = { sha?: unknown };
type GithubBranchBase = { commitSha: string; treeSha: string };

export async function listGithubFolder(
  config: GithubDocumentsConfig,
  path: string,
  token: string | null,
): Promise<GithubDocumentEntry[]> {
  const response = await githubFetch(
    githubContentsApiUrl({
      owner: config.owner,
      repo: config.repo,
      path,
      ref: config.branch,
    }),
    { method: 'GET' },
    token,
  );
  const payload = (await response.json()) as GithubContentItem | GithubContentItem[];
  return (Array.isArray(payload) ? payload : [payload])
    .map((item) => githubEntryFromContent(config, item))
    .filter((entry): entry is GithubDocumentEntry => Boolean(entry))
    .sort(compareGithubEntries);
}

export async function uploadGithubPdfFile(input: {
  readonly config: GithubDocumentsConfig;
  readonly token: string;
  readonly uploadPath: string;
  readonly fileName: string;
  readonly file: File;
}): Promise<{ readonly htmlUrl: string; readonly cdnUrl: string; readonly sha: string }> {
  await assertPathDoesNotExist(input.config, input.uploadPath, input.token);

  const content = await fileToBase64(input.file);
  const uploadResponse = await githubFetch(
    githubContentsApiUrl({
      owner: input.config.owner,
      repo: input.config.repo,
      path: input.uploadPath,
    }),
    {
      method: 'PUT',
      body: JSON.stringify({
        message: `Upload ${input.fileName}`,
        content,
        branch: input.config.branch,
      }),
    },
    input.token,
  );
  const result = (await uploadResponse.json()) as GithubUploadResult;
  const htmlUrl = typeof result.content?.html_url === 'string'
    ? result.content.html_url
    : githubBlobUrl({
      owner: input.config.owner,
      repo: input.config.repo,
      branch: input.config.branch,
      path: input.uploadPath,
    });
  const sha = typeof result.content?.sha === 'string' ? result.content.sha : '';
  return {
    htmlUrl,
    cdnUrl: githubCdnUrl(htmlUrl, input.config.cdnUrl),
    sha,
  };
}

export async function createGithubFolder(input: {
  readonly config: GithubDocumentsConfig;
  readonly token: string;
  readonly folderPath: string;
  readonly gitkeepPath: string;
}): Promise<string> {
  await assertPathDoesNotExist(input.config, input.folderPath, input.token);
  return commitGithubTreeChanges({
    config: input.config,
    token: input.token,
    message: `Create folder ${input.folderPath}`,
    changes: [{ path: input.gitkeepPath, content: '' }],
  });
}

export async function renameGithubEntry(input: {
  readonly config: GithubDocumentsConfig;
  readonly token: string;
  readonly entryPath: string;
  readonly entryType: 'dir' | 'file';
  readonly nextPath: string;
}): Promise<string> {
  const base = await readGithubBranchBase(input.config, input.token);
  const currentTree = await readGithubRecursiveTree(input.config, input.token, base.treeSha);
  const plan = planGithubRenameTreeChanges({
    currentTree,
    entryPath: input.entryPath,
    entryType: input.entryType,
    nextPath: input.nextPath,
  });
  if (!plan.ok) throw new GithubDocumentsError(plan.error, plan.status);

  return commitGithubTreeChanges({
    config: input.config,
    token: input.token,
    base,
    message: `Rename ${input.entryPath} to ${input.nextPath}`,
    changes: plan.changes,
  });
}

export async function deleteGithubEntry(input: {
  readonly config: GithubDocumentsConfig;
  readonly token: string;
  readonly entryPath: string;
  readonly entryType: 'dir' | 'file';
}): Promise<string> {
  const base = await readGithubBranchBase(input.config, input.token);
  const currentTree = await readGithubRecursiveTree(input.config, input.token, base.treeSha);
  const plan = planGithubDeleteTreeChanges({
    currentTree,
    entryPath: input.entryPath,
    entryType: input.entryType,
  });
  if (!plan.ok) throw new GithubDocumentsError(plan.error, plan.status);

  return commitGithubTreeChanges({
    config: input.config,
    token: input.token,
    base,
    message: `Delete ${input.entryPath}`,
    changes: plan.changes,
  });
}

export async function assertPathDoesNotExist(
  config: GithubDocumentsConfig,
  path: string,
  token: string,
): Promise<void> {
  const response = await fetch(
    githubContentsApiUrl({
      owner: config.owner,
      repo: config.repo,
      path,
      ref: config.branch,
    }),
    {
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'user-agent': 'pdf-annotation-app',
        'x-github-api-version': GITHUB_API_VERSION,
      },
    },
  );

  if (response.status === 404) return;
  if (response.ok) {
    throw new GithubDocumentsError('A file with that name already exists in this folder.', 409);
  }

  const body = (await response.json().catch(() => null)) as { message?: unknown } | null;
  const message = typeof body?.message === 'string' ? body.message : `GitHub returned HTTP ${response.status}.`;
  throw new GithubDocumentsError(message, 502);
}

export async function assertGithubFolderExists(
  config: GithubDocumentsConfig,
  path: string,
  token: string,
): Promise<void> {
  if (!path) return;

  const response = await fetch(
    githubContentsApiUrl({
      owner: config.owner,
      repo: config.repo,
      path,
      ref: config.branch,
    }),
    {
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'user-agent': 'pdf-annotation-app',
        'x-github-api-version': GITHUB_API_VERSION,
      },
    },
  );
  if (response.status === 404) {
    throw new GithubDocumentsError('Choose an existing destination folder.');
  }
  if (!response.ok) {
    const errorBody = (await response.json().catch(() => null)) as { message?: unknown } | null;
    const message = typeof errorBody?.message === 'string'
      ? errorBody.message
      : `GitHub returned HTTP ${response.status}.`;
    throw new GithubDocumentsError(message, 502);
  }

  const body = await response.json().catch(() => null);
  if (!Array.isArray(body)) {
    throw new GithubDocumentsError('Choose an existing destination folder.');
  }
}

async function commitGithubTreeChanges(input: {
  readonly config: GithubDocumentsConfig;
  readonly token: string;
  readonly message: string;
  readonly changes: readonly GithubTreeChange[];
  readonly base?: GithubBranchBase;
}): Promise<string> {
  const resolvedBase = input.base ?? (await readGithubBranchBase(input.config, input.token));
  const tree = await Promise.all(
    input.changes.map(async (change) => {
      if (change.content === undefined) {
        return {
          path: change.path,
          mode: change.mode ?? '100644',
          type: change.type ?? 'blob',
          sha: change.sha ?? null,
        };
      }
      const blobSha = await createGithubBlob(input.config, input.token, change.content);
      return { path: change.path, mode: '100644', type: 'blob', sha: blobSha };
    }),
  );

  const treeResponse = await githubFetch(
    githubRepoApiUrl(input.config, '/git/trees'),
    { method: 'POST', body: JSON.stringify({ base_tree: resolvedBase.treeSha, tree }) },
    input.token,
  );
  const treeBody = (await treeResponse.json()) as GithubTreeResult;
  const treeSha = typeof treeBody.sha === 'string' ? treeBody.sha : '';
  if (!treeSha) throw new GithubDocumentsError('GitHub did not return a new tree SHA.', 502);

  const commitResponse = await githubFetch(
    githubRepoApiUrl(input.config, '/git/commits'),
    {
      method: 'POST',
      body: JSON.stringify({
        message: input.message,
        tree: treeSha,
        parents: [resolvedBase.commitSha],
      }),
    },
    input.token,
  );
  const commitBody = (await commitResponse.json()) as GithubCommitResult;
  const commitSha = typeof commitBody.sha === 'string' ? commitBody.sha : '';
  if (!commitSha) throw new GithubDocumentsError('GitHub did not return a new commit SHA.', 502);

  await githubFetch(
    githubRepoApiUrl(input.config, `/git/refs/heads/${encodeURIComponent(input.config.branch)}`),
    { method: 'PATCH', body: JSON.stringify({ sha: commitSha }) },
    input.token,
  );
  return commitSha;
}

async function readGithubBranchBase(
  config: GithubDocumentsConfig,
  token: string,
): Promise<GithubBranchBase> {
  const refResponse = await githubFetch(
    githubRepoApiUrl(config, `/git/ref/heads/${encodeURIComponent(config.branch)}`),
    { method: 'GET' },
    token,
  );
  const refBody = (await refResponse.json()) as GithubRefResult;
  const commitSha = typeof refBody.object?.sha === 'string' ? refBody.object.sha : '';
  if (!commitSha) throw new GithubDocumentsError('GitHub branch ref did not include a commit SHA.', 502);

  const commitResponse = await githubFetch(
    githubRepoApiUrl(config, `/git/commits/${encodeURIComponent(commitSha)}`),
    { method: 'GET' },
    token,
  );
  const commitBody = (await commitResponse.json()) as GithubCommitResult;
  const treeSha = typeof commitBody.tree?.sha === 'string' ? commitBody.tree.sha : '';
  if (!treeSha) throw new GithubDocumentsError('GitHub commit did not include a tree SHA.', 502);

  return { commitSha, treeSha };
}

async function readGithubRecursiveTree(
  config: GithubDocumentsConfig,
  token: string,
  treeSha: string,
): Promise<NormalizedGithubTreeItem[]> {
  const response = await githubFetch(
    `${githubRepoApiUrl(config, `/git/trees/${encodeURIComponent(treeSha)}`)}?recursive=1`,
    { method: 'GET' },
    token,
  );
  const body = (await response.json()) as GithubTreeResult;
  if (body.truncated === true) {
    throw new GithubDocumentsError('GitHub tree is too large to edit safely from this UI.', 409);
  }
  if (!Array.isArray(body.tree)) {
    throw new GithubDocumentsError('GitHub did not return a tree listing.', 502);
  }

  return body.tree
    .map((item) => normalizeGithubTreeItem(item as GithubTreeItemInput))
    .filter((item): item is NormalizedGithubTreeItem => Boolean(item));
}

async function createGithubBlob(
  config: GithubDocumentsConfig,
  token: string,
  content: string,
): Promise<string> {
  const response = await githubFetch(
    githubRepoApiUrl(config, '/git/blobs'),
    { method: 'POST', body: JSON.stringify({ content, encoding: 'utf-8' }) },
    token,
  );
  const body = (await response.json()) as GithubBlobResult;
  const sha = typeof body.sha === 'string' ? body.sha : '';
  if (!sha) throw new GithubDocumentsError('GitHub did not return a blob SHA.', 502);
  return sha;
}

async function githubFetch(url: string, init: RequestInit, token: string | null): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('accept', 'application/vnd.github+json');
  headers.set('content-type', 'application/json');
  headers.set('user-agent', 'pdf-annotation-app');
  headers.set('x-github-api-version', GITHUB_API_VERSION);
  if (token) headers.set('authorization', `Bearer ${token}`);

  const response = await fetch(url, { ...init, headers });
  if (response.ok) return response;

  const body = (await response.json().catch(() => null)) as { message?: unknown } | null;
  const message = typeof body?.message === 'string' ? body.message : `GitHub returned HTTP ${response.status}.`;
  throw new GithubDocumentsError(message, response.status === 404 ? 404 : 502);
}

async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;

  for (let index = 0; index < bytes.length; index += chunkSize) {
    const chunk = bytes.subarray(index, index + chunkSize);
    binary += String.fromCharCode(...chunk);
  }

  return btoa(binary);
}
