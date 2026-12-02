import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import RAPIER from '@dimforge/rapier3d-compat';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAnthemEngine, OPENING_BEAT_MS, OPENING_TOTAL_BEATS } from '../../../audio/anthemEngine';
import { COUNTRIES } from '../../../data/countries';
import { createSeededRng, generateRegionalGroupDraw } from '../../../engine/draw';
import { createInitialSeason, recordRaceResult } from '../../../engine/seasonManager';
import { createRaceSimulationController } from '../../../racing3d/raceController';
import { getTrackForRound } from '../../../racing3d/tracks';
import { PHYSICS_DT } from '../../../racing3d/trackTypes';
import type { RaceResultInput } from '../../../types/tournament';
import { ChampionshipOpeningModal } from '../../cinematic/ChampionshipOpeningModal';
import { PostRaceResultFlow } from '../PostRaceResultFlow';
import { PreRoundStandingsView } from '../PreRoundStandingsView';
import {
  captureRankMap,
  findStandingForRace,
  resolveStandingQuota,
} from '../roundStandingsHelpers';

describe('Sprint 10 — Beat-Synced Opening, Track Intro & Pre/Post-Round Broadcast Flow', () => {
  beforeAll(async () => {
    await RAPIER.init();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('cycles ChampionshipOpeningModal scenes on the exact 128 BPM beat schedule and supports Skip Intro', () => {
    vi.useFakeTimers();
    const anthem = createAnthemEngine();
    const onComplete = vi.fn();

    render(
      <ChampionshipOpeningModal
        isOpen
        seasonName="Marble GP 2026"
        anthemEngine={anthem}
        onComplete={onComplete}
      />,
    );

    const modal = screen.getByTestId('championship-opening-modal');
    expect(modal).toHaveAttribute('data-scene', 'logo_reveal');

    // Beat 6 -> 4 Regions / 195 Nations Showcase
    act(() => {
      vi.advanceTimersByTime(Math.round(6 * OPENING_BEAT_MS) + 15);
    });
    expect(screen.getByTestId('championship-opening-modal')).toHaveAttribute(
      'data-scene',
      'regions_showcase',
    );
    expect(screen.getByText(/Sovereign Nations/i)).toBeInTheDocument();

    // Beat 12 -> 70-Race World Championship Journey
    act(() => {
      vi.advanceTimersByTime(Math.round(6 * OPENING_BEAT_MS));
    });
    expect(screen.getByTestId('championship-opening-modal')).toHaveAttribute(
      'data-scene',
      'season_journey',
    );
    expect(screen.getByText(/Qualifying to World Championship/i)).toBeInTheDocument();

    // Beat 18 -> Lights Out Flash
    act(() => {
      vi.advanceTimersByTime(Math.round(6 * OPENING_BEAT_MS));
    });
    expect(screen.getByTestId('championship-opening-modal')).toHaveAttribute(
      'data-scene',
      'lights_out',
    );

    // Beat 24 -> LogoWipeTransition -> onComplete
    act(() => {
      vi.advanceTimersByTime(Math.round((OPENING_TOTAL_BEATS - 18) * OPENING_BEAT_MS) + 20);
    });
    expect(screen.getByTestId('logo-wipe-transition')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(720);
    });
    expect(onComplete).toHaveBeenCalledTimes(1);

    // Verify Skip Intro path
    cleanup();
    const onSkipComplete = vi.fn();
    render(
      <ChampionshipOpeningModal
        isOpen
        seasonName="Quick Test Cup"
        anthemEngine={anthem}
        onComplete={onSkipComplete}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Skip Intro' }));
    expect(screen.getByTestId('logo-wipe-transition')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(720);
    });
    expect(onSkipComplete).toHaveBeenCalledTimes(1);

    anthem.dispose();
  });

  it('runs TRACK_INTRO flyover phase in RaceSimulationController with active conveyor before Qualifying', () => {
    const track = getTrackForRound(1);
    const ctrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: ['IDN', 'JPN', 'AUS', 'BRA'],
      seed: 'track-intro-check',
    });

    try {
      ctrl.startTrackIntro(8.5);
      expect(ctrl.getPhase()).toBe('TRACK_INTRO');
      expect(ctrl.isConveyorStopped()).toBe(false);
      expect(ctrl.getSnapshot().countdownSec).toBeCloseTo(8.5, 1);

      for (let i = 0; i < 60; i += 1) {
        ctrl.step(PHYSICS_DT);
      }
      expect(ctrl.getPhase()).toBe('TRACK_INTRO');
      expect(ctrl.getSnapshot().countdownSec).toBeLessThan(8.0);

      // Skip flyover -> immediately enters Qualifying Sprint
      ctrl.skipTrackIntro();
      expect(ctrl.getPhase()).toBe('QUALIFYING_SPRINT');
    } finally {
      ctrl.dispose();
    }
  });

  it('transitions Pre-Round Standings -> Post-Race Match Result (Fastest Lap badge & .5 pts) -> Logo Wipe -> Updated Standings (▲/▼/—)', () => {
    vi.useFakeTimers();

    const draw = generateRegionalGroupDraw(COUNTRIES, createSeededRng('sprint10-flow'), {
      seed: 'sprint10-flow',
      drawnAt: '2026-12-03T00:00:00.000Z',
    });
    let season = createInitialSeason(draw, { seasonId: 'season-s10-flow' });

    // Complete Round 1 normally so Round 2 Pre-Round Standings already has non-zero ranks/points
    const race1 = season.races[0]!;
    const race1Result: RaceResultInput = {
      finishOrder: [...race1.participantCodes],
      dnfCodes: [],
      fastestLapCode: race1.participantCodes[0]!,
      fastestLapMs: 17_420,
      lapsCompleted: 10,
      totalLaps: 10,
      redFlagged: false,
    };
    season = recordRaceResult(season, race1.id, race1Result);

    // Prepare Round 2 (same Group A) where trailing racers win and flip positions + Red Flag <50% (.5 pts) + fastest lap + 1 DNF
    const race2 = season.races.find(
      (r) => r.groupId === race1.groupId && r.status === 'scheduled',
    )!;
    const preStanding = findStandingForRace(season, race2)!;
    const quota = resolveStandingQuota(season, race2);
    const preRanks = captureRankMap(preStanding);

    const reversedFinish = [...race2.participantCodes].reverse();
    const dnfTarget = reversedFinish.pop()!;
    const flWinner = reversedFinish[1]!;

    const race2Result: RaceResultInput = {
      finishOrder: reversedFinish,
      dnfCodes: [dnfTarget],
      dnfDetails: {
        [dnfTarget]: { reason: 'out_of_bounds', lap: 3 },
      },
      fastestLapCode: flWinner,
      fastestLapMs: 15_834,
      lapsCompleted: 4,
      totalLaps: 10,
      redFlagged: true,
      redFlagReason: 'extreme_weather',
    };
    const updatedSeason = recordRaceResult(season, race2.id, race2Result);
    const completedRace2 = updatedSeason.races.find((r) => r.id === race2.id)!;
    const updatedStanding = findStandingForRace(updatedSeason, completedRace2)!;
    const onHubReturn = vi.fn();

    function RoundFlowHarness() {
      const [stage, setStage] = useState<'pre' | 'post'>('pre');
      if (stage === 'pre') {
        return (
          <PreRoundStandingsView
            race={race2}
            standing={preStanding}
            quota={quota}
            weather="rain"
            racerRoster={season.racerRoster}
            onProceedToRace={() => setStage('post')}
            onBackToHub={onHubReturn}
          />
        );
      }
      return (
        <PostRaceResultFlow
          race={completedRace2}
          updatedStanding={updatedStanding}
          preRoundRanks={preRanks}
          quota={quota}
          previousStage={season.currentStage}
          nextStage={updatedSeason.currentStage}
          racerRoster={updatedSeason.racerRoster}
          autoAdvanceMs={null}
          onFinish={onHubReturn}
        />
      );
    }

    render(<RoundFlowHarness />);

    // Step 1: Pre-Round Standings with Qualification Line
    expect(screen.getByTestId('pre-round-standings-view')).toBeInTheDocument();
    expect(screen.getByTestId('qualification-cutoff-line')).toHaveTextContent(
      /Qualification Line — Top 7 Advance/i,
    );

    // Enter 3D Track -> simulates race finishing into Step 4: Post-Race Match Points Result
    fireEvent.click(screen.getByRole('button', { name: /Enter 3D Track Opening/i }));

    expect(screen.getByTestId('post-race-match-result')).toBeInTheDocument();
    expect(screen.getByTestId('logo-wipe-transition')).toBeInTheDocument();

    // Purple Fastest Lap spotlight with racer/country & formatted lap time
    const flSpotlight = screen.getByTestId('fastest-lap-spotlight');
    expect(flSpotlight).toHaveTextContent('Fastest Lap');
    expect(flSpotlight).toHaveTextContent(flWinner);
    expect(flSpotlight).toHaveTextContent('15.834s');

    // Half-points (.5) from Red Flag <50% and DNF status
    expect(screen.getByText(/Half Points \(0\.5x/i)).toBeInTheDocument();
    expect(screen.getByText('+12.5')).toBeInTheDocument();
    expect(screen.getByText(/DNF • Lap 3/i)).toBeInTheDocument();

    // Advance Wipe to finish initial mount wipe
    act(() => {
      vi.advanceTimersByTime(700);
    });

    // Step 5: Logo Wipe -> Updated Overall Standings with ▲ / ▼ / — indicators
    fireEvent.click(screen.getByRole('button', { name: /Continue to Updated Standings/i }));

    expect(screen.getByTestId('logo-wipe-transition')).toHaveAttribute(
      'data-wipe-phase',
      'in',
    );
    expect(screen.getByText('UPDATED OVERALL STANDINGS')).toBeInTheDocument();

    const updatedSection = screen.getByTestId('post-race-updated-standings');
    expect(updatedSection).toBeInTheDocument();
    expect(within(updatedSection).getByTestId('qualification-cutoff-line')).toBeInTheDocument();

    const upMoves = updatedSection.querySelectorAll('[data-movement="up"]');
    const downMoves = updatedSection.querySelectorAll('[data-movement="down"]');
    expect(upMoves.length).toBeGreaterThan(0);
    expect(downMoves.length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /Return to Championship Hub/i }));
    expect(onHubReturn).toHaveBeenCalledTimes(1);
  });
});
