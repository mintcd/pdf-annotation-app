import type {
  GithubDocumentEntry,
  GithubDocumentsConfig,
  GithubDocumentsListResponse,
} from './documents.ts';

export const GITHUB_DOCUMENTS_REPLICA_KEY = 'pdf-annotation:github-documents-replica:v1';
export const GITHUB_DOCUMENTS_REPLICA_VERSION = 1;
const EPOCH_ISO = '1970-01-01T00:00:00.000Z';

export type GithubDocumentsFolderSnapshot = {
  readonly path: string;
  readonly entries: GithubDocumentEntry[];
  readonly fetchedAt: string;
};

export type GithubDocumentsReplica = {
  readonly version: 1;
  readonly config: GithubDocumentsConfig | null;
  readonly folders: Record<string, GithubDocumentsFolderSnapshot>;
  readonly updatedAt: string;
};

export function createEmptyGithubDocumentsReplica(): GithubDocumentsReplica {
  return {
    version: GITHUB_DOCUMENTS_REPLICA_VERSION,
    config: null,
    folders: {},
    updatedAt: EPOCH_ISO,
  };
}

export function folderSnapshotFromGithubReplica(
  replica: GithubDocumentsReplica | null,
  path: string,
): GithubDocumentsFolderSnapshot | null {
  return replica?.folders[normalizeReplicaPath(path)] ?? null;
}

export function mergeGithubDocumentsFetch(
  current: GithubDocumentsReplica | null,
  response: GithubDocumentsListResponse,
  now: string,
): GithubDocumentsReplica {
  const path = normalizeReplicaPath(response.path);
  const base = current && sameGithubDocumentsConfig(current.config, response.config)
    ? current
    : createEmptyGithubDocumentsReplica();

  return {
    version: GITHUB_DOCUMENTS_REPLICA_VERSION,
    config: response.config,
    folders: {
      ...base.folders,
      [path]: {
        path,
        entries: response.entries,
        fetchedAt: now,
      },
    },
    updatedAt: now,
  };
}

export function clearGithubDocumentsReplicaFolders(
  current: GithubDocumentsReplica | null,
  now: string,
): GithubDocumentsReplica | null {
  if (!current) return null;

  return {
    ...current,
    folders: {},
    updatedAt: now,
  };
}

export function normalizeGithubDocumentsReplica(value: unknown): GithubDocumentsReplica | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Partial<GithubDocumentsReplica>;
  if (record.version !== GITHUB_DOCUMENTS_REPLICA_VERSION) return null;
  if (!record.folders || typeof record.folders !== 'object') return null;

  const folders: Record<string, GithubDocumentsFolderSnapshot> = {};
  for (const [path, snapshot] of Object.entries(record.folders)) {
    if (!snapshot || typeof snapshot !== 'object') continue;
    const folder = snapshot as Partial<GithubDocumentsFolderSnapshot>;
    if (!Array.isArray(folder.entries)) continue;
    folders[normalizeReplicaPath(path)] = {
      path: normalizeReplicaPath(folder.path ?? path),
      entries: folder.entries.filter(isGithubDocumentEntry),
      fetchedAt: typeof folder.fetchedAt === 'string' ? folder.fetchedAt : EPOCH_ISO,
    };
  }

  return {
    version: GITHUB_DOCUMENTS_REPLICA_VERSION,
    config: isGithubDocumentsConfig(record.config) ? record.config : null,
    folders,
    updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : EPOCH_ISO,
  };
}

function normalizeReplicaPath(value: string): string {
  return value.split('/').filter(Boolean).join('/');
}

function sameGithubDocumentsConfig(
  left: GithubDocumentsConfig | null,
  right: GithubDocumentsConfig | null,
): boolean {
  if (!left || !right) return false;
  return left.owner === right.owner
    && left.repo === right.repo
    && left.branch === right.branch
    && left.cdnUrl === right.cdnUrl;
}

function isGithubDocumentsConfig(value: unknown): value is GithubDocumentsConfig {
  if (!value || typeof value !== 'object') return false;
  const config = value as Partial<GithubDocumentsConfig>;
  return typeof config.owner === 'string'
    && typeof config.repo === 'string'
    && typeof config.branch === 'string'
    && typeof config.cdnUrl === 'string'
    && typeof config.canUpload === 'boolean';
}

function isGithubDocumentEntry(value: unknown): value is GithubDocumentEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<GithubDocumentEntry>;
  return (entry.type === 'dir' || entry.type === 'file')
    && typeof entry.name === 'string'
    && typeof entry.path === 'string'
    && typeof entry.sha === 'string'
    && typeof entry.isPdf === 'boolean';
}
