import { useCallback, useEffect, useRef, useState } from 'react';
import { Flag, Globe2, Radio, SkipForward, Trophy } from 'lucide-react';
import {
  getAnthemEngine,
  OPENING_SCENES,
  OPENING_SEQUENCE_BPM,
  OPENING_TOTAL_BEATS,
  type AnthemEngine,
  type OpeningSequenceHandle,
} from '../../audio/anthemEngine';
import { getRegionQualifierCount, REGIONS } from '../../data/regions';
import { LogoWipeTransition } from '../brand/LogoWipeTransition';
import { MarbleGpLogo } from '../brand/MarbleGpLogo';

export interface ChampionshipOpeningModalProps {
  readonly isOpen: boolean;
  readonly seasonName: string;
  readonly anthemEngine?: AnthemEngine;
  readonly onComplete: () => void;
}

const SEASON_ROAD_STAGES = [
  { label: 'Group Stage', races: '33 Races', detail: '11 Regional Groups • 195 Nations' },
  { label: 'Regional Finals', races: '20 Races', detail: '4 Continental Finals • Top 5 Advance' },
  { label: 'Elimination Play-off', races: '5 Races', detail: '20 Contenders • 2 Final Tickets' },
  { label: 'World Championship', races: '12 Races', detail: '22 Finalists • Title Decider' },
] as const;

export function ChampionshipOpeningModal({
  isOpen,
  seasonName,
  anthemEngine,
  onComplete,
}: ChampionshipOpeningModalProps) {
  if (!isOpen) {
    return null;
  }

  return (
    <ChampionshipOpeningOverlay
      seasonName={seasonName}
      anthemEngine={anthemEngine}
      onComplete={onComplete}
    />
  );
}

