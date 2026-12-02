import { expect, test } from '@playwright/test';
import { attachErrorWatchers } from './helpers';

test.describe('Phase 1 & 3 — Auth, 3 Save Slots, Beat-Synced Opening & 195-Country Group Draw', () => {
  test('completes Start -> Google Sign-In -> 3 Slots -> Beat-Synced Opening -> Random Group Draw (54/49/48/44 = 195) -> Save', async ({
    page,
  }) => {
    const errors = attachErrorWatchers(page);
    await page.goto('/');

    // 1. Start -> Auth Modal -> Mock Google Sign-In
    await page.getByRole('button', { name: /^Start$/i }).click();
    const authDialog = page.getByRole('dialog');
    await expect(authDialog).toBeVisible();
    await authDialog.getByRole('button', { name: /Sign in with Google/i }).click();

    // 2. Verify 3 Save Slots view
    const slotsRegion = page.getByRole('region', { name: 'Save Slot Selection' });
    await expect(slotsRegion).toBeVisible();
    await expect(slotsRegion.getByRole('article', { name: /Empty Slot 1/i })).toBeVisible();
    await expect(slotsRegion.getByRole('article', { name: /Empty Slot 2/i })).toBeVisible();
    await expect(slotsRegion.getByRole('article', { name: /Empty Slot 3/i })).toBeVisible();

    // 3. New Championship in Slot 1 -> Beat-Synced Opening Sequence
    await slotsRegion
      .getByRole('article', { name: /Empty Slot 1/i })
      .getByRole('button', { name: /New Championship/i })
      .click();

    const openingModal = page.getByTestId('championship-opening-modal');
    await expect(openingModal).toBeVisible();
    await expect(openingModal).toContainText('128 BPM');
    await expect(openingModal).toContainText('BEAT-SYNCED BROADCAST');

    // Verify beats advance dynamically before skipping
    await expect
      .poll(async () => Number((await openingModal.getAttribute('data-beat')) ?? '0'))
      .toBeGreaterThanOrEqual(1);

    await openingModal.getByRole('button', { name: /Skip Intro/i }).click();

    // Logo Wipe Transition fires into Official Grid Draw
    await expect(page.getByTestId('logo-wipe-transition')).toBeVisible();

    // 4. Random Group Draw — verify 195 countries (54 / 49 / 48 / 44)
    const drawSection = page.getByRole('region', { name: 'Random Group Draw Event' });
    await expect(drawSection).toBeVisible();
    await drawSection.getByRole('button', { name: /Run Random Group Draw/i }).first().click();

    const regionExpectations = [
      { tabPattern: /^Africa/i, expectedCount: 54, expectedGroups: 3 },
      { tabPattern: /^Americas & Oceania/i, expectedCount: 49, expectedGroups: 3 },
      { tabPattern: /^Asia/i, expectedCount: 48, expectedGroups: 3 },
      { tabPattern: /^Europe/i, expectedCount: 44, expectedGroups: 2 },
    ] as const;

    let totalDrawnCountries = 0;
    for (const region of regionExpectations) {
      await drawSection.getByRole('tab', { name: region.tabPattern }).click();
      const groupCards = drawSection.locator('article');
      await expect(groupCards).toHaveCount(region.expectedGroups);

      await expect(drawSection.locator('article ol li')).toHaveCount(region.expectedCount);
      totalDrawnCountries += region.expectedCount;
    }
    expect(totalDrawnCountries).toBe(195);

    // 5. Confirm & Save to Slot 1 -> Championship Hub
    await drawSection.getByRole('button', { name: /Confirm & Save to Slot/i }).click();
    const hub = page.getByRole('region', { name: 'Championship Hub' });
    await expect(hub).toBeVisible();
    await expect(hub).toContainText('Saved to Slot 1');

    errors.assertZeroErrors();
  });
});
