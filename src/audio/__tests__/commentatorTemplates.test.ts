import { describe, expect, it } from 'vitest';
import {
  ALL_COMMENTARY_TEMPLATE_IDS,
  COMMENTARY_TEMPLATE_CATEGORIES,
  createRaceTemplateTracker,
  getAllCommentaryTemplates,
  TOTAL_COMMENTARY_TEMPLATES,
  type CommentaryTemplateCategory,
  type CommentaryTemplateContext,
} from '../commentatorTemplates';

const SAMPLE_CTX: CommentaryTemplateContext = {
  trackName: 'Jakarta Harbor Circuit',
  hostLocation: 'Jakarta, Indonesia',
  biomeLabel: 'Coastal Tropical Harbor',
  leaderLabel: 'Raka Putra (IDN)',
  runnerUpLabel: 'Haruto Sato (JPN)',
  thirdPlaceLabel: 'Lucas Silva (BRA)',
  challengerLabel: 'Liam Meyer (DEU)',
  targetLabel: 'Noah Dupont (FRA)',
  moverLabel: 'Mateo Rossi (ITA)',
  gridStartNum: 16,
  positionsGained: 9,
  fastestLapStr: '13.842s',
  trackRecordStr: '13.710s',
  recordDeltaStr: '0.13',
  sectorDesc: 'the tight hairpin',
  weatherLabel: 'clear dry conditions',
  gapStr: '0.22',
  lapNumber: 5,
  totalLaps: 10,
  lapsRemaining: 5,
  qualifyingTimeStr: '14.120s',
  poleTimeStr: '14.005s',
  positionNum: 7,
  runnerSlot: 3,
  totalRunners: 22,
  pointsText: ' Championship tally sits at 92 points with 4 wins.',
};

describe('Sprint 23 — Massive Zero-Repetition Composable Commentary Templates', () => {
  it('provides 120+ unique static template patterns across all 12 broadcast categories', () => {
    const categories = Object.keys(COMMENTARY_TEMPLATE_CATEGORIES) as CommentaryTemplateCategory[];
    expect(categories.length).toBeGreaterThanOrEqual(12);
    expect(TOTAL_COMMENTARY_TEMPLATES).toBeGreaterThanOrEqual(120);

    const all = getAllCommentaryTemplates();
    expect(all.length).toBe(TOTAL_COMMENTARY_TEMPLATES);
    expect(ALL_COMMENTARY_TEMPLATE_IDS.size).toBe(all.length);

    for (const category of categories) {
      const entries = COMMENTARY_TEMPLATE_CATEGORIES[category];
      expect(entries.length).toBeGreaterThanOrEqual(10);
      for (const entry of entries) {
        const rendered = entry.render(SAMPLE_CTX);
        expect(rendered.trim().length).toBeGreaterThan(20);
      }
    }
  });

  it('enforces Strict Per-Race Exhaustion Lock so no templateId or line repeats in a single race', () => {
    const tracker = createRaceTemplateTracker();
    const seenIds = new Set<string>();
    const seenTexts = new Set<string>();

    const categories: CommentaryTemplateCategory[] = [
      'duo_banter',
      'podium_battle',
      'charge_from_back',
      'track_record_pace',
      'biome_track_craft',
      'midfield_duel',
      'steep_descent_speed',
      'corner_weather_analysis',
      'live_standings_shift',
    ];

    // Pull 150 lines (exhausting individual static categories and spilling into composable segments)
    for (let i = 0; i < 150; i += 1) {
      const cat = categories[i % categories.length]!;
      const tpl = tracker.pickNext(cat);
      const rendered = tpl.render({
        ...SAMPLE_CTX,
        lapNumber: (i % 10) + 1,
        lapsRemaining: Math.max(1, 10 - (i % 10)),
      });

      expect(seenIds.has(tpl.id)).toBe(false);
      expect(seenTexts.has(rendered)).toBe(false);
      seenIds.add(tpl.id);
      seenTexts.add(rendered);
    }

    expect(tracker.getUsedIds().length).toBe(150);

    // Exhausting a single category (25 picks) never repeats an ID
    const categoryExhaustTracker = createRaceTemplateTracker();
    const singleCatIds = new Set<string>();
    for (let i = 0; i < 25; i += 1) {
      const tpl = categoryExhaustTracker.pickNext('duo_banter');
      expect(singleCatIds.has(tpl.id)).toBe(false);
      singleCatIds.add(tpl.id);
    }
    expect(singleCatIds.size).toBe(25);

    // Resetting for next race unlocks all template IDs cleanly
    tracker.reset();
    expect(tracker.getUsedIds()).toHaveLength(0);
    const freshPick = tracker.pickNext('duo_banter');
    expect(freshPick.id).toBe('db-01');
  });
});
