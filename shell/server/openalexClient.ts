import type { AcademicPaperQuery } from '../../core/academic/identifiers.ts';
import {
  buildOpenAlexRequestPlan,
  normalizeOpenAlexWork,
  selectBestOpenAlexWork,
  type AcademicPaperSummary,
} from '../../core/academic/openalex.ts';

const OPENALEX_TIMEOUT_MS = 10_000;
const CACHE_MAX_ENTRIES = 200;
const CACHE_TTL_MS = 15 * 60_000;

type CacheEntry = {
  readonly expiresAt: number;
  readonly result: AcademicPaperLookupResult;
};

export type AcademicPaperLookupResult = {
  readonly found: boolean;
  readonly paper: AcademicPaperSummary | null;
};

const lookupCache = new Map<string, CacheEntry>();

function cacheKeyForQuery(query: AcademicPaperQuery): string {
  switch (query.kind) {
    case 'doi':
      return `doi:${query.doi.toLowerCase()}`;
    case 'arxiv':
      return `arxiv:${query.arxivId.toLowerCase()}`;
    case 'pmid':
      return `pmid:${query.pmid}`;
    case 'pmcid':
      return `pmcid:${query.pmcid.toUpperCase()}`;
    case 'openalex':
      return `openalex:${query.openalexId.toUpperCase()}`;
    case 'url':
      return `url:${query.url}`;
    case 'citation':
      return `citation:${query.yearHint ?? ''}:${(query.titleHint || query.rawText).toLowerCase()}`;
  }
}

function readCached(key: string, nowMs: number): AcademicPaperLookupResult | null {
  const entry = lookupCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= nowMs) {
    lookupCache.delete(key);
    return null;
  }
  return entry.result;
}

function writeCached(key: string, result: AcademicPaperLookupResult, nowMs: number): void {
  if (lookupCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = lookupCache.keys().next().value;
    if (oldestKey !== undefined) lookupCache.delete(oldestKey);
  }
  lookupCache.set(key, { expiresAt: nowMs + CACHE_TTL_MS, result });
}

export async function lookupAcademicPaperOnOpenAlex(
  query: AcademicPaperQuery,
  options: {
    readonly apiKey?: string;
    readonly fetchImpl?: typeof fetch;
    readonly skipCache?: boolean;
  } = {},
): Promise<AcademicPaperLookupResult> {
  const nowMs = Date.now();
  const key = cacheKeyForQuery(query);
  if (!options.skipCache) {
    const cached = readCached(key, nowMs);
    if (cached) return cached;
  }

  const attempts = buildOpenAlexRequestPlan(query, options.apiKey);
  const fetchFn = options.fetchImpl ?? fetch;

  for (const attempt of attempts) {
    const response = await fetchFn(attempt.url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'PDF-Annotation-Studio/1.0 (https://openalex.org)',
      },
      signal: AbortSignal.timeout(OPENALEX_TIMEOUT_MS),
    });

    if (response.status === 404) {
      continue;
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error(`OpenAlex authentication failed (HTTP ${response.status}).`);
    }
    if (response.status === 429) {
      throw new Error('OpenAlex rate limit reached. Try again in a moment.');
    }
    if (!response.ok) {
      throw new Error(`OpenAlex returned HTTP ${response.status}.`);
    }

    const body = (await response.json().catch(() => null)) as
      | { results?: unknown[] }
      | Record<string, unknown>
      | null;
    if (!body || typeof body !== 'object') continue;

    const candidates = attempt.singleWork
      ? [body]
      : Array.isArray((body as { results?: unknown[] }).results)
        ? ((body as { results: unknown[] }).results)
        : [];

    const matched = selectBestOpenAlexWork(candidates, query);
    if (!matched) continue;

    const paper = normalizeOpenAlexWork(matched);
    if (paper) {
      const found: AcademicPaperLookupResult = { found: true, paper };
      if (!options.skipCache) writeCached(key, found, nowMs);
      return found;
    }
  }

  const notFound: AcademicPaperLookupResult = { found: false, paper: null };
  if (!options.skipCache) writeCached(key, notFound, nowMs);
  return notFound;
}
