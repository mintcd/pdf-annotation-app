export type ViewerRuntimeProfile = {
  readonly isSafariTouch: boolean;
  readonly maxCanvasPixels: number;
  readonly enableDetailCanvas: boolean;
  readonly deferRenderDuringFastScroll: boolean;
  readonly fastScrollVelocityPxPerMs: number;
  readonly scrollIdleMs: number;
  readonly usePassiveTouchPinch: boolean;
  readonly neighborPreRenderRadius: number;
};

export type ScrollRenderGateResult = {
  readonly velocityPxPerMs: number;
  readonly deferRender: boolean;
};

export const REMOTE_PDF_RANGE_CHUNK_SIZE = 256 * 1024;
export const DEFAULT_AXIS_LOCK_TOLERANCE_PX = 4;

/**
 * Pure detection for Safari and installed Home Screen PWAs running on Apple touch
 * devices (iPadOS / iOS WebKit). Excludes Chrome/Firefox/Edge on iOS and Android
 * as well as desktop Safari (maxTouchPoints === 0).
 */
export function detectSafariTouch(input: {
  readonly userAgent: string;
  readonly maxTouchPoints: number;
}): boolean {
  if (input.maxTouchPoints <= 0) return false;
  if (!/AppleWebKit\//i.test(input.userAgent)) return false;
  if (/(Chrome|CriOS|FxiOS|EdgiOS|OPiOS|Edg\/|Firefox\/|Android)/i.test(input.userAgent)) {
    return false;
  }
  const isAppleTouchUa = /(iPad|iPhone|iPod)/i.test(input.userAgent)
    || (/Macintosh/i.test(input.userAgent) && input.maxTouchPoints > 1);
  return isAppleTouchUa;
}

/**
 * Selects rendering memory budgets and touch-scroll behavior for the runtime.
 * Safari on iPadOS/iOS gets conservative canvas limits, passive 1-finger touch
 * scrolling, and fast-scroll render deferral to avoid WebKit compositor stalls.
 */
export function resolveViewerRuntimeProfile(input: {
  readonly userAgent: string;
  readonly maxTouchPoints: number;
}): ViewerRuntimeProfile {
  const isSafariTouch = detectSafariTouch(input);
  if (isSafariTouch) {
    return {
      isSafariTouch: true,
      maxCanvasPixels: 4 * 1024 * 1024,
      enableDetailCanvas: false,
      deferRenderDuringFastScroll: true,
      fastScrollVelocityPxPerMs: 0.9,
      scrollIdleMs: 110,
      usePassiveTouchPinch: true,
      neighborPreRenderRadius: 1,
    };
  }

  return {
    isSafariTouch: false,
    maxCanvasPixels: 8 * 1024 * 1024,
    enableDetailCanvas: true,
    deferRenderDuringFastScroll: false,
    fastScrollVelocityPxPerMs: 1.8,
    scrollIdleMs: 100,
    usePassiveTouchPinch: false,
    neighborPreRenderRadius: 1,
  };
}

/**
 * Locks scrolling strictly to the vertical axis when the PDF already fits within
 * the viewport width (preventing Safari horizontal drift on vertical thumb swipes).
 */
export function shouldLockVerticalScrollAxis(input: {
  readonly currentScaleValue: string;
  readonly scrollWidth: number;
  readonly clientWidth: number;
  readonly tolerancePx?: number;
}): boolean {
  if (input.currentScaleValue === 'page-width' || input.currentScaleValue === 'page-fit') {
    return true;
  }
  const tolerance = input.tolerancePx ?? DEFAULT_AXIS_LOCK_TOLERANCE_PX;
  return input.scrollWidth <= input.clientWidth + tolerance;
}

/**
 * Computes instantaneous vertical scroll velocity (px/ms) and decides whether
 * heavy page rendering should wait briefly for momentum scrolling to settle.
 */
export function evaluateScrollRenderGate(input: {
  readonly prevTop: number;
  readonly prevTimeMs: number;
  readonly nextTop: number;
  readonly nextTimeMs: number;
  readonly thresholdPxPerMs: number;
}): ScrollRenderGateResult {
  const elapsedMs = input.nextTimeMs - input.prevTimeMs;
  if (input.prevTimeMs <= 0 || elapsedMs <= 0) {
    return { velocityPxPerMs: 0, deferRender: false };
  }
  const distancePx = Math.abs(input.nextTop - input.prevTop);
  const velocityPxPerMs = distancePx / elapsedMs;
  return {
    velocityPxPerMs,
    deferRender: velocityPxPerMs >= input.thresholdPxPerMs,
  };
}

/**
 * Selects the highest-priority unrendered neighbor page around the currently
 * visible pages, prioritizing the active scroll direction first and then the
 * opposite direction within `radius` pages.
 */
export function pickNeighborPageToPreRender(input: {
  readonly visiblePageNumbers: readonly number[];
  readonly totalPages: number;
  readonly scrollDown: boolean;
  readonly renderedOrActivePages: ReadonlySet<number>;
  readonly radius: number;
}): number | null {
  if (input.visiblePageNumbers.length === 0 || input.totalPages <= 1 || input.radius <= 0) {
    return null;
  }

  let first = input.visiblePageNumbers[0];
  let last = input.visiblePageNumbers[0];
  for (const page of input.visiblePageNumbers) {
    if (page < first) first = page;
    if (page > last) last = page;
  }

  const candidates: number[] = [];
  for (let offset = 1; offset <= input.radius; offset += 1) {
    const forward = last + offset;
    const backward = first - offset;
    if (input.scrollDown) {
      if (forward <= input.totalPages) candidates.push(forward);
      if (backward >= 1) candidates.push(backward);
    } else {
      if (backward >= 1) candidates.push(backward);
      if (forward <= input.totalPages) candidates.push(forward);
    }
  }

  for (const page of candidates) {
    if (!input.renderedOrActivePages.has(page)) {
      return page;
    }
  }
  return null;
}
