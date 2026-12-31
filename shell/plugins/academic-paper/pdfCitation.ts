import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  classifyInternalDestination,
  extractReferenceEntryFromPageItems,
  findEmbeddedUrlInEntryBounds,
  type PdfLinkAnnotationBox,
  type PdfTextItemBox,
} from '../../../core/academic/citationExtraction.ts';

export type ExtractedPdfCitation = {
  readonly targetPageNumber: number;
  readonly referenceText: string;
  readonly embeddedUrl?: string;
};

function readDestinationCoords(explicitDest: readonly unknown[]): {
  readonly targetX: number | null;
  readonly targetY: number | null;
} {
  const fitObj = explicitDest[1];
  const fitName = fitObj && typeof fitObj === 'object' && 'name' in fitObj
    ? String((fitObj as { name?: unknown }).name)
    : '';

  if (fitName === 'XYZ') {
    const left = typeof explicitDest[2] === 'number' && Number.isFinite(explicitDest[2])
      ? explicitDest[2]
      : null;
    const top = typeof explicitDest[3] === 'number' && Number.isFinite(explicitDest[3])
      ? explicitDest[3]
      : null;
    return { targetX: left, targetY: top };
  }
  if (fitName === 'FitH' || fitName === 'FitBH') {
    const top = typeof explicitDest[2] === 'number' && Number.isFinite(explicitDest[2])
      ? explicitDest[2]
      : null;
    return { targetX: null, targetY: top };
  }
  if (fitName === 'FitR') {
    const left = typeof explicitDest[2] === 'number' && Number.isFinite(explicitDest[2])
      ? explicitDest[2]
      : null;
    const top = typeof explicitDest[5] === 'number' && Number.isFinite(explicitDest[5])
      ? explicitDest[5]
      : null;
    return { targetX: left, targetY: top };
  }
  return { targetX: null, targetY: null };
}

/**
 * Resolves a PDF.js internal destination (`string` named dest or explicit dest
 * array) and extracts the bibliography entry text + embedded DOI/arXiv URL when
 * the destination points to a paper citation. Returns `null` for non-citation
 * jumps (sections, figures, equations, tables, etc.).
 */
export async function extractCitationFromPdfDestination(
  pdfDocument: PDFDocumentProxy,
  dest: unknown,
): Promise<ExtractedPdfCitation | null> {
  const destName = typeof dest === 'string' ? dest : null;
  const classification = classifyInternalDestination(destName);
  if (classification === 'non-citation') return null;

  let explicitDest: unknown;
  if (typeof dest === 'string') {
    explicitDest = await pdfDocument.getDestination(dest).catch(() => null);
  } else {
    explicitDest = dest;
  }
  if (!Array.isArray(explicitDest) || explicitDest.length === 0) return null;

  const destRef = explicitDest[0];
  let pageIndex = -1;
  if (typeof destRef === 'number' && Number.isInteger(destRef)) {
    pageIndex = destRef;
  } else if (destRef && typeof destRef === 'object') {
    pageIndex = await pdfDocument.getPageIndex(destRef as Parameters<PDFDocumentProxy['getPageIndex']>[0])
      .catch(() => -1);
  }
  if (pageIndex < 0 || pageIndex >= pdfDocument.numPages) return null;

  const { targetX, targetY } = readDestinationCoords(explicitDest);
  const page = await pdfDocument.getPage(pageIndex + 1);
  const viewport = page.getViewport({ scale: 1 });
  const textContent = await page.getTextContent();

  const items: PdfTextItemBox[] = [];
  for (const rawItem of textContent.items) {
    if (!rawItem || typeof rawItem !== 'object' || !('str' in rawItem)) continue;
    const item = rawItem as {
      str?: unknown;
      transform?: unknown;
      width?: unknown;
      height?: unknown;
    };
    if (typeof item.str !== 'string' || !Array.isArray(item.transform) || item.transform.length < 6) {
      continue;
    }
    const tx = Number(item.transform[4]);
    const ty = Number(item.transform[5]);
    const scaleY = Math.hypot(Number(item.transform[2]) || 0, Number(item.transform[3]) || 0);
    const width = typeof item.width === 'number' && Number.isFinite(item.width) ? item.width : 0;
    const height = typeof item.height === 'number' && Number.isFinite(item.height) && item.height > 0
      ? item.height
      : scaleY || 10;
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
    items.push({ str: item.str, x: tx, y: ty, width, height });
  }

  const entry = extractReferenceEntryFromPageItems({
    items,
    targetX,
    targetY,
    pageWidth: viewport.width,
    requireBibliographySignal: classification !== 'citation',
  });
  if (!entry) return null;

  const annotations = await page.getAnnotations().catch(() => []);
  const links: PdfLinkAnnotationBox[] = [];
  for (const rawAnn of annotations) {
    if (!rawAnn || typeof rawAnn !== 'object') continue;
    const ann = rawAnn as { subtype?: unknown; url?: unknown; rect?: unknown };
    if (ann.subtype !== 'Link' || typeof ann.url !== 'string' || !Array.isArray(ann.rect) || ann.rect.length < 4) {
      continue;
    }
    const [x1, y1, x2, y2] = ann.rect.map(Number);
    if (![x1, y1, x2, y2].every(Number.isFinite)) continue;
    links.push({
      url: ann.url,
      left: Math.min(x1, x2),
      right: Math.max(x1, x2),
      bottom: Math.min(y1, y2),
      top: Math.max(y1, y2),
    });
  }

  const embeddedUrl = findEmbeddedUrlInEntryBounds(links, entry) ?? undefined;
  return {
    targetPageNumber: pageIndex + 1,
    referenceText: entry.text,
    embeddedUrl,
  };
}
