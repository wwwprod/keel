import { expect, test } from '@playwright/test';

const STORE = process.env.STORE_URL || 'http://localhost:3000';
const CONSOLE = process.env.KEEL_URL || 'http://localhost:4100';

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => localStorage.setItem('keel_traffic', 'simulated'));
});

test('signed-in customer gets a real answer and the console shows the traced conversation', async ({ page, context }) => {
  await context.addCookies([{ name: 'alder_customer', value: 'cu_maya', url: STORE }]);
  await page.goto(`${STORE}/account`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Hi, Maya' })).toBeVisible();

  await page.getByRole('button', { name: 'Help' }).last().click();
  // Unique per run so the console lookup finds this conversation; worded so it can't be read as an order number.
  const question = `where is my kettle order? sent at ${new Date().toLocaleTimeString('en-US')}`;
  await page.locator('#support-input').fill(question);
  await page.keyboard.press('Enter');

  const reply = page.locator('[data-keel-role="assistant-message"]').last();
  await expect(reply).toContainText(/A10517|kettle/i, { timeout: 60_000 });
  // Copying from a reply is captured by the snippet without any widget code.
  await reply.evaluate((el) => {
    (document.activeElement as HTMLElement | null)?.blur();
    const r = document.createRange();
    r.selectNodeContents(el);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(r);
  });
  await page.keyboard.press('ControlOrMeta+C');
  // Replies usually link the order; the model decides, so only follow it when present.
  const linked = (await reply.getByRole('link').count()) > 0;
  if (linked) {
    await reply.getByRole('link').first().click();
    await page.waitForLoadState('networkidle');
  }
  await page.goto('about:blank'); // flush the snippet

  await expect
    .poll(async () => {
      await page.goto(`${CONSOLE}/conversations?range=24h`);
      return page.getByText(question).count();
    }, { timeout: 30_000 })
    .toBeGreaterThan(0);

  const href = await page.getByText(question).first().locator('xpath=ancestor::a[1]').getAttribute('href');
  expect(href).toMatch(/^\/conversations\/cv_/);
  await page.goto(`${CONSOLE}${href}`);
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('Conversations');
  // Server events are batched every second; reload until the whole trace has landed.
  await expect(async () => {
    await page.reload();
    await expect(page.getByText(/model call/).first()).toBeVisible({ timeout: 1500 });
    await expect(page.getByText(/Copied \d+ characters from the reply/)).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 30_000 });
  await expect(page.getByText('lookup_order').or(page.getByText('list_customer_orders')).first()).toBeVisible();
  if (linked) await expect(page.getByText(/Followed link to/)).toBeVisible();
  await expect(page.getByText(/model call/).first()).toBeVisible();
  await expect(page.getByText(/Copied \d+ characters from the reply/)).toBeVisible();
});

test('guest can browse, add to cart and see the cart', async ({ page }) => {
  await page.goto(`${STORE}/products/burr-grinder-s1`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.getByRole('button', { name: 'Added to cart' })).toBeVisible();
  await page.goto(`${STORE}/cart`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('link', { name: 'Burr Grinder S1' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in to check out' })).toBeVisible();
});

test('console pages render without errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const path of ['/', '/conversations', '/behavior', '/insights', '/prompts', '/experiments', '/install']) {
    const res = await page.goto(`${CONSOLE}${path}?range=all`);
    expect(res?.status(), path).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  }
  expect(errors).toEqual([]);
});
