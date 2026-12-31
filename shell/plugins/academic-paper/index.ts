'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AcademicPaperSummary } from '../../../core/academic/openalex.ts';
import { usePdfPlugin } from '../PdfPluginProvider.tsx';
import { definePdfPlugin, type PdfPluginHostContext } from '../types.ts';
import { extractCitationFromPdfDestination } from './pdfCitation.ts';

export const ACADEMIC_PAPER_PLUGIN_ID = 'academic-paper';

const ENABLED_STORAGE_KEY = 'pdf-annotation:academic-paper-enabled:v1';

export type AcademicPaperTarget =
  | {
      readonly kind: 'external';
      readonly href: string;
      readonly linkText?: string;
    }
  | {
      readonly kind: 'citation';
      readonly targetPageNumber: number;
      readonly referenceText: string;
      readonly embeddedUrl?: string;
      readonly jumpToDestination: () => Promise<void>;
    };

export type AcademicPaperLookupStatus = 'idle' | 'loading' | 'found' | 'not-found' | 'error';

export type AcademicPaperPluginState = {
  readonly enabled: boolean;
  readonly toggle: () => void;
  readonly activeTarget: AcademicPaperTarget | null;
  readonly status: AcademicPaperLookupStatus;
  readonly paper: AcademicPaperSummary | null;
  readonly error: string | null;
  readonly inspectTarget: (target: AcademicPaperTarget) => void;
  readonly retry: () => void;
  readonly close: () => void;
  readonly openPdfInAnnotator: (pdfUrl: string) => void;
  readonly openExternal: (url: string) => void;
  readonly jumpToCitation: () => void;
};

type ApiResponseBody = {
  ok?: boolean;
  found?: boolean;
  paper?: AcademicPaperSummary | null;
  error?: unknown;
};

function readInitialEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(ENABLED_STORAGE_KEY);
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

function writeEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ENABLED_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore private-mode storage errors.
  }
}

function targetCacheKey(target: AcademicPaperTarget): string {
  return target.kind === 'external'
    ? `external:${target.href}`
    : `citation:${target.targetPageNumber}:${target.embeddedUrl ?? ''}:${target.referenceText}`;
}

