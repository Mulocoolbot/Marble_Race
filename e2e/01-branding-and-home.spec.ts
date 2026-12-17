import { expect, test } from '@playwright/test';
import {
  attachErrorWatchers,
  assertCustomScrollbarActive,
  assertNoSparklesIcon,
  AUDIO_SETTINGS_STORAGE_KEY,
} from './helpers';

const FORBIDDEN_INDONESIAN_UI_REGEX =
  /\b(Kejuaraan|Balapan|Kelereng|Masuk|Keluar|Klasemen|Mulai|Simpan|Putaran|Pilih Slot|Negara)\b/i;

test.describe('Phase 5 & 6 — Ultra-Clean Title Screen, Main Menu, Settings Persistence & English UI', () => {
  test('renders ultra-clean HomePage -> MainMenuPage, persists Settings to localStorage, custom scrollbar & 0 errors', async ({
    page,
  }) => {
    const errors = attachErrorWatchers(page);
    await page.goto('/');

    // 1. Ultra-clean HomePage: no persistent navbar, Marble GP SVG logo, single START CTA, custom scrollbar, zero Sparkles
    await expect(page.locator('nav')).toHaveCount(0);
    await assertCustomScrollbarActive(page);
    await assertNoSparklesIcon(page);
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

    // 1b. Open Settings Modal, verify preload cache status + Local AI toggle, persist across reload, then reset
    await page.getByTestId('menu-settings-button').click();
    const settingsDialog = page.getByRole('dialog', { name: /Broadcast & Audio Settings/i });
    await expect(settingsDialog).toBeVisible();
    await assertNoSparklesIcon(page);

    const cacheStatusBadge = settingsDialog.getByTestId('settings-broadcast-assets-status');
    await expect(cacheStatusBadge).toBeVisible();
    await expect(cacheStatusBadge).not.toBeEmpty();

    const balancedModeBtn = settingsDialog.getByTestId('settings-performance-balanced');
    await balancedModeBtn.click();
    await expect(balancedModeBtn).toHaveAttribute('aria-pressed', 'true');

    const localAiToggle = settingsDialog.getByTestId('settings-local-ai-toggle');
    await expect(localAiToggle).toBeVisible();
    await expect(localAiToggle).toBeEnabled();
    await expect(localAiToggle).toHaveAttribute('aria-pressed', 'true');

    await settingsDialog.getByTestId('settings-master-mute').click();
    await settingsDialog.getByTestId('settings-commentator-toggle').click();
    await localAiToggle.click();

    const storedAfterToggle = await page.evaluate((key: string) => {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    }, AUDIO_SETTINGS_STORAGE_KEY);
    expect(storedAfterToggle).toMatchObject({
      masterMuted: true,
      commentatorEnabled: false,
      localAiCommentaryEnabled: false,
      performanceMode: 'balanced',
    });

    await settingsDialog.getByRole('button', { name: /^Done$/i }).click();
    await expect(settingsDialog).toHaveCount(0);

    await page.reload();
    await page.getByTestId('menu-settings-button').click();
    const reloadedDialog = page.getByRole('dialog', { name: /Broadcast & Audio Settings/i });
    await expect(reloadedDialog).toBeVisible();
    await expect(reloadedDialog.getByTestId('settings-performance-balanced')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(reloadedDialog.getByTestId('settings-master-mute')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(reloadedDialog.getByTestId('settings-commentator-toggle')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(reloadedDialog.getByTestId('settings-local-ai-toggle')).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    await reloadedDialog.getByRole('button', { name: /Reset Defaults/i }).click();
    await reloadedDialog.getByRole('button', { name: /^Done$/i }).click();
    const storedAfterReset = await page.evaluate((key: string) => {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    }, AUDIO_SETTINGS_STORAGE_KEY);
    expect(storedAfterReset).toMatchObject({
      masterMuted: false,
      commentatorEnabled: true,
      localAiCommentaryEnabled: true,
      performanceMode: 'auto',
    });

    // 2. Click START -> MainMenuPage (without 3D Track Sandbox, with top-right Back & Settings)
    await startButton.click();
    const mainMenu = page.getByRole('region', { name: 'Main Menu' });
    await expect(mainMenu).toBeVisible();
    await assertNoSparklesIcon(page);
    await expect(mainMenu.getByRole('heading', { name: 'Main Menu' })).toBeVisible();
    await expect(mainMenu.getByRole('button', { name: /Audio Settings/i })).toBeVisible();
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
