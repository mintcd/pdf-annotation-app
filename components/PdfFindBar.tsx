'use client';

import { ChevronDown, ChevronUp, Search, WholeWord, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { formatFindMatchSummary, type PdfFindSnapshot } from '../core/pdf/find.ts';
import styles from './PdfFindBar.module.css';

type PdfFindBarProps = {
  readonly open: boolean;
  readonly focusNonce: number;
  readonly query: string;
  readonly caseSensitive: boolean;
  readonly entireWord: boolean;
  readonly snapshot: PdfFindSnapshot;
  readonly onQueryChange: (query: string) => void;
  readonly onNext: () => void;
  readonly onPrevious: () => void;
  readonly onToggleCaseSensitive: () => void;
  readonly onToggleEntireWord: () => void;
  readonly onClose: () => void;
};

export function PdfFindBar({
  open,
  focusNonce,
  query,
  caseSensitive,
  entireWord,
  snapshot,
  onQueryChange,
  onNext,
  onPrevious,
  onToggleCaseSensitive,
  onToggleEntireWord,
  onClose,
}: PdfFindBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus();
      input.select();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [focusNonce, open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [onClose, open]);

  if (!open) return null;

  const summary = formatFindMatchSummary(snapshot);
  const notFound = Boolean(query.trim()) && snapshot.status === 'not-found';
  const canStep = Boolean(query.trim()) && snapshot.total > 0;

  return (
    <div className={styles.container} role="search" aria-label="Find in PDF">
      <div className={styles.bar}>
        <div className={`${styles.inputGroup} ${notFound ? styles.inputGroupEmptyMatch : ''}`}>
          <Search size={14} aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            className={styles.input}
            aria-label="Find in PDF"
            placeholder="Find in PDF..."
            value={query}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                if (event.shiftKey) onPrevious();
                else onNext();
              }
            }}
          />
          {summary && (
            <span
              className={`${styles.count} ${notFound ? styles.countNotFound : ''}`}
              role="status"
              aria-live="polite"
            >
              {summary}
            </span>
          )}
        </div>

        <div className={styles.actions} role="group" aria-label="Find options">
          <button
            type="button"
            className={`${styles.iconButton} ${caseSensitive ? styles.iconButtonActive : ''}`}
            aria-label="Match case"
            aria-pressed={caseSensitive}
            title="Match case"
            onClick={onToggleCaseSensitive}
          >
            Aa
          </button>
          <button
            type="button"
            className={`${styles.iconButton} ${entireWord ? styles.iconButtonActive : ''}`}
            aria-label="Match whole word"
            aria-pressed={entireWord}
            title="Match whole word"
            onClick={onToggleEntireWord}
          >
            <WholeWord size={15} aria-hidden="true" />
          </button>
        </div>

        <span className={styles.divider} aria-hidden="true" />

        <div className={styles.actions} role="group" aria-label="Match navigation">
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Previous match"
            title="Previous match (Shift+Enter)"
            disabled={!canStep}
            onClick={onPrevious}
          >
            <ChevronUp size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Next match"
            title="Next match (Enter)"
            disabled={!canStep}
            onClick={onNext}
          >
            <ChevronDown size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Close find bar"
            title="Close (Esc)"
            onClick={onClose}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

export default PdfFindBar;
