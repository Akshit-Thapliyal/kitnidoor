import { expect, test } from '@playwright/test';

test('a visitor reaches the next arrival at a stop from the front page', async ({ page }) => {
  await page.goto('/');
  const board = page.getByRole('region', { name: 'Next buses' });
  await expect(board.getByText('Simulated buses')).toBeVisible();
  await expect(board.getByRole('listitem')).toHaveCount(5);
  await board.getByRole('link').first().click();
  await expect(page.getByText('Simulated buses')).toBeVisible();
  const stop = page.getByRole('region', { name: 'Your stop' });
  await expect(stop.locator('.eta, .big-fact').first()).toBeVisible();
});

test('the demo shows the dispatcher and the parent view, and offers nothing to change', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Try the demo' }).click();
  await expect(page.getByRole('heading', { name: 'On the road now' })).toBeVisible();
  await expect(page.getByText(/buses need attention|No problems right now/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^End/ })).toHaveCount(0);
  await page.getByRole('link', { name: 'Visakhapatnam' }).click();
  await expect(page.getByText('Replay of recorded trips')).toBeVisible();
  await expect(page.getByText(/buses need attention|No problems right now/)).toBeVisible();
  await page.getByRole('link', { name: 'Parent' }).click();
  await expect(page.getByRole('heading', { name: 'Sample School (invented)' })).toBeVisible();
  await page.getByRole('link', { name: /School bus 3/ }).click();
  await page.getByRole('button', { name: /India Gate/ }).click();
  await expect(page.getByText('In a real workspace, your phone can tell you')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tell me when to leave' })).toHaveCount(0);
});
