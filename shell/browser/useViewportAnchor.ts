'use client';

import { useCallback, useEffect, useState, type CSSProperties } from 'react';

type ViewportInfo = {
  readonly layoutWidth: number;
  readonly layoutHeight: number;
  readonly visualWidth: number;
  readonly visualHeight: number;
  readonly offsetTop: number;
  readonly offsetLeft: number;
  readonly scale: number;
};

const INITIAL_VIEWPORT: ViewportInfo = {
  layoutWidth: 0,
  layoutHeight: 0,
  visualWidth: 0,
  visualHeight: 0,
  offsetTop: 0,
  offsetLeft: 0,
  scale: 1,
};

export function useBottomRightAnchorStyle(inset = 16): CSSProperties {
  const [isTouch, setIsTouch] = useState(false);
  const [viewportInfo, setViewportInfo] = useState<ViewportInfo>(INITIAL_VIEWPORT);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      setIsTouch('ontouchstart' in window || navigator.maxTouchPoints > 0);
    });
    return () => window.cancelAnimationFrame(raf);
  }, []);

  const updateViewportInfo = useCallback(() => {
    if (!window.visualViewport) return;
    setViewportInfo({
      layoutWidth: window.innerWidth,
      layoutHeight: window.innerHeight,
      visualWidth: window.visualViewport.width,
      visualHeight: window.visualViewport.height,
      offsetTop: window.visualViewport.offsetTop,
      offsetLeft: window.visualViewport.offsetLeft,
      scale: window.visualViewport.scale,
    });
  }, []);

  useEffect(() => {
    if (!isTouch || !window.visualViewport) return;
    const raf = window.requestAnimationFrame(updateViewportInfo);
    const vv = window.visualViewport;
    vv.addEventListener('resize', updateViewportInfo);
    vv.addEventListener('scroll', updateViewportInfo);
    return () => {
      window.cancelAnimationFrame(raf);
      vv.removeEventListener('resize', updateViewportInfo);
      vv.removeEventListener('scroll', updateViewportInfo);
    };
  }, [isTouch, updateViewportInfo]);

  const scale = viewportInfo.scale || 1;
  const rightOffset = isTouch && viewportInfo.visualWidth > 0
    ? Math.max(0, (viewportInfo.layoutWidth || viewportInfo.visualWidth) - viewportInfo.offsetLeft - viewportInfo.visualWidth)
    : 0;
  const bottomOffset = isTouch && viewportInfo.visualHeight > 0
    ? Math.max(0, viewportInfo.layoutHeight - viewportInfo.offsetTop - viewportInfo.visualHeight)
    : 0;

  return {
    right: rightOffset + inset,
    bottom: bottomOffset + inset,
    ...(isTouch && scale !== 1
      ? { transform: `scale(${1 / scale})`, transformOrigin: 'bottom right' }
      : {}),
  };
}
