import { COUNTRY_BY_CODE } from '../data/countries';
import type { CameraFocusContext, CameraPovMode } from '../racing3d/cameraManager';
import type { RacePhase, RaceTelemetrySnapshot } from '../racing3d/raceController';
import type { CountryCode } from '../types/tournament';

export type CommentaryPriority = 1 | 2 | 3;

export type CommentaryEventKind =
  | 'lights_out'
  | 'red_flag'
  | 'final_lap'
  | 'race_winner'
  | 'lead_change'
  | 'yellow_flag_emergency'
  | 'dnf'
  | 'fastest_lap'
  | 'camera_racer_focus'
  | 'camera_incident_replay'
  | 'camera_sector_battle'
  | 'camera_pov_flavor';

export interface RacerSeasonStats {
  readonly rank: number;
  readonly points: number;
  readonly wins: number;
  readonly podiums: number;
  readonly fastestLaps: number;
  readonly racesCompleted: number;
}

export interface CommentaryLine {
  readonly id: string;
  readonly text: string;
  readonly priority: CommentaryPriority;
  readonly kind: CommentaryEventKind;
  readonly pov: CameraPovMode;
  readonly focusedRacerCode: CountryCode | null;
  readonly createdAtMs: number;
}

export type VoiceFallbackReason = 'unsupported' | 'no_english_voice' | null;

export interface CommentatorState {
  readonly currentLine: CommentaryLine | null;
  readonly isSpeaking: boolean;
  readonly ttsEnabled: boolean;
  readonly queueDepth: number;
  readonly voiceFallbackReason: VoiceFallbackReason;
}

export interface CommentatorSpeechSink {
  isSupported(): boolean;
  speak(text: string, volume: number, onEnd: () => void): void;
  cancel(): void;
  pause?(): void;
  resume?(): void;
  getVoiceFallbackReason?(): VoiceFallbackReason;
  dispose?(): void;
}

export interface EnqueueCommentaryInput {
  readonly text: string;
  readonly priority: CommentaryPriority;
  readonly kind: CommentaryEventKind;
  readonly pov: CameraPovMode;
  readonly focusedRacerCode?: CountryCode | null;
  readonly dedupeKey?: string;
  readonly racerCooldownKey?: CountryCode | null;
}

export interface CommentatorEngineOptions {
  readonly trackName: string;
  readonly hostLocation: string;
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
  readonly seasonStatsByCode?: Readonly<Record<CountryCode, RacerSeasonStats>>;
  readonly now?: () => number;
  readonly speechSink?: CommentatorSpeechSink;
  readonly getVolume?: () => number;
  readonly onStateChange?: (state: CommentatorState) => void;
  readonly onSpeakingChange?: (speaking: boolean) => void;
}

export interface CommentatorEngine {
  ingestTelemetry(snapshot: RaceTelemetrySnapshot, focus: CameraFocusContext): void;
  enqueue(input: EnqueueCommentaryInput): boolean;
  tick(nowMs?: number): void;
  setTtsEnabled(enabled: boolean): void;
  setPaused(paused: boolean): void;
  getState(): CommentatorState;
  dispose(): void;
}

interface QueuedCommentaryItem {
  readonly line: CommentaryLine;
  readonly dedupeKey?: string;
  readonly racerCooldownKey: CountryCode | null;
  readonly expiresAtMs: number;
}

const TTL_BY_PRIORITY_MS: Readonly<Record<CommentaryPriority, number>> = {
  1: 9000,
  2: 4500,
  3: 2600,
};

const KIND_COOLDOWN_MS: Readonly<Record<CommentaryEventKind, number>> = {
  lights_out: 0,
  red_flag: 0,
  final_lap: 0,
  race_winner: 0,
  lead_change: 3500,
  yellow_flag_emergency: 6000,
  dnf: 2500,
  fastest_lap: 4500,
  camera_racer_focus: 7500,
  camera_incident_replay: 6500,
  camera_sector_battle: 7500,
  camera_pov_flavor: 9000,
};

const RACER_P3_COOLDOWN_MS = 6500;
const INTER_LINE_GAP_MS = 600;
const SUBTITLE_HOLD_AFTER_SPEECH_MS = 2800;

