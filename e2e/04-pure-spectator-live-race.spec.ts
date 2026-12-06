import { expect, test } from '@playwright/test';
import {
  attachErrorWatchers,
  completeNewChampionshipFlow,
  seedAuthenticatedE2eUser,
} from './helpers';

test.describe('Sprint 19 — Fullscreen Live Race, Pure Spectator HUD, AI POV, Commentator Identity & 1-Click REC', () => {
  test('verifies 100% fullscreen 3D WebGL arena, Looping Logo Loader, zero manual playback/camera controls, AI POV + speaker badges, and 1-Click REC', async ({
    page,
  }) => {
    test.setTimeout(90_000);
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

    // 3. Pure Spectator audit: NO Pause, 1x, 2x, Skip, or manual Camera Switcher buttons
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

    // 4. Verify autonomous AI POV badge and commentator identity subtitle
    await expect(povBadge).not.toBeEmpty();
    const commentatorBadge = arena.getByTestId('commentator-identity-badge');
    await expect(commentatorBadge).toBeVisible({ timeout: 15_000 });
    await expect(commentatorBadge).toContainText(/Alex Mercer|Elena Vance/);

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
});
