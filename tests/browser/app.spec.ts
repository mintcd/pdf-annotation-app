import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type {} from '../fixtures/viewer/app.tsx';

// These are real React/toggler/modal/controller flows with a test-only local v3 store.
// The separate mobile controller suite exercises CDP touch input.
test.use({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false });

async function snapshot(page: Page) {
  return page.evaluate(() => window.pdfAppHarness.snapshot());
}

async function openToolbarMenu(page: Page) {
  const menu = page.getByRole('menu', { name: 'PDF controls' });
  if (!(await menu.isVisible())) {
    await page.getByRole('button', { name: /Open annotator toolbar/ }).click();
    await expect(menu).toBeVisible();
  }
  return menu;
}

async function openApp(page: Page, seed = false) {
  await page.goto(`/app.html${seed ? '?seed=1' : ''}`);
  await expect(page.locator('.page[data-page-number="1"] canvas').first()).toBeVisible();
  await expect(page.locator('.page[data-page-number="1"] .textLayer')).toContainText('Select this first page');
  await expect.poll(async () => (await snapshot(page)).tables.documents.length).toBe(1);
  await expect.poll(async () => (await snapshot(page)).tables.highlight_colors.length).toBe(4);
  if (!seed) {
    // Verify full-viewport PDF canvas with zero persistent top chrome.
    const box = await page.locator('.pdfjs-viewport').boundingBox();
    expect(box).toMatchObject({ x: 0, y: 0, width: 1280, height: 900 });
  }
}

async function selectFirstPageText(page: Page) {
  await page.evaluate(() => {
    const span = Array.from(document.querySelectorAll('.page[data-page-number="1"] .textLayer span'))
      .find((element) => element.textContent?.includes('Select this first page'));
    if (!span) throw new Error('The source text layer is missing');
    const range = document.createRange();
    range.selectNodeContents(span);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await expect(page.getByRole('toolbar', { name: 'Text selection actions' })).toBeVisible();
}

test('React selection, floating toggler modal editing and undo/redo update local rows, overlays and counts', async ({ page }) => {
  await openApp(page);
  await selectFirstPageText(page);
  await page.getByRole('button', { name: 'Highlight Reference', exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).tables.annotations.length).toBe(1);
  await expect(page.locator('.app-highlight').first()).toBeVisible();
  const inserted = (await snapshot(page)).tables.annotations[0];
  expect(inserted.text).toContain('Select this first page');
  expect(JSON.parse(String(inserted.position))).toMatchObject({ version: 1, kind: 'pdf-highlight', pageIndex: 0 });

  await openToolbarMenu(page);
  await page.getByRole('menuitem', { name: 'Open annotations' }).click();
  const modal = page.getByRole('dialog', { name: 'PDF annotations' });
  await expect(modal).toBeVisible();
  await modal.locator('.annotation-summary').click();
  await modal.getByRole('radio', { name: 'Confirmed highlight (#90ee90)', exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).tables.annotations[0].color).toBe('#90ee90');
  const note = modal.getByRole('textbox', { name: 'Note for page 1' });
  await note.fill('A note saved through the real modal');
  await modal.getByRole('radio', { name: 'Confirmed highlight (#90ee90)', exact: true }).focus();
  await expect.poll(async () => (await snapshot(page)).tables.annotations[0].comment).toBe('A note saved through the real modal');

  await modal.getByRole('button', { name: 'Close annotations', exact: true }).click();
  await expect(modal).toBeHidden();

  await openToolbarMenu(page);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).tables.annotations[0].comment).toBe('');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).tables.annotations[0].comment).toBe('A note saved through the real modal');

  await page.getByRole('menuitem', { name: 'Open annotations' }).click();
  await expect(modal).toBeVisible();
  await expect(modal.getByRole('textbox', { name: 'Note for page 1' })).toContainText('A note saved through the real modal');
  await modal.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).tables.annotations.length).toBe(0);
  await expect(page.locator('.app-highlight')).toHaveCount(0);

  await modal.getByRole('button', { name: 'Close annotations', exact: true }).click();
  await openToolbarMenu(page);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).tables.annotations.length).toBe(1);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).tables.annotations.length).toBe(0);
  expect((await snapshot(page)).syncCalls).toBeGreaterThan(0);
});

