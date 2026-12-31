export type ScrubberMetrics = {
  readonly scrollable: boolean;
  readonly ratio: number;
  readonly thumbHeight: number;
  readonly thumbOffset: number;
  readonly maxThumbOffset: number;
  readonly maxScrollTop: number;
};

export type ScrubberDragTarget = {
  readonly ratio: number;
  readonly scrollTop: number;
  readonly thumbOffset: number;
};

export const DEFAULT_SCRUBBER_MIN_THUMB_PX = 44;
export const DEFAULT_SCRUBBER_MAX_THUMB_PX = 88;
export const MIN_SCROLLABLE_RANGE_PX = 16;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * Pure check for whether the floating touch scrollbar scrubber should be enabled.
 * Activates on coarse-pointer / touch-first mobile & tablet environments (iOS/iPadOS
 * Safari, installed PWAs, Android Chrome) while leaving desktop mouse scrollbars clean.
 */
export function isMobileScrubberEnvironment(input: {
  readonly hasCoarsePointer: boolean;
  readonly hasAnyCoarsePointer: boolean;
  readonly hasHover: boolean;
  readonly maxTouchPoints: number;
  readonly viewportWidth: number;
}): boolean {
  if (input.hasCoarsePointer || !input.hasHover) return true;
  if (input.viewportWidth <= 768 && (input.maxTouchPoints > 0 || input.hasAnyCoarsePointer)) {
    return true;
  }
  return false;
}

/**
 * Computes thumb size, offset, and scroll ratio for a vertical mobile scrubber track.
 */
export function computeScrubberMetrics(input: {
  readonly scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
  readonly trackHeight: number;
  readonly minThumbHeight?: number;
  readonly maxThumbHeight?: number;
}): ScrubberMetrics {
  const maxScrollTop = Math.max(0, input.scrollHeight - input.clientHeight);
  const trackHeight = Math.max(0, input.trackHeight);
  const scrollable = maxScrollTop > MIN_SCROLLABLE_RANGE_PX && trackHeight > 0;
  if (!scrollable) {
    return {
      scrollable: false,
      ratio: 0,
      thumbHeight: 0,
      thumbOffset: 0,
      maxThumbOffset: 0,
      maxScrollTop,
    };
  }

  const ratio = clamp(input.scrollTop / maxScrollTop, 0, 1);
  const minThumb = Math.min(input.minThumbHeight ?? DEFAULT_SCRUBBER_MIN_THUMB_PX, trackHeight);
  const maxCap = Math.max(minThumb, Math.min(input.maxThumbHeight ?? DEFAULT_SCRUBBER_MAX_THUMB_PX, trackHeight * 0.45));
  const visibleFraction = input.scrollHeight > 0 ? clamp(input.clientHeight / input.scrollHeight, 0, 1) : 1;
  const thumbHeight = clamp(Math.round(trackHeight * visibleFraction), minThumb, maxCap);
  const maxThumbOffset = Math.max(0, trackHeight - thumbHeight);
  const thumbOffset = Math.round(ratio * maxThumbOffset);

  return {
    scrollable: true,
    ratio,
    thumbHeight,
    thumbOffset,
    maxThumbOffset,
    maxScrollTop,
  };
}

/**
 * Maps a vertical pointer Y coordinate on the scrubber track to target scrollTop.
 */
export function scrollTopFromScrubberPointer(input: {
  readonly pointerClientY: number;
  readonly trackTop: number;
  readonly trackHeight: number;
  readonly thumbHeight: number;
  readonly grabOffsetY: number;
  readonly maxScrollTop: number;
}): ScrubberDragTarget {
  const maxThumbOffset = Math.max(0, input.trackHeight - input.thumbHeight);
  const maxScrollTop = Math.max(0, input.maxScrollTop);
  if (maxThumbOffset <= 0 || maxScrollTop <= 0) {
    return { ratio: 0, scrollTop: 0, thumbOffset: 0 };
  }

  const rawOffset = input.pointerClientY - input.trackTop - input.grabOffsetY;
  const thumbOffset = clamp(rawOffset, 0, maxThumbOffset);
  const ratio = thumbOffset / maxThumbOffset;
  const scrollTop = Math.round(ratio * maxScrollTop);

  return { ratio, scrollTop, thumbOffset: Math.round(thumbOffset) };
}

/**
 * Estimates the 1-based page number from a vertical scroll ratio as an instant
 * display fallback while scrubbing rapidly across many pages.
 */
export function estimatePageFromScrollRatio(ratio: number, totalPages: number): number {
  const safeTotal = Math.max(1, Math.trunc(totalPages) || 1);
  if (safeTotal <= 1) return 1;
  return clamp(Math.round(clamp(ratio, 0, 1) * (safeTotal - 1)) + 1, 1, safeTotal);
}
