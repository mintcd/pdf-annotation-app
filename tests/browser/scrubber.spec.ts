import { expect, test } from '@playwright/test';

test('mobile scroll-bar scrubber drags smoothly across pages and hides on desktop', async ({ page }, testInfo) => {
  await page.goto('/app.html');
  await expect(page.locator('.page[data-page-number="1"] canvas').first()).toBeVisible();

  const slider = page.getByRole('slider', { name: 'Scroll document' });

  if (!testInfo.project.use.isMobile) {
    await expect(slider).toHaveCount(0);
    return;
  }

  await expect(slider).toBeVisible();
  await expect(slider).toHaveAttribute('aria-valuenow', '1');
  await expect(slider).toHaveAttribute('aria-valuemax', '3');

  const viewport = page.locator('.pdfjs-viewport');
  const beforeScroll = await viewport.evaluate((el) => ({
    scrollTop: el.scrollTop,
    maxScroll: el.scrollHeight - el.clientHeight,
  }));
  expect(beforeScroll.maxScroll).toBeGreaterThan(200);

  const sliderBox = await slider.boundingBox();
  expect(sliderBox).not.toBeNull();
  const startX = sliderBox!.x + sliderBox!.width / 2;
  const startY = sliderBox!.y + sliderBox!.height / 2;
  const viewportHeight = await viewport.evaluate((el) => el.clientHeight);
  const bottomDragY = viewportHeight - 40;

  // Dispatch pointer events to scrub all the way down to the final page.
  await slider.dispatchEvent('pointerdown', {
    pointerId: 1,
    pointerType: 'touch',
    clientX: startX,
    clientY: startY,
    isPrimary: true,
    button: 0,
  });

  await expect(page.getByText(/Page \d+ \/ 3/)).toBeVisible();

  await slider.dispatchEvent('pointermove', {
    pointerId: 1,
    pointerType: 'touch',
    clientX: startX,
    clientY: bottomDragY,
    isPrimary: true,
    buttons: 1,
  });

  await expect.poll(() => viewport.evaluate((el) => el.scrollTop)).toBeGreaterThan(beforeScroll.maxScroll * 0.9);
  await expect(page.getByText('Page 3 / 3')).toBeVisible();

  await slider.dispatchEvent('pointerup', {
    pointerId: 1,
    pointerType: 'touch',
    clientX: startX,
    clientY: bottomDragY,
    isPrimary: true,
    button: 0,
  });

  await expect(page.getByText('Page 3 / 3')).toHaveCount(0);
  await expect(page.locator('.page[data-page-number="3"] canvas').first()).toBeVisible();
  await expect(slider).toHaveAttribute('aria-valuenow', '3');

  // Scrub back to the top and confirm page 1 is restored.
  const bottomBox = await slider.boundingBox();
  expect(bottomBox).not.toBeNull();
  await slider.dispatchEvent('pointerdown', {
    pointerId: 2,
    pointerType: 'touch',
    clientX: bottomBox!.x + bottomBox!.width / 2,
    clientY: bottomBox!.y + bottomBox!.height / 2,
    isPrimary: true,
    button: 0,
  });
  await slider.dispatchEvent('pointermove', {
    pointerId: 2,
    pointerType: 'touch',
    clientX: bottomBox!.x + bottomBox!.width / 2,
    clientY: 20,
    isPrimary: true,
    buttons: 1,
  });
  await expect.poll(() => viewport.evaluate((el) => el.scrollTop)).toBeLessThan(20);
  await expect(page.getByText('Page 1 / 3')).toBeVisible();
  await slider.dispatchEvent('pointerup', {
    pointerId: 2,
    pointerType: 'touch',
    clientX: bottomBox!.x + bottomBox!.width / 2,
    clientY: 20,
    isPrimary: true,
    button: 0,
  });
  await expect(slider).toHaveAttribute('aria-valuenow', '1');
});