test('existing v1 annotations and modal edits restore after the React reader reloads', async ({ page }) => {
  await openApp(page, true);
  const modal = page.getByRole('dialog', { name: 'PDF annotations' });
  await expect(modal).toBeVisible();
  await expect(page.locator('.app-highlight.is-selected')).toBeVisible();
  const position = (await snapshot(page)).tables.annotations[0].position;
  await modal.getByRole('radio', { name: 'Concern highlight (#ff6b6b)', exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).tables.annotations[0].color).toBe('#ff6b6b');
  await page.reload();
  await expect(page.locator('.page[data-page-number="1"] canvas').first()).toBeVisible();
  await expect(modal).toBeVisible();
  await expect(modal.getByRole('textbox', { name: 'Note for page 1' })).toContainText('Saved earlier');
  await expect(page.locator('.app-highlight.is-selected')).toBeVisible();
  const restored = (await snapshot(page)).tables.annotations[0];
  expect(restored.id).toBe('existing-v1');
  expect(restored.color).toBe('#ff6b6b');
  expect(restored.position).toEqual(position);
});

test('undo preserves an incoming changed annotation and clears stale session history', async ({ page }) => {
  await openApp(page, true);
  const modal = page.getByRole('dialog', { name: 'PDF annotations' });
  await modal.getByRole('radio', { name: 'Confirmed highlight (#90ee90)', exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).tables.annotations[0].color).toBe('#90ee90');
  await page.evaluate(() =>
    window.pdfAppHarness.receiveAnnotationPatch('existing-v1', {
      comment: 'A note received from another client',
      updatedAt: '2026-10-18T12:00:00.000Z',
    }),
  );
  await expect(modal.getByRole('textbox', { name: 'Note for page 1' })).toContainText('A note received from another client');
  await modal.getByRole('button', { name: 'Close annotations', exact: true }).click();

  const before = await snapshot(page);
  await openToolbarMenu(page);
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('This annotation changed elsewhere');
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Redo', exact: true })).toBeDisabled();
  const after = await snapshot(page);
  expect(after.tables.annotations[0]).toEqual(before.tables.annotations[0]);
  expect(after.writes).toEqual(before.writes);
});

test('outline authoring and Download export the real React workspace state via the floating toggler', async ({ page }) => {
  await openApp(page, true);
  const annotationsModal = page.getByRole('dialog', { name: 'PDF annotations' });
  await annotationsModal.getByRole('button', { name: 'Close annotations', exact: true }).click();

  await openToolbarMenu(page);
  await page.getByRole('menuitem', { name: 'Open table of contents' }).click();
  const outline = page.getByRole('dialog', { name: 'PDF table of contents' });
  await expect(outline.getByRole('button', { name: 'First chapter Page 1', exact: true })).toBeVisible();
  await outline.getByRole('button', { name: 'Add outline', exact: true }).click();
  await outline.getByLabel('Name', { exact: true }).fill('Chapter created in React');
  await outline.getByLabel('Page', { exact: true }).fill('3');
  await outline.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(outline.getByRole('button', { name: 'Chapter created in React Page 3', exact: true })).toBeVisible();

  await outline.getByRole('button', { name: 'Close table of contents', exact: true }).click();
  await openToolbarMenu(page);
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Download', exact: true }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe('react-integration.pdf');
  const bytes = await readFile((await download.path())!);
  const loading = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true });
  try {
    const exported = await loading.promise;
    const bookmarks = await exported.getOutline();
    expect(bookmarks.map((entry) => entry.title)).toEqual(['First chapter', 'Last chapter', 'Chapter created in React']);
    const annotations = await (await exported.getPage(1)).getAnnotations();
    const saved = annotations.find((annotation) => annotation.subtype === 'Highlight');
    expect(saved).toMatchObject({
      contentsObj: { str: 'Saved earlier' },
      color: new Uint8ClampedArray([135, 206, 235]),
    });
    expect(exported.numPages).toBe(3);
  } finally {
    await loading.destroy();
  }
});

