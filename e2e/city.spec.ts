import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const map = (page: Page) => page.getByRole('application');
const place = (page: Page) => page.getByRole('article');

/** From the Clock Tower to the Forest Research Institute, by car. */
const WAY = '#30.32460,78.04190,9000m,0,0&from=30.32460,78.04190&to=30.34370,77.99950&by=car';

/** The map says so when everything for the present view was loaded and drawn. */
const isComplete = (page: Page) =>
  expect(page.locator('[data-complete]')).toBeVisible({ timeout: 45_000 });

async function open(page: Page, hash = ''): Promise<string[]> {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(String(error)));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/dehradun${hash}`);
  await isComplete(page);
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
    let black = 0;
    for (let at = 0; at < pixels.length; at += 4) {
      const [red = 0, green = 0, blue = 0] = pixels.subarray(at, at + 3);
      colours.add(((red >> 4) << 8) | ((green >> 4) << 4) | (blue >> 4));
      if (red + green + blue < 6) black++;
      brightness += (red + green + blue) / 3 / 6400;
    }
    return { colours: colours.size, brightness, black };
  }, picture);
}

test('draws the valley without asking any other site, by day and at night', async ({ page }) => {
  const others: string[] = [];
  page.on('request', (request) => {
    const { hostname, protocol } = new URL(request.url());
    if (protocol.startsWith('http') && hostname !== 'localhost') others.push(request.url());
  });
  const problems = await open(page);
  await page.getByRole('button', { name: 'Sun and motion' }).click();
  const time = page.getByRole('slider', { name: 'Time of day' });
  await time.fill('11');
  await page.waitForTimeout(700);
  const day = await look(page);
  await time.fill('22');
  await page.waitForTimeout(700);
  const night = await look(page);
  expect(day.colours).toBeGreaterThan(40);
  expect(day.brightness).toBeGreaterThan(120);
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
  await page.route('**/map/base.kdm*', (route) => route.abort());
  await page.goto('/dehradun');
  await expect(page.getByRole('alert')).toContainText('The map could not start.', {
    timeout: 15_000,
  });
  await page.unroute('**/map/base.kdm*');
  await page.getByRole('button', { name: 'Try again' }).click();
  await isComplete(page);
});

test('has no accessibility faults, and speaks Hindi', async ({ page }) => {
  await open(page, WAY);
  await expect(page.getByRole('button', { name: /Fastest/ })).toBeVisible();
  await page.getByRole('button', { name: 'Sun and motion' }).click();
  for (const hour of ['12', '23']) {
    await page.getByRole('slider').fill(hour);
    await page.waitForTimeout(700);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
  }
  await page.getByRole('button', { name: 'Close directions' }).click();
  await page.getByRole('button', { name: 'हिन्दी में देखें' }).click();
  await expect(page.getByRole('heading', { name: 'देहरादून' })).toBeVisible();
});

test('finds ways between two places with the keyboard, and shares them', async ({ page }) => {
  const problems = await open(page);
  await page.getByRole('button', { name: 'Directions' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('combobox', { name: 'From' }).fill('clock tow');
  await page.keyboard.press('Enter');
  // The other end is asked for next, without a click.
  await expect(page.getByRole('combobox', { name: 'To' })).toBeFocused();
  await page.keyboard.type('forest research inst');
  await page.keyboard.press('Enter');

  const choices = page.getByRole('list', { name: 'Choices' }).getByRole('button');
  await expect(choices.first()).toContainText(/\d+ min.*Fastest/);
  await expect(choices.first()).toHaveAttribute('aria-pressed', 'true');
  expect(await choices.count()).toBeGreaterThan(1);
  await choices.nth(1).click();
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('radio', { name: 'Walk' }).check({ force: true });
  await expect(choices.first()).toContainText(/1 h \d+ min/);
  await page.getByRole('button', { name: /\d+ steps/ }).click();
  await expect(page.getByText('You are there')).toBeVisible();

  // The address brings somebody else to the same way.
  await expect(page).toHaveURL(/from=.*to=.*by=foot/);
  await page.reload();
  await expect(choices.first()).toContainText(/1 h \d+ min/, { timeout: 30_000 });
  await expect(page.getByRole('combobox', { name: 'To' })).toHaveValue(/Forest Research/);
  expect(problems).toEqual([]);
});

test('says so when the roads cannot load or none is near, and tries again', async ({ page }) => {
  await page.route('**/map/roads.kdr*', (route) => route.abort());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/dehradun${WAY}`);
  await expect(page.getByRole('alert')).toContainText('The roads could not be loaded.', {
    timeout: 30_000,
  });
  await page.unroute('**/map/roads.kdr*');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: /Fastest/ })).toBeVisible();
});

