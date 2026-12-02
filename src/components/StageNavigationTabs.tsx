import { memo } from 'react';
import { CheckCircle2, Lock } from 'lucide-react';
import type { ActiveStageId, SeasonState } from '../types/tournament';
import {
  CHAMPIONSHIP_STAGES,
  isStageCompleted,
  isStageUnlocked,
} from './stageDefinitions';

export interface StageNavigationTabsProps {
  readonly season: SeasonState;
  readonly selectedStage: ActiveStageId;
  readonly onSelectStage: (stage: ActiveStageId) => void;
}

export const StageNavigationTabs = memo(function StageNavigationTabs({
  season,
  selectedStage,
  onSelectStage,
}: StageNavigationTabsProps) {
  return (
    <div
      role="tablist"
      aria-label="Championship 4-Stage Navigation"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
    >
      {CHAMPIONSHIP_STAGES.map((stage) => {
        const unlocked = isStageUnlocked(season, stage.id);
        const completed = isStageCompleted(season, stage.id);
        const active = selectedStage === stage.id;
        const isCurrent = season.currentStage === stage.id;

        return (
          <button
            key={stage.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSelectStage(stage.id)}
            className={`flex min-h-[44px] flex-col items-start justify-between rounded-2xl border p-4 text-left transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 ${
              active
                ? 'border-red-600 bg-white shadow-[0_1px_2px_rgba(220,38,38,0.12)]'
                : unlocked
                  ? 'border-zinc-200/80 bg-white hover:bg-zinc-50'
                  : 'border-zinc-200/80 bg-[#FAFAFA] text-zinc-500 hover:bg-zinc-100/80'
            }`}
          >
            <div className="flex w-full items-center justify-between gap-2">
              <span className="text-sm font-semibold text-zinc-900">{stage.label}</span>
              {!unlocked ? (
                <Lock className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
              ) : completed ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              ) : isCurrent ? (
                <span className="rounded bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                  Active
                </span>
              ) : null}
            </div>
            <span className="tabular-nums mt-1.5 text-xs text-zinc-500">
              {unlocked ? stage.raceRangeLabel : `Locked • ${stage.raceRangeLabel}`}
            </span>
          </button>
        );
      })}
    </div>
  );
});
