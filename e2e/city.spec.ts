import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const map = (page: Page) => page.getByRole('application');
const place = (page: Page) => page.getByRole('article');

async function open(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(String(error)));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/dehradun');
  await expect(page.locator('[data-detail]')).toBeVisible({ timeout: 30_000 });
  return problems;
}

/** Shares of dark and of different colours, to see that something is really drawn. */
async function look(page: Page) {
  const picture = (await page.screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const paper = new OffscreenCanvas(80, 80).getContext('2d');
    if (!paper) throw new Error('No canvas');
    paper.drawImage(image, 0, 0, 80, 80);
    const { data: pixels } = paper.getImageData(0, 0, 80, 80);
    const colours = new Set<number>();
    let brightness = 0;
    for (let at = 0; at < pixels.length; at += 4) {
      const [red = 0, green = 0, blue = 0] = pixels.subarray(at, at + 3);
      colours.add(((red >> 4) << 8) | ((green >> 4) << 4) | (blue >> 4));
      brightness += (red + green + blue) / 3 / 6400;
    }
    return { colours: colours.size, brightness };
  }, picture);
}

test('draws the valley without asking any other site, by day and at night', async ({ page }) => {
  const others: string[] = [];
  page.on('request', (request) => {
    const { hostname, protocol } = new URL(request.url());
    if (protocol.startsWith('http') && hostname !== 'localhost') others.push(request.url());
  });
  const problems = await open(page);
  const time = page.getByRole('slider', { name: 'Time of day' });
  await time.fill('11');
  await page.waitForTimeout(700);
  const day = await look(page);
  await time.fill('22');
  await page.waitForTimeout(700);
  const night = await look(page);
  expect(day.colours).toBeGreaterThan(40);
  expect(day.brightness).toBeGreaterThan(150);
  expect(night.brightness).toBeLessThan(90);
  expect(others).toEqual([]);
  expect(problems).toEqual([]);
});

test('finds a place with the keyboard and tells its height', async ({ page }) => {
  await open(page);
  const search = page.getByRole('combobox');
  await search.fill('clock tow');
  await expect(page.getByRole('option').first()).toContainText('Clock Tower');
  await search.press('Enter');
  await expect(place(page)).toContainText('Clock Tower');
  // Dehradun's centre lies between 640 and 700 m.
  await expect(place(page)).toContainText(/6[4-9]\d m above sea level/);
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(place(page)).toBeHidden();

  await search.fill('Connaught Place');
  await expect(page.getByText('Nothing with that name in Dehradun.')).toBeVisible();
});

test('moves, turns and picks a place with keys alone', async ({ page }) => {
  await open(page);
  await map(page).focus();
  await page.keyboard.press('Enter');
  const before = await place(page).getByRole('heading').textContent();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('+');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(place(page).getByRole('heading')).not.toHaveText(before ?? '');
});

test('says so when the map cannot load, and tries again', async ({ page }) => {
  await page.route('**/dehradun-base.kdm', (route) => route.abort(), { times: 1 });
  await page.goto('/dehradun');
  await expect(page.getByRole('alert')).toContainText('The map could not start.');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('[data-detail]')).toBeVisible({ timeout: 30_000 });
});

test('has no accessibility faults, and speaks Hindi', async ({ page }) => {
  await open(page);
  for (const hour of ['12', '23']) {
    await page.getByRole('slider').fill(hour);
    await page.waitForTimeout(700);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
  }
  await page.getByRole('button', { name: 'हिन्दी में देखें' }).click();
  await expect(page.getByRole('heading', { name: 'देहरादून' })).toBeVisible();
});
