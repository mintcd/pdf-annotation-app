export type PdfTextItemBox = {
  readonly str: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export type PdfLinkAnnotationBox = {
  readonly url: string;
  readonly left: number;
  readonly bottom: number;
  readonly right: number;
  readonly top: number;
};

export type DestinationClassification = 'citation' | 'non-citation' | 'unknown';

const CITATION_DEST_PATTERN = /^(?:cite|bib|biblio|ref(?:erence)?|cit|cr\d+|b\d+|endnote)(?:[._:\-\d]|$)/i;
const NON_CITATION_DEST_PATTERN = /^(?:sec(?:tion)?|subsec(?:tion)?|subsubsec|chapter|ch|part|fig(?:ure)?|tab(?:le)?|eq(?:uation)?|thm|theorem|lem(?:ma)?|prop(?:osition)?|cor(?:ollary)?|def(?:inition)?|alg(?:orithm)?|app(?:endix)?|page|footnote|hfootnote|item|line|listing|lst|proof|remark|ex(?:ample)?)(?:[._:\-\d]|$)/i;
const NUMBERED_REF_START = /^(?:\[\s*\d{1,4}\s*\]|\(\s*\d{1,4}\s*\)|\d{1,4}\.\s+[A-Z])/;
const REFERENCES_HEADING = /^(?:\d+\.?\s+)?(?:references|bibliography|works\s+cited|literature\s+cited)\s*$/i;
const YEAR_PATTERN = /\b(?:19|20)\d{2}[a-z]?\b/;

/**
 * Classifies a PDF named destination string (e.g. LaTeX hyperref `cite.foo` vs
 * `section.2` / `figure.1`).
 */
export function classifyInternalDestination(destName: string | null): DestinationClassification {
  if (!destName) return 'unknown';
  const trimmed = destName.trim();
  if (!trimmed) return 'unknown';
  if (NON_CITATION_DEST_PATTERN.test(trimmed)) return 'non-citation';
  if (CITATION_DEST_PATTERN.test(trimmed)) return 'citation';
  return 'unknown';
}

type TextLine = {
  readonly y: number;
  readonly left: number;
  readonly right: number;
  readonly height: number;
  readonly text: string;
};

function buildLines(items: readonly PdfTextItemBox[]): TextLine[] {
  const nonEmpty = items
    .filter((item) => item.str.trim().length > 0)
    .sort((left, right) => right.y - left.y || left.x - right.x);
  if (nonEmpty.length === 0) return [];

  const rows: PdfTextItemBox[][] = [];
  for (const item of nonEmpty) {
    const lineHeight = Math.max(6, item.height || 10);
    const tolerance = Math.max(3, lineHeight * 0.45);
    const existing = rows.find((row) => Math.abs(row[0].y - item.y) <= tolerance);
    if (existing) existing.push(item);
    else rows.push([item]);
  }

  return rows
    .map((row) => {
      const sorted = [...row].sort((a, b) => a.x - b.x);
      let text = '';
      let prevEnd = sorted[0].x;
      for (let i = 0; i < sorted.length; i += 1) {
        const piece = sorted[i];
        if (i > 0) {
          const gap = piece.x - prevEnd;
          if (gap > Math.max(1.5, (piece.height || 9) * 0.18) && !text.endsWith(' ') && !piece.str.startsWith(' ')) {
            text += ' ';
          }
        }
        text += piece.str;
        prevEnd = piece.x + Math.max(0, piece.width);
      }
      const left = sorted[0].x;
      const last = sorted[sorted.length - 1];
      const right = last.x + Math.max(0, last.width);
      const height = Math.max(6, ...sorted.map((item) => item.height || 9));
      const y = sorted.reduce((sum, item) => sum + item.y, 0) / sorted.length;
      return { y, left, right, height, text: text.replace(/\s+/g, ' ').trim() };
    })
    .sort((left, right) => right.y - left.y);
}

function filterToTargetColumn(
  items: readonly PdfTextItemBox[],
  targetX: number | null,
  pageWidthHint: number,
): readonly PdfTextItemBox[] {
  if (targetX === null || pageWidthHint <= 0 || items.length < 10) return items;
  const mid = pageWidthHint / 2;

  // Detect 2-column layout: substantial items strictly left and strictly right of page midpoint.
  let leftCount = 0;
  let rightCount = 0;
  let crossingCount = 0;
  for (const item of items) {
    if (!item.str.trim()) continue;
    const itemRight = item.x + item.width;
    if (itemRight <= mid + 8) leftCount += 1;
    else if (item.x >= mid - 8) rightCount += 1;
    else crossingCount += 1;
  }

  const isTwoColumn = leftCount >= 6 && rightCount >= 6 && crossingCount < Math.min(leftCount, rightCount) * 0.5;
  if (!isTwoColumn) return items;

  const targetOnRight = targetX >= mid - 12;
  return items.filter((item) => (targetOnRight ? item.x >= mid - 18 : item.x + item.width <= mid + 18));
}

export type ExtractedReferenceEntry = {
  readonly text: string;
  readonly minY: number;
  readonly maxY: number;
  readonly minX: number;
  readonly maxX: number;
};

/**
 * Extracts a single bibliography entry from a PDF page's text items starting at
 * the target destination coordinates (PDF bottom-left Y axis).
 */
export function extractReferenceEntryFromPageItems(input: {
  readonly items: readonly PdfTextItemBox[];
  readonly targetY: number | null;
  readonly targetX: number | null;
  readonly pageWidth: number;
  readonly requireBibliographySignal: boolean;
}): ExtractedReferenceEntry | null {
  const columnItems = filterToTargetColumn(input.items, input.targetX, input.pageWidth);
  const lines = buildLines(columnItems);
  if (lines.length === 0) return null;

  let startIndex = 0;
  if (input.targetY !== null) {
    let bestDistance = Infinity;
    for (let i = 0; i < lines.length; i += 1) {
      // Destination XYZ `top` is usually at or slightly above the entry's baseline Y.
      const distance = Math.abs(lines[i].y - input.targetY);
      if (distance < bestDistance) {
        bestDistance = distance;
        startIndex = i;
      }
    }
    // If targetY is slightly above a line (top of glyph), prefer the line just below when close.
    if (
      startIndex + 1 < lines.length
      && lines[startIndex].y > input.targetY + 4
      && input.targetY - lines[startIndex + 1].y <= lines[startIndex + 1].height * 1.8
    ) {
      startIndex += 1;
    }
  }

  const firstLine = lines[startIndex];
  if (!firstLine || REFERENCES_HEADING.test(firstLine.text)) return null;

  const hasRefsHeadingAbove = lines
    .slice(0, startIndex)
    .some((line) => REFERENCES_HEADING.test(line.text));

  const collected: TextLine[] = [firstLine];
  const baseLeft = firstLine.left;
  const maxLines = 10;

  for (let i = startIndex + 1; i < lines.length && collected.length < maxLines; i += 1) {
    const prev = collected[collected.length - 1];
    const next = lines[i];
    const verticalGap = prev.y - next.y;
    const typicalStep = Math.max(10, prev.height * 1.45);

    if (verticalGap > typicalStep * 1.85) break;
    if (REFERENCES_HEADING.test(next.text)) break;
    if (NUMBERED_REF_START.test(next.text)) break;
    // Hanging-indent author-year references: continuation lines are indented; a return
    // to baseLeft after an indented line signals the next bibliography entry.
    if (collected.length >= 2) {
      const prevWasIndented = collected[1].left > baseLeft + 4;
      if (prevWasIndented && next.left <= baseLeft + 3) break;
    }
    collected.push(next);
  }

  const combined = collected
    .map((line) => line.text)
    .join(' ')
    // Rejoin hyphenated line breaks (`trans- formers` -> `transformers`)
    .replace(/([A-Za-z])-\s+([a-z])/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();

  if (combined.length < 18) return null;

  if (input.requireBibliographySignal) {
    const looksNumbered = NUMBERED_REF_START.test(firstLine.text);
    const hasYear = YEAR_PATTERN.test(combined);
    const hasAuthorPunctuation = /,|\bet\s+al\b|doi|arxiv/i.test(combined);
    const isStrongBibEntry =
      (looksNumbered && (hasYear || hasAuthorPunctuation))
      || (hasRefsHeadingAbove && hasYear && hasAuthorPunctuation);
    if (!isStrongBibEntry) return null;
  }

  return {
    text: combined.slice(0, 600),
    minY: Math.min(...collected.map((line) => line.y - line.height * 0.4)),
    maxY: Math.max(...collected.map((line) => line.y + line.height * 1.2)),
    minX: Math.min(...collected.map((line) => line.left)),
    maxX: Math.max(...collected.map((line) => line.right)),
  };
}

/**
 * Finds the best external reference URL (preferring DOI/arXiv links) inside the
 * geometric bounds of an extracted bibliography entry.
 */
export function findEmbeddedUrlInEntryBounds(
  links: readonly PdfLinkAnnotationBox[],
  entry: ExtractedReferenceEntry,
): string | null {
  const overlapping = links.filter((link) => (
    link.top >= entry.minY - 4
    && link.bottom <= entry.maxY + 4
    && link.right >= entry.minX - 10
    && link.left <= entry.maxX + 10
  ));
  if (overlapping.length === 0) return null;

  const preferred = overlapping.find((link) =>
    /(doi\.org|arxiv\.org|pubmed|pmc\.ncbi|openalex\.org)/i.test(link.url),
  );
  return (preferred ?? overlapping[0]).url;
}