function useAcademicPaperPlugin(host: PdfPluginHostContext): AcademicPaperPluginState {
  const {
    pdfDocument,
    viewerElement,
    registerInternalLinkInterceptor,
    openPdfInAnnotator: hostOpenPdf,
    openExternal: hostOpenExternal,
  } = host;

  const [enabled, setEnabled] = useState<boolean>(readInitialEnabled);
  const [activeTarget, setActiveTarget] = useState<AcademicPaperTarget | null>(null);
  const [status, setStatus] = useState<AcademicPaperLookupStatus>('idle');
  const [paper, setPaper] = useState<AcademicPaperSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cacheRef = useRef<Map<string, AcademicPaperSummary | null>>(new Map());
  const abortRef = useRef<AbortController | null>(null);

  const toggle = useCallback(() => {
    setEnabled((current) => {
      const next = !current;
      writeEnabled(next);
      return next;
    });
  }, []);

  const close = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setActiveTarget(null);
    setStatus('idle');
    setPaper(null);
    setError(null);
  }, []);

  const runLookup = useCallback((target: AcademicPaperTarget, bypassCache = false) => {
    abortRef.current?.abort();
    setActiveTarget(target);
    setError(null);

    const key = targetCacheKey(target);
    if (!bypassCache && cacheRef.current.has(key)) {
      const cached = cacheRef.current.get(key) ?? null;
      setPaper(cached);
      setStatus(cached ? 'found' : 'not-found');
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setPaper(null);
    setStatus('loading');

    const payload = target.kind === 'external'
      ? { href: target.href }
      : {
          citationText: target.referenceText,
          embeddedUrl: target.embeddedUrl,
        };

    void fetch('/api/academic-paper', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = (await response.json().catch(() => ({}))) as ApiResponseBody;
        if (!response.ok) {
          throw new Error(
            typeof body.error === 'string'
              ? body.error
              : `OpenAlex lookup failed (HTTP ${response.status}).`,
          );
        }
        if (controller.signal.aborted) return;
        const resolvedPaper = body.found && body.paper ? body.paper : null;
        cacheRef.current.set(key, resolvedPaper);
        setPaper(resolvedPaper);
        setStatus(resolvedPaper ? 'found' : 'not-found');
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        setPaper(null);
        setStatus('error');
        setError(caught instanceof Error ? caught.message : 'Unable to reach OpenAlex.');
      });
  }, []);

  const inspectTarget = useCallback(
    (target: AcademicPaperTarget) => {
      runLookup(target, false);
    },
    [runLookup],
  );

  const retry = useCallback(() => {
    if (activeTarget) runLookup(activeTarget, true);
  }, [activeTarget, runLookup]);

  const openPdfInAnnotator = useCallback(
    (pdfUrl: string) => {
      hostOpenPdf(pdfUrl);
      close();
    },
    [close, hostOpenPdf],
  );

  const openExternal = useCallback(
    (url: string) => {
      hostOpenExternal(url);
      close();
    },
    [close, hostOpenExternal],
  );

  const jumpToCitation = useCallback(() => {
    if (activeTarget?.kind !== 'citation') return;
    const jump = activeTarget.jumpToDestination;
    close();
    void jump();
  }, [activeTarget, close]);

  // Intercept external href clicks inside PDF.js's `.annotationLayer` when enabled.
  useEffect(() => {
    if (!enabled || !viewerElement) return;

    const handleClick = (event: MouseEvent) => {
      if (
        event.button !== 0
        || event.altKey
        || event.ctrlKey
        || event.metaKey
        || event.shiftKey
      ) {
        return;
      }

      const target = event.target instanceof Element ? event.target : null;
      const anchor = target?.closest<HTMLAnchorElement>('.annotationLayer a[href]');
      if (!anchor) return;

      const rawHref = anchor.getAttribute('href')?.trim() ?? '';
      if (!/^https?:\/\//i.test(rawHref)) return;

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      inspectTarget({
        kind: 'external',
        href: rawHref,
        linkText: anchor.textContent?.trim() || undefined,
      });
    };

    viewerElement.addEventListener('click', handleClick, { capture: true });
    return () => {
      viewerElement.removeEventListener('click', handleClick, { capture: true });
    };
  }, [enabled, inspectTarget, viewerElement]);

  // Intercept internal citation destinations (e.g. LaTeX `#cite.*` bibliography jumps).
  useEffect(() => {
    if (!enabled || !pdfDocument) {
      registerInternalLinkInterceptor(null);
      return;
    }

    registerInternalLinkInterceptor(async (dest, proceed) => {
      const citation = await extractCitationFromPdfDestination(pdfDocument, dest).catch(() => null);
      if (!citation) return false;
      inspectTarget({
        kind: 'citation',
        targetPageNumber: citation.targetPageNumber,
        referenceText: citation.referenceText,
        embeddedUrl: citation.embeddedUrl,
        jumpToDestination: proceed,
      });
      return true;
    });

    return () => {
      registerInternalLinkInterceptor(null);
    };
  }, [enabled, inspectTarget, pdfDocument, registerInternalLinkInterceptor]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  return useMemo(
    () => ({
      enabled,
      toggle,
      activeTarget,
      status,
      paper,
      error,
      inspectTarget,
      retry,
      close,
      openPdfInAnnotator,
      openExternal,
      jumpToCitation,
    }),
    [
      activeTarget,
      close,
      enabled,
      error,
      inspectTarget,
      jumpToCitation,
      openExternal,
      openPdfInAnnotator,
      paper,
      retry,
      status,
      toggle,
    ],
  );
}

export const academicPaperPlugin = definePdfPlugin<AcademicPaperPluginState>({
  id: ACADEMIC_PAPER_PLUGIN_ID,
  usePlugin: useAcademicPaperPlugin,
});

export function useAcademicPaper(): AcademicPaperPluginState | undefined {
  return usePdfPlugin(academicPaperPlugin);
}
