import { expect, test } from '@playwright/test';

test.describe('learning and playing', () => {
  test('a Field Guide page drops a working example on the board', async ({ page }) => {
    await page.goto('./#/guide/gate-nand');
    await expect(page.getByRole('heading', { name: 'NAND gate' }).first()).toBeVisible();
    await page
      .getByRole('button', { name: /Try it/ })
      .first()
      .click();
    await expect(page).toHaveURL(/#\/sandbox/);
    await expect(page.getByText('Added “NAND gate” to your board.', { exact: false })).toBeVisible();
  });

  test('a challenge checks your board and says what is missing', async ({ page }) => {
    await page.goto('./#/challenges');
    const card = page.locator('li', { has: page.getByRole('heading', { name: 'XOR from NANDs' }) });
    await card.getByRole('link', { name: /Start/ }).click();
    await expect(page).toHaveURL(/#\/sandbox/);
    await page.getByRole('button', { name: 'Check', exact: true }).click();
    await expect(page.getByText('Not yet')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Add some NAND gates between the switches and the lamp.')).toBeVisible();
  });

  test('“What’s happening?” explains the running machine', async ({ page }) => {
    await page.goto('./#/sandbox?new=prebuilt');
    await expect(page.getByRole('heading', { name: 'My first computer' })).toBeVisible();
    await page.getByRole('button', { name: 'What’s happening?' }).click();
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    const panel = page.getByRole('region', { name: 'What’s happening?' });
    await expect(panel.getByText(/The CPU (runs about|is working through)/)).toBeVisible({ timeout: 10_000 });
  });

  test('discoveries pop up once and collect on the Challenges page', async ({ page }) => {
    await page.goto('./#/sandbox?new=prebuilt');
    await expect(page.getByRole('heading', { name: 'My first computer' })).toBeVisible();
    await page.keyboard.press('m');
    await expect(page.getByText('Discovery: Slow motion')).toBeVisible();
    await page.goto('./#/challenges/discoveries');
    await expect(page.getByText('1 of 35 found')).toBeVisible();
    await expect(page.getByText('Slow motion', { exact: true })).toBeVisible();
  });
});
