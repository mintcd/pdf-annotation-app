import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detectSafariTouch,
  evaluateScrollRenderGate,
  pickNeighborPageToPreRender,
  resolveViewerRuntimeProfile,
  shouldLockVerticalScrollAxis,
} from '../core/pdf/scrollPolicy.ts';

test('detectSafariTouch identifies iPadOS/iOS Safari and installed PWAs while excluding Chrome and desktop Safari', () => {
  assert.equal(
    detectSafariTouch({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
      maxTouchPoints: 5,
    }),
    true,
  );
  assert.equal(
    detectSafariTouch({
      userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
      maxTouchPoints: 5,
    }),
    true,
  );
  assert.equal(
    detectSafariTouch({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5,
    }),
    true,
  );

  // Desktop Safari has maxTouchPoints 0
  assert.equal(
    detectSafariTouch({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
      maxTouchPoints: 0,
    }),
    false,
  );

  // Chrome iOS and Chrome Android are excluded
  assert.equal(
    detectSafariTouch({
      userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.108 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5,
    }),
    false,
  );
  assert.equal(
    detectSafariTouch({
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
      maxTouchPoints: 5,
    }),
    false,
  );
});

test('resolveViewerRuntimeProfile applies conservative Safari canvas caps and passive touch settings', () => {
  const safari = resolveViewerRuntimeProfile({
    userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
    maxTouchPoints: 5,
  });
  assert.equal(safari.isSafariTouch, true);
  assert.equal(safari.maxCanvasPixels, 4 * 1024 * 1024);
  assert.equal(safari.enableDetailCanvas, false);
  assert.equal(safari.deferRenderDuringFastScroll, true);
  assert.equal(safari.usePassiveTouchPinch, true);

  const chrome = resolveViewerRuntimeProfile({
    userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
    maxTouchPoints: 5,
  });
  assert.equal(chrome.isSafariTouch, false);
  assert.equal(chrome.maxCanvasPixels, 8 * 1024 * 1024);
  assert.equal(chrome.enableDetailCanvas, true);
  assert.equal(chrome.deferRenderDuringFastScroll, false);
  assert.equal(chrome.usePassiveTouchPinch, false);
});

test('shouldLockVerticalScrollAxis locks fit-width and non-overflowing viewports but unlocks when zoomed in', () => {
  assert.equal(
    shouldLockVerticalScrollAxis({ currentScaleValue: 'page-width', scrollWidth: 822, clientWidth: 820 }),
    true,
  );
  assert.equal(
    shouldLockVerticalScrollAxis({ currentScaleValue: '1.0', scrollWidth: 823, clientWidth: 820 }),
    true,
  );
  assert.equal(
    shouldLockVerticalScrollAxis({ currentScaleValue: '1.5', scrollWidth: 1230, clientWidth: 820 }),
    false,
  );
});

test('evaluateScrollRenderGate defers heavy rendering only during high-velocity flings', () => {
  assert.deepEqual(
    evaluateScrollRenderGate({ prevTop: 0, prevTimeMs: 0, nextTop: 500, nextTimeMs: 100, thresholdPxPerMs: 0.9 }),
    { velocityPxPerMs: 0, deferRender: false },
  );
  const slow = evaluateScrollRenderGate({
    prevTop: 100,
    prevTimeMs: 1000,
    nextTop: 120,
    nextTimeMs: 1100,
    thresholdPxPerMs: 0.9,
  });
  assert.equal(slow.deferRender, false);

  const fast = evaluateScrollRenderGate({
    prevTop: 100,
    prevTimeMs: 1000,
    nextTop: 350,
    nextTimeMs: 1100,
    thresholdPxPerMs: 0.9,
  });
  assert.equal(fast.deferRender, true);
  assert.equal(fast.velocityPxPerMs, 2.5);
});

test('pickNeighborPageToPreRender pre-renders scroll direction first, then opposite neighbor', () => {
  assert.equal(
    pickNeighborPageToPreRender({
      visiblePageNumbers: [5],
      totalPages: 10,
      scrollDown: true,
      renderedOrActivePages: new Set([5]),
      radius: 1,
    }),
    6,
  );
  assert.equal(
    pickNeighborPageToPreRender({
      visiblePageNumbers: [5],
      totalPages: 10,
      scrollDown: true,
      renderedOrActivePages: new Set([5, 6]),
      radius: 1,
    }),
    4,
  );
  assert.equal(
    pickNeighborPageToPreRender({
      visiblePageNumbers: [5],
      totalPages: 10,
      scrollDown: false,
      renderedOrActivePages: new Set([5]),
      radius: 1,
    }),
    4,
  );
  assert.equal(
    pickNeighborPageToPreRender({
      visiblePageNumbers: [1],
      totalPages: 1,
      scrollDown: true,
      renderedOrActivePages: new Set([1]),
      radius: 1,
    }),
    null,
  );
});
