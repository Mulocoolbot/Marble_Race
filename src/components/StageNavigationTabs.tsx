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
            className={`relative flex min-h-[44px] flex-col items-start justify-between overflow-hidden rounded-2xl border p-4 text-left transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] ${
              active
                ? 'border-[#E10600] bg-[#171B24] shadow-[0_0_20px_rgba(225,6,0,0.16)]'
                : unlocked
                  ? 'border-[#242A36] bg-[#11141B] hover:border-[#343D4E] hover:bg-[#151923]'
                  : 'border-[#1E2430] bg-[#0D1016] text-[#6E788B] hover:bg-[#11141B]'
            }`}
          >
            {active ? (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-[#E10600]"
              />
            ) : null}
            <div className="flex w-full items-center justify-between gap-2">
              <span className="text-sm font-bold text-[#F4F6FA]">{stage.label}</span>
              {!unlocked ? (
                <Lock className="h-4 w-4 shrink-0 text-[#6E788B]" aria-hidden="true" />
              ) : completed ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
              ) : isCurrent ? (
                <span className="rounded bg-[#E10600] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                  Active
                </span>
              ) : null}
            </div>
            <span className="tabular-nums mt-1.5 text-xs text-[#9BA5B7]">
              {unlocked ? stage.raceRangeLabel : `Locked • ${stage.raceRangeLabel}`}
            </span>
          </button>
        );
      })}
    </div>
  );
});
