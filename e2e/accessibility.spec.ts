import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { prepareWorkspace } from './workspace.ts';

/** Finds what a program can find, such as contrast and missing names. It cannot replace a person. */
async function check(page: Page, name: string) {
  // The map draws its own controls and text on a picture.
  const { violations } = await new AxeBuilder({ page }).exclude('.city-map').analyze();
  const found = violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html}`);
  expect.soft(found, name).toEqual([]);
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`every kind of page passes the automatic checks in the ${colorScheme} theme`, async ({
    page,
    context,
  }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    for (const address of ['/', '/login', '/signup', '/accuracy', '/r/demo', '/r/demo-school']) {
      await page.goto(address);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await check(page, address);
    }
    await page.goto('/');
    await page.getByRole('region', { name: 'Next buses' }).getByRole('link').first().click();
    await expect(page.locator('.eta, .big-fact').first()).toBeVisible();
    await check(page, 'a stop with a bus');
    await page.goto('/demo');
    await expect(page.getByText(/need attention|needs attention|No problems/)).toBeVisible();
    await check(page, 'the dispatcher');

    const { slug } = await prepareWorkspace(context.request, {
      origin: 'http://localhost:3100',
      stops: [
        ['Gate', 78.04],
        ['Library', 78.08],
      ],
    });
    for (const address of [
      '/',
      '/workspaces',
      `/w/${slug}`,
      `/w/${slug}?view=routes`,
      `/w/${slug}?view=fleet`,
      `/w/${slug}?view=people`,
      `/w/${slug}/drive`,
      `/w/${slug}/trips`,
    ]) {
      await page.goto(address);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await check(page, address);
    }
    await page.goto(`/w/${slug}?view=routes`);
    await page.getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByLabel('Or enter latitude, longitude')).toBeVisible();
    await check(page, 'the route editor');
  });
}
