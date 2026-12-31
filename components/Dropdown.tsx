'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { Select, type SelectAlign, type SelectOption } from './design-system/select.ts';

const VIEWPORT_MARGIN_PX = 8;

function findHorizontalBounds(element: HTMLElement): { left: number; right: number } {
  let left = VIEWPORT_MARGIN_PX;
  let right = window.innerWidth - VIEWPORT_MARGIN_PX;
  let parent = element.parentElement;

  while (parent && parent !== document.body && parent !== document.documentElement) {
    const { overflowX } = window.getComputedStyle(parent);
    if (
      overflowX === 'hidden'
      || overflowX === 'clip'
      || overflowX === 'auto'
      || overflowX === 'scroll'
    ) {
      const parentRect = parent.getBoundingClientRect();
      const candidateLeft = Math.max(left, parentRect.left + VIEWPORT_MARGIN_PX);
      const candidateRight = Math.min(right, parentRect.right - VIEWPORT_MARGIN_PX);
      if (candidateRight > candidateLeft) {
        left = candidateLeft;
        right = candidateRight;
      }
    }
    parent = parent.parentElement;
  }

  return { left, right };
}

function clampListboxHorizontally(listbox: HTMLElement): void {
  listbox.style.transform = '';
  const rect = listbox.getBoundingClientRect();
  if (rect.width === 0) return;

  const bounds = findHorizontalBounds(listbox);
  let shiftX = 0;

  if (rect.right > bounds.right) {
    shiftX -= rect.right - bounds.right;
  }
  if (rect.left + shiftX < bounds.left) {
    shiftX = bounds.left - rect.left;
  }

  if (shiftX !== 0) {
    listbox.style.transform = `translateX(${Math.round(shiftX)}px)`;
  }
}

export type DropdownProps<T extends string = string> = {
  readonly options: ReadonlyArray<SelectOption<T>>;
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly buttonContent: ReactNode;
  readonly align?: SelectAlign;
  readonly className?: string;
  readonly ariaLabel?: string;
};

export function Dropdown<T extends string = string>({
  options,
  value,
  onChange,
  buttonContent,
  align = 'start',
  className,
  ariaLabel,
}: DropdownProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const adjustIfOpen = () => {
      const listbox = container.querySelector<HTMLElement>('[role="listbox"]');
      if (listbox) clampListboxHorizontally(listbox);
    };

    const observer = new MutationObserver(adjustIfOpen);
    observer.observe(container, { childList: true, subtree: true });
    window.addEventListener('resize', adjustIfOpen);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', adjustIfOpen);
    };
  }, [align, options]);

  return (
    <div ref={containerRef} className={className} style={{ display: 'inline-flex' }}>
      <Select
        options={options}
        value={value}
        onValueChange={onChange}
        triggerContent={buttonContent}
        align={align}
        ariaLabel={ariaLabel}
        size="small"
      />
    </div>
  );
}

export default Dropdown;
