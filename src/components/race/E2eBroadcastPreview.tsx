import { useEffect, useState } from 'react';
import {
  DEFAULT_TRANSITION_MAX_WAIT_MS,
  DEFAULT_TRANSITION_MIN_BUFFER_MS,
  getGlobalCommentatorController,
  type CommentatorSpeechSink,
  type CommentatorState,
} from '../../audio/commentatorEngine';
import type { RaceRecord } from '../../types/tournament';
import { getTrackForRound } from '../../racing3d/tracks';
import { LogoWipeTransition } from '../brand/LogoWipeTransition';
import type { E2eBroadcastPreviewMode } from './e2eBroadcastPreviewHelper';
import { LiveSubtitleBar } from './LiveSubtitleBar';
import { PhotoFinishVarOverlay } from './PhotoFinishVarOverlay';
import { RaceHighlightsOverlay } from './RaceHighlightsOverlay';
import { RacePodiumCeremonyView } from './RacePodiumCeremonyView';
import { StartingGridLineupView } from './StartingGridLineupView';

const PREVIEW_ROSTER = {
  IDN: 'Raka Putra',
  JPN: 'Haruto Sato',
  BRA: 'Lucas Silva',
  GER: 'Lukas Weber',
} as const;

const PREVIEW_TRACK = getTrackForRound(1);

const PREVIEW_RACE: RaceRecord = {
  id: 'e2e-preview-race-1',
  globalRound: 1,
  stage: 'group_stage',
  groupId: 'asia-a',
  regionId: 'asia',
  stageRound: 1,
  gridSize: 4,
  participantCodes: ['IDN', 'JPN', 'BRA', 'GER'],
  status: 'completed',
  result: {
    finishOrder: ['IDN', 'JPN', 'BRA', 'GER'],
    dnfCodes: [],
    fastestLapCode: 'IDN',
    fastestLapMs: 14_320,
    lapsCompleted: 10,
    totalLaps: 10,
    redFlagged: false,
    trackId: PREVIEW_TRACK.id,
    weather: 'clear',
    qualifyingGrid: ['IDN', 'JPN', 'BRA', 'GER'],
  },
  pointScale: 'full',
  pointsAwarded: {
    IDN: 25,
    JPN: 20,
    BRA: 16,
    GER: 13,
  },
  completedAt: '2026-12-15T12:00:00.000Z',
  trackId: PREVIEW_TRACK.id,
  weather: 'clear',
};

