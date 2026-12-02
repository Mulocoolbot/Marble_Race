import { expect, test } from '@playwright/test';
import {
  attachErrorWatchers,
  completeNewChampionshipFlow,
  seedAuthenticatedE2eUser,
} from './helpers';

test.describe('Phase 1 & 3 — Logo Wipe Transitions, 4-Stage Standings & Pre-Round Standings', () => {
  test('verifies Logo Wipe transitions, 4-stage classification tabs, and Pre-Round Overall Standings flow', async ({
    page,
  }) => {
    const errors = attachErrorWatchers(page);
    await seedAuthenticatedE2eUser(page);
    await completeNewChampionshipFlow(page);

    const hub = page.getByRole('region', { name: 'Championship Hub' });
    await expect(hub).toBeVisible();

    // Verify 4-Stage Navigation Tabs structure
    const stageTablist = hub.getByRole('tablist', { name: 'Championship 4-Stage Navigation' });
    await expect(stageTablist).toBeVisible();

    const stageTabs = stageTablist.getByRole('tab');
    await expect(stageTabs).toHaveCount(4);
    await expect(stageTabs.nth(0)).toContainText('Group Stage');
    await expect(stageTabs.nth(1)).toContainText('Regional Finals');
    await expect(stageTabs.nth(2)).toContainText('Play-off');
    await expect(stageTabs.nth(3)).toContainText('World Championship');

    // Verify Group Stage standings tables are visible & locked stages show unlock notice
    await expect(hub.getByRole('table').first()).toBeVisible();

    await stageTabs.nth(1).click();
    await expect(hub.getByText('Regional Finals Locked')).toBeVisible();

    await stageTabs.nth(2).click();
    await expect(hub.getByText('Play-off Locked')).toBeVisible();

    await stageTabs.nth(3).click();
    await expect(hub.getByText('World Championship Locked')).toBeVisible();

    await stageTabs.nth(0).click();
    await expect(hub.getByRole('table').first()).toBeVisible();

    // Launch Live 3D Race -> triggers Logo Wipe Transition + Pre-Round Overall Standings
    await hub.getByRole('button', { name: /Launch Live 3D Race/i }).click();

    await expect(page.getByTestId('logo-wipe-transition')).toBeVisible();

    const preRoundView = page.getByTestId('pre-round-standings-view');
    await expect(preRoundView).toBeVisible();
    await expect(preRoundView).toContainText('Pre-Round Standings • Round 1/70');
    await expect(preRoundView.getByTestId('qualification-cutoff-line')).toBeVisible();
    await expect(preRoundView.getByRole('table')).toBeVisible();
    await expect(
      preRoundView.getByRole('button', { name: /Enter 3D Track Opening/i }),
    ).toBeVisible();

    errors.assertZeroErrors();
  });
});
