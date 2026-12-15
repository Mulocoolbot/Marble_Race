import { expect, test, type Page } from '@playwright/test';
import {
  attachErrorWatchers,
  assertCustomScrollbarActive,
  assertNoSparklesIcon,
  completeNewChampionshipFlow,
  seedAuthenticatedE2eUser,
} from './helpers';

const E2E_CAREER_STORAGE_KEY = 'mgp_e2e_career_e2e-driver-01';

async function seedHallOfFameData(page: Page): Promise<void> {
  await page.addInitScript((storageKey: string) => {
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        schemaVersion: 1,
        champions: [
          {
            seasonId: 'season-e2e-2026',
            seasonName: 'Marble GP 2026 Season',
            completedAt: '2026-08-15T18:00:00.000Z',
            champion: {
              countryCode: 'JPN',
              racerName: 'Kenji Sato',
              points: 245,
            },
            runnerUp: {
              countryCode: 'ITA',
              racerName: 'Luca Rossi',
              points: 221,
            },
            thirdPlace: {
              countryCode: 'BRA',
              racerName: 'Thiago Silva',
              points: 198,
            },
          },
        ],
        medalTally: {
          JPN: {
            countryCode: 'JPN',
            gold: 1,
            silver: 0,
            bronze: 0,
            totalTitles: 1,
          },
          ITA: {
            countryCode: 'ITA',
            gold: 0,
            silver: 1,
            bronze: 0,
            totalTitles: 0,
          },
          BRA: {
            countryCode: 'BRA',
            gold: 0,
            silver: 0,
            bronze: 1,
            totalTitles: 0,
          },
        },
        trackRecords: {
          'gs-af-atlas-pass': {
            trackId: 'gs-af-atlas-pass',
            trackName: 'Atlas Canyon Pass',
            region: 'africa',
            fastestLapMs: 24815,
            racerName: 'Kenji Sato',
            countryCode: 'JPN',
            weather: 'clear',
            recordedAt: '2026-08-10T12:00:00.000Z',
          },
        },
        updatedAt: '2026-08-15T18:00:00.000Z',
      }),
    );
  }, E2E_CAREER_STORAGE_KEY);
}

async function assertNoHorizontalOverflow(page: Page, contextLabel: string): Promise<void> {
  const dimensions = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));

  expect(
    dimensions.scrollWidth,
    `Horizontal overflow detected on ${contextLabel}: scrollWidth (${dimensions.scrollWidth}) > innerWidth (${dimensions.innerWidth}) + 1`,
  ).toBeLessThanOrEqual(dimensions.innerWidth + 1);
}