function estimateSpeechDurationMs(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(2200, Math.min(7200, Math.round(words * 340 + 700)));
}

export function cancelGlobalSpeechSynthesis(): void {
  const g = globalThis as typeof globalThis & { speechSynthesis?: SpeechSynthesis };
  try {
    g.speechSynthesis?.cancel();
  } catch {
    // ignore browser speech cancel errors
  }
}

export function createBrowserSpeechSink(): CommentatorSpeechSink {
  const getSynth = (): SpeechSynthesis | null => {
    const g = globalThis as typeof globalThis & { speechSynthesis?: SpeechSynthesis };
    return typeof g.speechSynthesis === 'object' && g.speechSynthesis !== null
      ? g.speechSynthesis
      : null;
  };

  let activeTimer: ReturnType<typeof setTimeout> | null = null;
  let fallbackReason: VoiceFallbackReason = null;
  let voicesListenerAttached = false;

  const clearTimer = () => {
    if (activeTimer !== null) {
      clearTimeout(activeTimer);
      activeTimer = null;
    }
  };

  const resolveEnglishVoice = (
    synth: SpeechSynthesis,
  ): { readonly voice: SpeechSynthesisVoice | null; readonly hasLoadedVoices: boolean } => {
    try {
      const voices = synth.getVoices();
      if (!Array.isArray(voices) || voices.length === 0) {
        return { voice: null, hasLoadedVoices: false };
      }
      const englishVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith('en-gb')) ??
        voices.find((v) => v.lang.toLowerCase().startsWith('en-us')) ??
        voices.find((v) => v.lang.toLowerCase().startsWith('en')) ??
        null;
      return { voice: englishVoice, hasLoadedVoices: true };
    } catch {
      return { voice: null, hasLoadedVoices: false };
    }
  };

  const refreshFallbackReason = (): void => {
    const synth = getSynth();
    if (!synth || typeof SpeechSynthesisUtterance !== 'function') {
      fallbackReason = 'unsupported';
      return;
    }
    const { voice, hasLoadedVoices } = resolveEnglishVoice(synth);
    if (hasLoadedVoices && !voice) {
      fallbackReason = 'no_english_voice';
    } else {
      fallbackReason = null;
    }
  };

  const initialSynth = getSynth();
  refreshFallbackReason();
  if (initialSynth && typeof initialSynth.addEventListener === 'function') {
    initialSynth.addEventListener('voiceschanged', refreshFallbackReason);
    voicesListenerAttached = true;
  }

  return {
    isSupported() {
      return getSynth() !== null && typeof SpeechSynthesisUtterance === 'function';
    },
    getVoiceFallbackReason() {
      refreshFallbackReason();
      return fallbackReason;
    },
    speak(text, volume, onEnd) {
      clearTimer();
      const synth = getSynth();
      if (!synth || typeof SpeechSynthesisUtterance !== 'function') {
        fallbackReason = 'unsupported';
        activeTimer = setTimeout(onEnd, estimateSpeechDurationMs(text));
        return;
      }

      const { voice, hasLoadedVoices } = resolveEnglishVoice(synth);
      if (hasLoadedVoices && !voice) {
        fallbackReason = 'no_english_voice';
        activeTimer = setTimeout(onEnd, estimateSpeechDurationMs(text));
        return;
      }
      fallbackReason = null;

      if (volume <= 0.01) {
        activeTimer = setTimeout(onEnd, estimateSpeechDurationMs(text));
        return;
      }

      try {
        synth.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'en-US';
        utterance.rate = 1.04;
        utterance.pitch = 1.02;
        utterance.volume = Math.max(0, Math.min(1, volume));
        if (voice) {
          utterance.voice = voice;
        }

        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimer();
          onEnd();
        };

        utterance.onend = finish;
        utterance.onerror = finish;
        // Safety fallback timer in case browser suppresses or stalls onend
        activeTimer = setTimeout(finish, estimateSpeechDurationMs(text) + 1800);
        synth.speak(utterance);
      } catch {
        fallbackReason = 'unsupported';
        activeTimer = setTimeout(onEnd, estimateSpeechDurationMs(text));
      }
    },
    cancel() {
      clearTimer();
      const synth = getSynth();
      try {
        synth?.cancel();
      } catch {
        // ignore browser cancel errors
      }
    },
    pause() {
      const synth = getSynth();
      try {
        synth?.pause();
      } catch {
        // ignore
      }
    },
    resume() {
      const synth = getSynth();
      try {
        synth?.resume();
      } catch {
        // ignore
      }
    },
    dispose() {
      clearTimer();
      const synth = getSynth();
      if (voicesListenerAttached && synth && typeof synth.removeEventListener === 'function') {
        synth.removeEventListener('voiceschanged', refreshFallbackReason);
        voicesListenerAttached = false;
      }
      try {
        synth?.cancel();
      } catch {
        // ignore
      }
    },
  };
}

