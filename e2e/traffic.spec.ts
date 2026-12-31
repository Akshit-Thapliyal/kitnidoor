import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, hash: string, time: string) {
  await page.clock.setSystemTime(new Date(`2027-01-01T${time}:00+05:30`));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/dehradun${hash}`);
  await expect(page.locator('[data-progress="ready"]')).toBeVisible({ timeout: 45_000 });
}
const example = (page: Page) => page.getByRole('button', { name: 'Show an invented example' });

test('says honestly that no traffic is known, and never shows invented traffic by itself', async ({
  page,
}) => {
  await open(page, '', '18:00');
  await page.getByRole('button', { name: 'Usual traffic' }).click();
  await expect(page.getByRole('heading', { name: 'No traffic is known yet' })).toBeVisible();
  await expect(page.getByText('Very slow')).toHaveCount(0);
});

test('shows how busy roads usually are at any hour', async ({ page }) => {
  await open(page, '#traffic', '03:00');
  await example(page).click();
  await expect(page.getByText('Simulated', { exact: true })).toBeVisible();
  await expect(page.getByText(/^No rides have shown the roads around 3:00/)).toBeVisible();
  await page.getByRole('button', { name: /^Show 6:00/ }).click();
  await expect(page.getByText('Very slow')).toBeVisible();
  await expect(page.getByText(/not live traffic/)).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
});

test('counts usual traffic in directions, and says when to leave', async ({ page }) => {
  await open(page, '#from=30.28500,77.99600&to=30.38200,78.09000&by=car', '18:00');
  const fastest = page.getByRole('list', { name: 'Choices' }).getByRole('button').first();
  await expect(page.getByText('Estimated for clear roads, without traffic.')).toBeVisible();
  const clear = parseInt((await fastest.locator('strong').textContent())!);

  await page.getByText('Bus', { exact: true }).click();
  await example(page).click();
  await page.getByText('Car', { exact: true }).click();
  await expect(page.getByText(/^With usual traffic where shared rides/)).toBeVisible();
  await expect(page.getByText('Simulated', { exact: true })).toBeVisible();
  expect(parseInt((await fastest.locator('strong').textContent())!)).toBeGreaterThan(clear);

  const hours = page.getByRole('slider', { name: 'When to leave' });
  await expect(hours).toHaveAttribute('aria-valuetext', /^At 6:00/);
  await hours.press('ArrowLeft');
  await expect(hours).toHaveAttribute('aria-valuetext', /^At 5:00/);
});
