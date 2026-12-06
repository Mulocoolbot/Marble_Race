import { expect, test } from '@playwright/test';
import { attachErrorWatchers } from './helpers';

const FORBIDDEN_INDONESIAN_UI_REGEX =
  /\b(Kejuaraan|Balapan|Kelereng|Masuk|Keluar|Klasemen|Mulai|Simpan|Putaran|Pilih Slot|Negara)\b/i;

test.describe('Phase 5 — Ultra-Clean Title Screen, Main Menu (No Sandbox) & English UI', () => {
  test('renders ultra-clean HomePage -> MainMenuPage (no navbar, no Sandbox) with 0 errors', async ({
    page,
  }) => {
    const errors = attachErrorWatchers(page);
    await page.goto('/');

    // 1. Ultra-clean HomePage: no persistent navbar, Marble GP SVG logo, single START CTA
    await expect(page.locator('nav')).toHaveCount(0);
    const titleScreen = page.getByRole('region', { name: 'Marble GP Title Screen' });
    await expect(titleScreen).toBeVisible();
    await expect(titleScreen.locator('svg').first()).toBeVisible();

    const startButton = titleScreen.getByRole('button', { name: /^START$/i });
    await expect(startButton).toBeVisible();

    const themeColors = await page.evaluate(() => {
      const rootCanvas = document.querySelector('.mgp-carbon-canvas');
      const bg = rootCanvas ? getComputedStyle(rootCanvas).backgroundColor : '';
      const startBtn = Array.from(document.querySelectorAll('button')).find(
        (b) => b.textContent?.trim().toUpperCase() === 'START',
      );
      const btnBg = startBtn ? getComputedStyle(startBtn).backgroundColor : '';
      return { bg, btnBg };
    });

    expect(themeColors.bg).toBe('rgb(10, 12, 16)');
    expect(themeColors.btnBg).toBe('rgb(225, 6, 0)');

    // 2. Click START -> MainMenuPage (without 3D Track Sandbox, with top-right Back)
    await startButton.click();
    const mainMenu = page.getByRole('region', { name: 'Main Menu' });
    await expect(mainMenu).toBeVisible();
    await expect(mainMenu.getByRole('heading', { name: 'Main Menu' })).toBeVisible();
    await expect(mainMenu.getByRole('button', { name: /Begin Championship/i })).toBeVisible();
    await expect(mainMenu.getByRole('button', { name: /Hall of Fame/i })).toBeVisible();
    await expect(mainMenu.getByRole('button', { name: /Country Directory/i })).toBeVisible();
    await expect(mainMenu.getByRole('button', { name: /^Back$/i })).toBeVisible();
    await expect(page.getByText(/Sandbox/i)).toHaveCount(0);

    // 3. Top-right Back returns cleanly to HomePage
    await mainMenu.getByRole('button', { name: /^Back$/i }).click();
    await expect(titleScreen).toBeVisible();

    // 4. Zero Indonesian UI text leakage
    const bodyText = await page.evaluate(() => document.body.innerText);
    expect(bodyText).not.toMatch(FORBIDDEN_INDONESIAN_UI_REGEX);

    errors.assertZeroErrors();
  });
});
