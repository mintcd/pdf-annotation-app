'use client';

import {
  AlertCircle,
  BookOpen,
  Check,
  CornerDownRight,
  ExternalLink,
  FileText,
  GraduationCap,
  Loader2,
  Quote,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAcademicPaper, type AcademicPaperTarget } from '../shell/plugins/index.ts';
import { Badge } from './design-system/badge.ts';
import { Button } from './design-system/button.ts';
import { IconButton } from './design-system/icon-button.ts';
import styles from './PdfAnnotatorToolbar.module.css';

const ABSTRACT_COLLAPSE_CHARS = 360;
const VISIBLE_AUTHOR_LIMIT = 6;

function formatDisplayUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./, '');
    const path = `${parsed.pathname === '/' ? '' : parsed.pathname}${parsed.search}`;
    const full = `${host}${path}`;
    return full.length > 72 ? `${full.slice(0, 69)}...` : full;
  } catch {
    return rawUrl;
  }
}

function formatBiblioMeta(biblio: {
  readonly volume: string | null;
  readonly issue: string | null;
  readonly firstPage: string | null;
  readonly lastPage: string | null;
}): string | null {
  const parts: string[] = [];
  if (biblio.volume) {
    parts.push(biblio.issue ? `Vol. ${biblio.volume}(${biblio.issue})` : `Vol. ${biblio.volume}`);
  }
  if (biblio.firstPage) {
    parts.push(
      biblio.lastPage && biblio.lastPage !== biblio.firstPage
        ? `pp. ${biblio.firstPage}-${biblio.lastPage}`
        : `p. ${biblio.firstPage}`,
    );
  }
  return parts.length > 0 ? parts.join(', ') : null;
}

function buildOpenAlexSearchUrl(target: AcademicPaperTarget): string {
  const term = target.kind === 'external'
    ? target.linkText?.trim() || target.href
    : target.referenceText.slice(0, 180);
  return `https://openalex.org/works?search=${encodeURIComponent(term)}`;
}

