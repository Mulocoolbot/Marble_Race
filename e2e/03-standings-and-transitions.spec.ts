import { expect, test } from '@playwright/test';
import {
  attachErrorWatchers,
  assertCustomScrollbarActive,
  assertNoSparklesIcon,
  completeNewChampionshipFlow,
  seedAuthenticatedE2eUser,
} from './helpers';

test.describe('Phase 5 — Simplified Race Hub, 4-Stage Standings & Pre-Round Standings', () => {
  test('verifies simplified Race Hub (START RACE, Group Filter, 4-Stage tabs) and Pre-Round Standings flow', async ({
    page,
  }) => {
    const errors = attachErrorWatchers(page);
    await seedAuthenticatedE2eUser(page);
    await completeNewChampionshipFlow(page);

    await expect(page.locator('nav')).toHaveCount(0);
    await assertCustomScrollbarActive(page);
    await assertNoSparklesIcon(page);
    const hub = page.getByRole('region', { name: 'Championship Hub' });
    await expect(hub).toBeVisible();
    await expect(hub.getByRole('button', { name: /^Back$/i })).toBeVisible();
    await expect(hub.getByTestId('rec-full-event-button')).toBeVisible();

    // Verify Audio Settings modal opens and closes cleanly from Championship Hub
    await hub.getByRole('button', { name: /Audio Settings/i }).click();
    const settingsDialog = page.getByRole('dialog', { name: /Broadcast & Audio Settings/i });
    await expect(settingsDialog).toBeVisible();
    await settingsDialog.getByRole('button', { name: /^Done$/i }).click();
    await expect(settingsDialog).toHaveCount(0);

    // Verify 4-Stage Navigation Tabs structure
    const stageTablist = hub.getByRole('tablist', { name: 'Championship 4-Stage Navigation' });
    await expect(stageTablist).toBeVisible();

    const stageTabs = stageTablist.getByRole('tab');
    await expect(stageTabs).toHaveCount(4);
    await expect(stageTabs.nth(0)).toContainText('Group Stage');
    await expect(stageTabs.nth(1)).toContainText('Regional Finals');
    await expect(stageTabs.nth(2)).toContainText('Play-off');
    await expect(stageTabs.nth(3)).toContainText('World Championship');

    // Verify Group Filter & Group Stage standings tables & locked stages
    await expect(hub.getByRole('group', { name: 'Group Filter' })).toBeVisible();
    await expect(hub.getByRole('table').first()).toBeVisible();

    await stageTabs.nth(1).click();
    await expect(hub.getByText('Regional Finals Locked')).toBeVisible();

    await stageTabs.nth(2).click();
    await expect(hub.getByText('Play-off Locked')).toBeVisible();

    await stageTabs.nth(3).click();
    await expect(hub.getByText('World Championship Locked')).toBeVisible();

    await stageTabs.nth(0).click();
    await expect(hub.getByRole('table').first()).toBeVisible();

    // Simplified NextRacePanel: single START RACE CTA (no manual weather/simulate overrides)
    const startRaceBtn = hub.getByRole('button', { name: /START RACE/i });
    await expect(startRaceBtn).toBeVisible();
    await startRaceBtn.click();

    await expect(page.getByTestId('logo-wipe-transition')).toBeVisible();

    const preRoundView = page.getByTestId('pre-round-standings-view');
    await expect(preRoundView).toBeVisible();
    await assertNoSparklesIcon(page);
    await expect(preRoundView).toContainText('Pre-Round Standings • Round 1/70');
    await expect(preRoundView.getByTestId('qualification-cutoff-line')).toBeVisible();
    await expect(preRoundView.getByRole('table')).toBeVisible();
    await expect(
      preRoundView.getByRole('button', { name: /Enter 3D Track Opening/i }),
    ).toBeVisible();

    errors.assertZeroErrors();
  });
});
