import { expect, test, type Page } from '@playwright/test';

/** Open the prebuilt computer (a direct sandbox link skips the boot screen). */
async function prebuilt(page: Page): Promise<void> {
  await page.goto('./#/sandbox?new=prebuilt');
  await expect(page.getByRole('heading', { name: 'My first computer' })).toBeVisible();
}

test.describe('tinkering tools', () => {
  test.beforeEach(async ({ page }) => {
    await prebuilt(page);
  });

  test('assemble an example into the ROM and stop at a breakpoint', async ({ page }) => {
    await page.getByRole('tab', { name: /Code/ }).click();
    const code = page.getByRole('tabpanel', { name: 'Code' });
    await code.getByLabel('Open an example program').selectOption('led-counter');
    await expect(code.getByText('16 bytes')).toBeVisible();
    await code.getByRole('button', { name: /Load into ROM/ }).click();
    await expect(code.getByTitle('The chip holds exactly these bytes')).toBeVisible();

    // A breakpoint on a label from the program.
    await page.getByRole('tab', { name: /Debug/ }).click();
    const debug = page.getByRole('tabpanel', { name: 'Debug' });
    const bp = debug.getByLabel('Breakpoint', { exact: true });
    await bp.fill('wait');
    await bp.press('Enter');
    await expect(debug.getByText('0x07 wait')).toBeVisible();

    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await expect(page.getByText(/Stopped at breakpoint wait \(0x07\)/).first()).toBeVisible({
      timeout: 15_000,
    });
  });

  test('the logic analyzer records the CPU buses', async ({ page }) => {
    await page.getByRole('tab', { name: /Analyzer/ }).click();
    const panel = page.getByRole('tabpanel', { name: 'Analyzer' });
    await panel.getByRole('button', { name: 'CPU buses' }).click();
    await expect(panel.getByLabel('Signal name')).toHaveCount(4);
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    // The clock's value column reads 0 or 1 once samples arrive.
    await expect(panel.locator('.val').first()).toHaveText(/^[01]$/, { timeout: 15_000 });
  });

  test('a stuck wire shows up as a problem and can be repaired', async ({ page }) => {
    await page.getByRole('tab', { name: /Problems/ }).click();
    const panel = page.getByRole('tabpanel', { name: 'Problems' });
    await panel.getByLabel('Wire to break').selectOption({ label: 'CPU DATA' });
    await panel.getByRole('button', { name: 'Stick', exact: true }).click();
    await expect(panel.getByText('CPU DATA bit 0 stuck at 1').first()).toBeVisible();
    await panel.getByRole('button', { name: 'Repair all' }).click();
    await expect(panel.getByText('No stuck wires.')).toBeVisible();
  });

  test('the Microcode Lab opens from the CPU and closes again', async ({ page }) => {
    // Select the CPU from the keyboard: [ and ] visit the parts one by one.
    for (let i = 0; i < 20; i++) {
      if (await page.getByRole('button', { name: /Microcode Lab/ }).isVisible()) break;
      await page.keyboard.press(']');
    }
    await page.getByRole('button', { name: /Microcode Lab/ }).click();
    const lab = page.getByRole('dialog', { name: 'Microcode Lab' });
    await expect(lab).toBeVisible();
    await expect(lab.getByText('No problems spotted.')).toBeVisible();
    await lab.getByRole('button', { name: 'Close' }).click();
    await expect(lab).toBeHidden();
  });
});
