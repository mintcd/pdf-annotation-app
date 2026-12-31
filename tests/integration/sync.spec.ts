import { expect, test, type Page } from '@playwright/test';
import { SYNC_CONTENT_TYPE } from '@mintcd/sync-engine/server';
import { encodePayload } from '@mintcd/sync-engine/storage';

async function openSettings(page: Page) {
  await page.getByRole('button', { name: 'Open settings', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function addColor(page: Page, color: string, semantics: string) {
  const settings = await openSettings(page);
  await settings.getByPlaceholder('#87ceeb').fill(color);
  await settings.getByPlaceholder('Reference', { exact: true }).fill(semantics);
  await settings.getByRole('button', { name: 'Add color', exact: true }).click();
  await expect(settings.getByText(semantics, { exact: true })).toBeVisible();
}

async function logout(page: Page) {
  await page.getByRole('button', { name: 'Logout', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Login', exact: true })).toBeVisible();
}

test('real app v3 sync: D1 persistence, fresh-browser snapshot bootstrap, cross-account 403, retired 410, and logout revocation', async ({
  browser,
  page,
  context,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8);
  const userA = `sync-a-${suffix}`;
  const userB = `sync-b-${suffix}`;

  const signup = await context.request.post('/api/auth/signup', {
    data: { username: userA, password: 'local-integration-only' },
  });
  expect(signup.status()).toBe(201);
  expect(signup.headers()['set-cookie']).toContain('pdf_annotation_session=');

  await page.goto('/');
  await expect(page.getByTitle('Sync status: synced', { exact: true })).toBeVisible();
  await addColor(page, '#123456', `D1-${suffix}`);
  await expect(page.getByTitle('Sync status: synced', { exact: true })).toBeVisible();

  // Reloading same browser retains synced color in both quick filters and settings
  await page.reload();
  await expect(page.getByTitle('Sync status: synced', { exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Quick filters' }).getByRole('button', { name: `D1-${suffix}` })).toBeVisible();
  const settingsA = await openSettings(page);
  await expect(settingsA.getByText(`D1-${suffix}`, { exact: true })).toBeVisible();

  // Second completely fresh browser profile bootstraps from D1 authority via v3 snapshot
  const secondContext = await browser.newContext();
  try {
    const login2 = await secondContext.request.post('/api/auth/login', {
      data: { username: userA, password: 'local-integration-only' },
    });
    expect(login2.status()).toBe(200);
    const page2 = await secondContext.newPage();
    await page2.goto('/');
    await expect(page2.getByTitle('Sync status: synced', { exact: true })).toBeVisible();
    const settings2 = await openSettings(page2);
    await expect(settings2.getByText(`D1-${suffix}`, { exact: true })).toBeVisible();
  } finally {
    await secondContext.close();
  }

  // Fail-closed cross-account POST /api/sync is rejected with 403
  const crossAccount = await context.request.post('/api/sync', {
    headers: {
      'content-type': SYNC_CONTENT_TYPE,
      origin: 'http://127.0.0.1:4176',
      'sec-fetch-site': 'same-origin',
    },
    data: Buffer.from(
      encodePayload({
        kind: 'pull',
        scope: 'user:other',
        streams: [],
        afterSeq: 0,
      }),
    ),
  });
  expect(crossAccount.status()).toBe(403);

  // Legacy retired endpoints return 410
  for (const endpoint of ['/api/documents', '/api/annotations', '/api/operations']) {
    expect((await context.request.post(endpoint, { data: {} })).status()).toBe(410);
  }

  // Logout revokes opaque session token on server and isolates Account B
  const originalCookie = (await context.cookies()).find((c) => c.name === 'pdf_annotation_session')!;
  await logout(page);
  const revoked = await context.request.get('/api/auth/session', {
    headers: { cookie: `${originalCookie.name}=${originalCookie.value}` },
  });
  expect((await revoked.json()).authenticated).toBe(false);

  const signupB = await context.request.post('/api/auth/signup', {
    data: { username: userB, password: 'local-integration-only' },
  });
  expect(signupB.status()).toBe(201);
  await page.reload();
  await expect(page.getByTitle('Sync status: synced', { exact: true })).toBeVisible();
  const settingsB = await openSettings(page);
  await expect(settingsB.getByText(`D1-${suffix}`, { exact: true })).toHaveCount(0);
  await expect(page.getByText(`D1-${suffix}`, { exact: true })).toHaveCount(0);
});
