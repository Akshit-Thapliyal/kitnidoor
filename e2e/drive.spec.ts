import { expect, test } from '@playwright/test';
import { prepareWorkspace } from './workspace.ts';

test('riders follow a trip live, also after the driver was without signal', async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(90_000);
  const { slug, lineId } = await prepareWorkspace(context.request, {
    origin: 'http://localhost:3100',
    stops: [
      ['Gate', 78.04],
      ['Library', 78.08],
    ],
  });
  await context.grantPermissions(['geolocation']);
  const moveTo = (longitude: number) =>
    context.setGeolocation({ longitude, latitude: 30.32, accuracy: 6 });
  await moveTo(78.04);

  const riderContext = await browser.newContext();
  const rider = await riderContext.newPage();
  await rider.goto(`/r/${slug}/routes/${lineId}`);
  await expect(rider.getByRole('heading', { name: 'The bus has not started yet' })).toBeVisible();
  await rider.getByRole('button', { name: /Library/ }).click();

  await page.goto(`/w/${slug}/drive`);
  await page.getByRole('button', { name: 'Start trip' }).click();
  await expect(page.getByRole('heading', { name: 'Sharing location' })).toBeVisible();
  await expect(rider.getByRole('heading', { name: 'Live', exact: true })).toBeVisible();
  const eta = rider.locator('.eta');
  await expect(eta).toHaveText(/^(9|10) min$/);

  // A tunnel: points are kept on the phone, also when the page is loaded again afterwards.
  await context.setOffline(true);
  await page.waitForTimeout(5000);
  // About 96 m, which a bus can drive in the time that has passed.
  await moveTo(78.041);
  await expect(page.getByRole('heading', { name: /No internet\. [1-9]/ })).toBeVisible({
    timeout: 15_000,
  });
  await context.setOffline(false);
  await expect(page.getByRole('heading', { name: 'Sharing location' })).toBeVisible({
    timeout: 15_000,
  });
  const readLive = async () => {
    const response = await context.request.get(`/api/rider/${slug}/routes/${lineId}/live`);
    const { trips } = (await response.json()) as { trips: { distanceM: number }[] };
    return Math.round(trips[0]?.distanceM ?? 0);
  };
  await expect.poll(readLive).toBe(96);

  // A reload during the trip goes on without another press.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sharing location' })).toBeVisible({
    timeout: 15_000,
  });

  await page.getByRole('button', { name: 'End trip' }).click();
  await page.getByRole('button', { name: 'End trip' }).click();
  await expect(page.getByText('Your location is not shared any more')).toBeVisible();
  await expect(rider.getByRole('heading', { name: 'The bus has not started yet' })).toBeVisible();

  await page.goto(`/w/${slug}/trips`);
  await page.getByRole('link', { name: /Bus 4/ }).click();
  await expect(page.getByText('Ended by the driver')).toBeVisible();
  await expect(page.getByRole('row', { name: /^Gate/ })).toContainText(/\d:\d\d/);
  await riderContext.close();
});
