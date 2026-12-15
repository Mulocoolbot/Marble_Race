import type { RaceRecord } from '../../types/tournament';
import { getTrackForRound } from '../../racing3d/tracks';
import type { E2eBroadcastPreviewMode } from './e2eBroadcastPreviewHelper';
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

export function E2eBroadcastPreview({
  mode,
}: {
  readonly mode: E2eBroadcastPreviewMode;
}) {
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