function FullPhaseLifecyclePreview() {
  type PhaseKey =
    | 'qualifying'
    | 'starting_grid'
    | 'main_race'
    | 'highlights_1'
    | 'highlights_2'
    | 'podium';

  const [phase, setPhase] = useState<PhaseKey>('qualifying');
  const [commentary, setCommentary] = useState<CommentatorState>(() =>
    getGlobalCommentatorController().getState(),
  );

  useEffect(() => {
    let active = true;
    const timers: number[] = [];
    const globalCommentator = getGlobalCommentatorController();
    const deterministicSink: CommentatorSpeechSink = {
      isSupported: () => true,
      getBackend: () => 'wasm',
      speak(_text, _vol, onEnd) {
        const id = window.setTimeout(() => {
          if (active) onEnd();
        }, 350);
        timers.push(id);
      },
      cancel() {
        // Explicit user-abort only; transitions never invoke cancel().
      },
    };

    globalCommentator.configureSession({
      trackName: PREVIEW_TRACK.name,
      hostLocation: PREVIEW_TRACK.hostLocation,
      racerRoster: PREVIEW_ROSTER,
      speechSink: deterministicSink,
    });
    const unsub = globalCommentator.subscribe(setCommentary);

    const sequence: ReadonlyArray<{
      readonly phase: PhaseKey;
      readonly text: string;
      readonly kind: 'solo_qualifying' | 'starting_grid' | 'lights_out' | 'race_highlights' | 'race_winner';
      readonly speaker: 'alex' | 'elena';
      readonly pov: 'trackside' | 'follow_leader' | 'drone' | 'finish_cam';
    }> = [
      {
        phase: 'qualifying',
        text: 'Solo qualifying underway at the opening circuit.',
        kind: 'solo_qualifying',
        speaker: 'alex',
        pov: 'trackside',
      },
      {
        phase: 'starting_grid',
        text: 'Starting grid locked! Raka Putra claims Pole Position.',
        kind: 'starting_grid',
        speaker: 'alex',
        pov: 'trackside',
      },
      {
        phase: 'main_race',
        text: 'Lights out and away we go in the Main Race!',
        kind: 'lights_out',
        speaker: 'alex',
        pov: 'follow_leader',
      },
      {
        phase: 'highlights_1',
        text: 'Highlights Clip 1: ferocious battle for the lead through Sector 2.',
        kind: 'race_highlights',
        speaker: 'alex',
        pov: 'drone',
      },
      {
        phase: 'highlights_2',
        text: 'Highlights Clip 2: decisive finish line sprint into the podium ceremony.',
        kind: 'race_highlights',
        speaker: 'elena',
        pov: 'finish_cam',
      },
      {
        phase: 'podium',
        text: 'Celebrating our top three podium finishers!',
        kind: 'race_winner',
        speaker: 'alex',
        pov: 'finish_cam',
      },
    ];

    void (async () => {
      for (const step of sequence) {
        if (!active) return;
        setPhase(step.phase);
        globalCommentator.enqueue({
          text: step.text,
          priority: 1,
          kind: step.kind,
          speaker: step.speaker,
          pov: step.pov,
          ttlMs: 12_000,
          dedupeKey: `e2e-lifecycle:${step.phase}`,
        });
        await globalCommentator.waitForCurrentUtteranceToFinish({
          minBufferMs: DEFAULT_TRANSITION_MIN_BUFFER_MS,
          maxWaitMs: DEFAULT_TRANSITION_MAX_WAIT_MS,
        });
      }
    })();

    return () => {
      active = false;
      for (const id of timers) {
        window.clearTimeout(id);
      }
      unsub();
      globalCommentator.detachSession();
    };
  }, []);

  return (
    <div
      data-testid="full-phase-lifecycle-preview"
      data-phase={phase}
      className="relative min-h-screen w-full bg-[#0A0C10]"
    >
      <LogoWipeTransition
        triggerKey={`e2e-phase-${phase}`}
        label={phase.replace(/_/g, ' ').toUpperCase()}
        durationMs={360}
        scope="global"
      />

      {phase === 'qualifying' && (
        <section
          data-testid="lifecycle-qualifying-view"
          className="flex min-h-screen flex-col items-center justify-center p-6 text-center"
        >
          <p className="text-xs font-extrabold uppercase tracking-widest text-[#E10600]">
            Solo Qualifying
          </p>
          <h1 className="mt-2 text-2xl font-extrabold italic">{PREVIEW_TRACK.name}</h1>
        </section>
      )}

      {phase === 'starting_grid' && (
        <StartingGridLineupView
          entries={[
            { code: 'IDN', rank: 1, status: 'finished', qualifyingTimeMs: 13420, gapToPoleMs: 0 },
            { code: 'JPN', rank: 2, status: 'finished', qualifyingTimeMs: 13562, gapToPoleMs: 142 },
            { code: 'BRA', rank: 3, status: 'finished', qualifyingTimeMs: 13890, gapToPoleMs: 470 },
          ]}
          track={PREVIEW_TRACK}
          totalLaps={10}
          racerRoster={PREVIEW_ROSTER}
          commentary={commentary}
          autoAdvanceMs={null}
          onContinueToMainRace={() => undefined}
        />
      )}

      {phase === 'main_race' && (
        <section
          data-testid="lifecycle-main-race-view"
          className="flex min-h-screen flex-col items-center justify-center p-6 text-center"
        >
          <p className="text-xs font-extrabold uppercase tracking-widest text-[#E10600]">
            Main Race — Lap 10 / 10
          </p>
          <h1 className="mt-2 text-2xl font-extrabold italic">Raka Putra Leads</h1>
        </section>
      )}

      {(phase === 'highlights_1' || phase === 'highlights_2') && (
        <div className="relative h-screen w-screen overflow-hidden bg-[#0A0C10]">
          <RaceHighlightsOverlay
            racerRoster={PREVIEW_ROSTER}
            trackName={PREVIEW_TRACK.name}
            highlights={{
              active: true,
              clipIndex: phase === 'highlights_1' ? 0 : 1,
              totalClips: 2,
              clipId: phase === 'highlights_1' ? 'hl-1' : 'hl-2',
              category: phase === 'highlights_1' ? 'epic_battle' : 'finish_cam',
              segmentLabel: phase === 'highlights_1' ? 'BATTLE FOR THE LEAD' : 'FINISH LINE',
              subtitle:
                phase === 'highlights_1'
                  ? 'Raka Putra (IDN) battles Haruto Sato (JPN)'
                  : 'Chequered flag finish sprint',
              lap: phase === 'highlights_1' ? 6 : 10,
              clipProgress01: 0.65,
              totalProgress01: phase === 'highlights_1' ? 0.35 : 0.85,
              elapsedSec: phase === 'highlights_1' ? 8 : 18,
              totalDurationSec: 20,
              primaryCode: 'IDN',
              secondaryCode: 'JPN',
              cameraStyle: phase === 'highlights_1' ? 'battle_chase' : 'finish_cam',
            }}
          />
        </div>
      )}

      {phase === 'podium' && (
        <main className="mx-auto w-full max-w-7xl px-4 py-6">
          <RacePodiumCeremonyView
            race={PREVIEW_RACE}
            racerRoster={PREVIEW_ROSTER}
            finishTimings={{
              IDN: { finishTimeSec: 124.318, gapToLeaderSec: 0 },
              JPN: { finishTimeSec: 124.512, gapToLeaderSec: 0.194 },
              BRA: { finishTimeSec: 125.104, gapToLeaderSec: 0.786 },
            }}
            autoAdvanceMs={null}
            onContinue={() => undefined}
          />
        </main>
      )}

      {phase !== 'starting_grid' && (
        <div
          data-testid="lifecycle-persistent-subtitle"
          className="pointer-events-none fixed inset-x-3 bottom-3 z-40 mx-auto max-w-xl"
        >
          <LiveSubtitleBar
            commentary={commentary}
            activePov={commentary.currentLine?.pov ?? 'follow_leader'}
            muted={false}
          />
        </div>
      )}
    </div>
  );
}