function formatSectorName(slopeZone: string, inConveyor: boolean): string {
  if (inConveyor) return 'the incline conveyor lift';
  switch (slopeZone) {
    case 'hairpin':
      return 'the tight hairpin';
    case 's_chicane':
      return 'the S-chicane';
    case 'banked_sweeper':
      return 'the banked sweeper';
    case 'split_path':
      return 'the split-path fork';
    case 'steep_straight':
      return 'the steep downhill chute';
    case 'tactical_gentle':
      return 'the technical bend';
    default:
      return 'the main chute';
  }
}

export function createCommentatorEngine(options: CommentatorEngineOptions): CommentatorEngine {
  const nowFn = options.now ?? (() => Date.now());
  const speechSink = options.speechSink ?? createBrowserSpeechSink();
  const getVolume = options.getVolume ?? (() => 1.0);

  let ttsEnabled = true;
  let paused = false;
  let disposed = false;
  let lineCounter = 0;

  const queue: QueuedCommentaryItem[] = [];
  const lastKindAtMs = new Map<CommentaryEventKind, number>();
  const lastRacerP3AtMs = new Map<CountryCode, number>();
  const seenDedupeKeys = new Set<string>();

  let currentLine: CommentaryLine | null = null;
  let isSpeaking = false;
  let activeSpeechToken = 0;
  let nextAllowedSpeakMs = 0;
  let subtitleExpiresAtMs = 0;
  let lastAnyLineEndedAtMs = 0;

  // Previous telemetry snapshot tracking for diffing
  let prevPhase: RacePhase | null = null;
  let prevLeaderCode: CountryCode | null = null;
  let prevFastestMs: number | null = null;
  let prevYellowActive = false;
  let prevEmergencyTarget: CountryCode | null = null;
  let prevDnfCodes = new Set<CountryCode>();
  let finalLapAnnounced = false;
  let prevReplayActive = false;

  const resolveRacerLabel = (code: CountryCode | null | undefined): string => {
    if (!code) return 'the field';
    const racerName = options.racerRoster?.[code];
    const countryName = COUNTRY_BY_CODE[code]?.name ?? code;
    return racerName ? `${racerName} (${code})` : `${countryName} (${code})`;
  };

  const emitState = (): void => {
    options.onStateChange?.({
      currentLine,
      isSpeaking,
      ttsEnabled,
      queueDepth: queue.length,
      voiceFallbackReason: speechSink.getVoiceFallbackReason?.() ?? null,
    });
  };

  const setSpeakingFlag = (speaking: boolean): void => {
    if (isSpeaking === speaking) return;
    isSpeaking = speaking;
    options.onSpeakingChange?.(speaking);
  };

  const pruneExpired = (nowMs: number): void => {
    for (let i = queue.length - 1; i >= 0; i -= 1) {
      if (nowMs > queue[i]!.expiresAtMs) {
        queue.splice(i, 1);
      }
    }
  };

  const startSpeakingItem = (item: QueuedCommentaryItem, nowMs: number): void => {
    currentLine = item.line;
    lastKindAtMs.set(item.line.kind, nowMs);
    if (item.racerCooldownKey && item.line.priority === 3) {
      lastRacerP3AtMs.set(item.racerCooldownKey, nowMs);
    }
    if (item.dedupeKey) {
      seenDedupeKeys.add(item.dedupeKey);
    }

    const token = ++activeSpeechToken;
    setSpeakingFlag(true);
    subtitleExpiresAtMs = nowMs + estimateSpeechDurationMs(item.line.text) + SUBTITLE_HOLD_AFTER_SPEECH_MS;
    emitState();

    const vol = ttsEnabled ? getVolume() : 0;
    speechSink.speak(item.line.text, vol, () => {
      if (disposed || token !== activeSpeechToken) return;
      const doneMs = nowFn();
      setSpeakingFlag(false);
      lastAnyLineEndedAtMs = doneMs;
      nextAllowedSpeakMs = doneMs + INTER_LINE_GAP_MS;
      subtitleExpiresAtMs = doneMs + SUBTITLE_HOLD_AFTER_SPEECH_MS;
      emitState();
    });
  };

  const enqueue = (input: EnqueueCommentaryInput): boolean => {
    if (disposed) return false;
    const nowMs = nowFn();

    if (input.dedupeKey && seenDedupeKeys.has(input.dedupeKey)) {
      return false;
    }

    const kindCooldown = KIND_COOLDOWN_MS[input.kind];
    const lastKind = lastKindAtMs.get(input.kind);
    if (kindCooldown > 0 && lastKind !== undefined && nowMs - lastKind < kindCooldown) {
      return false;
    }

    if (input.priority === 3 && input.racerCooldownKey) {
      const lastRacer = lastRacerP3AtMs.get(input.racerCooldownKey);
      if (lastRacer !== undefined && nowMs - lastRacer < RACER_P3_COOLDOWN_MS) {
        return false;
      }
    }

    if (input.dedupeKey && queue.some((q) => q.dedupeKey === input.dedupeKey)) {
      return false;
    }

    const line: CommentaryLine = {
      id: `comm-${++lineCounter}`,
      text: input.text,
      priority: input.priority,
      kind: input.kind,
      pov: input.pov,
      focusedRacerCode: input.focusedRacerCode ?? null,
      createdAtMs: nowMs,
    };

    const item: QueuedCommentaryItem = {
      line,
      dedupeKey: input.dedupeKey,
      racerCooldownKey: input.racerCooldownKey ?? null,
      expiresAtMs: nowMs + TTL_BY_PRIORITY_MS[input.priority],
    };

    // Preemption rule: P1 preempts active P2/P3; P2 preempts active P3. Never preempt equal or higher priority.
    if (isSpeaking && currentLine && input.priority < currentLine.priority) {
      activeSpeechToken += 1;
      speechSink.cancel();
      setSpeakingFlag(false);
      nextAllowedSpeakMs = nowMs;
    }

    // Insert sorted by priority (lower number = higher priority), FIFO within same priority
    let insertIdx = queue.length;
    for (let i = 0; i < queue.length; i += 1) {
      if (item.line.priority < queue[i]!.line.priority) {
        insertIdx = i;
        break;
      }
    }
    queue.splice(insertIdx, 0, item);
    if (queue.length > 8) {
      queue.pop();
    }

    if (!isSpeaking && !paused && nowMs >= nextAllowedSpeakMs) {
      const next = queue.shift();
      if (next) {
        startSpeakingItem(next, nowMs);
        return true;
      }
    }

    emitState();
    return true;
  };

  const buildCameraAwareFocusLine = (
    snapshot: RaceTelemetrySnapshot,
    focus: CameraFocusContext,
  ): EnqueueCommentaryInput | null => {
    const leader = snapshot.leaderboard[0];

    // 1. Incident Replay Focus
    if ((focus.isReplayActive || focus.activePov === 'incident_replay') && focus.activeIncident) {
      const inc = focus.activeIncident;
      const who = resolveRacerLabel(inc.primaryCode);
      const liveLeader = leader ? resolveRacerLabel(leader.code) : 'the race leader';
      const incidentPhrase =
        inc.kind === 'dnf_oob'
          ? `went over the guardrail out of bounds on Lap ${inc.lap}`
          : inc.kind === 'dnf_stuck'
            ? `was retired after stalling on Lap ${inc.lap}`
            : inc.kind === 'yellow_flag' || inc.kind === 'emergency_marble'
              ? `stalled in the sector, bringing out the Emergency Marble on Lap ${inc.lap}`
              : `triggered a heavy collision on Lap ${inc.lap}`;
      const pipNote = focus.pipVisible
        ? ` Meanwhile in our live picture-in-picture feed, ${liveLeader} holds the lead.`
        : '';

      return {
        text: `On the instant replay, ${who} ${incidentPhrase}.${pipNote}`,
        priority: 3,
        kind: 'camera_incident_replay',
        pov: focus.activePov,
        focusedRacerCode: inc.primaryCode,
        racerCooldownKey: inc.primaryCode,
      };
    }

    // 2. Racer 3rd-Person Focus — use real season stats + gap + visible rival
    if (focus.activePov === 'racer_3rd_person' && focus.focusedRacerCode) {
      const code = focus.focusedRacerCode;
      const entry = snapshot.leaderboard.find((e) => e.code === code);
      if (!entry) return null;

      const label = resolveRacerLabel(code);
      const stats = options.seasonStatsByCode?.[code];
      const posText =
        entry.status === 'dnf'
          ? 'currently listed DNF'
          : entry.position === 1
            ? 'leading the race in P1'
            : entry.gapToLeaderSec !== null
              ? `running in P${entry.position}, ${entry.gapToLeaderSec.toFixed(2)} seconds off the lead`
              : `running in P${entry.position}`;

      const statsText = stats
        ? ` Sitting P${stats.rank} in the championship with ${stats.points} points, ${stats.wins} wins, and ${stats.podiums} podiums.`
        : '';

      const visibleRivalCode = focus.visibleRacerCodes.find((c) => c !== code);
      const rivalText = visibleRivalCode
        ? ` ${resolveRacerLabel(visibleRivalCode)} is right in frame ahead of the bumper.`
        : '';

      return {
        text: `Riding onboard behind ${label}, ${posText}.${statsText}${rivalText}`,
        priority: 3,
        kind: 'camera_racer_focus',
        pov: focus.activePov,
        focusedRacerCode: code,
        racerCooldownKey: code,
      };
    }

    // 3. Sector / Duel Focus for Trackside, Drone, Spectator, Follow Leader
    const sectorDesc = formatSectorName(
      focus.activeSector.slopeZone,
      focus.activeSector.inConveyorZone,
    );
    if (focus.closestVisibleBattle && focus.closestVisibleBattle.gapSec <= 0.45) {
      const { aheadCode, behindCode, gapSec } = focus.closestVisibleBattle;
      const povPrefix =
        focus.activePov === 'trackside'
          ? `Trackside camera at ${sectorDesc}:`
          : focus.activePov === 'drone'
            ? `From the overhead drone above ${sectorDesc}:`
            : focus.activePov === 'spectator'
              ? `From the grandstand vantage point:`
              : `Following the battle through ${sectorDesc}:`;

      return {
        text: `${povPrefix} ${resolveRacerLabel(behindCode)} is closing on ${resolveRacerLabel(aheadCode)} with only ${gapSec.toFixed(2)} seconds between them!`,
        priority: 3,
        kind: 'camera_sector_battle',
        pov: focus.activePov,
        focusedRacerCode: aheadCode,
        racerCooldownKey: aheadCode,
      };
    }

    if (leader && snapshot.phase === 'RACING_10_LAPS') {
      const p2 = snapshot.leaderboard[1];
      const gapStr =
        p2 && p2.gapToLeaderSec !== null
          ? `, ${p2.gapToLeaderSec.toFixed(2)} seconds clear of ${resolveRacerLabel(p2.code)}`
          : '';
      const prefix =
        focus.activePov === 'spectator'
          ? `Crowd rising in the stands at ${options.hostLocation} as`
          : focus.activePov === 'drone'
            ? `Aerial drone sweeping over ${options.trackName} as`
            : `Through ${sectorDesc},`;

      return {
        text: `${prefix} ${resolveRacerLabel(leader.code)} sets the pace on Lap ${Math.min(snapshot.totalLaps, leader.lap || 1)} of ${snapshot.totalLaps}${gapStr}.`,
        priority: 3,
        kind: 'camera_pov_flavor',
        pov: focus.activePov,
        focusedRacerCode: leader.code,
        racerCooldownKey: leader.code,
      };
    }

    return null;
  };

  return {
    ingestTelemetry(snapshot, focus) {
      if (disposed) return;

      // Priority 2: Track Intro Welcome
      if (prevPhase !== 'TRACK_INTRO' && snapshot.phase === 'TRACK_INTRO') {
        enqueue({
          text: `Welcome to ${options.trackName} in ${options.hostLocation}! We fly over the drops and active conveyor ahead of 1-lap qualifying.`,
          priority: 2,
          kind: 'camera_pov_flavor',
          pov: focus.activePov,
          dedupeKey: 'phase:track_intro',
        });
      }

      // Priority 1: Lights Out
      if (prevPhase === 'GRID_READY' && snapshot.phase === 'RACING_10_LAPS') {
        const pole = snapshot.qualifyingGrid[0];
        enqueue({
          text: `Lights out and away we go at ${options.trackName}! ${resolveRacerLabel(pole)} leads the field from pole position!`,
          priority: 1,
          kind: 'lights_out',
          pov: focus.activePov,
          focusedRacerCode: pole ?? null,
          dedupeKey: 'phase:lights_out',
        });
      }

      // Priority 1: Red Flag
      if (prevPhase !== 'RED_FLAGGED' && snapshot.phase === 'RED_FLAGGED') {
        const reasonText =
          snapshot.redFlagReason === 'extreme_weather'
            ? 'severe storm conditions'
            : 'a multi-marble incident on track';
        enqueue({
          text: `Red flag! The race at ${options.trackName} has been stopped due to ${reasonText}. Classifications are locked.`,
          priority: 1,
          kind: 'red_flag',
          pov: focus.activePov,
          dedupeKey: 'phase:red_flag',
        });
      }

      // Priority 1: Race Winner
      if (prevPhase !== 'FINISHED' && snapshot.phase === 'FINISHED') {
        const winnerCode = snapshot.result?.finishOrder[0] ?? snapshot.leaderboard[0]?.code ?? null;
        enqueue({
          text: `Chequered flag! ${resolveRacerLabel(winnerCode)} wins at ${options.trackName} in ${options.hostLocation}!`,
          priority: 1,
          kind: 'race_winner',
          pov: focus.activePov,
          focusedRacerCode: winnerCode,
          dedupeKey: 'phase:race_winner',
        });
      }

      // Priority 1: Final Lap
      if (
        snapshot.phase === 'RACING_10_LAPS' &&
        !finalLapAnnounced &&
        snapshot.totalLaps > 1 &&
        snapshot.leaderCompletedLaps >= snapshot.totalLaps - 1
      ) {
        finalLapAnnounced = true;
        const leaderCode = snapshot.leaderboard[0]?.code ?? null;
        enqueue({
          text: `Final lap! ${resolveRacerLabel(leaderCode)} begins the last tour around ${options.trackName}!`,
          priority: 1,
          kind: 'final_lap',
          pov: focus.activePov,
          focusedRacerCode: leaderCode,
          dedupeKey: 'race:final_lap',
        });
      }

      // Priority 2: DNF events
      for (const entry of snapshot.leaderboard) {
        if (entry.status === 'dnf' && !prevDnfCodes.has(entry.code)) {
          prevDnfCodes.add(entry.code);
          if (snapshot.phase === 'RACING_10_LAPS') {
            const cause =
              entry.dnfReason === 'stuck_timeout'
                ? 'is retired after getting stuck over a lap behind'
                : 'is out of bounds and out of the race';
            enqueue({
              text: `Heartbreak for ${resolveRacerLabel(entry.code)} — ${cause} on Lap ${entry.dnfLap ?? Math.max(1, entry.lap)}!`,
              priority: 2,
              kind: 'dnf',
              pov: focus.activePov,
              focusedRacerCode: entry.code,
              dedupeKey: `dnf:${entry.code}`,
            });
          }
        }
      }

      // Priority 2: Yellow Flag + Emergency Marble
      const yellowNow = snapshot.flagStatus === 'YELLOW';
      const emergencyTargetNow = snapshot.emergencyMarble.active
        ? snapshot.emergencyMarble.targetCode
        : null;
      if (
        snapshot.phase === 'RACING_10_LAPS' &&
        ((yellowNow && !prevYellowActive) ||
          (emergencyTargetNow !== null && emergencyTargetNow !== prevEmergencyTarget))
      ) {
        const target = emergencyTargetNow ?? snapshot.activeStuckCodes[0] ?? null;
        enqueue({
          text: `Yellow flag! ${resolveRacerLabel(target)} has stalled on track — the Emergency Marble is deployed to clear the blockage!`,
          priority: 2,
          kind: 'yellow_flag_emergency',
          pov: focus.activePov,
          focusedRacerCode: target,
        });
      }

      // Priority 2: New Fastest Lap
      if (
        snapshot.phase === 'RACING_10_LAPS' &&
        snapshot.fastestLapCode &&
        snapshot.fastestLapMs !== null &&
        snapshot.fastestLapMs !== prevFastestMs
      ) {
        enqueue({
          text: `Purple sector! ${resolveRacerLabel(snapshot.fastestLapCode)} sets a new fastest lap at ${(snapshot.fastestLapMs / 1000).toFixed(3)} seconds!`,
          priority: 2,
          kind: 'fastest_lap',
          pov: focus.activePov,
          focusedRacerCode: snapshot.fastestLapCode,
          dedupeKey: `fl:${snapshot.fastestLapCode}:${snapshot.fastestLapMs}`,
        });
      }

      // Priority 2: Lead Change
      const leaderCodeNow = snapshot.leaderboard[0]?.code ?? null;
      if (
        snapshot.phase === 'RACING_10_LAPS' &&
        snapshot.raceClockSec >= 1.5 &&
        prevPhase === 'RACING_10_LAPS' &&
        prevLeaderCode &&
        leaderCodeNow &&
        leaderCodeNow !== prevLeaderCode
      ) {
        enqueue({
          text: `Lead change! ${resolveRacerLabel(leaderCodeNow)} sweeps past ${resolveRacerLabel(prevLeaderCode)} to take P1!`,
          priority: 2,
          kind: 'lead_change',
          pov: focus.activePov,
          focusedRacerCode: leaderCodeNow,
        });
      }

      // Immediate trigger when replay starts
      if (focus.isReplayActive && !prevReplayActive && focus.activeIncident) {
        const focusLine = buildCameraAwareFocusLine(snapshot, focus);
        if (focusLine) {
          enqueue(focusLine);
        }
      }

      // Priority 3: Camera-Aware ambient / focus commentary when idle
      const nowMs = nowFn();
      if (
        snapshot.phase === 'RACING_10_LAPS' &&
        !isSpeaking &&
        queue.length === 0 &&
        nowMs - lastAnyLineEndedAtMs >= 2600
      ) {
        const focusLine = buildCameraAwareFocusLine(snapshot, focus);
        if (focusLine) {
          enqueue(focusLine);
        }
      }

      prevPhase = snapshot.phase;
      prevLeaderCode = leaderCodeNow;
      prevFastestMs = snapshot.fastestLapMs;
      prevYellowActive = yellowNow;
      prevEmergencyTarget = emergencyTargetNow;
      prevReplayActive = focus.isReplayActive;
    },

    enqueue,

    tick(nowOverrideMs) {
      if (disposed || paused) return;
      const nowMs = nowOverrideMs ?? nowFn();
      pruneExpired(nowMs);

      if (!isSpeaking && queue.length > 0 && nowMs >= nextAllowedSpeakMs) {
        const next = queue.shift();
        if (next) {
          startSpeakingItem(next, nowMs);
          return;
        }
      }

      if (!isSpeaking && currentLine && nowMs >= subtitleExpiresAtMs) {
        currentLine = null;
        emitState();
      }
    },

    setTtsEnabled(enabled) {
      ttsEnabled = enabled;
      if (!enabled && isSpeaking) {
        speechSink.cancel();
      }
      emitState();
    },

    setPaused(nextPaused) {
      paused = nextPaused;
      if (nextPaused) {
        speechSink.pause?.();
      } else {
        speechSink.resume?.();
      }
    },

    getState() {
      return {
        currentLine,
        isSpeaking,
        ttsEnabled,
        queueDepth: queue.length,
        voiceFallbackReason: speechSink.getVoiceFallbackReason?.() ?? null,
      };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      activeSpeechToken += 1;
      queue.length = 0;
      seenDedupeKeys.clear();
      prevDnfCodes.clear();
      lastKindAtMs.clear();
      lastRacerP3AtMs.clear();
      speechSink.cancel();
      speechSink.dispose?.();
      setSpeakingFlag(false);
    },
  };
}
