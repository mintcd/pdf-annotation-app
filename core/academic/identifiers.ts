export type AcademicPaperQuery =
  | { readonly kind: 'doi'; readonly doi: string; readonly sourceUrl?: string }
  | { readonly kind: 'arxiv'; readonly arxivId: string; readonly doi: string; readonly sourceUrl?: string }
  | { readonly kind: 'pmid'; readonly pmid: string; readonly sourceUrl?: string }
  | { readonly kind: 'pmcid'; readonly pmcid: string; readonly sourceUrl?: string }
  | { readonly kind: 'openalex'; readonly openalexId: string; readonly sourceUrl?: string }
  | { readonly kind: 'url'; readonly url: string }
  | {
      readonly kind: 'citation';
      readonly rawText: string;
      readonly titleHint?: string;
      readonly yearHint?: number;
      readonly authorHint?: string;
      readonly sourceUrl?: string;
    };

const DOI_PATTERN = /\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/;
const MODERN_ARXIV_ID_PATTERN = /(\d{4}\.\d{4,5})(?:v\d+)?/i;
const LEGACY_ARXIV_ID_PATTERN = /([a-z-]+(?:\.[a-z-]+)?\/\d{7})(?:v\d+)?/i;
const INLINE_ARXIV_PATTERN = /\barXiv\s*:\s*(\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z-]+)?\/\d{7})(?:v\d+)?/i;
const OPENALEX_WORK_ID_PATTERN = /\b(W\d{4,})\b/i;

function trimTrailingDoiPunctuation(raw: string): string {
  let cleaned = raw.trim();
  while (/[.,;:!?'"\]]$/.test(cleaned)) {
    cleaned = cleaned.slice(0, -1);
  }
  while (cleaned.endsWith(')')) {
    const opens = (cleaned.match(/\(/g) ?? []).length;
    const closes = (cleaned.match(/\)/g) ?? []).length;
    if (closes > opens) cleaned = cleaned.slice(0, -1);
    else break;
  }
  return cleaned;
}

export function normalizeDoi(raw: string): string | null {
  let value = raw.trim();
  value = value.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '');
  value = value.replace(/^doi:\s*/i, '');
  try {
    value = decodeURIComponent(value);
  } catch {
    // Keep original string if percent-encoding is partial.
  }
  const match = DOI_PATTERN.exec(value);
  if (!match) return null;
  const cleaned = trimTrailingDoiPunctuation(match[1]);
  return cleaned.length > 7 ? cleaned : null;
}

export function normalizeArxivId(raw: string): string | null {
  const cleaned = raw.trim().replace(/\.pdf$/i, '').replace(/v\d+$/i, '');
  const modern = MODERN_ARXIV_ID_PATTERN.exec(cleaned);
  if (modern && modern[0].toLowerCase() === cleaned.toLowerCase()) {
    return modern[1];
  }
  const legacy = LEGACY_ARXIV_ID_PATTERN.exec(cleaned);
  if (legacy && legacy[0].toLowerCase() === cleaned.toLowerCase()) {
    return legacy[1].toLowerCase();
  }
  return null;
}

export function arxivDoiForId(arxivId: string): string {
  return `10.48550/arXiv.${arxivId}`;
}

