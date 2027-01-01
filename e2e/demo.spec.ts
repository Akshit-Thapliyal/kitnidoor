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
  await page.getByRole('link', { name: /I run the buses/ }).click();
  await expect(page.getByRole('heading', { name: 'On the road now' })).toBeVisible();
  await expect(page.getByText(/buses need attention|No problems right now/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^End/ })).toHaveCount(0);
  await page.getByRole('link', { name: 'Parent' }).click();
  await expect(page.getByRole('heading', { name: 'Sample School (invented)' })).toBeVisible();
  await page.getByRole('link', { name: /School bus 3/ }).click();
  await page.getByRole('button', { name: /Clock Tower/ }).click();
  await expect(page.getByText('In a real workspace, your phone can tell you')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tell me when to leave' })).toHaveCount(0);
});

test('the home page answers its own question with our router', async ({ page }) => {
  await page.goto('/');
  const length = page.locator('.far-length');
  await expect(length).toHaveText('34 km');
  await page.getByLabel('To', { exact: true }).selectOption('Railway Station');
  await expect(length).toHaveText(/^\d\.\d km$/);
  // A short way is written in narrow letters.
  await expect
    .poll(() => page.locator('h1 span').evaluate((word) => getComputedStyle(word).fontStretch))
    .toMatch(/^(7|8)\d/);
  // Choosing the start as the goal turns the trip around.
  await page.getByLabel('To', { exact: true }).selectOption('Clock Tower');
  await expect(page.getByLabel('From', { exact: true })).toHaveValue('home.station');
  await page.getByRole('link', { name: 'Open this trip' }).click();
  await expect(page).toHaveURL(/\/dehradun#.*from=30\.314.*to=30\.32/);
});