export function E2eBroadcastPreview({
  mode,
}: {
  readonly mode: E2eBroadcastPreviewMode;
}) {
  if (mode === 'full-phase-lifecycle') {
    return <FullPhaseLifecyclePreview />;
  }
  if (mode === 'starting-grid') {
    return (
      <div className="relative min-h-screen w-full bg-[#0A0C10]">
        <StartingGridLineupView
          entries={[
            { code: 'IDN', rank: 1, status: 'finished', qualifyingTimeMs: 13420, gapToPoleMs: 0 },
            { code: 'JPN', rank: 2, status: 'finished', qualifyingTimeMs: 13562, gapToPoleMs: 142 },
            { code: 'BRA', rank: 3, status: 'finished', qualifyingTimeMs: 13890, gapToPoleMs: 470 },
            { code: 'GER', rank: null, status: 'dnf', qualifyingTimeMs: null, gapToPoleMs: null },
          ]}
          track={PREVIEW_TRACK}
          totalLaps={10}
          racerRoster={PREVIEW_ROSTER}
          autoAdvanceMs={null}
          onContinueToMainRace={() => undefined}
        />
      </div>
    );
  }

  if (mode === 'photo-finish-var') {
    return (
      <div className="relative h-screen w-screen overflow-hidden bg-[#0A0C10]">
        <PhotoFinishVarOverlay
          racerRoster={PREVIEW_ROSTER}
          varState={{
            active: true,
            stage: 'winner_confirmed',
            winnerCode: 'IDN',
            runnerUpCode: 'JPN',
            gapSec: 0.012,
            gapMs: 12,
            formattedGap: '+0.012s',
            playbackSpeed: 0,
            freezeFrame: true,
            laserScreenXPercent: 50,
          }}
        />
      </div>
    );
  }

  if (mode === 'race-highlights') {
    return (
      <div className="relative h-screen w-screen overflow-hidden bg-[#0A0C10]">
        <RaceHighlightsOverlay
          racerRoster={PREVIEW_ROSTER}
          trackName={PREVIEW_TRACK.name}
          highlights={{
            active: true,
            clipIndex: 1,
            totalClips: 5,
            clipId: 'hl-2',
            category: 'epic_battle',
            segmentLabel: 'BATTLE FOR THE LEAD',
            subtitle: 'Raka Putra (IDN) vs Haruto Sato (JPN) separated by 0.14s on Lap 6',
            lap: 6,
            clipProgress01: 0.45,
            totalProgress01: 0.3,
            elapsedSec: 12.6,
            totalDurationSec: 42,
            primaryCode: 'IDN',
            secondaryCode: 'JPN',
            cameraStyle: 'battle_chase',
          }}
        />
      </div>
    );
  }

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-6">
      <RacePodiumCeremonyView
        race={PREVIEW_RACE}
        racerRoster={PREVIEW_ROSTER}
        finishTimings={{
          IDN: { finishTimeSec: 124.318, gapToLeaderSec: 0 },
          JPN: { finishTimeSec: 124.512, gapToLeaderSec: 0.194 },
          BRA: { finishTimeSec: 125.104, gapToLeaderSec: 0.786 },
        }}
        autoAdvanceMs={null}
        onContinue={() => undefined}
      />
    </main>
  );
}
