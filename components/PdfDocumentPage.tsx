'use client';

import { FileText } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from './design-system/button.ts';
import { useLiveQuery } from '../lib/sync.ts';
import { documentFromRow } from '../core/domain/records.ts';
import { createRemotePdfSource, type RemotePdfSource } from '../core/pdf/source.ts';
import { useAuthSession } from '../shell/sync/AuthSyncProvider.tsx';
import PDFViewer from './PDFViewer.tsx';

type PdfDocumentPageProps = {
  readonly url: string;
  readonly initialAnnotationId?: string;
};

export default function PdfDocumentPage({ url, initialAnnotationId }: PdfDocumentPageProps) {
  const auth = useAuthSession();
  const result = useMemo(() => {
    try {
      return { source: createRemotePdfSource(url), error: '' };
    } catch (error) {
      return {
        source: null,
        error: error instanceof Error ? error.message : 'That PDF URL is not valid.',
      };
    }
  }, [url]);

  if (!result.source) {
    return (
      <main className="document-error-page">
        <div className="document-error-card" role="alert">
          <span className="document-error-icon" aria-hidden="true"><FileText /></span>
          <h1>That PDF cannot be opened</h1>
          <p>{result.error}</p>
          <Button variant="primary" onClick={() => window.location.assign('/')}>
            Return to dashboard
          </Button>
        </div>
      </main>
    );
  }

  if (!auth.sessionReady) {
    return (
      <main className="document-error-page">
        <div className="document-error-card" aria-busy="true">
          <span className="document-error-icon" aria-hidden="true"><FileText /></span>
          <h1>Opening your session</h1>
          <p>Loading...</p>
        </div>
      </main>
    );
  }

  if (!auth.session.authenticated) {
    return (
      <main className="document-error-page">
        <div className="document-error-card" role="alert">
          <span className="document-error-icon" aria-hidden="true"><FileText /></span>
          <h1>Sign in to annotate PDFs</h1>
          <p>Your PDF annotations sync to your account.</p>
          <Button variant="primary" onClick={() => window.location.assign('/')}>
            Go to login
          </Button>
        </div>
      </main>
    );
  }

  return (
    <AuthenticatedPdfDocumentPage
      key={result.source.documentKey}
      source={result.source}
      initialAnnotationId={initialAnnotationId}
    />
  );
}

function AuthenticatedPdfDocumentPage({
  source,
  initialAnnotationId,
}: {
  readonly source: RemotePdfSource;
  readonly initialAnnotationId?: string;
}) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const pageRef = useRef<HTMLElement>(null);
  const documentQuery = useLiveQuery((q) =>
    q.from('Document').select().where('sourceKey', '=', source.documentKey).limit(1),
  );
  const documentRow = useMemo(
    () => (documentQuery.rows[0] ? documentFromRow(documentQuery.rows[0]) : null),
    [documentQuery.rows],
  );
  const documentTitle = documentRow?.title ?? source.name;

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const page = pageRef.current;
    if (!page || !document.fullscreenEnabled) return;

    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void page.requestFullscreen().catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = documentTitle;
    return () => {
      document.title = previousTitle;
    };
  }, [documentTitle]);

  return (
    <main ref={pageRef} className="pdf-document-page">
      <PDFViewer
        source={source}
        documentTitle={documentTitle}
        initialAnnotationId={initialAnnotationId}
        isFullscreen={isFullscreen}
        onToggleFullscreen={toggleFullscreen}
        onBackToDashboard={() => window.location.assign('/')}
      />
    </main>
  );
}
