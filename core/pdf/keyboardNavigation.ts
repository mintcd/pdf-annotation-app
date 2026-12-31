export type PageArrowNavigationInput = {
  readonly key: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly defaultPrevented: boolean;
  readonly isEditableTarget: boolean;
  readonly hasOpenOverlay: boolean;
  readonly hasTextSelection: boolean;
  readonly currentPage: number;
  readonly totalPages: number;
};

export type PageArrowNavigationResult =
  | { readonly kind: 'ignore' }
  | { readonly kind: 'navigate'; readonly delta: -1 | 1; readonly targetPage: number };

/**
 * Pure policy for desktop Left/Right arrow key page stepping.
 * Steps to the previous or next page while staying out of the way of editable
 * inputs, open modals/menus, modifier shortcuts (e.g. Alt+Left browser back),
 * and active text selections.
 */
export function resolvePageArrowNavigation(
  input: PageArrowNavigationInput,
): PageArrowNavigationResult {
  if (input.key !== 'ArrowLeft' && input.key !== 'ArrowRight') {
    return { kind: 'ignore' };
  }
  if (
    input.defaultPrevented
    || input.altKey
    || input.ctrlKey
    || input.metaKey
    || input.shiftKey
    || input.isEditableTarget
    || input.hasOpenOverlay
    || input.hasTextSelection
  ) {
    return { kind: 'ignore' };
  }

  const totalPages = Math.max(0, Math.trunc(input.totalPages) || 0);
  if (totalPages <= 1) {
    return { kind: 'ignore' };
  }

  const currentPage = Math.min(totalPages, Math.max(1, Math.trunc(input.currentPage) || 1));
  const delta: -1 | 1 = input.key === 'ArrowRight' ? 1 : -1;
  const targetPage = Math.min(totalPages, Math.max(1, currentPage + delta));

  if (targetPage === currentPage) {
    return { kind: 'ignore' };
  }

  return { kind: 'navigate', delta, targetPage };
}