export function AcademicPaperDialog() {
  const plugin = useAcademicPaper();
  const [copiedPaperId, setCopiedPaperId] = useState<string | null>(null);
  const [expandedAbstractPaperId, setExpandedAbstractPaperId] = useState<string | null>(null);
  const [expandedAuthorsPaperId, setExpandedAuthorsPaperId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const activeTarget = plugin?.activeTarget ?? null;
  const close = plugin?.close;

  useEffect(() => {
    if (!activeTarget || !close) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    };
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [activeTarget, close]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  if (!plugin || !activeTarget) return null;

  const { status, paper, error, retry, openPdfInAnnotator, openExternal, jumpToCitation } = plugin;
  const subtitle = activeTarget.kind === 'external'
    ? formatDisplayUrl(activeTarget.href)
    : `Reference on page ${activeTarget.targetPageNumber}`;

  const handleCopyBibtex = () => {
    if (!paper) return;
    const paperId = paper.id;
    const markCopied = () => {
      setCopiedPaperId(paperId);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedPaperId((current) => (current === paperId ? null : current));
        copyTimerRef.current = null;
      }, 2000);
    };
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(paper.bibtex).then(markCopied).catch(() => undefined);
    }
  };

  const biblioLabel = paper ? formatBiblioMeta(paper.biblio) : null;
  const primaryExternalUrl = paper
    ? (paper.doiUrl ?? paper.landingPageUrl ?? paper.openalexUrl)
    : null;
  const copied = Boolean(paper && copiedPaperId === paper.id);
  const abstractExpanded = Boolean(paper && expandedAbstractPaperId === paper.id);
  const authorsExpanded = Boolean(paper && expandedAuthorsPaperId === paper.id);
  const hasLongAbstract = Boolean(
    paper?.abstract && paper.abstract.length > ABSTRACT_COLLAPSE_CHARS,
  );
  const visibleAbstract = paper?.abstract
    ? (abstractExpanded || !hasLongAbstract
        ? paper.abstract
        : `${paper.abstract.slice(0, ABSTRACT_COLLAPSE_CHARS).trimEnd()}...`)
    : null;

  const hiddenAuthorCount = paper
    ? Math.max(0, paper.authors.length - VISIBLE_AUTHOR_LIMIT)
    : 0;
  const visibleAuthors = paper
    ? (authorsExpanded ? paper.authors : paper.authors.slice(0, VISIBLE_AUTHOR_LIMIT))
    : [];

  return (
    <div className={styles.modalBackdrop}>
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close academic paper modal"
        className={styles.modalOverlay}
        onClick={plugin.close}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Academic paper"
        className={`${styles.modalCard} ${styles.modalCardAcademic}`}
      >
        <header className={styles.modalHeader}>
          <div className={styles.modalHeaderIdentity}>
            <span className={styles.modalBrandMark} aria-hidden="true">
              <GraduationCap size={17} />
            </span>
            <div className={styles.modalTitleBlock}>
              <div className={styles.modalTitleRow}>
                <h2 className={styles.modalTitle}>Academic paper</h2>
                {status === 'found' && paper?.isOpenAccess && (
                  <Badge tone="success" size="small">
                    Open Access
                  </Badge>
                )}
                {activeTarget.kind === 'citation' && status !== 'found' && (
                  <Badge tone="blue" size="small">
                    Citation
                  </Badge>
                )}
              </div>
              <span className={styles.modalSubtitle} title={activeTarget.kind === 'external' ? activeTarget.href : subtitle}>
                {subtitle}
              </span>
            </div>
          </div>

          <div className={styles.modalHeaderActions}>
            <IconButton label="Close academic paper" title="Close" size="small" onClick={plugin.close}>
              <X size={15} aria-hidden="true" />
            </IconButton>
          </div>
        </header>

        <div className={styles.modalBody}>
          {status === 'loading' && (
            <div className={styles.academicStateBlock} role="status" aria-live="polite">
              <div className={styles.academicLoadingRow}>
                <Loader2 size={18} className={styles.academicSpinner} aria-hidden="true" />
                <span>Looking up reference in OpenAlex...</span>
              </div>
              <p className={styles.academicPreviewSnippet}>
                {activeTarget.kind === 'external' ? activeTarget.href : activeTarget.referenceText}
              </p>
              <div className={styles.academicActions}>
                {activeTarget.kind === 'external' ? (
                  <Button
                    variant="secondary"
                    size="small"
                    leadingIcon={<ExternalLink size={14} aria-hidden="true" />}
                    onClick={() => openExternal(activeTarget.href)}
                  >
                    Open link directly
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    size="small"
                    leadingIcon={<CornerDownRight size={14} aria-hidden="true" />}
                    onClick={jumpToCitation}
                  >
                    Jump to page {activeTarget.targetPageNumber}
                  </Button>
                )}
              </div>
            </div>
          )}

          {status === 'found' && paper && (
            <div className={styles.academicContent}>
              <div className={styles.academicHeaderBlock}>
                <h3 className={styles.academicPaperTitle}>{paper.title}</h3>

                {visibleAuthors.length > 0 && (
                  <p className={styles.academicAuthors}>
                    {visibleAuthors.join(', ')}
                    {hiddenAuthorCount > 0 && (
                      <>
                        {' '}
                        <button
                          type="button"
                          className={styles.academicInlineToggle}
                          onClick={() =>
                            setExpandedAuthorsPaperId(authorsExpanded ? null : paper.id)
                          }
                        >
                          {authorsExpanded ? 'Show fewer' : `+${hiddenAuthorCount} more`}
                        </button>
                      </>
                    )}
                  </p>
                )}

                <div className={styles.academicMetaRow}>
                  {paper.year && (
                    <span className={styles.academicMetaPill}>{paper.year}</span>
                  )}
                  {paper.venue && (
                    <span className={styles.academicMetaPill} title={paper.venue}>
                      {paper.venue}
                    </span>
                  )}
                  {biblioLabel && (
                    <span className={styles.academicMetaPill}>{biblioLabel}</span>
                  )}
                  <span className={`${styles.academicMetaPill} ${styles.academicMetaPillAccent}`}>
                    Cited by {paper.citedByCount.toLocaleString()}
                  </span>
                  {paper.referencedWorksCount > 0 && (
                    <span className={styles.academicMetaPill}>
                      {paper.referencedWorksCount.toLocaleString()} references
                    </span>
                  )}
                  {paper.arxivId && (
                    <span className={styles.academicMetaPill}>arXiv:{paper.arxivId}</span>
                  )}
                  {paper.doi && !paper.arxivId && (
                    <span className={styles.academicMetaPill}>DOI: {paper.doi}</span>
                  )}
                </div>
              </div>

              <div className={styles.academicAbstractSection}>
                <span className={styles.academicSectionLabel}>Abstract</span>
                {visibleAbstract ? (
                  <p className={styles.academicAbstract}>
                    {visibleAbstract}
                    {hasLongAbstract && (
                      <>
                        {' '}
                        <button
                          type="button"
                          className={styles.academicInlineToggle}
                          onClick={() =>
                            setExpandedAbstractPaperId(abstractExpanded ? null : paper.id)
                          }
                        >
                          {abstractExpanded ? 'Show less' : 'Read full abstract'}
                        </button>
                      </>
                    )}
                  </p>
                ) : (
                  <p className={styles.academicAbstractMuted}>
                    No abstract is indexed in OpenAlex for this work.
                  </p>
                )}
              </div>

              {activeTarget.kind === 'citation' && (
                <details className={styles.academicDetails}>
                  <summary>Extracted citation from page {activeTarget.targetPageNumber}</summary>
                  <p>{activeTarget.referenceText}</p>
                </details>
              )}

              <div className={styles.academicActions}>
                {paper.pdfUrl && (
                  <Button
                    variant="primary"
                    size="small"
                    leadingIcon={<FileText size={14} aria-hidden="true" />}
                    onClick={() => openPdfInAnnotator(paper.pdfUrl!)}
                  >
                    Annotate PDF
                  </Button>
                )}

                <Button
                  variant={paper.pdfUrl ? 'secondary' : 'primary'}
                  size="small"
                  leadingIcon={
                    copied
                      ? <Check size={14} aria-hidden="true" />
                      : <Quote size={14} aria-hidden="true" />
                  }
                  onClick={handleCopyBibtex}
                >
                  {copied ? 'Copied BibTeX' : 'Copy BibTeX'}
                </Button>

                {activeTarget.kind === 'citation' && (
                  <Button
                    variant="secondary"
                    size="small"
                    leadingIcon={<CornerDownRight size={14} aria-hidden="true" />}
                    onClick={jumpToCitation}
                  >
                    Jump to page {activeTarget.targetPageNumber}
                  </Button>
                )}

                {primaryExternalUrl && (
                  <Button
                    variant="secondary"
                    size="small"
                    leadingIcon={<ExternalLink size={14} aria-hidden="true" />}
                    onClick={() => openExternal(primaryExternalUrl)}
                  >
                    {paper.doiUrl ? 'Open DOI' : 'Open paper'}
                  </Button>
                )}

                {paper.openalexUrl !== primaryExternalUrl && (
                  <Button
                    variant="ghost"
                    size="small"
                    leadingIcon={<BookOpen size={14} aria-hidden="true" />}
                    onClick={() => openExternal(paper.openalexUrl)}
                  >
                    OpenAlex
                  </Button>
                )}

                {activeTarget.kind === 'external'
                  && activeTarget.href !== primaryExternalUrl
                  && activeTarget.href !== paper.pdfUrl
                  && activeTarget.href !== paper.openalexUrl && (
                    <Button
                      variant="ghost"
                      size="small"
                      leadingIcon={<ExternalLink size={14} aria-hidden="true" />}
                      onClick={() => openExternal(activeTarget.href)}
                    >
                      Original link
                    </Button>
                  )}
              </div>
            </div>
          )}

          {status === 'not-found' && (
            <div className={styles.academicStateBlock} role="status">
              <div className={styles.academicStateHeading}>
                <Search size={16} aria-hidden="true" />
                <span>No matching paper found in OpenAlex</span>
              </div>
              <p className={styles.academicStateDescription}>
                {activeTarget.kind === 'external'
                  ? 'This link did not resolve to an indexed scholarly work in OpenAlex.'
                  : 'We could not match this reference entry to a work in OpenAlex.'}
              </p>
              <p className={styles.academicPreviewSnippet}>
                {activeTarget.kind === 'external' ? activeTarget.href : activeTarget.referenceText}
              </p>
              <div className={styles.academicActions}>
                {activeTarget.kind === 'external' ? (
                  <Button
                    variant="primary"
                    size="small"
                    leadingIcon={<ExternalLink size={14} aria-hidden="true" />}
                    onClick={() => openExternal(activeTarget.href)}
                  >
                    Open link
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="small"
                    leadingIcon={<CornerDownRight size={14} aria-hidden="true" />}
                    onClick={jumpToCitation}
                  >
                    Jump to page {activeTarget.targetPageNumber}
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="small"
                  leadingIcon={<Search size={14} aria-hidden="true" />}
                  onClick={() => openExternal(buildOpenAlexSearchUrl(activeTarget))}
                >
                  Search OpenAlex
                </Button>
              </div>
            </div>
          )}

          {status === 'error' && (
            <div className={styles.academicStateBlock} role="alert">
              <div className={`${styles.academicStateHeading} ${styles.academicStateHeadingError}`}>
                <AlertCircle size={16} aria-hidden="true" />
                <span>OpenAlex lookup failed</span>
              </div>
              <p className={styles.academicStateDescription}>
                {error || 'Unable to load reference details from OpenAlex.'}
              </p>
              <p className={styles.academicPreviewSnippet}>
                {activeTarget.kind === 'external' ? activeTarget.href : activeTarget.referenceText}
              </p>
              <div className={styles.academicActions}>
                <Button
                  variant="primary"
                  size="small"
                  leadingIcon={<RefreshCw size={14} aria-hidden="true" />}
                  onClick={retry}
                >
                  Retry
                </Button>
                {activeTarget.kind === 'external' ? (
                  <Button
                    variant="secondary"
                    size="small"
                    leadingIcon={<ExternalLink size={14} aria-hidden="true" />}
                    onClick={() => openExternal(activeTarget.href)}
                  >
                    Open link
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    size="small"
                    leadingIcon={<CornerDownRight size={14} aria-hidden="true" />}
                    onClick={jumpToCitation}
                  >
                    Jump to page {activeTarget.targetPageNumber}
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>

        <footer className={styles.modalFooter}>
          <span>Powered by OpenAlex · Ctrl/⌘ + click a link to open it directly</span>
          <kbd className={styles.shortcut}>Esc</kbd>
        </footer>
      </div>
    </div>
  );
}

export default AcademicPaperDialog;
