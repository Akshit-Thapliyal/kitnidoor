import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/** From near the bus station to Rajpur, by bus. */
const TRIP = '#from=30.28500,77.99600&to=30.38200,78.09000&by=transit';

async function open(page: Page, hash: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/dehradun${hash}`);
  await expect(page.locator('[data-progress="ready"]')).toBeVisible({ timeout: 45_000 });
}
const example = (page: Page) => page.getByRole('button', { name: 'Show an invented example' });

test('says honestly that no routes are known, and invites to record', async ({ page }) => {
  await open(page, '');
  await page.getByRole('button', { name: 'Buses and Vikrams' }).click();
  await expect(page.getByRole('heading', { name: 'No routes are known yet' })).toBeVisible();
  await page.getByRole('region', { name: 'Buses and Vikrams' }).getByRole('link').click();
  await expect(page).toHaveURL(/\/dehradun\/ride$/);
});

test('shows the example only when asked, and always marked as invented', async ({ page }) => {
  await open(page, '#lines');
  await example(page).click();
  await expect(page.getByText('Invented routes and traffic. Do not travel by them.')).toBeVisible();
  const lines = page.getByRole('region', { name: 'Buses and Vikrams' });
  await expect(lines.getByRole('listitem')).toHaveCount(14);

  await lines.getByRole('listitem').first().getByRole('button').click();
  await expect(page.getByText('Usual wait')).toBeVisible();
  await expect(page.getByText('Simulated', { exact: true })).toBeVisible();
  const title = await lines.getByRole('heading').textContent();
  await page.getByRole('button', { name: 'Show the way back' }).click();
  await expect(lines.getByRole('heading')).not.toHaveText(title!);

  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  await page.getByRole('button', { name: 'All lines' }).click();
  await page.getByRole('button', { name: 'Hide' }).click();
  await expect(page.getByRole('heading', { name: 'No routes are known yet' })).toBeVisible();
});

test('plans a trip by bus that starts now', async ({ page }) => {
  await page.clock.setSystemTime(new Date('2027-01-01T11:00:00+05:30'));
  await open(page, TRIP);
  await example(page).click();
  const choices = page.getByRole('list', { name: 'Choices' });
  await expect(choices.getByRole('button').first()).toContainText('Leave now');
  await expect(choices.getByRole('button').first()).toContainText(/Arrive 1[12]:\d\d/);
  await expect(page.getByText(/^Get off at/).first()).toBeVisible();
  await expect(page.getByText('Simulated', { exact: true })).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
});

test('names the first ride of the morning at night', async ({ page }) => {
  await page.clock.setSystemTime(new Date('2027-01-01T23:30:00+05:30'));
  await open(page, TRIP);
  await example(page).click();
  await expect(page.getByText(/Nothing runs now. Leave at 7:00/).first()).toBeVisible();
});

test('says so when the lines cannot be loaded, and tries again', async ({ page }) => {
  let isBroken = true;
  await page.route('**/api/city/network', (route) =>
    isBroken ? route.fulfill({ status: 500, json: {} }) : route.continue(),
  );
  await open(page, '#lines');
  await expect(page.getByRole('alert')).toHaveText(/could not be loaded/, { timeout: 15_000 });
  isBroken = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'No routes are known yet' })).toBeVisible();
});
