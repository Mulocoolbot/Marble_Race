import { expect, test } from '@playwright/test';
import { attachErrorWatchers } from './helpers';

const FORBIDDEN_INDONESIAN_UI_REGEX =
  /\b(Kejuaraan|Balapan|Kelereng|Masuk|Keluar|Klasemen|Mulai|Simpan|Putaran|Pilih Slot|Negara)\b/i;

test.describe('Phase 1 & 3 — Branding, Home Layout & English UI', () => {
  test('renders Marble GP brand, SVG logos, MotoGP carbon/red theme, REC button, English copy, and 0 errors', async ({
    page,
  }) => {
    const errors = attachErrorWatchers(page);
    await page.goto('/');

    // Header brand & SVG mark
    const header = page.locator('header');
    await expect(header.getByRole('heading', { name: 'Marble GP' })).toBeVisible();
    await expect(header.getByText('70-Race World Championship')).toBeVisible();
    await expect(header.getByText('WORLD FEED')).toBeVisible();
    await expect(header.locator('svg').first()).toBeVisible();

    // Header Full-Event REC button
    await expect(page.getByTestId('rec-full-event-button')).toBeVisible();

    // Hero section, MotoGP colors, and SVG wordmark
    await expect(
      page.getByRole('heading', { name: 'Official International Marble GP League' }),
    ).toBeVisible();
    const startButton = page.getByRole('button', { name: /^Start$/i });
    await expect(startButton).toBeVisible();

    const themeColors = await page.evaluate(() => {
      const rootCanvas = document.querySelector('.mgp-carbon-canvas');
      const bg = rootCanvas ? getComputedStyle(rootCanvas).backgroundColor : '';
      const startBtn = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent?.trim().startsWith('Start'),
      );
      const btnBg = startBtn ? getComputedStyle(startBtn).backgroundColor : '';
      return { bg, btnBg };
    });

    expect(themeColors.bg).toBe('rgb(10, 12, 16)');
    expect(themeColors.btnBg).toBe('rgb(225, 6, 0)');

    // Championship format summary & 4-region 195-country distribution
    await expect(page.getByText('195', { exact: true })).toBeVisible();
    await expect(page.getByText('70 Races', { exact: true })).toBeVisible();
    await expect(page.getByText('22 Countries', { exact: true })).toBeVisible();
    await expect(page.getByText('3 Slots', { exact: true })).toBeVisible();

    const regionSection = page.getByRole('region', { name: '4-region participant distribution' });
    await expect(regionSection.getByText('Africa')).toBeVisible();
    await expect(regionSection.getByText('54')).toBeVisible();
    await expect(regionSection.getByText('Americas & Oceania')).toBeVisible();
    await expect(regionSection.getByText('49')).toBeVisible();
    await expect(regionSection.getByText('Asia')).toBeVisible();
    await expect(regionSection.getByText('48')).toBeVisible();
    await expect(regionSection.getByText('Europe')).toBeVisible();
    await expect(regionSection.getByText('44')).toBeVisible();

    // Footer brand
    await expect(page.locator('footer')).toContainText('Marble GP — Official 70-Race World Championship');

    // Verify zero Indonesian UI text leakage
    const bodyText = await page.evaluate(() => document.body.innerText);
    expect(bodyText).not.toMatch(FORBIDDEN_INDONESIAN_UI_REGEX);

    errors.assertZeroErrors();
  });
});