/** Everything below was reported by a user of the first version. */
test('can be opened again and again, also after the graphics card was reset', async ({ page }) => {
  const problems = await open(page);
  for (let round = 0; round < 3; round++) {
    await page.getByRole('link', { name: 'KitniDoor home' }).click();
    await page.getByRole('link', { name: 'Open the map' }).click();
    await expect(page.locator('[data-progress="ready"]')).toBeVisible({ timeout: 30_000 });
  }
  await page.goto('/dehradun#30.35000,78.06000,2000m,40,50');
  await page.reload();
  await isComplete(page);
  await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.city-map canvas');
    canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  });
  // It comes back by itself, with the same view.
  await expect(page.locator('[data-complete]')).toHaveCount(0);
  await isComplete(page);
  await expect(page.getByRole('alert')).toBeHidden();
  await expect(page).toHaveURL(/#30\.35000,78\.06000,2000m,40,50$/);
  expect(problems).toEqual([]);
});

const viewIn = (page: Page) => {
  const [lat = 0, lng = 0, distanceM = 0, bearing = 0, pitch = 0] = new URL(page.url()).hash
    .slice(1)
    .split(',')
    .map(Number.parseFloat);
  return { lat, lng, distanceM, bearing, pitch };
};

test('moves freely: the place under the mouse stays under the mouse', async ({ page }) => {
  await open(page, '#30.32000,78.04000,4000m,0,0');
  const box = await map(page).boundingBox();
  if (!box) throw new Error('No map');
  const [x, y] = [box.width / 2, box.height * 0.4];
  const metresPerPx = 4000 / (box.height / 2 / Math.tan(Math.PI / 10));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 100, y + 60, { steps: 6 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  // The address follows within a second.
  const off = () => {
    const { lng, lat } = viewIn(page);
    const eastM = (lng - 78.04) * 96_100 - 100 * metresPerPx;
    const northM = (lat - 30.32) * 111_320 - 60 * metresPerPx;
    return Math.hypot(eastM, northM);
  };
  await expect.poll(off).toBeLessThan(15);

  // The right button turns and tilts, and nothing pulls the view back.
  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(x + 60, y - 150, { steps: 6 });
  await page.mouse.up({ button: 'right' });
  await expect.poll(() => viewIn(page).pitch).toBeGreaterThan(45);
  expect(viewIn(page).bearing).toBeGreaterThan(300);
});

test('shows ground or sky in every corner, wherever the reader goes', async ({ page }) => {
  // The far corners of the area, from as high as the camera can go.
  for (const hash of [
    '#30.06000,78.35000,95000m,135,0',
    '#30.60000,77.73000,95000m,315,60',
    '#30.60000,78.35000,95000m,45,84',
    '#30.06000,77.73000,20000m,225,84',
  ]) {
    await page.goto('about:blank');
    await open(page, hash);
    // Only the map itself. Where nothing is drawn, its canvas is black.
    await page.addStyleTag({ content: '.city > :not(.city-map) { display: none !important }' });
    const { black } = await look(page);
    expect(black, hash).toBe(0);
  }
});

test('never writes its view into the address of the next page', async ({ page }) => {
  await open(page, '#30.32400,78.04100,11000m,0,0&lines');
  // On a slow phone the next page takes a while, and the map is still there and moving.
  await page.route(/RidePage/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await page.getByRole('region', { name: 'Buses and Vikrams' }).getByRole('link').click();
  await page.evaluate(() =>
    document
      .querySelector('.city-map')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })),
  );
  await expect(page.getByRole('heading', { name: 'Record a ride' })).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
});

test('follows a link that is pasted while the map is open', async ({ page }) => {
  await open(page, '#30.32400,78.04100,11000m,0,0');
  await page.goto('/dehradun#30.35000,78.06000,2000m,40,50');
  await isComplete(page);
  await expect(page.getByRole('button', { name: '3D' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/#30\.35000,78\.06000,2000m,40,50$/);
});
