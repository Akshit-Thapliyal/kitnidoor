import { expect, test } from '@playwright/test';
import { prepareWorkspace } from './workspace.ts';

test('draws a route on our own map, by touch and by keys, and asks no other site', async ({
  page,
  context,
}) => {
  const asked: string[] = [];
  page.on('request', (request) => {
    const { protocol, host } = new URL(request.url());
    if (protocol.startsWith('http') && host !== 'localhost:3100') asked.push(host);
  });
  const { slug } = await prepareWorkspace(context.request, {
    origin: 'http://localhost:3100',
    stops: [
      ['Gate', 78.04],
      ['Library', 78.06],
    ],
  });
  const length = page.getByText(/^Line: /);
  await page.goto(`/w/${slug}?view=routes`);
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(length).toContainText('Line: 1.9 km');

  // The straight line between two stops becomes a way along the streets.
  await page.getByRole('button', { name: 'Follow the roads' }).click();
  await expect(length).toContainText(/Line: (2\.[1-9]|3\.\d) km/);

  const second = page.getByRole('button', { name: '2: Library, on the map' });
  const place = async () => {
    // The map flies to the new line first.
    await page.waitForTimeout(2500);
    const box = await second.boundingBox();
    if (!box) throw new Error('The stop is not on the map');
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const before = await place();
  await page.mouse.move(before.x, before.y);
  await page.mouse.down();
  await page.mouse.move(before.x - 40, before.y - 30, { steps: 4 });
  await page.mouse.up();
  const after = await place();
  expect(Math.abs(after.x - (before.x - 40))).toBeLessThan(3);
  expect(Math.abs(after.y - (before.y - 30))).toBeLessThan(3);
  await second.press('ArrowLeft');
  await expect.poll(async () => (await place()).x).toBeLessThan(after.x - 3);

  await page.mouse.click(before.x, before.y);
  await expect(page.getByLabel('Name of stop 3')).toHaveValue('Stop 3');
  await page.getByRole('button', { name: 'Add stop here' }).click();
  await expect(page.getByLabel('Name of stop 4')).toHaveValue('Stop 4');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByLabel('Name of stop 4')).toHaveCount(0);
  expect(asked).toEqual([]);
});
