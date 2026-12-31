import { expect, test, type Page } from '@playwright/test';

/** Moves with the Tab key until the control has focus, as a person without a mouse would. */
async function tabTo(page: Page, name: string | RegExp, role: 'button' | 'textbox' | 'link') {
  const target = page.getByRole(role, { name, exact: typeof name === 'string' });
  await expect(target).toBeEnabled();
  for (let presses = 0; presses < 80; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`The Tab key never reached "${String(name)}"`);
}

test('a new owner publishes a route with the keyboard, and a visitor sees it', async ({
  page,
  browser,
}, testInfo) => {
  const type = (text: string) => page.keyboard.type(text);
  const press = async (name: string | RegExp) => {
    await tabTo(page, name, 'button');
    await page.keyboard.press('Enter');
  };

  await page.goto('/signup');
  await page.getByLabel('Name of your school, company or campus').fill('Browser Campus');
  await page.getByLabel('Your name').fill('Asha');
  await page.getByLabel('Email').fill(`asha-${testInfo.project.name}@example.test`);
  await page.getByLabel('Password').fill('a long test password');
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.getByRole('heading', { name: 'Browser Campus' })).toBeVisible();
  await tabTo(page, 'Routes', 'link');
  await page.keyboard.press('Enter');

  await press('New route');
  await type('B1');
  await page.keyboard.press('Tab');
  await type('Gate to library');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Draw the route line first.')).toBeVisible();

  const place = async (coordinates: string) => {
    await tabTo(page, 'Or enter latitude, longitude', 'textbox');
    await type(coordinates);
    await page.keyboard.press('Enter');
  };
  await place('30.32, 78.04');
  await place('30.32, 78.06');
  // Arrow keys choose between the two tools.
  await page.getByRole('radio', { name: 'Line' }).focus();
  await page.keyboard.press('ArrowRight');
  await place('30.32, 78.04');
  await place('30.32, 78.06');
  await expect(page.getByLabel('Name of stop 2')).toHaveValue('Stop 2');
  await press('Suggest times');
  await press('Add departure');
  await press('Publish');

  await expect(page.getByText('Published', { exact: true })).toBeVisible();
  const link = await page.getByRole('link', { name: 'View as rider' }).getAttribute('href');
  expect(link).toBeTruthy();

  const context = await browser.newContext();
  const visitor = await context.newPage();
  await visitor.goto(link ?? '');
  const workspaceIsPrivate = visitor.getByRole('heading', { name: 'This page may be private' });
  await expect(workspaceIsPrivate).toBeVisible();

  await page.getByRole('link', { name: 'People' }).click();
  await page.getByRole('button', { name: 'Let anyone with the link see buses' }).click();
  await expect(page.getByText('Anyone with this link can see your buses.')).toBeVisible();
  await visitor.reload();
  await expect(visitor.getByRole('heading', { name: 'Gate to library' })).toBeVisible();
  await visitor.getByRole('button', { name: /Stop 2/ }).click();
  await expect(visitor.getByRole('link', { name: 'Walk there' })).toHaveAttribute(
    'href',
    /destination=30\.32,78\.06$/,
  );
  // Nothing may stick out sideways, on any screen size.
  for (const shown of [page, visitor]) {
    const overflow = await shown.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  }
  await context.close();
});
