import { Camera, Eye, EyeOff, RotateCcw } from 'lucide-react';
import type { CameraPovMode } from '../../racing3d/cameraManager';
import type { MarbleLeaderboardEntry } from '../../racing3d/raceController';
import type { CountryCode } from '../../types/tournament';

export interface CameraSwitcherBarProps {
  readonly activePov: CameraPovMode;
  readonly isReplayActive: boolean;
  readonly pipVisible: boolean;
  readonly selectedRacerCode: CountryCode | null;
  readonly leaderboard: readonly MarbleLeaderboardEntry[];
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
  readonly onSelectPov: (mode: CameraPovMode) => void;
  readonly onSelectRacer: (code: CountryCode) => void;
  readonly onTogglePip: () => void;
  readonly onDismissReplay: () => void;
}

const POV_OPTIONS: ReadonlyArray<{ readonly id: CameraPovMode; readonly label: string }> = [
  { id: 'follow_leader', label: 'Follow Leader' },
  { id: 'racer_3rd_person', label: '3rd-Person' },
  { id: 'trackside', label: 'Trackside' },
  { id: 'drone', label: 'Drone' },
  { id: 'spectator', label: 'Spectator' },
  { id: 'incident_replay', label: 'Incident Replay' },
];

export function CameraSwitcherBar({
  activePov,
  isReplayActive,
  pipVisible,
  selectedRacerCode,
  leaderboard,
  racerRoster,
  onSelectPov,
  onSelectRacer,
  onTogglePip,
  onDismissReplay,
}: CameraSwitcherBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Camera className="mr-1 h-4 w-4 text-zinc-500" aria-hidden="true" />
      {POV_OPTIONS.map((cam) => {
        const active = activePov === cam.id;
        return (
          <button
            key={cam.id}
            type="button"
            onClick={() => onSelectPov(cam.id)}
            aria-pressed={active}
            className={`inline-flex min-h-[44px] items-center rounded-xl border px-3 text-xs font-semibold transition-all duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 active:scale-[0.98] ${
              active
                ? 'border-zinc-900 bg-zinc-900 text-white'
                : 'border-zinc-200/80 bg-[#FAFAFA] text-zinc-700 hover:bg-zinc-100'
            }`}
          >
            {cam.label}
          </button>
        );
      })}

      {activePov === 'racer_3rd_person' && leaderboard.length > 0 && (
        <label className="inline-flex items-center gap-1.5 pl-1 text-xs font-medium text-zinc-600">
          <span className="sr-only">Target Racer</span>
          <select
            aria-label="Target Racer for 3rd-Person Camera"
            value={selectedRacerCode ?? leaderboard[0]?.code ?? ''}
            onChange={(e) => onSelectRacer(e.target.value)}
            className="min-h-[44px] rounded-xl border border-zinc-200/80 bg-white px-2.5 text-xs font-semibold text-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
          >
            {leaderboard.map((entry) => (
              <option key={entry.code} value={entry.code}>
                {entry.status === 'dnf' ? 'DNF' : `P${entry.position}`} •{' '}
                {racerRoster?.[entry.code] ?? entry.code} ({entry.code})
              </option>
            ))}
          </select>
        </label>
      )}

      {isReplayActive && (
        <div className="flex items-center gap-1.5 pl-1">
          <button
            type="button"
            onClick={onTogglePip}
            aria-pressed={pipVisible}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-zinc-200/80 bg-white px-3 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
          >
            {pipVisible ? (
              <Eye className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            ) : (
              <EyeOff className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
            )}
            <span>{pipVisible ? 'Hide Live PiP' : 'Show Live PiP'}</span>
          </button>
          <button
            type="button"
            onClick={onDismissReplay}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 hover:bg-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Live</span>
          </button>
        </div>
      )}
    </div>
  );
}
