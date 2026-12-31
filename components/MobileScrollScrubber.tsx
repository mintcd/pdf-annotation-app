'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  computeScrubberMetrics,
  estimatePageFromScrollRatio,
  isMobileScrubberEnvironment,
  scrollTopFromScrubberPointer,
  type ScrubberMetrics,
} from '../core/pdf/scrubber.ts';
import styles from './MobileScrollScrubber.module.css';

type MobileScrollScrubberProps = {
  readonly container: HTMLDivElement | null;
  readonly currentPage: number;
  readonly totalPages: number;
  readonly ready: boolean;
  readonly onScrollTo: (scrollTop: number) => void;
  readonly onScrubStateChange?: (scrubbing: boolean) => void;
  readonly onEnabledChange?: (enabled: boolean) => void;
};

const IDLE_HIDE_DELAY_MS = 1600;

const EMPTY_METRICS: ScrubberMetrics = {
  scrollable: false,
  ratio: 0,
  thumbHeight: 0,
  thumbOffset: 0,
  maxThumbOffset: 0,
  maxScrollTop: 0,
};

function detectMobileScrubber(): boolean {
  if (typeof window === 'undefined') return false;
  return isMobileScrubberEnvironment({
    hasCoarsePointer: window.matchMedia?.('(pointer: coarse)').matches ?? false,
    hasAnyCoarsePointer: window.matchMedia?.('(any-pointer: coarse)').matches ?? false,
    hasHover: window.matchMedia?.('(hover: hover)').matches ?? true,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    viewportWidth: window.innerWidth,
  });
}

