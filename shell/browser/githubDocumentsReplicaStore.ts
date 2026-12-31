import {
  GITHUB_DOCUMENTS_REPLICA_KEY,
  normalizeGithubDocumentsReplica,
  type GithubDocumentsReplica,
} from '../../core/github/replica.ts';

export function readGithubDocumentsReplica(): GithubDocumentsReplica | null {
  if (typeof window === 'undefined') return null;

  try {
    const raw = window.localStorage.getItem(GITHUB_DOCUMENTS_REPLICA_KEY);
    if (!raw) return null;
    return normalizeGithubDocumentsReplica(JSON.parse(raw));
  } catch (error) {
    console.warn('Failed to read GitHub documents replica', error);
    return null;
  }
}

export function writeGithubDocumentsReplica(replica: GithubDocumentsReplica): void {
  if (typeof window === 'undefined') return;

  try {
    window.localStorage.setItem(GITHUB_DOCUMENTS_REPLICA_KEY, JSON.stringify(replica));
  } catch (error) {
    console.warn('Failed to write GitHub documents replica', error);
  }
}
