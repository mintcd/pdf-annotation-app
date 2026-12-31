import { arxivDoiForId, normalizeArxivId, normalizeDoi, type AcademicPaperQuery } from './identifiers.ts';

export type AcademicPaperBiblio = {
  readonly volume: string | null;
  readonly issue: string | null;
  readonly firstPage: string | null;
  readonly lastPage: string | null;
};

export type AcademicPaperSummary = {
  readonly id: string;
  readonly openalexUrl: string;
  readonly title: string;
  readonly authors: readonly string[];
  readonly year: number | null;
  readonly venue: string | null;
  readonly type: string | null;
  readonly doi: string | null;
  readonly doiUrl: string | null;
  readonly arxivId: string | null;
  readonly citedByCount: number;
  readonly referencedWorksCount: number;
  readonly isOpenAccess: boolean;
  readonly oaStatus: string | null;
  readonly pdfUrl: string | null;
  readonly landingPageUrl: string | null;
  readonly abstract: string | null;
  readonly biblio: AcademicPaperBiblio;
  readonly bibtex: string;
};

export type OpenAlexAttempt = {
  readonly url: string;
  readonly singleWork: boolean;
};

export const OPENALEX_API_BASE = 'https://api.openalex.org';

export const OPENALEX_SELECT_FIELDS = [
  'id',
  'doi',
  'title',
  'display_name',
  'publication_year',
  'type',
  'cited_by_count',
  'referenced_works_count',
  'authorships',
  'primary_location',
  'best_oa_location',
  'open_access',
  'abstract_inverted_index',
  'biblio',
  'ids',
].join(',');

function buildUrl(path: string, params: Record<string, string>, apiKey?: string): string {
  const url = new URL(path, OPENALEX_API_BASE);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  if (apiKey?.trim()) {
    url.searchParams.set('api_key', apiKey.trim());
  }
  return url.toString();
}

function stripFragmentAndTrailingSlash(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    parsed.hash = '';
    const text = parsed.toString();
    return text.endsWith('/') && parsed.pathname !== '/' ? text.slice(0, -1) : text;
  } catch {
    return rawUrl;
  }
}

export function buildOpenAlexRequestPlan(
  query: AcademicPaperQuery,
  apiKey?: string,
): readonly OpenAlexAttempt[] {
  const select = OPENALEX_SELECT_FIELDS;

  switch (query.kind) {
    case 'openalex':
      return [
        {
          url: buildUrl(`/works/${encodeURIComponent(query.openalexId)}`, { select }, apiKey),
          singleWork: true,
        },
      ];

    case 'doi':
      return [
        {
          url: buildUrl(
            '/works',
            { filter: `doi:https://doi.org/${query.doi}`, 'per-page': '1', select },
            apiKey,
          ),
          singleWork: false,
        },
      ];

    case 'arxiv':
      return [
        {
          url: buildUrl(
            '/works',
            { filter: `doi:https://doi.org/${query.doi}`, 'per-page': '1', select },
            apiKey,
          ),
          singleWork: false,
        },
        {
          url: buildUrl(
            '/works',
            {
              filter: `locations.landing_page_url:https://arxiv.org/abs/${query.arxivId}`,
              'per-page': '1',
              select,
            },
            apiKey,
          ),
          singleWork: false,
        },
        {
          url: buildUrl(
            '/works',
            { search: query.arxivId, 'per-page': '5', select },
            apiKey,
          ),
          singleWork: false,
        },
      ];

    case 'pmid':
      return [
        {
          url: buildUrl('/works', { filter: `pmid:${query.pmid}`, 'per-page': '1', select }, apiKey),
          singleWork: false,
        },
      ];

    case 'pmcid':
      return [
        {
          url: buildUrl('/works', { filter: `pmcid:${query.pmcid}`, 'per-page': '1', select }, apiKey),
          singleWork: false,
        },
      ];

    case 'url': {
      const normalized = stripFragmentAndTrailingSlash(query.url);
      const attempts: OpenAlexAttempt[] = [
        {
          url: buildUrl(
            '/works',
            { filter: `locations.landing_page_url:${normalized}`, 'per-page': '1', select },
            apiKey,
          ),
          singleWork: false,
        },
      ];
      if (/\.pdf(?:$|\?)/i.test(normalized)) {
        attempts.push({
          url: buildUrl(
            '/works',
            { filter: `locations.pdf_url:${normalized}`, 'per-page': '1', select },
            apiKey,
          ),
          singleWork: false,
        });
      }
      return attempts;
    }

    case 'citation': {
      const searchText = (query.titleHint || query.rawText).trim();
      if (!searchText) return [];
      const attempts: OpenAlexAttempt[] = [];
      if (query.yearHint) {
        attempts.push({
          url: buildUrl(
            '/works',
            {
              search: searchText,
              filter: `publication_year:${query.yearHint}`,
              'per-page': '5',
              select,
            },
            apiKey,
          ),
          singleWork: false,
        });
      }
      attempts.push({
        url: buildUrl('/works', { search: searchText, 'per-page': '5', select }, apiKey),
        singleWork: false,
      });
      return attempts;
    }
  }
}