export function MobileScrollScrubber({
  container,
  currentPage,
  totalPages,
  ready,
  onScrollTo,
  onScrubStateChange,
  onEnabledChange,
}: MobileScrollScrubberProps) {
  const [enabled, setEnabled] = useState(false);
  const [metrics, setMetrics] = useState<ScrubberMetrics>(EMPTY_METRICS);
  const [visible, setVisible] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);

  const railRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<number | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const grabOffsetYRef = useRef<number>(0);
  const scrubbingRef = useRef(false);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHide = useCallback(() => {
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null;
      if (!scrubbingRef.current) setVisible(false);
    }, IDLE_HIDE_DELAY_MS);
  }, [clearHideTimer]);

  useEffect(() => {
    const update = () => {
      const next = detectMobileScrubber();
      setEnabled(next);
      onEnabledChange?.(next);
    };
    const raf = window.requestAnimationFrame(update);
    const coarseMql = window.matchMedia?.('(pointer: coarse)');
    const hoverMql = window.matchMedia?.('(hover: hover)');
    window.addEventListener('resize', update);
    coarseMql?.addEventListener?.('change', update);
    hoverMql?.addEventListener?.('change', update);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', update);
      coarseMql?.removeEventListener?.('change', update);
      hoverMql?.removeEventListener?.('change', update);
    };
  }, [onEnabledChange]);

  const measure = useCallback(() => {
    if (!container || !enabled || !ready) {
      setMetrics(EMPTY_METRICS);
      return;
    }
    const trackHeight = railRef.current?.clientHeight ?? Math.max(0, container.clientHeight - 98);
    setMetrics(
      computeScrubberMetrics({
        scrollTop: container.scrollTop,
        scrollHeight: container.scrollHeight,
        clientHeight: container.clientHeight,
        trackHeight,
      }),
    );
  }, [container, enabled, ready]);

  useEffect(() => {
    if (!container || !enabled || !ready) return;

    let rafId = window.requestAnimationFrame(measure);
    const scheduleMeasure = () => {
      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(measure);
    };

    const handleScroll = () => {
      scheduleMeasure();
      setVisible(true);
      if (!scrubbingRef.current) {
        scheduleHide();
      }
    };

    container.addEventListener('scroll', handleScroll, { passive: true });
    const resizeObserver = new ResizeObserver(scheduleMeasure);
    resizeObserver.observe(container);
    if (container.firstElementChild) {
      resizeObserver.observe(container.firstElementChild);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      container.removeEventListener('scroll', handleScroll);
      resizeObserver.disconnect();
      clearHideTimer();
    };
  }, [clearHideTimer, container, enabled, measure, ready, scheduleHide]);

  useEffect(() => {
    if (!metrics.scrollable || !railRef.current) return;
    const rafId = window.requestAnimationFrame(measure);
    return () => window.cancelAnimationFrame(rafId);
  }, [measure, metrics.scrollable]);

  useEffect(() => {
    return () => {
      clearHideTimer();
      if (scrubbingRef.current) {
        scrubbingRef.current = false;
        onScrubStateChange?.(false);
      }
    };
  }, [clearHideTimer, onScrubStateChange]);

  const applyPointerPosition = useCallback(
    (clientY: number) => {
      if (!container || !railRef.current) return;
      const rect = railRef.current.getBoundingClientRect();
      const maxScrollTop = Math.max(0, container.scrollHeight - container.clientHeight);
      const currentMetrics = computeScrubberMetrics({
        scrollTop: container.scrollTop,
        scrollHeight: container.scrollHeight,
        clientHeight: container.clientHeight,
        trackHeight: rect.height,
      });
      if (!currentMetrics.scrollable) return;

      const target = scrollTopFromScrubberPointer({
        pointerClientY: clientY,
        trackTop: rect.top,
        trackHeight: rect.height,
        thumbHeight: currentMetrics.thumbHeight,
        grabOffsetY: grabOffsetYRef.current,
        maxScrollTop,
      });

      onScrollTo(target.scrollTop);
      setMetrics({
        ...currentMetrics,
        ratio: target.ratio,
        thumbOffset: target.thumbOffset,
      });
    },
    [container, onScrollTo],
  );

  const finishScrub = useCallback(
    (pointerId?: number) => {
      if (!scrubbingRef.current) return;
      if (pointerId !== undefined && activePointerIdRef.current !== pointerId) return;
      activePointerIdRef.current = null;
      scrubbingRef.current = false;
      setScrubbing(false);
      onScrubStateChange?.(false);
      measure();
      scheduleHide();
    },
    [measure, onScrubStateChange, scheduleHide],
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!container || !metrics.scrollable) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    event.preventDefault();
    event.stopPropagation();

    const thumbRect = event.currentTarget.getBoundingClientRect();
    grabOffsetYRef.current = event.clientY - thumbRect.top;
    activePointerIdRef.current = event.pointerId;
    scrubbingRef.current = true;
    clearHideTimer();
    setVisible(true);
    setScrubbing(true);
    onScrubStateChange?.(true);

    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic events without active pointer capture.
    }

    applyPointerPosition(event.clientY);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current || activePointerIdRef.current !== event.pointerId) return;
    event.preventDefault();
    applyPointerPosition(event.clientY);
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== event.pointerId) return;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore if capture was already released.
    }
    finishScrub(event.pointerId);
  };

  if (!enabled || !ready || !metrics.scrollable) {
    return null;
  }

  const safeTotal = Math.max(1, totalPages || 1);
  const displayPage = currentPage >= 1
    ? Math.min(safeTotal, Math.trunc(currentPage))
    : estimatePageFromScrollRatio(metrics.ratio, safeTotal);

  return (
    <div
      ref={railRef}
      className={`${styles.rail} ${visible ? styles.railVisible : ''} ${scrubbing ? styles.railScrubbing : ''}`}
    >
      <div className={styles.trackLine} aria-hidden="true" />
      <div
        role="slider"
        tabIndex={-1}
        aria-label="Scroll document"
        aria-orientation="vertical"
        aria-valuemin={1}
        aria-valuemax={safeTotal}
        aria-valuenow={displayPage}
        aria-valuetext={`Page ${displayPage} of ${safeTotal}`}
        className={styles.thumbHit}
        style={{
          height: `${metrics.thumbHeight}px`,
          transform: `translate3d(0, ${metrics.thumbOffset}px, 0)`,
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onLostPointerCapture={() => finishScrub()}
      >
        <div className={styles.thumbPill} aria-hidden="true">
          <span className={styles.gripBar} />
          <span className={styles.gripBar} />
          <span className={styles.gripBar} />
        </div>
        {scrubbing && (
          <div className={styles.pageBubble} role="status" aria-live="off">
            Page {displayPage} / {safeTotal}
          </div>
        )}
      </div>
    </div>
  );
}

export default MobileScrollScrubber;
