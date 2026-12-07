import { expect, test } from '@playwright/test';
import {
  attachErrorWatchers,
  assertCustomScrollbarActive,
  assertNoSparklesIcon,
} from './helpers';

test.describe('Phase 5 — Auth, Vertical 3 Save Slots (No UID/Email), Dramatic Group Draw', () => {
  test('completes START -> Main Menu -> Google Sign-In -> 3 Vertical Slots -> Beat-Synced Opening -> Dramatic Group Draw (195) -> Save', async ({
    page,
  }) => {
    const errors = attachErrorWatchers(page);
    await page.goto('/');

    // 1. Home -> Main Menu -> Begin Championship -> Auth Modal -> Mock Google Sign-In
    await page.getByRole('button', { name: /^START$/i }).click();
    await page.getByRole('button', { name: /Begin Championship/i }).click();
    const authDialog = page.getByRole('dialog');
    await expect(authDialog).toBeVisible();
    await authDialog.getByRole('button', { name: /Sign in with Google/i }).click();

    // 2. Verify 3 Save Slots arranged vertically, zero navbar, top-right Back, zero uid/email exposed
    await expect(page.locator('nav')).toHaveCount(0);
    await assertCustomScrollbarActive(page);
    await assertNoSparklesIcon(page);
    const slotsRegion = page.getByRole('region', { name: 'Save Slot Selection' });
    await expect(slotsRegion).toBeVisible();
    await expect(slotsRegion.getByRole('button', { name: /^Back$/i })).toBeVisible();

    const slot1 = slotsRegion.getByRole('button', { name: /Slot 1: Empty Slot/i });
    const slot2 = slotsRegion.getByRole('button', { name: /Slot 2: Empty Slot/i });
    const slot3 = slotsRegion.getByRole('button', { name: /Slot 3: Empty Slot/i });
    await expect(slot1).toBeVisible();
    await expect(slot2).toBeVisible();
    await expect(slot3).toBeVisible();

    const box1 = await slot1.boundingBox();
    const box2 = await slot2.boundingBox();
    const box3 = await slot3.boundingBox();
    expect(box1 && box2 && box3).toBeTruthy();
    expect(box1!.y).toBeLessThan(box2!.y);
    expect(box2!.y).toBeLessThan(box3!.y);

    const slotsText = await slotsRegion.innerText();
    expect(slotsText).not.toContain('e2e-driver-01');
    expect(slotsText).not.toContain('driver@marblegp.test');

    // 3. Click Empty Slot 1 -> Beat-Synced Opening Sequence
    await slot1.click();

    const openingModal = page.getByTestId('championship-opening-modal');
    await expect(openingModal).toBeVisible();
    await assertNoSparklesIcon(page);
    await expect(openingModal).toContainText('128 BPM');
    await expect(openingModal).toContainText('BEAT-SYNCED BROADCAST');

    await expect
      .poll(async () => Number((await openingModal.getAttribute('data-beat')) ?? '0'))
      .toBeGreaterThanOrEqual(1);

    await openingModal.getByRole('button', { name: /Skip Intro/i }).click();

    // Logo Wipe Transition fires into Official Grid Draw
    await expect(page.getByTestId('logo-wipe-transition')).toBeVisible();

    // 4. Dramatic Random Group Draw — verify 195 countries (54 / 49 / 48 / 44) and zero Sparkles
    const drawSection = page.getByRole('region', { name: 'Random Group Draw Event' });
    await expect(drawSection).toBeVisible();
    await assertNoSparklesIcon(page);
    await drawSection.getByRole('button', { name: /^Run Draw$/i }).click();

    const skipReveal = drawSection.getByRole('button', { name: /Skip Reveal/i });
    if (await skipReveal.isVisible().catch(() => false)) {
      await skipReveal.click({ timeout: 2500 }).catch(() => undefined);
    }

    const regionExpectations = [
      { tabPattern: /^Africa/i, expectedCount: 54, expectedGroups: 3 },
      { tabPattern: /^Americas & Oceania/i, expectedCount: 49, expectedGroups: 3 },
      { tabPattern: /^Asia/i, expectedCount: 48, expectedGroups: 3 },
      { tabPattern: /^Europe/i, expectedCount: 44, expectedGroups: 2 },
    ] as const;

    let totalDrawnCountries = 0;
    for (const region of regionExpectations) {
      await drawSection.getByRole('tab', { name: region.tabPattern }).click();
      const skipTabReveal = drawSection.getByRole('button', { name: /Skip Reveal/i });
      if (await skipTabReveal.isVisible().catch(() => false)) {
        await skipTabReveal.click({ timeout: 2500 }).catch(() => undefined);
      }
      const groupCards = drawSection.locator('article');
      await expect(groupCards).toHaveCount(region.expectedGroups);

      await expect(drawSection.locator('article ol li')).toHaveCount(region.expectedCount);
      totalDrawnCountries += region.expectedCount;
    }
    expect(totalDrawnCountries).toBe(195);

    // 5. Confirm & Enter Championship -> Championship Hub (Slot 1)
    await drawSection.getByRole('button', { name: /Confirm & Enter Championship/i }).click();
    const hub = page.getByRole('region', { name: 'Championship Hub' });
    await expect(hub).toBeVisible();
    await expect(hub).toContainText('Slot 1');
    await assertNoSparklesIcon(page);

    errors.assertZeroErrors();
  });
});
