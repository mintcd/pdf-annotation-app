import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeScrubberMetrics,
  estimatePageFromScrollRatio,
  isMobileScrubberEnvironment,
  scrollTopFromScrubberPointer,
} from '../core/pdf/scrubber.ts';

test('isMobileScrubberEnvironment enables coarse/no-hover devices and excludes desktop mouse', () => {
  // iPhone / Android / iPad Safari
  assert.equal(
    isMobileScrubberEnvironment({
      hasCoarsePointer: true,
      hasAnyCoarsePointer: true,
      hasHover: false,
      maxTouchPoints: 5,
      viewportWidth: 390,
    }),
    true,
  );
  assert.equal(
    isMobileScrubberEnvironment({
      hasCoarsePointer: true,
      hasAnyCoarsePointer: true,
      hasHover: false,
      maxTouchPoints: 5,
      viewportWidth: 1180,
    }),
    true,
  );

  // Desktop laptop with touch screen + mouse should keep native scrollbar
  assert.equal(
    isMobileScrubberEnvironment({
      hasCoarsePointer: false,
      hasAnyCoarsePointer: true,
      hasHover: true,
      maxTouchPoints: 10,
      viewportWidth: 1440,
    }),
    false,
  );

  // Standard desktop mouse
  assert.equal(
    isMobileScrubberEnvironment({
      hasCoarsePointer: false,
      hasAnyCoarsePointer: false,
      hasHover: true,
      maxTouchPoints: 0,
      viewportWidth: 1280,
    }),
    false,
  );
});

test('computeScrubberMetrics calculates bounded thumb height, offset, and non-scrollable guard', () => {
  const nonScrollable = computeScrubberMetrics({
    scrollTop: 0,
    scrollHeight: 800,
    clientHeight: 800,
    trackHeight: 700,
  });
  assert.equal(nonScrollable.scrollable, false);

  const mid = computeScrubberMetrics({
    scrollTop: 1000,
    scrollHeight: 2800,
    clientHeight: 800,
    trackHeight: 700,
  });
  assert.equal(mid.scrollable, true);
  assert.equal(mid.maxScrollTop, 2000);
  assert.equal(mid.ratio, 0.5);
  assert.equal(mid.thumbHeight, 88);
  assert.equal(mid.maxThumbOffset, 612);
  assert.equal(mid.thumbOffset, 306);

  // Very long document clamps thumb height to minThumbHeight (44px)
  const huge = computeScrubberMetrics({
    scrollTop: 0,
    scrollHeight: 90_000,
    clientHeight: 800,
    trackHeight: 700,
  });
  assert.equal(huge.thumbHeight, 44);
  assert.equal(huge.thumbOffset, 0);
});

test('scrollTopFromScrubberPointer maps drag coordinates to clamped scrollTop', () => {
  const middle = scrollTopFromScrubberPointer({
    pointerClientY: 400,
    trackTop: 100,
    trackHeight: 600,
    thumbHeight: 60,
    grabOffsetY: 30,
    maxScrollTop: 3000,
  });
  assert.equal(middle.thumbOffset, 270);
  assert.equal(middle.ratio, 0.5);
  assert.equal(middle.scrollTop, 1500);

  const pastBottom = scrollTopFromScrubberPointer({
    pointerClientY: 999,
    trackTop: 100,
    trackHeight: 600,
    thumbHeight: 60,
    grabOffsetY: 30,
    maxScrollTop: 3000,
  });
  assert.equal(pastBottom.ratio, 1);
  assert.equal(pastBottom.scrollTop, 3000);
  assert.equal(pastBottom.thumbOffset, 540);

  const pastTop = scrollTopFromScrubberPointer({
    pointerClientY: 0,
    trackTop: 100,
    trackHeight: 600,
    thumbHeight: 60,
    grabOffsetY: 30,
    maxScrollTop: 3000,
  });
  assert.equal(pastTop.ratio, 0);
  assert.equal(pastTop.scrollTop, 0);
});

test('estimatePageFromScrollRatio maps ratios smoothly across 1..totalPages', () => {
  assert.equal(estimatePageFromScrollRatio(0, 10), 1);
  assert.equal(estimatePageFromScrollRatio(0.5, 11), 6);
  assert.equal(estimatePageFromScrollRatio(1, 10), 10);
  assert.equal(estimatePageFromScrollRatio(0.7, 1), 1);
});
