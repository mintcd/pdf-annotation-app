import {
  MAX_GITHUB_UPLOAD_BYTES,
  assertDirectGithubChild,
  githubPathName,
  joinGithubPath,
  normalizeGithubPath,
  readGithubEntryType,
  resolveGithubDocumentsConfig,
  safeGithubFolderName,
  safeGithubPdfFileName,
  trimEnvString,
  type GithubDocumentsConfig,
} from '../../../../core/github/documents.ts';
import { getEnv, type Env } from '../../../../shell/server/env.ts';
import {
  GithubDocumentsError,
  assertGithubFolderExists,
  assertPathDoesNotExist,
  createGithubFolder,
  deleteGithubEntry,
  listGithubFolder,
  renameGithubEntry,
  uploadGithubPdfFile,
} from '../../../../shell/server/githubApi.ts';
import { readTrustedSession } from '../../../../shell/server/session.ts';

export const runtime = 'edge';

type GithubDocumentsActionRequest = {
  action?: unknown;
  path?: unknown;
  entryPath?: unknown;
  entryType?: unknown;
  targetPath?: unknown;
  name?: unknown;
};

export async function GET(request: Request): Promise<Response> {
  try {
    const env = getEnv();
    await assertAuthorized(request, env);

    const config = resolveGithubDocumentsConfig(env);
    const requestUrl = new URL(request.url);
    const path = normalizeGithubPath(requestUrl.searchParams.get('path') ?? '');
    const token = githubDocumentsToken(env);
    const entries = await listGithubFolder(config, path, token);

    return Response.json({ config, path, entries }, {
      headers: { 'cache-control': 'no-store' },
    });
  } catch (error) {
    return githubDocumentsErrorResponse(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const env = getEnv();
    await assertAuthorized(request, env);

    const config = resolveGithubDocumentsConfig(env);
    const token = githubDocumentsToken(env);
    if (!token) {
      throw new GithubDocumentsError('Set GITHUB_DOCUMENTS_TOKEN to enable GitHub uploads.', 503);
    }

    const contentType = request.headers.get('content-type') ?? '';
    if (contentType.toLowerCase().includes('application/json')) {
      return await handleGithubDocumentsAction(request, config, token);
    }

    const formData = await request.formData();
    const file = uploadedFile(formData.get('file'));
    if (!file) throw new GithubDocumentsError('Choose a PDF to upload.');
    if (file.size <= 0) throw new GithubDocumentsError('Choose a non-empty PDF.');
    if (file.size > MAX_GITHUB_UPLOAD_BYTES) {
      throw new GithubDocumentsError('GitHub uploads are limited to PDFs up to 100 MB.');
    }

    const fileName = safeGithubPdfFileName(file.name);
    if (!fileName.toLowerCase().endsWith('.pdf')) {
      throw new GithubDocumentsError('Only PDF uploads are supported.');
    }

    const folder = stringValue(formData.get('path'));
    const uploadPath = joinGithubPath(folder, fileName);
    const uploaded = await uploadGithubPdfFile({
      config,
      token,
      uploadPath,
      fileName,
      file,
    });

    return Response.json(
      {
        config,
        name: fileName,
        path: uploadPath,
        htmlUrl: uploaded.htmlUrl,
        cdnUrl: uploaded.cdnUrl,
        sha: uploaded.sha,
      },
      {
        status: 201,
        headers: { 'cache-control': 'no-store' },
      },
    );
  } catch (error) {
    return githubDocumentsErrorResponse(error);
  }
}

async function handleGithubDocumentsAction(
  request: Request,
  config: GithubDocumentsConfig,
  token: string,
): Promise<Response> {
  const body = (await request.json().catch(() => null)) as GithubDocumentsActionRequest | null;
  if (!body || typeof body !== 'object') {
    throw new GithubDocumentsError('Invalid GitHub storage action.');
  }

  const action = typeof body.action === 'string' ? body.action : '';
  const parentPath = normalizeGithubPath(typeof body.path === 'string' ? body.path : '');

  if (action === 'create-folder') {
    const name = safeGithubFolderName(typeof body.name === 'string' ? body.name : '');
    const folderPath = joinGithubPath(parentPath, name);
    const commitSha = await createGithubFolder({
      config,
      token,
      folderPath,
      gitkeepPath: joinGithubPath(folderPath, '.gitkeep'),
    });
    return Response.json(
      { config, action, path: folderPath, parentPath, commitSha },
      { status: 201, headers: { 'cache-control': 'no-store' } },
    );
  }

  if (action === 'rename') {
    const entryPath = normalizeGithubPath(typeof body.entryPath === 'string' ? body.entryPath : '');
    const entryType = readGithubEntryType(body.entryType);
    assertDirectGithubChild(parentPath, entryPath);
    const name = entryType === 'file'
      ? safeGithubPdfFileName(typeof body.name === 'string' ? body.name : '')
      : safeGithubFolderName(typeof body.name === 'string' ? body.name : '');
    const nextPath = joinGithubPath(parentPath, name);
    if (nextPath === entryPath) {
      throw new GithubDocumentsError('Enter a different name.');
    }
    await assertPathDoesNotExist(config, nextPath, token);
    const commitSha = await renameGithubEntry({ config, token, entryPath, entryType, nextPath });
    return Response.json(
      { config, action, path: nextPath, parentPath, commitSha },
      { headers: { 'cache-control': 'no-store' } },
    );
  }

  if (action === 'move') {
    const entryPath = normalizeGithubPath(typeof body.entryPath === 'string' ? body.entryPath : '');
    const entryType = readGithubEntryType(body.entryType);
    assertDirectGithubChild(parentPath, entryPath);
    if (entryType !== 'file') {
      throw new GithubDocumentsError('Only files can be moved from this view.');
    }
    const targetPath = normalizeGithubPath(typeof body.targetPath === 'string' ? body.targetPath : '');
    const fileName = githubPathName(entryPath);
    if (!fileName) throw new GithubDocumentsError('Choose a GitHub file.');
    const nextPath = joinGithubPath(targetPath, fileName);
    if (nextPath === entryPath) {
      throw new GithubDocumentsError('Choose a different destination folder.');
    }
    await assertGithubFolderExists(config, targetPath, token);
    await assertPathDoesNotExist(config, nextPath, token);
    const commitSha = await renameGithubEntry({ config, token, entryPath, entryType, nextPath });
    return Response.json(
      { config, action, path: nextPath, parentPath, commitSha },
      { headers: { 'cache-control': 'no-store' } },
    );
  }

  if (action === 'delete') {
    const entryPath = normalizeGithubPath(typeof body.entryPath === 'string' ? body.entryPath : '');
    const entryType = readGithubEntryType(body.entryType);
    assertDirectGithubChild(parentPath, entryPath);
    const commitSha = await deleteGithubEntry({ config, token, entryPath, entryType });
    return Response.json(
      { config, action, path: entryPath, parentPath, commitSha },
      { headers: { 'cache-control': 'no-store' } },
    );
  }

  throw new GithubDocumentsError('Unsupported GitHub storage action.');
}

function githubDocumentsToken(env: Env): string | null {
  const token = trimEnvString(env.GITHUB_DOCUMENTS_TOKEN, '');
  return token || null;
}

async function assertAuthorized(request: Request, env: Env): Promise<void> {
  const session = await readTrustedSession(request, env.DB);
  if (!session.authenticated) {
    throw new GithubDocumentsError('Sign in to use GitHub storage.', 401);
  }

  const allowedUserId = trimEnvString(env.GITHUB_DOCUMENTS_ALLOWED_USER_ID, '');
  if (allowedUserId && allowedUserId !== session.userId) {
    throw new GithubDocumentsError('This account is not allowed to use GitHub storage.', 403);
  }
}

function uploadedFile(value: FormDataEntryValue | null): File | null {
  if (value && typeof value === 'object' && 'arrayBuffer' in value && 'name' in value && 'size' in value) {
    return value as File;
  }
  return null;
}

function stringValue(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value : '';
}

function githubDocumentsErrorResponse(error: unknown): Response {
  if (error instanceof GithubDocumentsError) {
    return Response.json(
      { error: error.message },
      { status: error.status, headers: { 'cache-control': 'no-store' } },
    );
  }
  if (error instanceof Error && (
    error.message.includes('GitHub')
    || error.message.includes('Enter a valid')
    || error.message.includes('Only direct children')
    || error.message.includes('Choose a GitHub')
  )) {
    return Response.json(
      { error: error.message },
      { status: 400, headers: { 'cache-control': 'no-store' } },
    );
  }

  console.error('GitHub documents request failed', error);
  return Response.json(
    { error: 'GitHub storage is unavailable.' },
    { status: 500, headers: { 'cache-control': 'no-store' } },
  );
}
