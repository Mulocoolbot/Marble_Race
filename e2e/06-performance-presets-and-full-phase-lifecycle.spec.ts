import { expect, test } from '@playwright/test';
import {
  attachErrorWatchers,
  AUDIO_SETTINGS_STORAGE_KEY,
  completeNewChampionshipFlow,
  seedAuthenticatedE2eUser,
} from './helpers';

interface CommentatorMetricsPayload {
  readonly completedUtterances: number;
  readonly midUtteranceAborts: number;
  readonly userAborts: number;
  readonly staleEvictions: number;
  readonly isSpeaking: boolean;
}

test.describe('Sprint 28 — Performance Presets & Full-Phase Zero Cut-Off Commentator Lifecycle', () => {
  test('persists Auto / Balanced / Performance presets and runs live 3D race under Performance mode cleanly', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = attachErrorWatchers(page);
    await seedAuthenticatedE2eUser(page);
    await page.goto('/');

    // 1. Verify SettingsModal cycles Performance -> Balanced -> Auto and persists active tier
    await page.getByTestId('menu-settings-button').click();
    const dialog = page.getByRole('dialog', { name: /Broadcast & Audio Settings/i });
    await expect(dialog).toBeVisible();

    await dialog.getByTestId('settings-performance-performance').click();
    await expect(dialog.getByTestId('settings-performance-performance')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(dialog.getByTestId('settings-performance-resolved-tier')).toContainText(
      'Performance',
    );
    await expect(dialog.getByTestId('settings-performance-summary')).toContainText('Off');
    await expect(dialog.getByTestId('settings-performance-summary')).toContainText('120+ Template');
    await expect(dialog.getByTestId('settings-local-ai-toggle')).toBeDisabled();

    const storedPerf = await page.evaluate((key: string) => {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    }, AUDIO_SETTINGS_STORAGE_KEY);
    expect(storedPerf).toMatchObject({ performanceMode: 'performance' });

    await dialog.getByRole('button', { name: /^Done$/i }).click();
    await page.reload();

    // Confirm Performance preset survived reload
    await page.getByTestId('menu-settings-button').click();
    const reloaded = page.getByRole('dialog', { name: /Broadcast & Audio Settings/i });
    await expect(reloaded.getByTestId('settings-performance-performance')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(reloaded.getByTestId('settings-performance-resolved-tier')).toContainText(
      'Performance',
    );
    await reloaded.getByRole('button', { name: /^Done$/i }).click();

    // 2. Launch a live 3D race under Performance preset and verify 0 errors & 0 mid-utterance aborts
    await completeNewChampionshipFlow(page);
    await page.getByRole('button', { name: /START RACE/i }).click();
    await page.getByRole('button', { name: /Enter 3D Track Opening/i }).click();

    const arena = page.getByTestId('live-race-fullscreen');
    await expect(arena).toBeVisible({ timeout: 30_000 });
    await expect(arena.getByTestId('active-pov-badge')).toBeVisible({ timeout: 25_000 });
    await expect(arena.locator('canvas').first()).toBeVisible();

    const metrics = await page.evaluate(() => {
      return (
        (window as unknown as { __MGP_COMMENTATOR_METRICS__?: CommentatorMetricsPayload })
          .__MGP_COMMENTATOR_METRICS__ ?? null
      );
    });
    expect(metrics).not.toBeNull();
    expect(metrics!.midUtteranceAborts).toBe(0);

    // 3. Cycle back to Balanced and Auto cleanly
    await arena.getByTestId('hud-settings-button').click();
    const hudSettings = page.getByRole('dialog', { name: /Broadcast & Audio Settings/i });
    await hudSettings.getByTestId('settings-performance-balanced').click();
    await expect(hudSettings.getByTestId('settings-performance-resolved-tier')).toContainText(
      'Balanced',
    );
    await hudSettings.getByTestId('settings-performance-auto').click();
    await expect(hudSettings.getByTestId('settings-performance-auto')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await hudSettings.getByRole('button', { name: /^Done$/i }).click();

    // Explicit exit to hub
    await arena.getByRole('button', { name: /Exit Arena/i }).click();
    await expect(page.getByRole('region', { name: 'Championship Hub' })).toBeVisible();

    errors.assertZeroErrors();
  });

  test('verifies full Qualifying -> Starting Grid -> Main Race -> Highlights -> Podium flow with zero mid-utterance aborts', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const errors = attachErrorWatchers(page);

    await page.goto('/?e2ePreview=full-phase-lifecycle');
    const root = page.getByTestId('full-phase-lifecycle-preview');
    await expect(root).toBeVisible();

    // 1. Qualifying
    await expect(page.getByTestId('lifecycle-qualifying-view')).toBeVisible();
    await expect(page.getByTestId('lifecycle-persistent-subtitle')).toContainText(
      /Solo qualifying underway/i,
    );

    // 2. Starting Grid Line-Up
    await expect(page.getByTestId('starting-grid-lineup-view')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('pole-position-spotlight')).toContainText('Raka Putra');

    // 3. Main Race
    await expect(page.getByTestId('lifecycle-main-race-view')).toBeVisible({ timeout: 10_000 });

    // 4. Highlights Clip 1 -> Clip 2
    const highlights = page.getByTestId('race-highlights-overlay');
    await expect(highlights).toBeVisible({ timeout: 10_000 });
    await expect(highlights).toHaveAttribute('data-clip-index', '0');
    await expect(highlights).toHaveAttribute('data-clip-index', '1', { timeout: 10_000 });

    // 5. Podium Ceremony (3D WebGL canvas)
    const podium = page.getByTestId('race-podium-ceremony-view');
    await expect(podium).toBeVisible({ timeout: 10_000 });
    await expect(podium.getByTestId('race-podium-3d-viewport').locator('canvas')).toBeVisible();

    // Allow final podium utterance to settle
    await page.waitForTimeout(1_000);

    const metrics = await page.evaluate(() => {
      return (
        (window as unknown as { __MGP_COMMENTATOR_METRICS__?: CommentatorMetricsPayload })
          .__MGP_COMMENTATOR_METRICS__ ?? null
      );
    });
    expect(metrics).not.toBeNull();
    expect(metrics!.completedUtterances).toBeGreaterThanOrEqual(5);
    expect(metrics!.midUtteranceAborts).toBe(0);

    errors.assertZeroErrors();
  });
});