test('academic-paper plugin intercepts DOI href clicks, displays OpenAlex metadata, and respects the toggler switch', async ({ page }) => {
  const apiRequests: unknown[] = [];
  await page.route('**/api/academic-paper', async (route) => {
    apiRequests.push(route.request().postDataJSON());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        found: true,
        queryKind: 'arxiv',
        paper: {
          id: 'W2963403868',
          openalexUrl: 'https://openalex.org/W2963403868',
          title: 'Attention Is All You Need',
          authors: ['Ashish Vaswani', 'Noam Shazeer', 'Niki Parmar'],
          year: 2017,
          venue: 'Advances in Neural Information Processing Systems',
          type: 'proceedings-article',
          doi: '10.48550/arXiv.1706.03762',
          doiUrl: 'https://doi.org/10.48550/arXiv.1706.03762',
          arxivId: '1706.03762',
          citedByCount: 145000,
          referencedWorksCount: 42,
          isOpenAccess: true,
          oaStatus: 'green',
          pdfUrl: 'https://arxiv.org/pdf/1706.03762.pdf',
          landingPageUrl: 'https://arxiv.org/abs/1706.03762',
          abstract: 'The dominant sequence transduction models are based on complex recurrent or convolutional neural networks.',
          biblio: { volume: '30', issue: null, firstPage: '5998', lastPage: '6008' },
          bibtex: '@inproceedings{vaswani2017attention,\n  title = {Attention Is All You Need}\n}',
        },
      }),
    });
  });

  await openApp(page);

  // Non-citation internal link on page 1 navigates directly to page 3 without triggering the academic dialog.
  const internalLink = page.locator('.page[data-page-number="1"] .annotationLayer a').first();
  await expect(internalLink).toBeVisible();
  await internalLink.click();
  await expect(page.locator('.page[data-page-number="3"] canvas').first()).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Academic paper' })).toHaveCount(0);

  // External DOI link on page 3 is intercepted by the academic-paper plugin.
  const doiLink = page.locator('.page[data-page-number="3"] .annotationLayer a[href="https://doi.org/10.48550/arXiv.1706.03762"]');
  await expect(doiLink).toBeVisible();
  await doiLink.click();

  const dialog = page.getByRole('dialog', { name: 'Academic paper' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Attention Is All You Need');
  await expect(dialog).toContainText('Ashish Vaswani, Noam Shazeer, Niki Parmar');
  await expect(dialog).toContainText('Advances in Neural Information Processing Systems');
  await expect(dialog).toContainText('Cited by 145,000');
  await expect(dialog).toContainText('Open Access');
  await expect(dialog).toContainText('The dominant sequence transduction models');
  await expect(dialog.getByRole('button', { name: 'Annotate PDF' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Copy BibTeX' })).toBeVisible();
  expect(apiRequests).toEqual([{ href: 'https://doi.org/10.48550/arXiv.1706.03762' }]);

  // Esc closes the academic paper modal.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // Disable the plugin in the floating toggler menu and verify clicks are no longer intercepted.
  await openToolbarMenu(page);
  const toggle = page.getByRole('menuitemcheckbox', { name: 'Academic paper' });
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Escape');

  // Neutralize target navigation while disabled so we can assert no dialog or API lookup triggers.
  await doiLink.evaluate((anchor) => {
    anchor.addEventListener('click', (event) => event.preventDefault(), { once: true });
  });
  await doiLink.click();
  await expect(dialog).toHaveCount(0);
  expect(apiRequests).toHaveLength(1);
});

test('desktop left and right arrow keys step to previous and next page unless an overlay or input is active', async ({ page }) => {
  await openApp(page);

  // Page 1 -> Page 2 -> Page 3 via ArrowRight
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.page[data-page-number="2"] canvas').first()).toBeVisible();
  await openToolbarMenu(page);
  await expect(page.getByRole('textbox', { name: 'Page number' })).toHaveValue('2');

  // While the floating menu overlay is open, ArrowRight must not change pages
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('textbox', { name: 'Page number' })).toHaveValue('2');
  await page.keyboard.press('Escape');

  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.page[data-page-number="3"] canvas').first()).toBeVisible();
  await openToolbarMenu(page);
  await expect(page.getByRole('textbox', { name: 'Page number' })).toHaveValue('3');
  await page.keyboard.press('Escape');

  // Page 3 -> Page 2 -> Page 1 via ArrowLeft
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await openToolbarMenu(page);
  await expect(page.getByRole('textbox', { name: 'Page number' })).toHaveValue('1');
});

test('custom Find in page searches across all pages without altering PDF text styling', async ({ page }) => {
  await openApp(page);

  // Ctrl+F opens the custom search bar instead of native find.
  await page.keyboard.press('Control+f');
  const searchBar = page.getByRole('search', { name: 'Find in PDF' });
  await expect(searchBar).toBeVisible();
  const input = searchBar.getByRole('searchbox', { name: 'Find in PDF' });
  await expect(input).toBeFocused();

  // Search for "page" which appears 4 times across pages 1, 2 (rotated), and 3.
  await input.fill('page');
  await expect(searchBar.getByRole('status')).toHaveText('1 / 4');

  // Verify the highlight keeps textLayer text strictly transparent and blends via multiply
  // so PDF canvas fonts are never replaced or obscured like native Ctrl+F.
  const firstHighlight = page.locator('.page[data-page-number="1"] .textLayer .highlight.selected').first();
  await expect(firstHighlight).toBeVisible();
  const styleCheck = await firstHighlight.evaluate((el) => {
    const highlightStyle = getComputedStyle(el);
    const layer = el.closest('.textLayer');
    const layerStyle = layer ? getComputedStyle(layer) : null;
    return {
      color: highlightStyle.color,
      backgroundColor: highlightStyle.backgroundColor,
      mixBlendMode: layerStyle?.mixBlendMode ?? '',
    };
  });
  expect(styleCheck.color).toBe('rgba(0, 0, 0, 0)');
  expect(styleCheck.backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
  expect(styleCheck.mixBlendMode).toBe('multiply');

  // Step forward and backward through matches.
  await searchBar.getByRole('button', { name: 'Next match' }).click();
  await expect(searchBar.getByRole('status')).toHaveText('2 / 4');
  await searchBar.getByRole('button', { name: 'Previous match' }).click();
  await expect(searchBar.getByRole('status')).toHaveText('1 / 4');

  // Match case distinguishes "final" (page 1) and "Final" (page 3) from "FINAL".
  await input.fill('Final');
  await expect(searchBar.getByRole('status')).toHaveText('1 / 2');
  await searchBar.getByRole('button', { name: 'Match case' }).click();
  await expect(searchBar.getByRole('status')).toHaveText('1 / 1');
  await input.fill('FINAL');
  await expect(searchBar.getByRole('status')).toHaveText('No matches');
  await searchBar.getByRole('button', { name: 'Match case' }).click();
  // Viewer is already on page 3 from the case-sensitive "Final" match, so case-insensitive
  // matching lands on the current page's match (2 / 2) and wraps to 1 / 2 on Next.
  await expect(searchBar.getByRole('status')).toHaveText('2 / 2');
  await searchBar.getByRole('button', { name: 'Next match' }).click();
  await expect(searchBar.getByRole('status')).toHaveText('1 / 2');

  // Escape closes Find and removes all highlight spans from the textLayer.
  await page.keyboard.press('Escape');
  await expect(searchBar).toBeHidden();
  await expect(page.locator('.textLayer .highlight')).toHaveCount(0);

  // Opening from the floating toolbar menu also works (for mobile / pointer access).
  await openToolbarMenu(page);
  await page.getByRole('menuitem', { name: 'Find in document' }).click();
  await expect(searchBar).toBeVisible();
  await expect(input).toBeFocused();
});
