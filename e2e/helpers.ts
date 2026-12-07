import { expect, type Page } from '@playwright/test';

const E2E_USER_STORAGE_KEY = 'mgp_e2e_user';
export const AUDIO_SETTINGS_STORAGE_KEY = 'marble_gp_audio_settings_v1';

export async function assertNoSparklesIcon(page: Page): Promise<void> {
  await expect(page.locator('svg.lucide-sparkles')).toHaveCount(0);
}

export async function assertCustomScrollbarActive(page: Page): Promise<void> {
  const result = await page.evaluate(() => {
    const scrollbarWidth = getComputedStyle(document.documentElement).scrollbarWidth;
    let hasWebkitScrollbarRule = false;
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        for (const rule of Array.from(sheet.cssRules)) {
          if (rule.cssText.includes('::-webkit-scrollbar')) {
            hasWebkitScrollbarRule = true;
            break;
          }
        }
      } catch {
        // Ignore cross-origin stylesheets
      }
      if (hasWebkitScrollbarRule) break;
    }
    return { scrollbarWidth, hasWebkitScrollbarRule };
  });

  expect(result.scrollbarWidth).toBe('thin');
  expect(result.hasWebkitScrollbarRule).toBe(true);
}

export interface ErrorWatcher {
  readonly consoleErrors: string[];
  readonly pageErrors: string[];
  assertZeroErrors(): void;
}

export function attachErrorWatchers(page: Page): ErrorWatcher {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  return {
    consoleErrors,
    pageErrors,
    assertZeroErrors() {
      expect(consoleErrors, `Unexpected console.error messages: ${consoleErrors.join('; ')}`).toEqual([]);
      expect(pageErrors, `Unexpected uncaught page errors: ${pageErrors.join('; ')}`).toEqual([]);
    },
  };
}

export async function seedAuthenticatedE2eUser(page: Page): Promise<void> {
  await page.addInitScript((storageKey: string) => {
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        uid: 'e2e-driver-01',
        displayName: 'Test Broadcast Driver',
        email: 'driver@marblegp.test',
        photoURL: null,
      }),
    );
  }, E2E_USER_STORAGE_KEY);
}

export async function completeNewChampionshipFlow(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /^START$/i }).click();
  await page.getByRole('button', { name: /Begin Championship/i }).click();

  const slot1Btn = page.getByRole('button', { name: /Slot 1: Empty Slot/i });
  await expect(slot1Btn).toBeVisible();
  await slot1Btn.click();

  const openingModal = page.getByTestId('championship-opening-modal');
  await expect(openingModal).toBeVisible();
  await openingModal.getByRole('button', { name: /Skip Intro/i }).click();

  const drawSection = page.getByRole('region', { name: /Random Group Draw Event/i });
  await expect(drawSection).toBeVisible();
  await drawSection.getByRole('button', { name: /^Run Draw$/i }).click();

  const skipRevealBtn = drawSection.getByRole('button', { name: /Skip Reveal/i });
  if (await skipRevealBtn.isVisible().catch(() => false)) {
    await skipRevealBtn.click({ timeout: 2500 }).catch(() => undefined);
  }

  const confirmBtn = drawSection.getByRole('button', { name: /Confirm & Enter Championship/i });
  await expect(confirmBtn).toBeVisible();
  await confirmBtn.click();

  await expect(page.getByRole('region', { name: /Championship Hub/i })).toBeVisible();
}