export function extractAcademicQueryFromHref(rawHref: string): AcademicPaperQuery | null {
  const trimmed = rawHref.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const sourceUrl = parsed.href;

  // 1. Direct DOI hosts (doi.org, dx.doi.org)
  if (host === 'doi.org' || host === 'dx.doi.org') {
    const doi = normalizeDoi(parsed.pathname.replace(/^\/+/, ''));
    if (doi) {
      const arxivMatch = /^10\.48550\/arxiv\.(.+)$/i.exec(doi);
      if (arxivMatch) {
        const arxivId = normalizeArxivId(arxivMatch[1]);
        if (arxivId) return { kind: 'arxiv', arxivId, doi: arxivDoiForId(arxivId), sourceUrl };
      }
      return { kind: 'doi', doi, sourceUrl };
    }
  }

  // 2. arXiv links (abs, pdf, html, src)
  if (host === 'arxiv.org' || host.endsWith('.arxiv.org')) {
    const pathMatch = /^\/(?:abs|pdf|html|e-print|format)\/([^?#]+)/i.exec(parsed.pathname);
    if (pathMatch) {
      const arxivId = normalizeArxivId(decodeURIComponent(pathMatch[1]).replace(/\/+$/, ''));
      if (arxivId) {
        return { kind: 'arxiv', arxivId, doi: arxivDoiForId(arxivId), sourceUrl };
      }
    }
  }

  // 3. PubMed & PMC
  if (host === 'pubmed.ncbi.nlm.nih.gov' || host === 'ncbi.nlm.nih.gov') {
    const pmidMatch = /^\/(?:pubmed\/)?(\d{5,10})\/?$/i.exec(parsed.pathname);
    if (pmidMatch) {
      return { kind: 'pmid', pmid: pmidMatch[1], sourceUrl };
    }
    const pmcMatch = /^\/pmc\/articles\/(PMC\d+)\b/i.exec(parsed.pathname);
    if (pmcMatch) {
      return { kind: 'pmcid', pmcid: pmcMatch[1].toUpperCase(), sourceUrl };
    }
  }
  if (host === 'pmc.ncbi.nlm.nih.gov') {
    const pmcMatch = /^\/articles\/(PMC\d+)\b/i.exec(parsed.pathname);
    if (pmcMatch) {
      return { kind: 'pmcid', pmcid: pmcMatch[1].toUpperCase(), sourceUrl };
    }
  }

  // 4. OpenAlex direct work URLs
  if (host === 'openalex.org' || host === 'api.openalex.org') {
    const workMatch = /\/(?:works\/)?(W\d{4,})\b/i.exec(parsed.pathname);
    if (workMatch) {
      return { kind: 'openalex', openalexId: workMatch[1].toUpperCase(), sourceUrl };
    }
  }

  // 5. Embedded DOI in publisher paths or query strings (ACM, Springer, Wiley, IEEE, etc.)
  const decodedPath = (() => {
    try {
      return decodeURIComponent(parsed.pathname);
    } catch {
      return parsed.pathname;
    }
  })();
  const pathDoi = normalizeDoi(decodedPath);
  if (pathDoi) {
    const arxivMatch = /^10\.48550\/arxiv\.(.+)$/i.exec(pathDoi);
    if (arxivMatch) {
      const arxivId = normalizeArxivId(arxivMatch[1]);
      if (arxivId) return { kind: 'arxiv', arxivId, doi: arxivDoiForId(arxivId), sourceUrl };
    }
    return { kind: 'doi', doi: pathDoi, sourceUrl };
  }

  for (const [, value] of parsed.searchParams) {
    const paramDoi = normalizeDoi(value);
    if (paramDoi) return { kind: 'doi', doi: paramDoi, sourceUrl };
  }

  return { kind: 'url', url: sourceUrl };
}

function stripLeadingCitationNumber(text: string): string {
  return text
    .replace(/^\s*(?:\[\s*[A-Za-z0-9,.\-+/\s]{1,20}\s*\]|\(\s*\d{1,4}\s*\)|\d{1,4}[.)])\s+/, '')
    .trim();
}

function extractYearHint(text: string): number | undefined {
  const matches = Array.from(text.matchAll(/\b(19\d{2}|20[0-3]\d)\b/g));
  if (matches.length === 0) return undefined;
  // Prefer a parenthesized year like "(2017)" if present, otherwise the last reasonable year.
  for (const match of matches) {
    const index = match.index ?? 0;
    const before = text[index - 1];
    const after = text[index + 4];
    if (before === '(' && (after === ')' || after === 'a' || after === 'b')) {
      return Number(match[1]);
    }
  }
  return Number(matches[matches.length - 1][1]);
}

function extractAuthorHint(cleaned: string): string | undefined {
  // Handle "Vaswani, A., ..." (surname before comma)
  const surnameFirst = /^([A-Za-z][A-Za-z'-]{1,40}),/.exec(cleaned);
  if (surnameFirst) return surnameFirst[1];

  // Strip single-letter initials ("A.", "J.-P.") before splitting on periods/commas
  const withoutInitials = cleaned.replace(/\b[A-Z]\.(?:-[A-Z]\.)*/g, ' ');
  const firstSegment = withoutInitials.split(/(?:[.,;:(]|\band\b|\bet\s+al\b)/i)[0]?.trim() ?? '';
  if (!firstSegment || firstSegment.length > 60) return undefined;
  const words = firstSegment
    .split(/\s+/)
    .map((word) => word.replace(/[^A-Za-z'-]/g, ''))
    .filter((word) => word.length >= 2);
  if (words.length === 0) return undefined;
  return words[words.length - 1];
}

function extractTitleHint(cleaned: string): string | undefined {
  // 1. Quoted title (IEEE / ACM / Chicago): "Attention is all you need,"
  const quoted = /["“]([^"”]{10,240})["”]/.exec(cleaned);
  if (quoted) {
    return quoted[1].replace(/[.,;:\s]+$/, '').trim();
  }

  // 2. Author (Year). Title. Venue... (APA / NeurIPS / ACL)
  const afterParenYear = /\((?:19|20)\d{2}[a-z]?\)[.,:]?\s+([^.?!]{10,240})[.?!]/i.exec(cleaned);
  if (afterParenYear) {
    return afterParenYear[1].trim();
  }

  // 3. Period-delimited segments: Authors. Title. Venue...
  const segments = cleaned
    .split(/\.\s+/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length >= 12);

  if (segments.length >= 2) {
    // Skip first segment when it looks like an author list (contains commas or initials).
    const first = segments[0];
    const looksLikeAuthors = /,|\bet\s+al\b|\b[A-Z]\./.test(first);
    const candidate = looksLikeAuthors ? segments[1] : first;
    if (candidate && !/^(In\s+Proc|Proceedings|arXiv|IEEE|ACM|Springer|http)/i.test(candidate)) {
      return candidate.slice(0, 220).trim();
    }
  }

  // 4. Fallback to cleaned entry trimmed to a search-friendly length
  const fallback = cleaned
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return fallback.length >= 8 ? fallback.slice(0, 180) : undefined;
}

/**
 * Parses a raw PDF bibliography entry (and optional embedded link URL) into
 * the strongest OpenAlex lookup query available.
 */
export function parseCitationEntry(
  rawText: string,
  embeddedUrl?: string | null,
): AcademicPaperQuery | null {
  if (embeddedUrl) {
    const urlQuery = extractAcademicQueryFromHref(embeddedUrl);
    if (urlQuery && urlQuery.kind !== 'url') {
      return urlQuery;
    }
  }

  const normalized = rawText.replace(/\s+/g, ' ').trim();
  if (normalized.length < 6) {
    return embeddedUrl ? extractAcademicQueryFromHref(embeddedUrl) : null;
  }

  // Check for inline DOI
  const inlineDoi = normalizeDoi(normalized);
  if (inlineDoi) {
    const arxivMatch = /^10\.48550\/arxiv\.(.+)$/i.exec(inlineDoi);
    if (arxivMatch) {
      const arxivId = normalizeArxivId(arxivMatch[1]);
      if (arxivId) {
        return {
          kind: 'arxiv',
          arxivId,
          doi: arxivDoiForId(arxivId),
          sourceUrl: embeddedUrl ?? undefined,
        };
      }
    }
    return { kind: 'doi', doi: inlineDoi, sourceUrl: embeddedUrl ?? undefined };
  }

  // Check for inline arXiv ID
  const inlineArxiv = INLINE_ARXIV_PATTERN.exec(normalized);
  if (inlineArxiv) {
    const arxivId = normalizeArxivId(inlineArxiv[1]);
    if (arxivId) {
      return {
        kind: 'arxiv',
        arxivId,
        doi: arxivDoiForId(arxivId),
        sourceUrl: embeddedUrl ?? undefined,
      };
    }
  }

  // Check for inline OpenAlex work ID
  const openalexMatch = /\bopenalex\.org\/(W\d{4,})\b/i.exec(normalized)
    ?? OPENALEX_WORK_ID_PATTERN.exec(embeddedUrl ?? '');
  if (openalexMatch) {
    return {
      kind: 'openalex',
      openalexId: openalexMatch[1].toUpperCase(),
      sourceUrl: embeddedUrl ?? undefined,
    };
  }

  const cleaned = stripLeadingCitationNumber(normalized);
  const titleHint = extractTitleHint(cleaned);
  const yearHint = extractYearHint(cleaned);
  const authorHint = extractAuthorHint(cleaned);

  return {
    kind: 'citation',
    rawText: cleaned.slice(0, 500),
    titleHint,
    yearHint,
    authorHint,
    sourceUrl: embeddedUrl ?? undefined,
  };
}
