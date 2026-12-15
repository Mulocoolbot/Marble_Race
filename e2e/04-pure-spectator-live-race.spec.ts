import { expect, test } from '@playwright/test';
import {
  attachErrorWatchers,
  assertCustomScrollbarActive,
  assertNoSparklesIcon,
  AUDIO_SETTINGS_STORAGE_KEY,
  completeNewChampionshipFlow,
  seedAuthenticatedE2eUser,
} from './helpers';

test.describe('Sprint 19–22 — Fullscreen Live Race, Clean HUD Safe Zones, Settings, Grounded 3D Biomes & 1-Click REC', () => {
  test('verifies fullscreen 3D WebGL arena, zero GREEN FLAG/CONVEYOR ACTIVE/Sparkles, zero Subtitle-Tower overlap, Settings persistence & 1-Click REC', async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const errors = attachErrorWatchers(page);
    await seedAuthenticatedE2eUser(page);
    await completeNewChampionshipFlow(page);

    const hub = page.getByRole('region', { name: 'Championship Hub' });
    await hub.getByRole('button', { name: /START RACE/i }).click();

    const preRoundView = page.getByTestId('pre-round-standings-view');
    await expect(preRoundView).toBeVisible();
    await preRoundView.getByRole('button', { name: /Enter 3D Track Opening/i }).click();

    // 1. Fullscreen container & Looping Logo Loader during 3D + neural voice init
    const arena = page.getByTestId('live-race-fullscreen');
    await expect(arena).toBeVisible({ timeout: 30_000 });
    await assertCustomScrollbarActive(page);

    const loaderStatus = arena.getByRole('status');
    await expect(loaderStatus.locator('svg.mgp-orbit-ring')).toBeVisible();

    // Wait for loader overlay to finish and active 3D WebGL canvas to mount
    const povBadge = arena.getByTestId('active-pov-badge');
    await expect(povBadge).toBeVisible({ timeout: 25_000 });
    await expect(loaderStatus).toHaveCount(0);

    // 2. Verify active Three.js WebGL canvas fills 100% of the fullscreen viewport
    const viewport = page.viewportSize()!;
    const canvas = arena.locator('canvas').first();
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(viewport.width - 2);
    expect(box!.height).toBeGreaterThanOrEqual(viewport.height - 2);

    // 3. Phase 6 HUD hygiene: zero GREEN FLAG, zero CONVEYOR ACTIVE, zero Sparkles
    await expect(arena.getByText(/GREEN FLAG/i)).toHaveCount(0);
    await expect(arena.getByText(/CONVEYOR ACTIVE/i)).toHaveCount(0);
    await assertNoSparklesIcon(page);

    // 3b. Pure Spectator audit: NO Pause, 1x, 2x, Skip, or manual Camera Switcher buttons
    const forbiddenButtonLabels = [
      /Pause/i,
      /Resume/i,
      /^1x$/i,
      /^2x$/i,
      /Skip/i,
      /Follow Leader/i,
      /3rd-Person/i,
      /Trackside/i,
      /Drone/i,
      /Spectator/i,
      /Incident Replay/i,
    ];
    for (const pattern of forbiddenButtonLabels) {
      await expect(arena.getByRole('button', { name: pattern })).toHaveCount(0);
    }

    // 3c. Mid-race Settings Modal opens, shows preload cache + Local AI toggle, saves to localStorage, and closes cleanly
    const hudSettingsBtn = arena.getByTestId('hud-settings-button');
    await expect(hudSettingsBtn).toBeVisible();
    await hudSettingsBtn.click();
    const settingsDialog = page.getByRole('dialog', { name: /Broadcast & Audio Settings/i });
    await expect(settingsDialog).toBeVisible();
    await expect(settingsDialog.getByTestId('settings-broadcast-assets-status')).toBeVisible();
    await expect(settingsDialog.getByTestId('settings-local-ai-toggle')).toBeVisible();
    await settingsDialog.getByTestId('settings-master-mute').click();
    const savedMidRace = await page.evaluate((key: string) => {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    }, AUDIO_SETTINGS_STORAGE_KEY);
    expect(savedMidRace).toMatchObject({ masterMuted: true });
    await settingsDialog.getByRole('button', { name: /Reset Defaults/i }).click();
    await settingsDialog.getByRole('button', { name: /^Done$/i }).click();
    await expect(settingsDialog).toHaveCount(0);

    // 4. Verify autonomous AI POV badge and commentator identity subtitle
    await expect(povBadge).not.toBeEmpty();
    const commentatorBadge = arena.getByTestId('commentator-identity-badge');
    await expect(commentatorBadge).toBeVisible({ timeout: 15_000 });
    await expect(commentatorBadge).toContainText(/Alex Mercer|Elena Vance/);

    // 4b. Wait for Track Intro (~9s) -> Qualifying / Main Race so Left Timing Tower mounts, then verify zero overlap with Subtitle Box
    const leftTowerZone = arena.getByTestId('hud-left-tower-safe-zone');
    await expect(leftTowerZone).toBeVisible({ timeout: 75_000 });
    await expect(arena.getByText(/GREEN FLAG/i)).toHaveCount(0);
    await expect(arena.getByText(/CONVEYOR ACTIVE/i)).toHaveCount(0);

    const subtitleBoxEl = arena.getByLabel('Live Commentary Subtitle');
    await expect(subtitleBoxEl).toBeVisible();
    const towerBox = await leftTowerZone.boundingBox();
    const subtitleBox = await subtitleBoxEl.boundingBox();
    expect(towerBox && subtitleBox).toBeTruthy();
    const boxesOverlap =
      towerBox!.x < subtitleBox!.x + subtitleBox!.width &&
      towerBox!.x + towerBox!.width > subtitleBox!.x &&
      towerBox!.y < subtitleBox!.y + subtitleBox!.height &&
      towerBox!.y + towerBox!.height > subtitleBox!.y;
    expect(
      boxesOverlap,
      `Live Timing Tower (${JSON.stringify(towerBox)}) overlaps Subtitle Box (${JSON.stringify(subtitleBox)})`,
    ).toBe(false);

    // 5. Verify 1-Click Race REC button works & triggers auto-download .webm / .mp4 without errors
    const recButton = arena.getByTestId('rec-race-button');
    await expect(recButton).toBeVisible();
    await recButton.click();

    const recTimer = arena.getByTestId('rec-timer');
    await expect(recTimer).toBeVisible();
    await expect(recTimer).toHaveText(/^00:0[1-9]|^00:[1-5]\d/);

    const downloadPromise = page.waitForEvent('download');
    await recButton.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^MarbleGP_.*\.(webm|mp4)$/);
    await expect(recTimer).toHaveCount(0);
    await expect(recButton).toHaveAttribute('aria-pressed', 'false');

    // 6. Clean exit back to hub
    await arena.getByRole('button', { name: /Exit Arena/i }).click();
    await expect(page.getByRole('region', { name: 'Championship Hub' })).toBeVisible();

    errors.assertZeroErrors();
  });

  test('verifies StartingGridLineupView, PhotoFinishVarOverlay, RaceHighlightsOverlay, and RacePodiumCeremonyView without console errors', async ({
    page,
  }) => {
    const errors = attachErrorWatchers(page);

    // 1. StartingGridLineupView
    await page.goto('/?e2ePreview=starting-grid');
    const gridView = page.getByTestId('starting-grid-lineup-view');
    await expect(gridView).toBeVisible();
    await expect(gridView.getByTestId('pole-position-spotlight')).toContainText('Raka Putra');
    await expect(gridView.getByTestId('starting-grid-slot-p2')).toContainText('+0.142s');
    await assertNoSparklesIcon(page);

    // 2. PhotoFinishVarOverlay
    await page.goto('/?e2ePreview=photo-finish-var');
    const varOverlay = page.getByTestId('photo-finish-var-overlay');
    await expect(varOverlay).toBeVisible();
    await expect(varOverlay.getByTestId('photo-finish-var-banner')).toContainText(
      'OFFICIAL WINNER CONFIRMED',
    );
    await expect(varOverlay.getByTestId('photo-finish-laser-line')).toBeVisible();
    await expect(varOverlay.getByTestId('photo-finish-comparison-card')).toContainText('+0.012s');
    await assertNoSparklesIcon(page);

    // 3. RaceHighlightsOverlay
    await page.goto('/?e2ePreview=race-highlights');
    const highlightsOverlay = page.getByTestId('race-highlights-overlay');
    await expect(highlightsOverlay).toBeVisible();
    await expect(highlightsOverlay).toContainText('RACE HIGHLIGHTS');
    await expect(highlightsOverlay.getByTestId('highlights-segment-label')).toContainText(
      'BATTLE FOR THE LEAD',
    );
    await expect(highlightsOverlay.getByTestId('highlights-clip-counter')).toContainText(
      'Clip 2 / 5',
    );
    await assertNoSparklesIcon(page);

    // 4. RacePodiumCeremonyView (3D WebGL podium + lower-third)
    await page.goto('/?e2ePreview=race-podium');
    const podiumView = page.getByTestId('race-podium-ceremony-view');
    await expect(podiumView).toBeVisible();
    await expect(podiumView.getByTestId('race-podium-3d-viewport').locator('canvas')).toBeVisible();
    await expect(podiumView.getByTestId('podium-lower-third')).toContainText('Raka Putra');
    await expect(podiumView.getByTestId('podium-lower-third')).toContainText('02:04.318');
    await expect(
      podiumView.getByRole('button', { name: /Continue to Official Results/i }),
    ).toBeVisible();
    await assertNoSparklesIcon(page);

    errors.assertZeroErrors();
  });
});
