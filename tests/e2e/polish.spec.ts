import { expect, test, type Page } from '@playwright/test';

const board = (page: Page) => page.getByRole('application', { name: /Circuit board/ });

/** Every button and link that has no name a screen reader could read out. */
async function unnamed(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const nameOf = (el: Element): string => {
      const label = el.getAttribute('aria-label') ?? el.getAttribute('title') ?? '';
      const by = el.getAttribute('aria-labelledby');
      const labelled = by ? (document.getElementById(by)?.textContent ?? '') : '';
      const alt = [...el.querySelectorAll('[aria-label], img[alt]')]
        .map((x) => x.getAttribute('aria-label') ?? x.getAttribute('alt') ?? '')
        .join(' ');
      return `${label} ${labelled} ${el.textContent ?? ''} ${alt}`.trim();
    };
    return [...document.querySelectorAll('button, a[href], [role="button"], [role="tab"]')]
      .filter((el) => (el as HTMLElement).offsetParent !== null && !nameOf(el))
      .map((el) => el.outerHTML.slice(0, 120));
  });
}

test.describe('polish and access', () => {
  test('wires two parts together with the keyboard alone', async ({ page }) => {
    await page.goto('./#/sandbox?new=empty');
    await expect(page.getByText('An empty board')).toBeVisible();

    // Parts come from the drawer's search box: type, then Enter.
    const search = page.getByPlaceholder(/Find a part/);
    await search.fill('input switch');
    await search.press('Enter');
    await expect(page.getByText('An empty board')).toBeHidden();
    await search.fill('output lamp');
    await search.press('Enter');

    // The new lamp is selected. Enter on the board moves into its settings and pins.
    await board(page).focus();
    await page.keyboard.press('Enter');
    const start = page.getByRole('button', { name: 'Start a wire from Output Lamp · A' });
    await start.focus();
    await page.keyboard.press('Enter');

    // Back on the board: ] picks the switch, and Enter lands on its first pin.
    await expect(board(page)).toBeFocused();
    await page.keyboard.press(']');
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('button', { name: 'Connect Output Lamp · A to Input Switch · Y' }),
    ).toBeFocused();
    await page.keyboard.press('Space');

    // Wired: the pin counts one wire, and focus stays on the same button.
    await expect(page.getByRole('button', { name: 'Start a wire from Input Switch · Y' })).toBeFocused();
    await expect(page.locator('.pins li').first()).toContainText('1×');
  });

  test('a small phone gets a friendly notice, once a visit', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await page.goto('./#/sandbox?new=prebuilt');
    const notice = page.getByRole('dialog', { name: 'Best on a bigger screen' });
    await expect(notice).toBeVisible();
    await notice.getByRole('button', { name: 'Look around anyway' }).click();
    await expect(notice).toBeHidden();
    await expect(board(page)).toBeVisible();

    await page.reload();
    await expect(board(page)).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Best on a bigger screen' })).toBeHidden();
  });

  test('every button and link has a name', async ({ page }) => {
    await page.goto('./#/sandbox?new=prebuilt');
    await expect(page.getByRole('heading', { name: 'My first computer' })).toBeVisible();
    expect(await unnamed(page)).toEqual([]);

    await page.goto('./#/settings');
    await expect(page.getByText('Your progress')).toBeVisible();
    expect(await unnamed(page)).toEqual([]);

    await page.goto('./#/challenges');
    await expect(page.getByRole('heading', { name: 'Discoveries' })).toBeVisible();
    expect(await unnamed(page)).toEqual([]);

    await page.goto('./#/guide/cpu');
    await expect(page.locator('#entry-title')).toHaveText('CPU');
    expect(await unnamed(page)).toEqual([]);
  });

  test('the start menu offers to go back to the board you left', async ({ page }) => {
    await page.goto('./#/sandbox?new=prebuilt');
    await expect(page.getByRole('heading', { name: 'My first computer' })).toBeVisible();
    await page.getByRole('link', { name: 'Start menu' }).click();
    await page.getByRole('link', { name: /Continue/ }).click();
    await expect(page.getByRole('heading', { name: 'My first computer' })).toBeVisible();
  });

  test('P picks up the probe wherever the focus is', async ({ page }) => {
    await page.goto('./#/sandbox?new=prebuilt');
    await page.getByRole('button', { name: 'Fit the board' }).click();
    await page.keyboard.press('p');
    await expect(page.getByText('Probe: click a wire or a pin').first()).toBeVisible();
    await page.keyboard.press('p');
    await expect(page.getByText('Probe: click a wire or a pin')).toHaveCount(0);
  });
});