function ChampionshipOpeningOverlay({
  seasonName,
  anthemEngine,
  onComplete,
}: Omit<ChampionshipOpeningModalProps, 'isOpen'>) {
  const [currentBeat, setCurrentBeat] = useState(0);
  const [sceneIndex, setSceneIndex] = useState(0);
  const [exiting, setExiting] = useState(false);

  const engineRef = useRef<AnthemEngine>(anthemEngine ?? getAnthemEngine());
  const seqHandleRef = useRef<OpeningSequenceHandle | null>(null);
  const completedRef = useRef(false);
  const mountedRef = useRef(true);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    engineRef.current = anthemEngine ?? getAnthemEngine();
  }, [anthemEngine]);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  const beginExitWipe = useCallback(() => {
    if (completedRef.current || !mountedRef.current) return;
    completedRef.current = true;
    seqHandleRef.current?.stop();
    seqHandleRef.current = null;
    setExiting(true);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    completedRef.current = false;

    const engine = engineRef.current;
    engine.unlock();
    const handle = engine.playOpeningSequence({
      onBeat: (beat, nextScene) => {
        if (!mountedRef.current) return;
        setCurrentBeat(beat);
        setSceneIndex(nextScene);
      },
      onSceneChange: (nextScene) => {
        if (!mountedRef.current) return;
        setSceneIndex(nextScene);
      },
      onComplete: () => {
        beginExitWipe();
      },
    });
    seqHandleRef.current = handle;

    return () => {
      mountedRef.current = false;
      handle.stop();
      seqHandleRef.current = null;
    };
  }, [beginExitWipe]);

  const activeScene = OPENING_SCENES[sceneIndex] ?? OPENING_SCENES[0]!;
  const beatInScene = Math.max(0, currentBeat - activeScene.startBeat);
  const isBeatPulse = currentBeat % 2 === 0;
  const lightsLitCount =
    activeScene.id === 'lights_out'
      ? currentBeat >= 23
        ? 0
        : Math.min(5, Math.max(1, currentBeat - 17))
      : 0;
  const isLightsOutFlash = activeScene.id === 'lights_out' && currentBeat >= 23;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Championship Opening Sequence"
      data-testid="championship-opening-modal"
      data-scene={activeScene.id}
      data-beat={currentBeat}
      className="mgp-carbon-canvas fixed inset-0 z-50 flex flex-col justify-between overflow-hidden bg-[#0A0C10] text-[#F4F6FA]"
    >
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-y-0 left-0 w-3 bg-[#E10600] transition-opacity duration-150 ${
          isBeatPulse ? 'opacity-100' : 'opacity-70'
        }`}
      />
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-y-0 right-0 w-3 bg-[#E10600] transition-opacity duration-150 ${
          isBeatPulse ? 'opacity-100' : 'opacity-70'
        }`}
      />

      {exiting && (
        <LogoWipeTransition
          triggerKey="opening-complete"
          triggerOnMount
          label="OFFICIAL GRID DRAW"
          durationMs={680}
          scope="global"
          onComplete={() => {
            if (mountedRef.current) {
              onCompleteRef.current();
            }
          }}
        />
      )}

      <div className="relative z-10 flex items-center justify-between px-6 pt-5 sm:px-10">
        <div className="mgp-skew-pill inline-flex items-center border border-[#2C3342] bg-[#11141B] px-3.5 py-1.5 text-xs font-extrabold uppercase tracking-[0.18em] text-[#9BA5B7]">
          <span className="inline-flex items-center gap-2">
            <Radio className="h-3.5 w-3.5 text-[#E10600]" aria-hidden="true" />
            <span>WORLD BROADCAST INTRO • {activeScene.title}</span>
          </span>
        </div>

        <button
          type="button"
          onClick={beginExitWipe}
          aria-label="Skip Intro"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#2C3342] bg-[#11141B]/90 px-3.5 text-xs font-semibold text-[#9BA5B7] transition-all duration-150 ease-out hover:border-[#E10600]/60 hover:bg-[#171B24] hover:text-[#F4F6FA] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
        >
          <span>Skip Intro</span>
          <SkipForward className="h-3.5 w-3.5 text-[#E10600]" aria-hidden="true" />
        </button>
      </div>

      <div className="relative z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center px-6 py-6 text-center">
        {activeScene.id === 'logo_reveal' && (
          <div className="flex flex-col items-center space-y-6">
            <div
              className={`transition-transform duration-150 ease-out ${
                isBeatPulse ? 'scale-105' : 'scale-100'
              }`}
            >
              <MarbleGpLogo variant="full" size="xl" animated decorative />
            </div>
            <div className="h-1 w-72 bg-gradient-to-r from-transparent via-[#E10600] to-transparent" />
            <div className="space-y-2">
              <p className="text-xs font-extrabold uppercase tracking-[0.28em] text-[#E10600]">
                Official International Marble GP League
              </p>
              <h2 className="text-balance text-2xl font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-4xl">
                {seasonName}
              </h2>
            </div>
          </div>
        )}

        {activeScene.id === 'regions_showcase' && (
          <div className="w-full space-y-6">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#E10600]/50 bg-[#E10600]/15 px-3.5 py-1 text-xs font-bold uppercase tracking-[0.18em] text-[#FF8A85]">
                <Globe2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>4 Continental Qualification Zones</span>
              </div>
              <h2 className="text-balance text-2xl font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-4xl">
                <span className="tabular-nums text-[#E10600]">195</span> Sovereign Nations
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {REGIONS.map((region, idx) => {
                const lit = beatInScene >= idx;
                return (
                  <div
                    key={region.id}
                    className={`rounded-2xl border p-5 text-left transition-all duration-150 ${
                      lit
                        ? 'border-[#E10600] bg-[#171B24] shadow-[0_0_24px_rgba(225,6,0,0.22)]'
                        : 'border-[#242A36] bg-[#11141B] opacity-55'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-[#F4F6FA]">{region.displayName}</span>
                      <span className="tabular-nums rounded-lg bg-[#E10600] px-2 py-0.5 text-xs font-extrabold text-white">
                        {region.expectedCount}
                      </span>
                    </div>
                    <p className="tabular-nums mt-2 text-xs text-[#9BA5B7]">
                      Finals Quota: {getRegionQualifierCount(region)} countries
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeScene.id === 'season_journey' && (
          <div className="w-full space-y-6">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#2C3342] bg-[#171B24] px-3.5 py-1 text-xs font-bold uppercase tracking-[0.18em] text-[#F4F6FA]">
                <Trophy className="h-3.5 w-3.5 text-[#E10600]" aria-hidden="true" />
                <span>Road to the World Title</span>
              </div>
              <h2 className="text-balance text-2xl font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-4xl">
                Qualifying to World Championship —{' '}
                <span className="tabular-nums text-[#E10600]">70</span> Races
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {SEASON_ROAD_STAGES.map((stage, idx) => {
                const active = beatInScene >= idx;
                return (
                  <div
                    key={stage.label}
                    className={`relative overflow-hidden rounded-2xl border p-5 text-left transition-all duration-150 ${
                      active
                        ? 'border-[#E10600] bg-[#171B24] shadow-[0_0_20px_rgba(225,6,0,0.18)]'
                        : 'border-[#242A36] bg-[#11141B] opacity-50'
                    }`}
                  >
                    <span className="tabular-nums text-xs font-extrabold uppercase tracking-wider text-[#E10600]">
                      Stage {idx + 1} • {stage.races}
                    </span>
                    <h3 className="mt-1 text-base font-extrabold italic text-[#F4F6FA]">
                      {stage.label}
                    </h3>
                    <p className="mt-1.5 text-xs text-[#9BA5B7]">{stage.detail}</p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeScene.id === 'lights_out' && (
          <div className="flex flex-col items-center space-y-6">
            <div className="flex items-center gap-3 rounded-2xl border border-[#2C3342] bg-[#11141B] px-6 py-5 shadow-2xl">
              {[1, 2, 3, 4, 5].map((lamp) => {
                const isLit = lamp <= lightsLitCount;
                return (
                  <span
                    key={lamp}
                    aria-label={`Start light ${lamp} ${isLit ? 'on' : 'off'}`}
                    className={`h-10 w-10 rounded-full border-2 transition-all duration-100 sm:h-12 sm:w-12 ${
                      isLit
                        ? 'border-[#FF7B76] bg-[#E10600] shadow-[0_0_24px_rgba(225,6,0,0.95)]'
                        : 'border-[#2C3342] bg-[#181C26]'
                    }`}
                  />
                );
              })}
            </div>

            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.22em] text-[#9BA5B7]">
                <Flag className="h-3.5 w-3.5 text-[#E10600]" aria-hidden="true" />
                <span>{isLightsOutFlash ? 'SEASON LAUNCHED' : 'ENGINES REVIVING ON GRID'}</span>
              </div>
              <h2
                className={`text-balance text-3xl font-extrabold italic tracking-tight transition-transform duration-150 sm:text-5xl ${
                  isLightsOutFlash ? 'scale-110 text-[#E10600]' : 'text-[#F4F6FA]'
                }`}
              >
                {isLightsOutFlash ? 'LIGHTS OUT!' : 'PREPARE FOR THE DRAW'}
              </h2>
            </div>
          </div>
        )}
      </div>

      <div className="relative z-10 border-t border-[#242A36] bg-[#0D1016]/90 px-6 py-4 sm:px-10">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
          <span className="tabular-nums text-xs font-bold uppercase tracking-[0.16em] text-[#9BA5B7]">
            {OPENING_SEQUENCE_BPM} BPM • BEAT-SYNCED BROADCAST ({currentBeat + 1}/
            {OPENING_TOTAL_BEATS})
          </span>
          <div className="flex items-center gap-1" aria-hidden="true">
            {Array.from({ length: OPENING_TOTAL_BEATS }, (_, idx) => (
              <span
                key={idx}
                className={`h-2 w-2 rounded-full transition-colors duration-100 ${
                  idx === currentBeat
                    ? 'bg-[#E10600]'
                    : idx < currentBeat
                      ? 'bg-[#F4F6FA]/75'
                      : 'bg-[#242A36]'
                }`}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
