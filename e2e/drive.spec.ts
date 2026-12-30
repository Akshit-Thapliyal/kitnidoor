import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';

const headers = { origin: 'http://localhost:3100' };

/** Prepares a public workspace with one route and one bus through the API, which is quicker. */
async function prepare(request: APIRequestContext) {
  const send = async (method: string, url: string, data?: object) => {
    const response = await request.fetch(url, { method, headers, ...(data && { data }) });
    expect(response.ok(), `${method} ${url}`).toBe(true);
    return response.status() === 204 ? null : ((await response.json()) as unknown);
  };
  const me = (await send('POST', '/api/auth/signup', {
    name: 'Asha',
    email: `${randomUUID()}@example.test`,
    password: 'a long test password',
    orgName: 'Drive Campus',
    kind: 'other',
  })) as { orgs: { slug: string }[] };
  const slug = me.orgs[0]?.slug ?? '';
  const org = `/api/orgs/${slug}`;
  await send('PATCH', org, { visibility: 'public' });
  await send('POST', `${org}/vehicles`, { label: 'Bus 4' });
  const looks = { name: 'Gate to library', code: 'B1', color: '#0b6e4f' };
  const { id } = (await send('POST', `${org}/routes`, looks)) as { id: string };
  await send('PUT', `${org}/routes/${id}`, {
    ...looks,
    path: [
      [77.2, 28.6],
      [77.24, 28.6],
    ],
    stops: [
      { name: 'Gate', location: [77.2, 28.6], plannedOffsetS: 0 },
      { name: 'Library', location: [77.24, 28.6], plannedOffsetS: 600 },
    ],
    departures: [],
  });
  await send('POST', `${org}/routes/${id}/publish`);
  const { lineId } = (await send('GET', `${org}/routes/${id}`)) as { lineId: string };
  return { slug, lineId };
}

test('riders follow a trip live, also after the driver was without signal', async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(90_000);
  const { slug, lineId } = await prepare(context.request);
  await context.grantPermissions(['geolocation']);
  const moveTo = (longitude: number) =>
    context.setGeolocation({ longitude, latitude: 28.6, accuracy: 6 });
  await moveTo(77.2);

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
  // About 98 m, which a bus can drive in the time that has passed.
  await moveTo(77.201);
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
  await expect.poll(readLive).toBe(98);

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