test.describe('Phase 5 — Hall of Fame Tabs, 70-Track Search/Filter & Responsive Layout', () => {
  test('navigates Home -> Main Menu -> all 3 Hall of Fame tabs & 70-track filters with 0 errors', async ({
    page,
  }) => {
    const errors = attachErrorWatchers(page);
    await seedAuthenticatedE2eUser(page);
    await seedHallOfFameData(page);

    await page.goto('/');
    await page.getByRole('button', { name: /^START$/i }).click();
    await page.getByRole('button', { name: /Hall of Fame/i }).click();

    const hofRegion = page.getByRole('region', { name: 'Hall of Fame' });
    await expect(hofRegion).toBeVisible();
    await assertCustomScrollbarActive(page);
    await assertNoSparklesIcon(page);
    await expect(
      hofRegion.getByRole('heading', { name: /Champions & Track Records/i }),
    ).toBeVisible();

    const tablist = hofRegion.getByRole('tablist', { name: 'Hall of Fame Sections' });
    await expect(tablist).toBeVisible();

    const championsTab = tablist.getByRole('tab', { name: 'World Champions' });
    const medalsTab = tablist.getByRole('tab', { name: 'Nation Medal Tally' });
    const tracksTab = tablist.getByRole('tab', { name: '70-Track Records' });

    // Tab 1: World Champions
    await expect(championsTab).toHaveAttribute('aria-selected', 'true');
    const championCard = hofRegion.getByRole('article', {
      name: /Season Champion: Marble GP 2026 Season/i,
    });
    await expect(championCard).toBeVisible();
    await expect(championCard).toContainText('Kenji Sato');

    // Tab 2: Nation Medal Tally
    await medalsTab.click();
    await expect(medalsTab).toHaveAttribute('aria-selected', 'true');
    await expect(
      hofRegion.getByRole('heading', { name: 'All-Time Nation Medal Standings' }),
    ).toBeVisible();
    const medalTable = hofRegion.getByRole('table');
    await expect(medalTable).toContainText('Japan');
    await expect(medalTable).toContainText('Italy');
    await expect(medalTable).toContainText('Brazil');

    // Tab 3: 70-Track Records + Stage/Region/Search filters
    await tracksTab.click();
    await expect(tracksTab).toHaveAttribute('aria-selected', 'true');
    await expect(hofRegion).toContainText('Showing 70 / 70 Circuits • 1 / 70 Records Set');

    const trackRows = hofRegion.locator('tbody tr');
    await expect(trackRows).toHaveCount(70);

    const stageGroup = hofRegion.getByRole('group', { name: 'Filter by Stage' });
    await stageGroup.getByRole('button', { name: 'Group Stage' }).click();
    await expect(trackRows).toHaveCount(33);

    await stageGroup.getByRole('button', { name: 'Regional Finals' }).click();
    await expect(trackRows).toHaveCount(20);

    await stageGroup.getByRole('button', { name: 'Play-off' }).click();
    await expect(trackRows).toHaveCount(5);

    await stageGroup.getByRole('button', { name: 'World Championship' }).click();
    await expect(trackRows).toHaveCount(12);

    await stageGroup.getByRole('button', { name: 'All Stages (70)' }).click();
    await expect(trackRows).toHaveCount(70);

    const regionSelect = hofRegion.getByLabel(/Filter by Region \/ Tier/i);
    await regionSelect.selectOption('africa');
    const africaRowCount = await trackRows.count();
    expect(africaRowCount).toBeGreaterThan(0);
    expect(africaRowCount).toBeLessThan(70);
    await expect(hofRegion.getByTestId('track-record-row-gs-af-atlas-pass')).toBeVisible();

    await regionSelect.selectOption('all');
    await expect(trackRows).toHaveCount(70);

    const searchInput = hofRegion.getByLabel(/Search Circuit or Record Holder/i);
    await searchInput.fill('Atlas Canyon Pass');
    await expect(trackRows).toHaveCount(1);
    const atlasRow = hofRegion.getByTestId('track-record-row-gs-af-atlas-pass');
    await expect(atlasRow).toContainText('Kenji Sato');
    await expect(atlasRow).toContainText('00:24.815');

    await searchInput.fill('zzzz-nonexistent-circuit');
    await expect(hofRegion.getByRole('heading', { name: 'No Matching Circuits' })).toBeVisible();
    await hofRegion.getByRole('button', { name: 'Reset Filters' }).click();
    await expect(trackRows).toHaveCount(70);

    await hofRegion.getByRole('button', { name: /^Back$/i }).click();
    await expect(page.getByRole('region', { name: 'Main Menu' })).toBeVisible();

    errors.assertZeroErrors();
  });

  test('enforces Mobile Landscape Lock in mobile portrait (390x844), hides on landscape (844x390), and never blocks narrow desktop windows', async ({
    browser,
    page,
  }) => {
    const desktopErrors = attachErrorWatchers(page);

    // 0. Narrow Desktop Browser (420x844, pointer: fine, non-touch) -> Guard MUST NOT activate
    await page.setViewportSize({ width: 420, height: 844 });
    await page.goto('/');
    await expect(page.getByRole('region', { name: 'Marble GP Title Screen' })).toBeVisible();
    await expect(page.getByTestId('mobile-landscape-guard')).toHaveCount(0);
    desktopErrors.assertZeroErrors();

    // 1. Mobile Touch Context in Portrait (390x844) -> Rotate-to-Landscape Guard Overlay MUST appear
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const mobilePage = await mobileContext.newPage();
    const mobileErrors = attachErrorWatchers(mobilePage);
    await seedAuthenticatedE2eUser(mobilePage);
    await seedHallOfFameData(mobilePage);

    try {
      await mobilePage.goto('/');

      const landscapeGuard = mobilePage.getByTestId('mobile-landscape-guard');
      await expect(landscapeGuard).toBeVisible();
      await expect(landscapeGuard.locator('svg').first()).toBeVisible();
      await expect(landscapeGuard).toContainText(
        /Rotate your device to landscape to watch Marble GP/i,
      );
      await assertNoHorizontalOverflow(mobilePage, 'Mobile Portrait Landscape Guard (390x844)');

      // 2. Rotate Mobile Touch Context to Landscape (844x390) -> Guard disappears smoothly and full UI works with 0 horizontal overflow
      await mobilePage.setViewportSize({ width: 844, height: 390 });
      await expect(landscapeGuard).toHaveCount(0);
      await expect(
        mobilePage.getByRole('region', { name: 'Marble GP Title Screen' }),
      ).toBeVisible();
      await assertNoHorizontalOverflow(mobilePage, 'HomePage (mobile landscape 844x390)');

      await mobilePage.getByRole('button', { name: /^START$/i }).click();
      await expect(mobilePage.getByRole('region', { name: 'Main Menu' })).toBeVisible();
      await assertNoHorizontalOverflow(mobilePage, 'MainMenuPage (mobile landscape 844x390)');

      await mobilePage.getByRole('button', { name: /Hall of Fame/i }).click();
      await expect(mobilePage.getByRole('region', { name: 'Hall of Fame' })).toBeVisible();
      await assertNoHorizontalOverflow(mobilePage, 'HallOfFamePage (mobile landscape 844x390)');

      mobileErrors.assertZeroErrors();
    } finally {
      await mobileContext.close();
    }
  });

  for (const viewport of [
    { label: 'mobile landscape 844x390', width: 844, height: 390 },
    { label: 'tablet 768x1024', width: 768, height: 1024 },
  ] as const) {
    test(`renders HomePage, MainMenuPage, HallOfFamePage, SlotSelectPage, and ChampionshipHubPage without horizontal overflow on ${viewport.label}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const errors = attachErrorWatchers(page);
      await seedAuthenticatedE2eUser(page);
      await seedHallOfFameData(page);

      // 1. HomePage + Settings modal responsive check
      await page.goto('/');
      await expect(page.getByRole('region', { name: 'Marble GP Title Screen' })).toBeVisible();
      await assertCustomScrollbarActive(page);
      await assertNoSparklesIcon(page);
      await assertNoHorizontalOverflow(page, `HomePage (${viewport.label})`);

      await page.getByTestId('menu-settings-button').click();
      const settingsDialog = page.getByRole('dialog', { name: /Broadcast & Audio Settings/i });
      await expect(settingsDialog).toBeVisible();
      await assertNoHorizontalOverflow(page, `SettingsModal (${viewport.label})`);
      await settingsDialog.getByRole('button', { name: /^Done$/i }).click();
      await expect(settingsDialog).toHaveCount(0);

      // 2. MainMenuPage
      await page.getByRole('button', { name: /^START$/i }).click();
      await expect(page.getByRole('region', { name: 'Main Menu' })).toBeVisible();
      await assertNoHorizontalOverflow(page, `MainMenuPage (${viewport.label})`);

      // 3. HallOfFamePage (all 3 tabs)
      await page.getByRole('button', { name: /Hall of Fame/i }).click();
      const hofRegion = page.getByRole('region', { name: 'Hall of Fame' });
      await expect(hofRegion).toBeVisible();
      await assertNoHorizontalOverflow(
        page,
        `HallOfFamePage - World Champions (${viewport.label})`,
      );

      const hofTabs = hofRegion.getByRole('tablist', { name: 'Hall of Fame Sections' });
      await hofTabs.getByRole('tab', { name: 'Nation Medal Tally' }).click();
      await expect(
        hofRegion.getByRole('heading', { name: 'All-Time Nation Medal Standings' }),
      ).toBeVisible();
      await assertNoHorizontalOverflow(
        page,
        `HallOfFamePage - Nation Medal Tally (${viewport.label})`,
      );

      await hofTabs.getByRole('tab', { name: '70-Track Records' }).click();
      await expect(hofRegion.locator('tbody tr')).toHaveCount(70);
      await assertNoHorizontalOverflow(
        page,
        `HallOfFamePage - 70-Track Records (${viewport.label})`,
      );

      await hofRegion.getByRole('button', { name: /^Back$/i }).click();
      await expect(page.getByRole('region', { name: 'Main Menu' })).toBeVisible();

      // 4. SlotSelectPage (vertical 3 slots)
      await page.getByRole('button', { name: /Begin Championship/i }).click();
      await expect(page.getByRole('region', { name: 'Save Slot Selection' })).toBeVisible();
      await assertNoHorizontalOverflow(page, `SlotSelectPage (${viewport.label})`);

      // 5. ChampionshipHubPage
      await completeNewChampionshipFlow(page);
      const hub = page.getByRole('region', { name: 'Championship Hub' });
      await expect(hub).toBeVisible();
      await expect(hub.getByRole('table').first()).toBeVisible();
      await assertNoHorizontalOverflow(page, `ChampionshipHubPage (${viewport.label})`);

      errors.assertZeroErrors();
    });
  }
});