export function reconstructAbstract(invertedIndex: unknown): string | null {
  if (!invertedIndex || typeof invertedIndex !== 'object' || Array.isArray(invertedIndex)) {
    return null;
  }

  const pairs: [number, string][] = [];
  for (const [word, positions] of Object.entries(invertedIndex as Record<string, unknown>)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (typeof pos === 'number' && Number.isInteger(pos) && pos >= 0) {
        pairs.push([pos, word]);
      }
    }
  }
  if (pairs.length === 0) return null;

  pairs.sort((left, right) => left[0] - right[0]);
  const text = pairs.map(([, word]) => word).join(' ').replace(/\s+/g, ' ').trim();
  return text || null;
}

function tokenizeForMatch(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((token) => token.length >= 3),
  );
}

type RawWorkRecord = Record<string, unknown>;

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function readNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readObject(value: unknown): RawWorkRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as RawWorkRecord)
    : null;
}

function extractArxivIdFromWork(work: RawWorkRecord): string | null {
  const doi = readString(work.doi);
  if (doi) {
    const match = /10\.48550\/arxiv\.(.+)$/i.exec(doi);
    if (match) {
      const id = normalizeArxivId(match[1]);
      if (id) return id;
    }
  }

  const locations = [readObject(work.best_oa_location), readObject(work.primary_location)];
  for (const location of locations) {
    const landing = readString(location?.landing_page_url);
    const pdf = readString(location?.pdf_url);
    for (const candidate of [landing, pdf]) {
      if (!candidate) continue;
      const match = /arxiv\.org\/(?:abs|pdf|html)\/([^?#]+)/i.exec(candidate);
      if (match) {
        const id = normalizeArxivId(match[1].replace(/\/+$/, ''));
        if (id) return id;
      }
    }
  }
  return null;
}

export function selectBestOpenAlexWork(
  works: readonly unknown[],
  query: AcademicPaperQuery,
): unknown | null {
  const valid = works.map(readObject).filter((work): work is RawWorkRecord => work !== null);
  if (valid.length === 0) return null;

  if (query.kind !== 'citation' && query.kind !== 'arxiv') {
    return valid[0];
  }

  if (query.kind === 'arxiv') {
    const exact = valid.find((work) => {
      const doi = normalizeDoi(readString(work.doi) ?? '');
      if (doi?.toLowerCase() === arxivDoiForId(query.arxivId).toLowerCase()) return true;
      return extractArxivIdFromWork(work)?.toLowerCase() === query.arxivId.toLowerCase();
    });
    return exact ?? null;
  }

  const queryTokens = tokenizeForMatch(query.titleHint || query.rawText);
  if (queryTokens.size === 0) return valid[0];

  let bestWork: RawWorkRecord | null = null;
  let bestScore = -1;

  for (const work of valid) {
    const title = readString(work.title) ?? readString(work.display_name) ?? '';
    const titleTokens = tokenizeForMatch(title);
    if (titleTokens.size === 0) continue;

    let overlap = 0;
    for (const token of titleTokens) {
      if (queryTokens.has(token)) overlap += 1;
    }
    const precision = overlap / titleTokens.size;
    const recall = overlap / queryTokens.size;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

    let score = f1;
    const pubYear = readNumber(work.publication_year);
    if (query.yearHint && pubYear) {
      if (pubYear === query.yearHint) score += 0.2;
      else if (Math.abs(pubYear - query.yearHint) === 1) score += 0.08;
      else if (Math.abs(pubYear - query.yearHint) > 3) score -= 0.15;
    }

    if (query.authorHint && Array.isArray(work.authorships)) {
      const targetAuthor = query.authorHint.toLowerCase();
      const authorMatch = work.authorships.some((entry) => {
        const authorName = readString(readObject(readObject(entry)?.author)?.display_name);
        return Boolean(authorName?.toLowerCase().includes(targetAuthor));
      });
      if (authorMatch) score += 0.18;
    }

    // Require meaningful title overlap so unrelated search results are rejected cleanly.
    if (f1 >= 0.42 && score > bestScore) {
      bestScore = score;
      bestWork = work;
    }
  }

  return bestWork;
}

function escapeBibtex(value: string): string {
  return value.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
}

export function formatPaperBibtex(paper: Omit<AcademicPaperSummary, 'bibtex'>): string {
  const firstAuthor = paper.authors[0] ?? 'paper';
  const surname = firstAuthor
    .trim()
    .split(/\s+/)
    .at(-1)
    ?.toLowerCase()
    .replace(/[^a-z0-9]/g, '') || 'paper';
  const firstTitleWord = paper.title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .find((word) => word.length >= 3 && !['the', 'and', 'for', 'with', 'from'].includes(word))
    ?? 'work';
  const citeKey = `${surname}${paper.year ?? ''}${firstTitleWord}`;
  const entryType = paper.type === 'proceedings-article'
    ? 'inproceedings'
    : paper.venue
      ? 'article'
      : 'misc';

  const fields: [string, string][] = [
    ['title', `{${escapeBibtex(paper.title)}}`],
  ];
  if (paper.authors.length > 0) {
    fields.push(['author', `{${paper.authors.map(escapeBibtex).join(' and ')}}`]);
  }
  if (paper.year) {
    fields.push(['year', `${paper.year}`]);
  }
  if (paper.venue) {
    fields.push([entryType === 'inproceedings' ? 'booktitle' : 'journal', `{${escapeBibtex(paper.venue)}}`]);
  }
  if (paper.biblio.volume) {
    fields.push(['volume', `{${escapeBibtex(paper.biblio.volume)}}`]);
  }
  if (paper.biblio.issue) {
    fields.push(['number', `{${escapeBibtex(paper.biblio.issue)}}`]);
  }
  if (paper.biblio.firstPage) {
    const pages = paper.biblio.lastPage && paper.biblio.lastPage !== paper.biblio.firstPage
      ? `${paper.biblio.firstPage}--${paper.biblio.lastPage}`
      : paper.biblio.firstPage;
    fields.push(['pages', `{${escapeBibtex(pages)}}`]);
  }
  if (paper.doi) {
    fields.push(['doi', `{${paper.doi}}`]);
  }
  const link = paper.doiUrl ?? paper.landingPageUrl ?? paper.openalexUrl;
  if (link) {
    fields.push(['url', `{${link}}`]);
  }

  const body = fields.map(([key, value]) => `  ${key} = ${value}`).join(',\n');
  return `@${entryType}{${citeKey},\n${body}\n}`;
}

function safeHttpUrl(value: unknown): string | null {
  const str = readString(value);
  if (!str) return null;
  try {
    const parsed = new URL(str);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

export function normalizeOpenAlexWork(raw: unknown): AcademicPaperSummary | null {
  const work = readObject(raw);
  if (!work) return null;

  const rawId = readString(work.id);
  const title = readString(work.title) ?? readString(work.display_name);
  if (!rawId || !title) return null;

  const shortId = rawId.replace(/^https?:\/\/openalex\.org\//i, '');
  const openalexUrl = rawId.startsWith('http') ? rawId : `https://openalex.org/${shortId}`;

  const authors: string[] = [];
  if (Array.isArray(work.authorships)) {
    for (const authorship of work.authorships) {
      const name = readString(readObject(readObject(authorship)?.author)?.display_name);
      if (name) authors.push(name);
    }
  }

  const primaryLocation = readObject(work.primary_location);
  const bestOaLocation = readObject(work.best_oa_location);
  const openAccess = readObject(work.open_access);
  const biblioRaw = readObject(work.biblio);

  const venue =
    readString(readObject(primaryLocation?.source)?.display_name)
    ?? readString(readObject(bestOaLocation?.source)?.display_name)
    ?? null;

  const doi = normalizeDoi(readString(work.doi) ?? '');
  const doiUrl = doi ? `https://doi.org/${doi}` : null;
  const arxivId = extractArxivIdFromWork(work);

  const directPdfUrl =
    safeHttpUrl(bestOaLocation?.pdf_url)
    ?? safeHttpUrl(primaryLocation?.pdf_url)
    ?? (safeHttpUrl(openAccess?.oa_url)?.match(/\.pdf(?:$|\?)/i) ? safeHttpUrl(openAccess?.oa_url) : null)
    ?? (arxivId ? `https://arxiv.org/pdf/${arxivId}.pdf` : null);

  const landingPageUrl =
    safeHttpUrl(primaryLocation?.landing_page_url)
    ?? safeHttpUrl(bestOaLocation?.landing_page_url)
    ?? doiUrl
    ?? openalexUrl;

  const base: Omit<AcademicPaperSummary, 'bibtex'> = {
    id: shortId,
    openalexUrl,
    title,
    authors,
    year: readNumber(work.publication_year),
    venue,
    type: readString(work.type),
    doi,
    doiUrl,
    arxivId,
    citedByCount: Math.max(0, Math.trunc(readNumber(work.cited_by_count) ?? 0)),
    referencedWorksCount: Math.max(0, Math.trunc(readNumber(work.referenced_works_count) ?? 0)),
    isOpenAccess: Boolean(openAccess?.is_oa || directPdfUrl),
    oaStatus: readString(openAccess?.oa_status),
    pdfUrl: directPdfUrl,
    landingPageUrl,
    abstract: reconstructAbstract(work.abstract_inverted_index),
    biblio: {
      volume: readString(biblioRaw?.volume),
      issue: readString(biblioRaw?.issue),
      firstPage: readString(biblioRaw?.first_page),
      lastPage: readString(biblioRaw?.last_page),
    },
  };

  return {
    ...base,
    bibtex: formatPaperBibtex(base),
  };
}
