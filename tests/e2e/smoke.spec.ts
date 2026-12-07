import { expect, test } from '@playwright/test';

test('boots into the start menu', async ({ page }) => {
  await page.goto('./');
  // Skip the BIOS boot screen.
  await page.keyboard.press('Space');
  await expect(page.getByRole('navigation', { name: 'Start menu' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Prebuilt computer/ })).toBeVisible();
});

test('settings persist across reloads', async ({ page }) => {
  await page.goto('./#/settings');
  const crt = page.getByLabel('CRT effect (scanlines and glow)');
  await crt.uncheck();
  await page.reload();
  await expect(page.getByLabel('CRT effect (scanlines and glow)')).not.toBeChecked();
});
