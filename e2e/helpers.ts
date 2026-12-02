import { expect, type Page } from '@playwright/test';

const E2E_USER_STORAGE_KEY = 'mgp_e2e_user';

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
  await page.getByRole('button', { name: /^Start$/i }).click();

  const slot1Card = page.getByRole('article', { name: /Empty Slot 1/i });
  await expect(slot1Card).toBeVisible();
  await slot1Card.getByRole('button', { name: /New Championship/i }).click();

  const openingModal = page.getByTestId('championship-opening-modal');
  await expect(openingModal).toBeVisible();
  await openingModal.getByRole('button', { name: /Skip Intro/i }).click();

  const drawSection = page.getByRole('region', { name: /Random Group Draw Event/i });
  await expect(drawSection).toBeVisible();
  await drawSection.getByRole('button', { name: /Run Random Group Draw/i }).first().click();

  await expect(drawSection.getByRole('button', { name: /Confirm & Save to Slot/i })).toBeVisible();
  await drawSection.getByRole('button', { name: /Confirm & Save to Slot/i }).click();

  await expect(page.getByRole('region', { name: /Championship Hub/i })).toBeVisible();
}
