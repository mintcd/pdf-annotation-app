export type PdfFindStatus = 'idle' | 'searching' | 'found' | 'wrapped' | 'not-found';

export type PdfFindSnapshot = {
  readonly status: PdfFindStatus;
  readonly current: number;
  readonly total: number;
  readonly query: string;
};

export const INITIAL_PDF_FIND_SNAPSHOT: PdfFindSnapshot = {
  status: 'idle',
  current: 0,
  total: 0,
  query: '',
};

// Mirrors pdfjs-dist FindState enum values without importing pdfjs in core/.
export const PDFJS_FIND_STATE = {
  FOUND: 0,
  NOT_FOUND: 1,
  WRAPPED: 2,
  PENDING: 3,
} as const;

const MAX_PREFILL_SELECTION_LENGTH = 120;

/**
 * Pure mapper from PDF.js PDFFindController state events into UI-ready find state.
 */
export function mapPdfJsFindState(input: {
  readonly stateCode: number;
  readonly query: string;
  readonly current: number;
  readonly total: number;
}): PdfFindSnapshot {
  const query = input.query;
  if (!query.trim()) {
    return INITIAL_PDF_FIND_SNAPSHOT;
  }

  const total = Math.max(0, Math.trunc(input.total) || 0);
  const current = total > 0
    ? Math.min(total, Math.max(1, Math.trunc(input.current) || 1))
    : 0;

  let status: PdfFindStatus;
  if (input.stateCode === PDFJS_FIND_STATE.PENDING) {
    status = total > 0 ? 'found' : 'searching';
  } else if (input.stateCode === PDFJS_FIND_STATE.NOT_FOUND || total === 0) {
    status = 'not-found';
  } else if (input.stateCode === PDFJS_FIND_STATE.WRAPPED) {
    status = 'wrapped';
  } else {
    status = 'found';
  }

  return { status, current, total, query };
}

/**
 * Formats the match counter label shown inside the custom Find bar.
 */
export function formatFindMatchSummary(snapshot: PdfFindSnapshot): string {
  if (!snapshot.query.trim()) return '';
  if (snapshot.status === 'searching' && snapshot.total === 0) return 'Searching...';
  if (snapshot.total === 0 || snapshot.status === 'not-found') return 'No matches';
  return `${snapshot.current} / ${snapshot.total}`;
}

/**
 * Extracts a clean single-line initial search query from an active PDF text selection.
 */
export function extractInitialFindQuery(selectedText: string): string {
  const trimmed = selectedText.trim();
  if (!trimmed || trimmed.length > MAX_PREFILL_SELECTION_LENGTH) return '';
  if (/[\r\n]/.test(trimmed)) return '';
  return trimmed.replace(/\s+/g, ' ');
}

/**
 * Pure shortcut classifier for custom Find in page (`Ctrl/Cmd+F`, `Ctrl/Cmd+G`, `F3`).
 */
export function resolveFindShortcut(input: {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly isFindOpen: boolean;
}): 'open' | 'next' | 'previous' | null {
  const primaryModifier = input.ctrlKey || input.metaKey;
  const lowerKey = input.key.toLowerCase();

  if (primaryModifier && !input.altKey && !input.shiftKey && lowerKey === 'f') {
    return 'open';
  }

  if (!input.isFindOpen) return null;

  if (primaryModifier && !input.altKey && lowerKey === 'g') {
    return input.shiftKey ? 'previous' : 'next';
  }
  if (!primaryModifier && !input.altKey && input.key === 'F3') {
    return input.shiftKey ? 'previous' : 'next';
  }

  return null;
}
