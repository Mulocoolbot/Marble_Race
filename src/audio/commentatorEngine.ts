import { COUNTRY_BY_CODE } from '../data/countries';
import type { CameraFocusContext, CameraPovMode } from '../racing3d/cameraManager';
import type { RacePhase, RaceTelemetrySnapshot } from '../racing3d/raceController';
import type { LiveWeatherType } from '../racing3d/weatherSystem';
import { formatTrackRecordTimeMs } from '../types/career';
import type { CountryCode, RaceWeather } from '../types/tournament';
import {
  ALL_COMMENTARY_TEMPLATE_IDS,
  createRaceTemplateTracker,
  type CommentaryTemplateCategory,
  type CommentaryTemplateContext,
  type CommentaryTemplateEntry,
} from './commentatorTemplates';
import type { LlmCommentatorEngine } from './llmCommentatorEngine';
import type { LlmCommentaryRequest } from './llmCommentatorWorker';
import type { KokoroVoiceId, NeuralTtsBackend } from './neuralTtsEngine';

export const TEMPLATE_HISTORY_RING_SIZE = 15;
export const STALE_EVENT_TTL_MS = 2_500;
export const MIN_PACING_GAP_MS = 2_000;
export const MAX_PACING_GAP_MS = 5_000;
export const DEFAULT_TRANSITION_MIN_BUFFER_MS = 1_500;
export const DEFAULT_TRANSITION_MAX_WAIT_MS = 8_000;

export type CommentatorUserAbortReason =
  | 'quit_to_menu'
  | 'mute_audio'
  | 'reset_match'
  | 'page_unload';

export interface WaitForUtteranceOptions {
  readonly minBufferMs?: number;
  readonly maxWaitMs?: number;
}

export interface CommentatorPlaybackMetrics {
  readonly completedUtterances: number;
  readonly midUtteranceAborts: number;
  readonly userAborts: number;
  readonly staleEvictions: number;
  readonly isSpeaking: boolean;
}

interface CommentatorMetricsWindow {
  __MGP_COMMENTATOR_METRICS__?: CommentatorPlaybackMetrics;
}

export function publishCommentatorMetricsToWindow(metrics: CommentatorPlaybackMetrics): void {
  if (typeof window === 'undefined') return;
  (window as unknown as CommentatorMetricsWindow).__MGP_COMMENTATOR_METRICS__ = metrics;
}

export type CommentaryPriority = 1 | 2 | 3;

export type CommentaryEventKind =
  | 'intro_welcome'
  | 'intro_weather_analysis'
  | 'weather_strategy'
  | 'solo_qualifying'
  | 'lights_out'
  | 'red_flag'
  | 'final_lap'
  | 'final_lap_countdown'
  | 'race_winner'
  | 'lead_change'
  | 'yellow_flag_emergency'
  | 'dnf'
  | 'fastest_lap'
  | 'track_record_broken'
  | 'midfield_duel'
  | 'steep_descent_speed'
  | 'corner_weather_analysis'
  | 'live_standings_shift'
  | 'duo_banter'
  | 'podium_battle'
  | 'charge_from_back'
  | 'track_record_pace'
  | 'biome_track_craft'
  | 'camera_racer_focus'
  | 'camera_incident_replay'
  | 'camera_sector_battle'
  | 'camera_pov_flavor'
  | 'starting_grid'
  | 'photo_finish'
  | 'race_highlights';

export type CommentatorSpeakerId = 'alex' | 'elena';

export type CommentaryEmotion = 'calm' | 'analytical' | 'excited' | 'urgent' | 'explosive';

export interface CommentatorPersona {
  readonly id: CommentatorSpeakerId;
  readonly name: string;
  readonly role: string;
  readonly kokoroVoice: KokoroVoiceId;
  readonly gender: 'male' | 'female';
  readonly accentColor: string;
}

export const COMMENTATOR_PERSONAS: Readonly<Record<CommentatorSpeakerId, CommentatorPersona>> = {
  alex: {
    id: 'alex',
    name: 'Alex Mercer',
    role: 'Lead Commentator',
    kokoroVoice: 'am_michael',
    gender: 'male',
    accentColor: '#E10600',
  },
  elena: {
    id: 'elena',
    name: 'Elena Vance',
    role: 'Trackside Analyst',
    kokoroVoice: 'af_heart',
    gender: 'female',
    accentColor: '#38BDF8',
  },
};

export interface EmotionProsodyProfile {
  readonly emotion: CommentaryEmotion;
  readonly speed: number;
  readonly pitch: number;
  readonly interLineGapMs: number;
  readonly sentencePauseMs: number;
}

export const EMOTION_PROSODY_PROFILES: Readonly<Record<CommentaryEmotion, EmotionProsodyProfile>> = {
  calm: {
    emotion: 'calm',
    speed: 0.95,
    pitch: 0.98,
    interLineGapMs: 600,
    sentencePauseMs: 280,
  },
  analytical: {
    emotion: 'analytical',
    speed: 1.0,
    pitch: 1.01,
    interLineGapMs: 560,
    sentencePauseMs: 240,
  },
  excited: {
    emotion: 'excited',
    speed: 1.09,
    pitch: 1.05,
    interLineGapMs: 480,
    sentencePauseMs: 160,
  },
  urgent: {
    emotion: 'urgent',
    speed: 1.13,
    pitch: 1.06,
    interLineGapMs: 440,
    sentencePauseMs: 120,
  },
  explosive: {
    emotion: 'explosive',
    speed: 1.18,
    pitch: 1.1,
    interLineGapMs: 420,
    sentencePauseMs: 100,
  },
};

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
  readonly templateId?: string;
  readonly text: string;
  readonly priority: CommentaryPriority;
  readonly kind: CommentaryEventKind;
  readonly pov: CameraPovMode;
  readonly focusedRacerCode: CountryCode | null;
  readonly speaker: CommentatorSpeakerId;
  readonly speakerName: string;
  readonly speakerRole: string;
  readonly emotion: CommentaryEmotion;
  readonly speechSpeed: number;
  readonly createdAtMs: number;
  readonly eventTimestampMs?: number;
}

export type VoiceFallbackReason = 'unsupported' | 'no_english_voice' | null;

export interface SpeechSynthesisOptions {
  readonly speaker: CommentatorSpeakerId;
  readonly voiceId: KokoroVoiceId;
  readonly gender: 'male' | 'female';
  readonly emotion: CommentaryEmotion;
  readonly speed: number;
  readonly pitch: number;
  readonly onPlaybackStart?: () => void;
}

export interface CommentatorState {
  readonly currentLine: CommentaryLine | null;
  readonly activeSpeaker: CommentatorPersona | null;
  readonly isSpeaking: boolean;
  readonly ttsEnabled: boolean;
  readonly queueDepth: number;
  readonly voiceFallbackReason: VoiceFallbackReason;
  readonly ttsBackend: NeuralTtsBackend;
}

export interface CommentatorSpeechSink {
  isSupported(): boolean;
  supportsPlaybackStartCallback?(): boolean;
  speak(
    text: string,
    volume: number,
    onEnd: () => void,
    options?: SpeechSynthesisOptions,
  ): void;
  cancel(): void;
  pause?(): void;
  resume?(): void;
  getVoiceFallbackReason?(): VoiceFallbackReason;
  getBackend?(): NeuralTtsBackend;
  dispose?(): void;
}

export interface EnqueueCommentaryInput {
  readonly text: string;
  readonly priority: CommentaryPriority;
  readonly kind: CommentaryEventKind;
  readonly pov: CameraPovMode;
  readonly templateId?: string;
  readonly focusedRacerCode?: CountryCode | null;
  readonly speaker?: CommentatorSpeakerId;
  readonly emotion?: CommentaryEmotion;
  readonly ttlMs?: number;
  readonly eventTimestampMs?: number;
  readonly dedupeKey?: string;
  readonly racerCooldownKey?: CountryCode | null;
}

export interface TrackRecordAnnouncementInput {
  readonly trackName: string;
  readonly racerCode: CountryCode;
  readonly racerName?: string;
  readonly newMs: number;
  readonly previousMs: number | null;
  readonly weather?: RaceWeather;
  readonly pov?: CameraPovMode;
}

export interface CommentatorEngineOptions {
  readonly trackName: string;
  readonly hostLocation: string;
  readonly biomeLabel?: string;
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
  readonly seasonStatsByCode?: Readonly<Record<CountryCode, RacerSeasonStats>>;
  readonly existingTrackRecordMs?: number | null;
  readonly llmEngine?: LlmCommentatorEngine | null;
  readonly localAiEnabled?: boolean;
  readonly now?: () => number;
  readonly speechSink?: CommentatorSpeechSink;
  readonly getVolume?: () => number;
  readonly onStateChange?: (state: CommentatorState) => void;
  readonly onSpeakingChange?: (speaking: boolean) => void;
}

export interface CommentatorEngine {
  ingestTelemetry(snapshot: RaceTelemetrySnapshot, focus: CameraFocusContext): void;
  enqueue(input: EnqueueCommentaryInput): boolean;
  announceTrackRecord(params: TrackRecordAnnouncementInput): void;
  tick(nowMs?: number): void;
  setTtsEnabled(enabled: boolean): void;
  setLocalAiEnabled(enabled: boolean): void;
  setMuted(muted: boolean): void;
  setPaused(paused: boolean): void;
  abortForUserAction(reason: CommentatorUserAbortReason): void;
  waitForCurrentUtteranceToFinish(options?: WaitForUtteranceOptions): Promise<void>;
  waitForCurrentSpeechToFinish(maxWaitMs?: number): Promise<void>;
  waitForSpeechFinishWithBuffer(minPauseMs?: number, maxWaitMs?: number): Promise<void>;
  getMetrics(): CommentatorPlaybackMetrics;
  getRecentTemplateIds(): readonly string[];
  getUsedTemplateIds(): readonly string[];
  getState(): CommentatorState;
  dispose(): void;
}

export interface CommentatorSessionConfig {
  readonly trackName: string;
  readonly hostLocation: string;
  readonly biomeLabel?: string;
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
  readonly seasonStatsByCode?: Readonly<Record<CountryCode, RacerSeasonStats>>;
  readonly existingTrackRecordMs?: number | null;
  readonly llmEngine?: LlmCommentatorEngine | null;
  readonly localAiEnabled?: boolean;
  readonly speechSink?: CommentatorSpeechSink;
  readonly getVolume?: () => number;
  readonly onSpeakingChange?: (speaking: boolean) => void;
}

export interface GlobalCommentatorController extends CommentatorEngine {
  configureSession(config: CommentatorSessionConfig): void;
  detachSession(): void;
  subscribe(listener: (state: CommentatorState) => void): () => void;
}

interface QueuedCommentaryItem {
  readonly line: CommentaryLine;
  readonly dedupeKey?: string;
  readonly racerCooldownKey: CountryCode | null;
  readonly expiresAtMs: number;
}

const TTL_BY_PRIORITY_MS: Readonly<Record<CommentaryPriority, number>> = {
  1: STALE_EVENT_TTL_MS,
  2: STALE_EVENT_TTL_MS,
  3: STALE_EVENT_TTL_MS,
};

const KIND_COOLDOWN_MS: Readonly<Record<CommentaryEventKind, number>> = {
  intro_welcome: 0,
  intro_weather_analysis: 0,
  weather_strategy: 12000,
  solo_qualifying: 2000,
  lights_out: 0,
  red_flag: 0,
  final_lap: 0,
  final_lap_countdown: 2500,
  race_winner: 0,
  lead_change: 3000,
  yellow_flag_emergency: 5000,
  dnf: 2200,
  fastest_lap: 3500,
  track_record_broken: 0,
  midfield_duel: 2200,
  steep_descent_speed: 2200,
  corner_weather_analysis: 2200,
  live_standings_shift: 2200,
  duo_banter: 2200,
  podium_battle: 2200,
  charge_from_back: 2400,
  track_record_pace: 2600,
  biome_track_craft: 2400,
  camera_racer_focus: 4500,
  camera_incident_replay: 5500,
  camera_sector_battle: 4500,
  camera_pov_flavor: 2400,
  starting_grid: 0,
  photo_finish: 0,
  race_highlights: 0,
};

const RACER_P3_COOLDOWN_MS = 3000;
const SUBTITLE_HOLD_AFTER_SPEECH_MS = 2500;

export function resolveEmotionProsody(emotion: CommentaryEmotion): EmotionProsodyProfile {
  return EMOTION_PROSODY_PROFILES[emotion];
}

export function resolveDefaultSpeakerForKind(kind: CommentaryEventKind): CommentatorSpeakerId {
  switch (kind) {
    case 'intro_weather_analysis':
    case 'weather_strategy':
    case 'camera_racer_focus':
    case 'yellow_flag_emergency':
    case 'red_flag':
    case 'dnf':
    case 'camera_incident_replay':
    case 'corner_weather_analysis':
    case 'live_standings_shift':
    case 'track_record_pace':
    case 'biome_track_craft':
      return 'elena';
    case 'intro_welcome':
    case 'solo_qualifying':
    case 'lights_out':
    case 'lead_change':
    case 'final_lap':
    case 'final_lap_countdown':
    case 'race_winner':
    case 'fastest_lap':
    case 'track_record_broken':
    case 'midfield_duel':
    case 'steep_descent_speed':
    case 'duo_banter':
    case 'podium_battle':
    case 'charge_from_back':
    case 'camera_sector_battle':
    case 'camera_pov_flavor':
    case 'starting_grid':
    case 'photo_finish':
    case 'race_highlights':
      return 'alex';
  }
}

export function resolveDefaultEmotionForKind(kind: CommentaryEventKind): CommentaryEmotion {
  switch (kind) {
    case 'lights_out':
    case 'final_lap':
    case 'final_lap_countdown':
    case 'race_winner':
    case 'track_record_broken':
    case 'photo_finish':
      return 'explosive';
    case 'red_flag':
    case 'yellow_flag_emergency':
    case 'dnf':
      return 'urgent';
    case 'lead_change':
    case 'fastest_lap':
    case 'camera_sector_battle':
    case 'intro_welcome':
    case 'solo_qualifying':
    case 'midfield_duel':
    case 'steep_descent_speed':
    case 'duo_banter':
    case 'podium_battle':
    case 'charge_from_back':
    case 'starting_grid':
    case 'race_highlights':
      return 'excited';
    case 'intro_weather_analysis':
    case 'weather_strategy':
    case 'camera_racer_focus':
    case 'camera_incident_replay':
    case 'corner_weather_analysis':
    case 'live_standings_shift':
    case 'track_record_pace':
    case 'biome_track_craft':
      return 'analytical';
    case 'camera_pov_flavor':
      return 'calm';
  }
}

function formatTextWithEmotionProsody(text: string, emotion: CommentaryEmotion): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  if (emotion === 'calm' || emotion === 'analytical') {
    return trimmed.replace(/([.!?])\s+/g, '$1  ');
  }
  return trimmed;
}

function estimateSpeechDurationMs(text: string, speed = 1.0): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const clampedSpeed = Math.max(0.8, Math.min(1.3, speed));
  return Math.max(2000, Math.min(7600, Math.round((words * 340 + 700) / clampedSpeed)));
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
    preferredGender?: 'male' | 'female',
  ): { readonly voice: SpeechSynthesisVoice | null; readonly hasLoadedVoices: boolean } => {
    try {
      const voices = synth.getVoices();
      if (!Array.isArray(voices) || voices.length === 0) {
        return { voice: null, hasLoadedVoices: false };
      }
      const englishVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
      if (englishVoices.length === 0) {
        return { voice: null, hasLoadedVoices: true };
      }

      if (preferredGender === 'female') {
        const femaleMatch = englishVoices.find((v) =>
          /female|samantha|victoria|karen|serena|martha|kate|emma|heart|google uk english female/i.test(
            v.name,
          ),
        );
        if (femaleMatch) return { voice: femaleMatch, hasLoadedVoices: true };
      } else if (preferredGender === 'male') {
        const maleMatch = englishVoices.find((v) =>
          /male|daniel|alex|fred|oliver|george|michael|google uk english male/i.test(v.name),
        );
        if (maleMatch) return { voice: maleMatch, hasLoadedVoices: true };
      }

      const englishVoice =
        englishVoices.find((v) => v.lang.toLowerCase().startsWith('en-gb')) ??
        englishVoices.find((v) => v.lang.toLowerCase().startsWith('en-us')) ??
        englishVoices[0] ??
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
    getBackend() {
      return getSynth() !== null && typeof SpeechSynthesisUtterance === 'function'
        ? 'speech_synthesis'
        : 'none';
    },
    speak(text, volume, onEnd, options) {
      clearTimer();
      const synth = getSynth();
      const speed = options?.speed ?? 1.04;
      if (!synth || typeof SpeechSynthesisUtterance !== 'function') {
        fallbackReason = 'unsupported';
        activeTimer = setTimeout(onEnd, estimateSpeechDurationMs(text, speed));
        return;
      }

      const { voice, hasLoadedVoices } = resolveEnglishVoice(synth, options?.gender);
      if (hasLoadedVoices && !voice) {
        fallbackReason = 'no_english_voice';
        activeTimer = setTimeout(onEnd, estimateSpeechDurationMs(text, speed));
        return;
      }
      fallbackReason = null;

      if (volume <= 0.01) {
        activeTimer = setTimeout(onEnd, estimateSpeechDurationMs(text, speed));
        return;
      }

      try {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'en-US';
        utterance.rate = Math.max(0.85, Math.min(1.25, speed));
        utterance.pitch = Math.max(
          0.85,
          Math.min(1.25, options?.pitch ?? (options?.gender === 'female' ? 1.08 : 0.98)),
        );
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
        activeTimer = setTimeout(finish, estimateSpeechDurationMs(text, speed) + 1800);
        synth.speak(utterance);
      } catch {
        fallbackReason = 'unsupported';
        activeTimer = setTimeout(onEnd, estimateSpeechDurationMs(text, speed));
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

function formatWeatherBriefing(weather: LiveWeatherType): string {
  switch (weather) {
    case 'rain':
      return 'Rain is falling across the circuit, lowering track grip through the braking zones and rewarding smooth lines.';
    case 'windy':
      return 'Windy crosswinds are sweeping across the elevated chutes, testing marble stability on the exposed straights.';
    case 'storm':
      return 'Severe Storm conditions have arrived — slick surfaces, heavy gusts, and high turbulence could trigger a yellow or red flag at any moment.';
    case 'clear':
    default:
      return 'Clear skies and dry track conditions mean maximum grip and blistering corner speeds right from lights out.';
  }
}

function formatTrackWeatherLabel(weather: RaceWeather | undefined): string {
  switch (weather) {
    case 'heavy_rain':
      return 'heavy rain';
    case 'rain':
      return 'rain';
    case 'storm':
      return 'storm conditions';
    case 'windy':
      return 'gusty crosswinds';
    case 'cloudy':
      return 'cloudy skies';
    case 'clear':
    default:
      return 'clear dry conditions';
  }
}

export function buildTrackRecordCommentaryLines(
  params: TrackRecordAnnouncementInput,
): readonly [EnqueueCommentaryInput, EnqueueCommentaryInput] {
  const countryName = COUNTRY_BY_CODE[params.racerCode]?.name ?? params.racerCode;
  const racerLabel = params.racerName
    ? `${params.racerName} (${params.racerCode})`
    : `${countryName} (${params.racerCode})`;
  const formattedNewTime =
    formatTrackRecordTimeMs(params.newMs) ?? `${(params.newMs / 1000).toFixed(3)}s`;
  const pov = params.pov ?? 'follow_leader';

  const deltaClause =
    params.previousMs !== null && params.previousMs > params.newMs
      ? ` — smashing the previous all-time benchmark by ${((params.previousMs - params.newMs) / 1000).toFixed(3)} seconds!`
      : ' — setting the inaugural all-time benchmark for this circuit!';

  const alexLine: EnqueueCommentaryInput = {
    text: `ALL-TIME TRACK RECORD! ${racerLabel} stops the clock at ${formattedNewTime} around ${params.trackName}${deltaClause}`,
    priority: 1,
    kind: 'track_record_broken',
    pov,
    focusedRacerCode: params.racerCode,
    speaker: 'alex',
    emotion: 'explosive',
    ttlMs: 12_000,
    dedupeKey: `track-record:alex:${params.trackName}:${params.newMs}`,
  };

  const weatherLabel = formatTrackWeatherLabel(params.weather);
  const elenaLine: EnqueueCommentaryInput = {
    text: `Remarkable precision from ${racerLabel} in ${weatherLabel}. That ${formattedNewTime} lap goes straight into the official Marble GP Hall of Fame.`,
    priority: 1,
    kind: 'track_record_broken',
    pov,
    focusedRacerCode: params.racerCode,
    speaker: 'elena',
    emotion: 'excited',
    ttlMs: 14_000,
    dedupeKey: `track-record:elena:${params.trackName}:${params.newMs}`,
  };

  return [alexLine, elenaLine];
}

export function createCommentatorEngine(options: CommentatorEngineOptions): CommentatorEngine {
  const nowFn = options.now ?? (() => Date.now());
  let sessionTrackName = options.trackName;
  let sessionHostLocation = options.hostLocation;
  let sessionBiomeLabel = options.biomeLabel;
  let sessionRacerRoster = options.racerRoster;
  let sessionSeasonStatsByCode = options.seasonStatsByCode;
  let sessionLlmEngine: LlmCommentatorEngine | null = options.llmEngine ?? null;
  let speechSink: CommentatorSpeechSink = options.speechSink ?? createBrowserSpeechSink();
  let getVolume: () => number = options.getVolume ?? (() => 1.0);
  let onSpeakingChangeCb: ((speaking: boolean) => void) | undefined = options.onSpeakingChange;
  const externalListeners = new Set<(state: CommentatorState) => void>();

  let ttsEnabled = true;
  let localAiEnabled = options.localAiEnabled ?? true;
  let muted = false;
  let paused = false;
  let disposed = false;
  let lineCounter = 0;

  // Metrics for zero cut-off verification
  let completedUtterances = 0;
  let midUtteranceAborts = 0;
  let userAborts = 0;
  let staleEvictions = 0;

  const queue: QueuedCommentaryItem[] = [];
  const lastKindAtMs = new Map<CommentaryEventKind, number>();
  const lastRacerP3AtMs = new Map<CountryCode, number>();
  const seenDedupeKeys = new Set<string>();
  const recentTemplateIds: string[] = [];
  const spokenTemplateIds = new Set<string>();
  const raceTemplateTracker = createRaceTemplateTracker();
  const recentSpokenLines: string[] = [];
  const speechIdleWaiters = new Set<() => void>();
  const bufferWaiters = new Set<() => void>();

  let currentLine: CommentaryLine | null = null;
  let isSpeaking = false;
  let activeSpeechToken = 0;
  let activeSpeechWatchdog: ReturnType<typeof setTimeout> | null = null;
  let nextAllowedSpeakMs = 0;
  let subtitleExpiresAtMs = 0;
  let lastAnyLineEndedAtMs = 0;
  let lastAnyLineEndedWallMs = 0;
  let hadAnySpeechThisSession = false;
  let banterCursor = 0;
  let llmInFlight = false;
  let nextLlmSpeaker: CommentatorSpeakerId = 'alex';

  // Previous telemetry snapshot tracking for diffing
  let prevPhase: RacePhase | null = null;
  let prevLeaderCode: CountryCode | null = null;
  let prevFastestMs: number | null = null;
  let knownTrackRecordMs: number | null = options.existingTrackRecordMs ?? null;
  let prevYellowActive = false;
  let prevEmergencyTarget: CountryCode | null = null;
  let prevDnfCodes = new Set<CountryCode>();
  let finalLapAnnounced = false;
  let announcedLapsRemaining = new Set<number>();
  let weatherAlertAnnounced = false;
  let prevReplayActive = false;
  let prevQualRunnerCode: CountryCode | null = null;
  let prevQualCompletedCount = 0;
  let prevQualPoleCode: CountryCode | null = null;
  const initialGridRankByCode = new Map<CountryCode, number>();

  const buildMetrics = (): CommentatorPlaybackMetrics => ({
    completedUtterances,
    midUtteranceAborts,
    userAborts,
    staleEvictions,
    isSpeaking,
  });

  const syncMetricsWindow = (): void => {
    publishCommentatorMetricsToWindow(buildMetrics());
  };

  const resolveRacerLabel = (code: CountryCode | null | undefined): string => {
    if (!code) return 'the field';
    const racerName = sessionRacerRoster?.[code];
    const countryName = COUNTRY_BY_CODE[code]?.name ?? code;
    return racerName ? `${racerName} (${code})` : `${countryName} (${code})`;
  };

  const resolveContendersHighlight = (snapshot: RaceTelemetrySnapshot): string => {
    const statsMap = sessionSeasonStatsByCode;
    const candidates =
      snapshot.leaderboard.length > 0
        ? snapshot.leaderboard.map((e) => e.code)
        : snapshot.qualifyingGrid;

    if (statsMap && Object.keys(statsMap).length > 0) {
      const ranked = [...candidates]
        .filter((code) => statsMap[code] !== undefined)
        .sort((a, b) => (statsMap[a]!.rank ?? 999) - (statsMap[b]!.rank ?? 999));

      if (ranked.length >= 2) {
        const first = ranked[0]!;
        const second = ranked[1]!;
        const s1 = statsMap[first]!;
        const s2 = statsMap[second]!;
        return `Keep your eyes on championship leader ${resolveRacerLabel(first)} with ${s1.points} points and ${s1.wins} wins, alongside ${resolveRacerLabel(second)} (${s2.points} points).`;
      }
      if (ranked.length === 1) {
        const first = ranked[0]!;
        const s1 = statsMap[first]!;
        return `Watch out for ${resolveRacerLabel(first)}, sitting P${s1.rank} in the standings with ${s1.points} points and ${s1.wins} wins.`;
      }
    }

    const fallbackTop = candidates.slice(0, 2);
    if (fallbackTop.length >= 2) {
      return `Keep an eye on ${resolveRacerLabel(fallbackTop[0])} and ${resolveRacerLabel(fallbackTop[1])} as qualifying sets the starting grid.`;
    }
    if (fallbackTop.length === 1) {
      return `Watch ${resolveRacerLabel(fallbackTop[0])} as qualifying gets underway.`;
    }
    return 'Every marble is hunting clean air ahead of the 1-lap qualifying sprint.';
  };

  const buildState = (): CommentatorState => {
    const activeSpeaker = currentLine ? COMMENTATOR_PERSONAS[currentLine.speaker] : null;
    return {
      currentLine,
      activeSpeaker,
      isSpeaking,
      ttsEnabled,
      queueDepth: queue.length,
      voiceFallbackReason: speechSink.getVoiceFallbackReason?.() ?? null,
      ttsBackend:
        speechSink.getBackend?.() ?? (speechSink.isSupported() ? 'speech_synthesis' : 'none'),
    };
  };

  let onDrainScheduleChange: (() => void) | undefined;

  const emitState = (): void => {
    syncMetricsWindow();
    const state = buildState();
    options.onStateChange?.(state);
    for (const listener of externalListeners) {
      listener(state);
    }
    onDrainScheduleChange?.();
  };

  const notifySpeechIdleWaiters = (): void => {
    if (speechIdleWaiters.size === 0) return;
    const waiters = Array.from(speechIdleWaiters);
    speechIdleWaiters.clear();
    for (const resolve of waiters) {
      resolve();
    }
  };

  const notifyBufferWaiters = (): void => {
    if (bufferWaiters.size === 0) return;
    const waiters = Array.from(bufferWaiters);
    bufferWaiters.clear();
    for (const resolve of waiters) {
      resolve();
    }
  };

  const clearSpeechWatchdog = (): void => {
    if (activeSpeechWatchdog !== null) {
      clearTimeout(activeSpeechWatchdog);
      activeSpeechWatchdog = null;
    }
  };

  const setSpeakingFlag = (speaking: boolean): void => {
    if (isSpeaking === speaking) return;
    isSpeaking = speaking;
    onSpeakingChangeCb?.(speaking);
    if (!speaking) {
      notifySpeechIdleWaiters();
    }
  };

  const finishCurrentSpeech = (token: number, interLineGapMs: number): void => {
    if (disposed || token !== activeSpeechToken) return;
    clearSpeechWatchdog();
    const doneMs = nowFn();
    completedUtterances += 1;
    setSpeakingFlag(false);
    lastAnyLineEndedAtMs = doneMs;
    lastAnyLineEndedWallMs = Date.now();
    nextAllowedSpeakMs = doneMs + interLineGapMs;
    subtitleExpiresAtMs = doneMs + SUBTITLE_HOLD_AFTER_SPEECH_MS;
    emitState();
  };

  const recordTemplateId = (templateId: string | undefined): void => {
    if (!templateId) return;
    raceTemplateTracker.markUsed(templateId);
    if (ALL_COMMENTARY_TEMPLATE_IDS.has(templateId) || templateId.startsWith('comp-')) {
      spokenTemplateIds.add(templateId);
    }
    const existingIdx = recentTemplateIds.indexOf(templateId);
    if (existingIdx !== -1) {
      recentTemplateIds.splice(existingIdx, 1);
    }
    recentTemplateIds.push(templateId);
    while (recentTemplateIds.length > TEMPLATE_HISTORY_RING_SIZE) {
      recentTemplateIds.shift();
    }
  };

  const recordSpokenLine = (text: string): void => {
    const trimmed = text.trim();
    if (!trimmed) return;
    recentSpokenLines.push(trimmed);
    while (recentSpokenLines.length > 8) {
      recentSpokenLines.shift();
    }
  };

  const pickTemplateEntry = (
    category: CommentaryTemplateCategory,
    preferredIds?: readonly string[],
  ): CommentaryTemplateEntry => {
    banterCursor += 1;
    return raceTemplateTracker.pickNext(category, preferredIds);
  };

  const buildTemplateContext = (
    snapshot: RaceTelemetrySnapshot,
    focus: CameraFocusContext,
    overrides: Partial<CommentaryTemplateContext> = {},
  ): CommentaryTemplateContext => {
    const leader = snapshot.leaderboard[0];
    const runnerUp = snapshot.leaderboard[1];
    const thirdPlace = snapshot.leaderboard[2];
    const midIdx = snapshot.leaderboard.length >= 5 ? 3 : Math.min(2, Math.max(0, snapshot.leaderboard.length - 2));
    const midTarget = snapshot.leaderboard[midIdx] ?? leader;
    const midChallenger = snapshot.leaderboard[midIdx + 1] ?? runnerUp ?? leader;
    const targetCode = focus.focusedRacerCode ?? midTarget?.code ?? leader?.code ?? null;
    const targetStats = targetCode ? sessionSeasonStatsByCode?.[targetCode] : undefined;
    const leaderStats = leader ? sessionSeasonStatsByCode?.[leader.code] : undefined;
    const chosenStats = targetStats ?? leaderStats;
    const pointsText = chosenStats
      ? ` Championship tally sits at ${chosenStats.points} points with ${chosenStats.wins} wins.`
      : '';
    const gapVal =
      runnerUp?.gapToLeaderSec !== null && runnerUp?.gapToLeaderSec !== undefined
        ? runnerUp.gapToLeaderSec.toFixed(2)
        : '0.35';
    const lapNumber = Math.min(snapshot.totalLaps, Math.max(1, leader?.lap || snapshot.leaderCompletedLaps + 1));
    const lapsRemaining = Math.max(0, snapshot.totalLaps - snapshot.leaderCompletedLaps);
    const poleMs = snapshot.qualifyingState?.provisionalPoleMs;

    let bestMoverCode: CountryCode | null = null;
    let bestMoverGrid = 1;
    let bestGain = 0;
    for (const entry of snapshot.leaderboard) {
      if (entry.status !== 'racing') continue;
      const startGrid = initialGridRankByCode.get(entry.code);
      if (startGrid !== undefined) {
        const gain = startGrid - entry.position;
        if (gain > bestGain) {
          bestGain = gain;
          bestMoverCode = entry.code;
          bestMoverGrid = startGrid;
        }
      }
    }

    const fastestMs = snapshot.fastestLapMs;
    const recordMs = knownTrackRecordMs;
    const deltaMs =
      fastestMs !== null && recordMs !== null ? Math.abs(fastestMs - recordMs) : null;

    return {
      trackName: sessionTrackName,
      hostLocation: sessionHostLocation,
      biomeLabel: sessionBiomeLabel,
      leaderLabel: resolveRacerLabel(leader?.code),
      runnerUpLabel: resolveRacerLabel(runnerUp?.code),
      thirdPlaceLabel: resolveRacerLabel(thirdPlace?.code),
      challengerLabel: resolveRacerLabel(midChallenger?.code),
      targetLabel: resolveRacerLabel(targetCode),
      moverLabel: resolveRacerLabel(bestMoverCode ?? midTarget?.code ?? leader?.code),
      gridStartNum: bestGain > 0 ? bestMoverGrid : undefined,
      positionsGained: bestGain > 0 ? bestGain : undefined,
      fastestLapStr: fastestMs ? `${(fastestMs / 1000).toFixed(3)}s` : undefined,
      trackRecordStr: recordMs ? `${(recordMs / 1000).toFixed(3)}s` : undefined,
      recordDeltaStr: deltaMs !== null ? (deltaMs / 1000).toFixed(2) : undefined,
      sectorDesc: formatSectorName(
        focus.activeSector.slopeZone,
        focus.activeSector.inConveyorZone,
      ),
      weatherLabel: formatTrackWeatherLabel(snapshot.weatherState.weather),
      gapStr: gapVal,
      lapNumber,
      totalLaps: snapshot.totalLaps,
      lapsRemaining,
      qualifyingTimeStr: poleMs ? `${(poleMs / 1000).toFixed(3)}s` : '00.000s',
      poleTimeStr: poleMs ? `${(poleMs / 1000).toFixed(3)}s` : '--',
      positionNum: midTarget?.position ?? 1,
      runnerSlot: (snapshot.qualifyingState?.currentRunnerIndex ?? 0) + 1,
      totalRunners: snapshot.qualifyingState?.totalRunners ?? snapshot.qualifyingGrid.length,
      pointsText,
      ...overrides,
    };
  };

  const nextIdleBanterGapMs = (): number => {
    if (lastAnyLineEndedAtMs === 0) return 0;
    const span = MAX_PACING_GAP_MS - MIN_PACING_GAP_MS + 1;
    return MIN_PACING_GAP_MS + ((banterCursor * 733) % span);
  };

  const pruneExpired = (nowMs: number): void => {
    for (let i = queue.length - 1; i >= 0; i -= 1) {
      if (nowMs > queue[i]!.expiresAtMs) {
        queue.splice(i, 1);
        staleEvictions += 1;
      }
    }
  };

  const startSpeakingItem = (item: QueuedCommentaryItem, nowMs: number): void => {
    lastKindAtMs.set(item.line.kind, nowMs);
    if (item.racerCooldownKey && item.line.priority === 3) {
      lastRacerP3AtMs.set(item.racerCooldownKey, nowMs);
    }
    if (item.dedupeKey) {
      seenDedupeKeys.add(item.dedupeKey);
    }
    recordTemplateId(item.line.templateId);
    recordSpokenLine(item.line.text);

    const token = ++activeSpeechToken;
    const persona = COMMENTATOR_PERSONAS[item.line.speaker];
    const prosody = resolveEmotionProsody(item.line.emotion);
    const estimatedMs = estimateSpeechDurationMs(item.line.text, prosody.speed);
    const asyncPlaybackStart = speechSink.supportsPlaybackStartCallback?.() === true;

    clearSpeechWatchdog();
    hadAnySpeechThisSession = true;
    setSpeakingFlag(true);

    // Exact subtitle-to-audio sync: keep active subtitle pinned until onended fires.
    if (!asyncPlaybackStart) {
      currentLine = item.line;
      subtitleExpiresAtMs = Number.POSITIVE_INFINITY;
    } else {
      currentLine = null;
      subtitleExpiresAtMs = Number.POSITIVE_INFINITY;
    }
    emitState();

    const vol = ttsEnabled && !muted ? getVolume() : 0;
    const spokenText = formatTextWithEmotionProsody(item.line.text, item.line.emotion);

    activeSpeechWatchdog = setTimeout(() => {
      finishCurrentSpeech(token, prosody.interLineGapMs);
    }, Math.min(12_000, estimatedMs + 4500));

    try {
      speechSink.speak(
        spokenText,
        vol,
        () => {
          finishCurrentSpeech(token, prosody.interLineGapMs);
        },
        {
          speaker: persona.id,
          voiceId: persona.kokoroVoice,
          gender: persona.gender,
          emotion: prosody.emotion,
          speed: prosody.speed,
          pitch: prosody.pitch,
          onPlaybackStart: () => {
            if (disposed || token !== activeSpeechToken) return;
            currentLine = item.line;
            subtitleExpiresAtMs = Number.POSITIVE_INFINITY;
            emitState();
          },
        },
      );
    } catch {
      finishCurrentSpeech(token, prosody.interLineGapMs);
    }
  };

  const enqueue = (input: EnqueueCommentaryInput): boolean => {
    if (disposed) return false;
    const nowMs = nowFn();
    const eventTs = input.eventTimestampMs ?? nowMs;
    const maxAgeMs = input.ttlMs ?? TTL_BY_PRIORITY_MS[input.priority];
    if (nowMs - eventTs > maxAgeMs) {
      staleEvictions += 1;
      syncMetricsWindow();
      return false;
    }

    if (input.dedupeKey && seenDedupeKeys.has(input.dedupeKey)) {
      return false;
    }

    if (input.templateId) {
      const isCatalogLocked =
        (ALL_COMMENTARY_TEMPLATE_IDS.has(input.templateId) ||
          input.templateId.startsWith('comp-')) &&
        spokenTemplateIds.has(input.templateId);
      if (
        isCatalogLocked ||
        recentTemplateIds.includes(input.templateId) ||
        queue.some((q) => q.line.templateId === input.templateId)
      ) {
        return false;
      }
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

    const speakerId = input.speaker ?? resolveDefaultSpeakerForKind(input.kind);
    const persona = COMMENTATOR_PERSONAS[speakerId];
    const emotion = input.emotion ?? resolveDefaultEmotionForKind(input.kind);
    const prosody = resolveEmotionProsody(emotion);

    const line: CommentaryLine = {
      id: `comm-${++lineCounter}`,
      ...(input.templateId ? { templateId: input.templateId } : {}),
      text: input.text,
      priority: input.priority,
      kind: input.kind,
      pov: input.pov,
      focusedRacerCode: input.focusedRacerCode ?? null,
      speaker: speakerId,
      speakerName: persona.name,
      speakerRole: persona.role,
      emotion,
      speechSpeed: prosody.speed,
      createdAtMs: nowMs,
      eventTimestampMs: eventTs,
    };

    const item: QueuedCommentaryItem = {
      line,
      dedupeKey: input.dedupeKey,
      racerCooldownKey: input.racerCooldownKey ?? null,
      expiresAtMs: eventTs + maxAgeMs,
    };

    // Strict Finish-Current-Utterance-First Policy: never interrupt an active utterance automatically.
    // New events enter the priority queue (P1 ahead of P2 ahead of P3, FIFO within same priority)
    // and expire silently past their stale-event TTL while waiting.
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
      staleEvictions += 1;
    }

    pruneExpired(nowMs);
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

    // 1. Incident Replay Focus (Elena Vance — chronological breakdown + PiP check)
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
        speaker: 'elena',
        emotion: 'analytical',
      };
    }

    // 2. Racer 3rd-Person Focus (Elena Vance — telemetry, season stats & visible rival)
    if (focus.activePov === 'racer_3rd_person' && focus.focusedRacerCode) {
      const code = focus.focusedRacerCode;
      const entry = snapshot.leaderboard.find((e) => e.code === code);
      if (!entry) return null;

      const label = resolveRacerLabel(code);
      const stats = sessionSeasonStatsByCode?.[code];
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
        speaker: 'elena',
        emotion: 'analytical',
      };
    }

    // 3. Sector / Duel Focus for Trackside, Drone, Spectator, Follow Leader (Alex Mercer)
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
        speaker: 'alex',
        emotion: 'excited',
      };
    }

    if (leader && snapshot.phase === 'RACING_10_LAPS') {
      const ctx = buildTemplateContext(snapshot, focus);
      const midfieldBattle = (() => {
        const active = snapshot.leaderboard.filter((e) => e.status === 'racing');
        for (let i = 3; i < active.length - 1; i += 1) {
          const a = active[i]!;
          const b = active[i + 1]!;
          if (a.gapToLeaderSec !== null && b.gapToLeaderSec !== null) {
            const delta = Math.max(0, b.gapToLeaderSec - a.gapToLeaderSec);
            if (delta <= 0.75) {
              return { ahead: a, behind: b, gap: delta };
            }
          }
        }
        return null;
      })();

      if (
        (focus.activeSector.slopeZone === 'steep_straight' || focus.activePov === 'follow_leader') &&
        banterCursor % 9 === 0
      ) {
        const tpl = pickTemplateEntry('steep_descent_speed');
        return {
          text: tpl.render(ctx),
          templateId: tpl.id,
          priority: 3,
          kind: 'steep_descent_speed',
          pov: focus.activePov,
          focusedRacerCode: leader.code,
          racerCooldownKey: leader.code,
          speaker: tpl.speaker,
          emotion: tpl.emotion,
        };
      }

      if (midfieldBattle && banterCursor % 9 === 1) {
        const tpl = pickTemplateEntry('midfield_duel');
        return {
          text: tpl.render({
            ...ctx,
            targetLabel: resolveRacerLabel(midfieldBattle.ahead.code),
            challengerLabel: resolveRacerLabel(midfieldBattle.behind.code),
            positionNum: midfieldBattle.ahead.position,
            gapStr: midfieldBattle.gap.toFixed(2),
          }),
          templateId: tpl.id,
          priority: 3,
          kind: 'midfield_duel',
          pov: focus.activePov,
          focusedRacerCode: midfieldBattle.ahead.code,
          racerCooldownKey: midfieldBattle.ahead.code,
          speaker: tpl.speaker,
          emotion: tpl.emotion,
        };
      }

      if (banterCursor % 9 === 2) {
        const tpl = pickTemplateEntry('duo_banter');
        return {
          text: tpl.render(ctx),
          templateId: tpl.id,
          priority: 3,
          kind: 'duo_banter',
          pov: focus.activePov,
          focusedRacerCode: leader.code,
          racerCooldownKey: leader.code,
          speaker: tpl.speaker,
          emotion: tpl.emotion,
        };
      }

      if (banterCursor % 9 === 3) {
        const tpl = pickTemplateEntry('podium_battle');
        return {
          text: tpl.render(ctx),
          templateId: tpl.id,
          priority: 3,
          kind: 'podium_battle',
          pov: focus.activePov,
          focusedRacerCode: leader.code,
          racerCooldownKey: leader.code,
          speaker: tpl.speaker,
          emotion: tpl.emotion,
        };
      }

      if ((ctx.positionsGained ?? 0) >= 2 && banterCursor % 9 === 4) {
        const tpl = pickTemplateEntry('charge_from_back');
        return {
          text: tpl.render(ctx),
          templateId: tpl.id,
          priority: 3,
          kind: 'charge_from_back',
          pov: focus.activePov,
          focusedRacerCode: leader.code,
          racerCooldownKey: leader.code,
          speaker: tpl.speaker,
          emotion: tpl.emotion,
        };
      }

      if (banterCursor % 9 === 5) {
        const tpl = pickTemplateEntry('track_record_pace');
        return {
          text: tpl.render(ctx),
          templateId: tpl.id,
          priority: 3,
          kind: 'track_record_pace',
          pov: focus.activePov,
          focusedRacerCode: leader.code,
          racerCooldownKey: leader.code,
          speaker: tpl.speaker,
          emotion: tpl.emotion,
        };
      }

      if (banterCursor % 9 === 6) {
        const tpl = pickTemplateEntry('biome_track_craft');
        return {
          text: tpl.render(ctx),
          templateId: tpl.id,
          priority: 3,
          kind: 'biome_track_craft',
          pov: focus.activePov,
          focusedRacerCode: leader.code,
          racerCooldownKey: leader.code,
          speaker: tpl.speaker,
          emotion: tpl.emotion,
        };
      }

      if (banterCursor % 9 === 7) {
        const tpl = pickTemplateEntry('corner_weather_analysis');
        return {
          text: tpl.render(ctx),
          templateId: tpl.id,
          priority: 3,
          kind: 'corner_weather_analysis',
          pov: focus.activePov,
          focusedRacerCode: leader.code,
          racerCooldownKey: leader.code,
          speaker: tpl.speaker,
          emotion: tpl.emotion,
        };
      }

      const tpl = pickTemplateEntry('live_standings_shift');
      return {
        text: tpl.render(ctx),
        templateId: tpl.id,
        priority: 3,
        kind: 'live_standings_shift',
        pov: focus.activePov,
        focusedRacerCode: leader.code,
        racerCooldownKey: leader.code,
        speaker: tpl.speaker,
        emotion: tpl.emotion,
      };
    }

    return null;
  };

  const buildLlmPayload = (
    snapshot: RaceTelemetrySnapshot,
    focus: CameraFocusContext,
  ): LlmCommentaryRequest | null => {
    const leader = snapshot.leaderboard[0];
    if (!leader) return null;
    const runnerUp = snapshot.leaderboard[1];
    const speaker = nextLlmSpeaker === 'alex' ? 'Alex Mercer' : 'Elena Vance';
    nextLlmSpeaker = nextLlmSpeaker === 'alex' ? 'elena' : 'alex';

    const leaderLabel = resolveRacerLabel(leader.code);
    const runnerUpLabel = runnerUp ? resolveRacerLabel(runnerUp.code) : null;
    const leaderStats = sessionSeasonStatsByCode?.[leader.code];
    const standingsContext = leaderStats
      ? `${leaderLabel} P${leaderStats.rank} (${leaderStats.points} pts, ${leaderStats.wins} wins)`
      : `Top 3: ${snapshot.leaderboard
          .slice(0, 3)
          .map((e) => `P${e.position} ${e.code}`)
          .join(', ')}`;

    const featuredBattle = focus.closestVisibleBattle
      ? `${resolveRacerLabel(focus.closestVisibleBattle.behindCode)} chasing ${resolveRacerLabel(focus.closestVisibleBattle.aheadCode)} (${focus.closestVisibleBattle.gapSec.toFixed(2)}s)`
      : runnerUpLabel
        ? `${runnerUpLabel} chasing ${leaderLabel}`
        : null;

    return {
      speaker,
      eventType: focus.activePov === 'racer_3rd_person' ? 'onboard_focus' : 'live_race_action',
      circuitName: sessionTrackName,
      biome: sessionBiomeLabel ?? sessionHostLocation,
      weather: formatTrackWeatherLabel(snapshot.weatherState.weather),
      lap: Math.min(snapshot.totalLaps, Math.max(1, leader.lap || snapshot.leaderCompletedLaps + 1)),
      totalLaps: snapshot.totalLaps,
      leader: leaderLabel,
      gapSec: runnerUp?.gapToLeaderSec ?? null,
      featuredBattle,
      standingsContext,
      recentLines: recentSpokenLines.slice(-5),
    };
  };

  const ingestTelemetryImpl = (snapshot: RaceTelemetrySnapshot, focus: CameraFocusContext): void => {
      if (disposed) return;

      // Priority 2: Pre-Race Opening Commentary (TRACK_INTRO) — Duo Alex Mercer + Elena Vance
      if (prevPhase !== 'TRACK_INTRO' && snapshot.phase === 'TRACK_INTRO') {
        enqueue({
          text: `Welcome to ${sessionTrackName} in ${sessionHostLocation}! I am Alex Mercer alongside Elena Vance as our helicopter camera sweeps across the drops and active conveyor lift ahead of qualifying!`,
          priority: 2,
          kind: 'intro_welcome',
          pov: 'drone',
          speaker: 'alex',
          emotion: 'excited',
          ttlMs: 12_000,
          dedupeKey: 'phase:track_intro:alex',
        });

        const weatherBrief = formatWeatherBriefing(snapshot.weatherState.weather);
        const contendersBrief = resolveContendersHighlight(snapshot);
        enqueue({
          text: `Thanks Alex. ${weatherBrief} ${contendersBrief}`,
          priority: 2,
          kind: 'intro_weather_analysis',
          pov: 'drone',
          speaker: 'elena',
          emotion: 'analytical',
          ttlMs: 14_000,
          dedupeKey: 'phase:track_intro:elena',
        });
      }

      // Capture starting grid positions on lights out for Charge From The Back insights
      if (prevPhase === 'GRID_READY' && snapshot.phase === 'RACING_10_LAPS') {
        initialGridRankByCode.clear();
        snapshot.qualifyingGrid.forEach((code, idx) => {
          initialGridRankByCode.set(code, idx + 1);
        });
        const pole = snapshot.qualifyingGrid[0];
        enqueue({
          text: `Lights out and away we go at ${sessionTrackName}! ${resolveRacerLabel(pole)} leads the charge off the grid!`,
          priority: 1,
          kind: 'lights_out',
          pov: focus.activePov,
          focusedRacerCode: pole ?? null,
          speaker: 'alex',
          emotion: 'explosive',
          dedupeKey: 'phase:lights_out',
        });
      }

      // Priority 1: Red Flag (Elena Vance — Urgent)
      if (prevPhase !== 'RED_FLAGGED' && snapshot.phase === 'RED_FLAGGED') {
        const reasonText =
          snapshot.redFlagReason === 'extreme_weather'
            ? 'severe storm conditions'
            : 'a multi-marble incident on track';
        enqueue({
          text: `Red flag! The race at ${sessionTrackName} has been stopped due to ${reasonText}. Classifications are locked.`,
          priority: 1,
          kind: 'red_flag',
          pov: focus.activePov,
          speaker: 'elena',
          emotion: 'urgent',
          ttlMs: 8_000,
          dedupeKey: 'phase:red_flag',
        });
      }

      // Priority 1: Race Winner (Alex Mercer — Explosive)
      if (prevPhase !== 'FINISHED' && snapshot.phase === 'FINISHED') {
        const winnerCode = snapshot.result?.finishOrder[0] ?? snapshot.leaderboard[0]?.code ?? null;
        enqueue({
          text: `Chequered flag! ${resolveRacerLabel(winnerCode)} takes a sensational victory at ${sessionTrackName} in ${sessionHostLocation}!`,
          priority: 1,
          kind: 'race_winner',
          pov: focus.activePov,
          focusedRacerCode: winnerCode,
          speaker: 'alex',
          emotion: 'explosive',
          ttlMs: 8_000,
          dedupeKey: 'phase:race_winner',
        });
      }

      // Priority 1: Final Lap & Closing Laps Countdown (Alex & Elena)
      const lapsRemaining = Math.max(0, snapshot.totalLaps - snapshot.leaderCompletedLaps);
      if (
        snapshot.phase === 'RACING_10_LAPS' &&
        !finalLapAnnounced &&
        snapshot.totalLaps > 1 &&
        snapshot.leaderCompletedLaps >= snapshot.totalLaps - 1
      ) {
        finalLapAnnounced = true;
        const leaderCode = snapshot.leaderboard[0]?.code ?? null;
        const tpl = pickTemplateEntry('final_lap_countdown', ['fl-01', 'fl-07', 'fl-11']);
        const ctx = buildTemplateContext(snapshot, focus, {
          leaderLabel: resolveRacerLabel(leaderCode),
          lapsRemaining: 1,
        });
        enqueue({
          text: tpl.render(ctx),
          templateId: tpl.id,
          priority: 1,
          kind: 'final_lap',
          pov: focus.activePov,
          focusedRacerCode: leaderCode,
          speaker: 'alex',
          emotion: 'explosive',
          dedupeKey: 'race:final_lap',
        });
      } else if (
        snapshot.phase === 'RACING_10_LAPS' &&
        snapshot.totalLaps >= 5 &&
        (lapsRemaining === 3 || lapsRemaining === 2) &&
        !announcedLapsRemaining.has(lapsRemaining)
      ) {
        announcedLapsRemaining.add(lapsRemaining);
        const preferred = lapsRemaining === 3 ? ['fl-02', 'fl-09'] : ['fl-03', 'fl-10'];
        const tpl = pickTemplateEntry('final_lap_countdown', preferred);
        const ctx = buildTemplateContext(snapshot, focus, { lapsRemaining });
        enqueue({
          text: tpl.render(ctx),
          templateId: tpl.id,
          priority: 2,
          kind: 'final_lap_countdown',
          pov: focus.activePov,
          focusedRacerCode: snapshot.leaderboard[0]?.code ?? null,
          speaker: tpl.speaker,
          emotion: tpl.emotion,
          dedupeKey: `race:laps_remaining:${lapsRemaining}`,
        });
      }

      if (
        snapshot.phase === 'RACING_10_LAPS' &&
        focus.activePov === 'finish_cam' &&
        !announcedLapsRemaining.has(0)
      ) {
        announcedLapsRemaining.add(0);
        const tpl = pickTemplateEntry('final_lap_countdown', ['fl-05', 'fl-06', 'fl-12']);
        const ctx = buildTemplateContext(snapshot, focus, { lapsRemaining: 1 });
        enqueue({
          text: tpl.render(ctx),
          templateId: tpl.id,
          priority: 1,
          kind: 'final_lap_countdown',
          pov: 'finish_cam',
          focusedRacerCode: snapshot.leaderboard[0]?.code ?? null,
          speaker: tpl.speaker,
          emotion: 'explosive',
          dedupeKey: 'race:finish_cam_call',
        });
      }

      // Priority 2: DNF events (Elena Vance — Urgent)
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
              speaker: 'elena',
              emotion: 'urgent',
              dedupeKey: `dnf:${entry.code}`,
            });
          }
        }
      }

      // Priority 2: Yellow Flag + Emergency Marble (Elena Vance — Urgent)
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
        const tpl = pickTemplateEntry('emergency_marble_drama');
        const ctx = buildTemplateContext(snapshot, focus, {
          targetLabel: resolveRacerLabel(target),
        });
        enqueue({
          text: tpl.render(ctx),
          templateId: tpl.id,
          priority: 2,
          kind: 'yellow_flag_emergency',
          pov: focus.activePov,
          focusedRacerCode: target,
          speaker: tpl.speaker,
          emotion: 'urgent',
        });
      }

      // Priority 2: Severe Weather Strategy Alert (Elena Vance — Analytical)
      if (
        snapshot.phase === 'RACING_10_LAPS' &&
        !weatherAlertAnnounced &&
        (snapshot.weatherState.stormSeverity >= 0.72 || snapshot.weatherState.gustIntensity >= 0.85)
      ) {
        weatherAlertAnnounced = true;
        enqueue({
          text: `Trackside weather update: ${snapshot.weatherState.weather} intensity is peaking now, cutting lateral grip across the banked corners.`,
          priority: 2,
          kind: 'weather_strategy',
          pov: focus.activePov,
          speaker: 'elena',
          emotion: 'analytical',
          dedupeKey: 'race:weather_alert',
        });
      }

      // Priority 1/2: New Fastest Lap or All-Time Track Record
      if (
        snapshot.phase === 'RACING_10_LAPS' &&
        snapshot.fastestLapCode &&
        snapshot.fastestLapMs !== null &&
        snapshot.fastestLapMs !== prevFastestMs
      ) {
        if (knownTrackRecordMs !== null && snapshot.fastestLapMs < knownTrackRecordMs) {
          const previousRecordMs = knownTrackRecordMs;
          knownTrackRecordMs = snapshot.fastestLapMs;
          const [alexLine, elenaLine] = buildTrackRecordCommentaryLines({
            trackName: sessionTrackName,
            racerCode: snapshot.fastestLapCode,
            racerName: sessionRacerRoster?.[snapshot.fastestLapCode],
            newMs: snapshot.fastestLapMs,
            previousMs: previousRecordMs,
            weather: snapshot.weatherState.weather,
            pov: focus.activePov,
          });
          enqueue(alexLine);
          enqueue(elenaLine);
        } else {
          enqueue({
            text: `Purple sector! ${resolveRacerLabel(snapshot.fastestLapCode)} sets a new fastest lap at ${(snapshot.fastestLapMs / 1000).toFixed(3)} seconds!`,
            priority: 2,
            kind: 'fastest_lap',
            pov: focus.activePov,
            focusedRacerCode: snapshot.fastestLapCode,
            speaker: 'alex',
            emotion: 'excited',
            dedupeKey: `fl:${snapshot.fastestLapCode}:${snapshot.fastestLapMs}`,
          });
        }
      }

      // Priority 2: Lead Change (Alex Mercer — Excited)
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
          text: `Lead change! ${resolveRacerLabel(leaderCodeNow)} sweeps past ${resolveRacerLabel(prevLeaderCode)} to snatch P1!`,
          priority: 2,
          kind: 'lead_change',
          pov: focus.activePov,
          focusedRacerCode: leaderCodeNow,
          speaker: 'alex',
          emotion: 'excited',
        });
      }

      // Solo Qualifying Reactions & Natural 4-6s Banter
      const qual = snapshot.qualifyingState;
      const nowMs = nowFn();
      if (snapshot.phase === 'QUALIFYING_SPRINT' && qual) {
        if (qual.completedCount > prevQualCompletedCount) {
          const latestFinished = qual.entries.find(
            (e) => e.status === 'finished' && e.code === prevQualRunnerCode,
          );
          const latestDnf = qual.entries.find(
            (e) => e.status === 'dnf' && e.code === prevQualRunnerCode,
          );
          if (latestDnf) {
            const tpl = pickTemplateEntry('solo_qualifying', ['sq-09']);
            const ctx = buildTemplateContext(snapshot, focus, {
              targetLabel: resolveRacerLabel(latestDnf.code),
            });
            enqueue({
              text: tpl.render(ctx),
              templateId: tpl.id,
              priority: 2,
              kind: 'solo_qualifying',
              pov: focus.activePov,
              focusedRacerCode: latestDnf.code,
              speaker: tpl.speaker,
              emotion: tpl.emotion,
            });
          } else if (latestFinished && latestFinished.qualifyingTimeMs !== null) {
            const tookPole =
              qual.provisionalPoleCode === latestFinished.code &&
              qual.provisionalPoleCode !== prevQualPoleCode;
            const preferred = tookPole ? ['sq-03', 'sq-04'] : ['sq-05', 'sq-06'];
            const tpl = pickTemplateEntry('solo_qualifying', preferred);
            const ctx = buildTemplateContext(snapshot, focus, {
              targetLabel: resolveRacerLabel(latestFinished.code),
              leaderLabel: resolveRacerLabel(qual.provisionalPoleCode),
              qualifyingTimeStr: `${(latestFinished.qualifyingTimeMs / 1000).toFixed(3)}s`,
              poleTimeStr: qual.provisionalPoleMs
                ? `${(qual.provisionalPoleMs / 1000).toFixed(3)}s`
                : '--',
              positionNum: latestFinished.rank ?? 1,
            });
            enqueue({
              text: tpl.render(ctx),
              templateId: tpl.id,
              priority: 2,
              kind: 'solo_qualifying',
              pov: focus.activePov,
              focusedRacerCode: latestFinished.code,
              speaker: tpl.speaker,
              emotion: tpl.emotion,
            });
          }
        } else if (
          qual.currentRunnerCode &&
          qual.currentRunnerCode !== prevQualRunnerCode
        ) {
          const tpl = pickTemplateEntry('solo_qualifying', ['sq-01', 'sq-07', 'sq-11']);
          const ctx = buildTemplateContext(snapshot, focus, {
            targetLabel: resolveRacerLabel(qual.currentRunnerCode),
            leaderLabel: resolveRacerLabel(qual.provisionalPoleCode),
            poleTimeStr: qual.provisionalPoleMs
              ? `${(qual.provisionalPoleMs / 1000).toFixed(3)}s`
              : '--',
          });
          enqueue({
            text: tpl.render(ctx),
            templateId: tpl.id,
            priority: 2,
            kind: 'solo_qualifying',
            pov: focus.activePov,
            focusedRacerCode: qual.currentRunnerCode,
            speaker: tpl.speaker,
            emotion: tpl.emotion,
          });
        } else if (
          !isSpeaking &&
          queue.length === 0 &&
          nowMs - lastAnyLineEndedAtMs >= nextIdleBanterGapMs() &&
          qual.currentRunnerCode
        ) {
          const tpl = pickTemplateEntry('solo_qualifying', ['sq-02', 'sq-08', 'sq-10', 'sq-12']);
          const ctx = buildTemplateContext(snapshot, focus, {
            targetLabel: resolveRacerLabel(qual.currentRunnerCode),
            leaderLabel: resolveRacerLabel(qual.provisionalPoleCode),
            poleTimeStr: qual.provisionalPoleMs
              ? `${(qual.provisionalPoleMs / 1000).toFixed(3)}s`
              : '--',
          });
          enqueue({
            text: tpl.render(ctx),
            templateId: tpl.id,
            priority: 3,
            kind: 'solo_qualifying',
            pov: focus.activePov,
            focusedRacerCode: qual.currentRunnerCode,
            speaker: tpl.speaker,
            emotion: tpl.emotion,
          });
        }
        prevQualRunnerCode = qual.currentRunnerCode;
        prevQualCompletedCount = qual.completedCount;
        prevQualPoleCode = qual.provisionalPoleCode;
      }

      // Immediate trigger when replay starts
      if (focus.isReplayActive && !prevReplayActive && focus.activeIncident) {
        const focusLine = buildCameraAwareFocusLine(snapshot, focus);
        if (focusLine) {
          enqueue(focusLine);
        }
      }

      // Priority 3: Camera-Aware lively banter (2–5s natural gap when idle, optional Local LLM with 4s watchdog fallback)
      if (
        snapshot.phase === 'RACING_10_LAPS' &&
        !isSpeaking &&
        queue.length === 0 &&
        !llmInFlight &&
        nowMs - lastAnyLineEndedAtMs >= nextIdleBanterGapMs()
      ) {
        const llmEngine = sessionLlmEngine;
        if (
          localAiEnabled &&
          llmEngine &&
          llmEngine.isEnabled() &&
          llmEngine.isReady() &&
          banterCursor % 2 === 1
        ) {
          const llmPayload = buildLlmPayload(snapshot, focus);
          if (llmPayload) {
            llmInFlight = true;
            const requestSpeaker: CommentatorSpeakerId =
              llmPayload.speaker === 'Alex Mercer' ? 'alex' : 'elena';
            const requestLeader = snapshot.leaderboard[0]?.code ?? null;
            const requestPov = focus.activePov;
            const requestTs = nowMs;
            banterCursor += 1;
            void llmEngine
              .generateLine(llmPayload, { timeoutMs: 4000 })
              .then((generated) => {
                llmInFlight = false;
                if (disposed || paused || prevPhase !== 'RACING_10_LAPS') return;
                if (isSpeaking || queue.length > 0) return;
                if (generated && generated.text) {
                  enqueue({
                    text: generated.text,
                    priority: 3,
                    kind: 'duo_banter',
                    pov: requestPov,
                    focusedRacerCode: requestLeader,
                    racerCooldownKey: requestLeader,
                    speaker: requestSpeaker,
                    emotion: requestSpeaker === 'alex' ? 'excited' : 'analytical',
                    eventTimestampMs: nowFn(),
                    ttlMs: STALE_EVENT_TTL_MS,
                  });
                  return;
                }
                if (nowFn() - requestTs <= STALE_EVENT_TTL_MS + 2000) {
                  const fallbackLine = buildCameraAwareFocusLine(snapshot, focus);
                  if (fallbackLine) {
                    enqueue(fallbackLine);
                  }
                }
              })
              .catch(() => {
                llmInFlight = false;
              });
          } else {
            const focusLine = buildCameraAwareFocusLine(snapshot, focus);
            if (focusLine) {
              enqueue(focusLine);
            }
          }
        } else {
          const focusLine = buildCameraAwareFocusLine(snapshot, focus);
          if (focusLine) {
            enqueue(focusLine);
          }
        }
      }

      prevPhase = snapshot.phase;
      prevLeaderCode = leaderCodeNow;
      prevFastestMs = snapshot.fastestLapMs;
      prevYellowActive = yellowNow;
      prevEmergencyTarget = emergencyTargetNow;
      prevReplayActive = focus.isReplayActive;
  };

  const abortForUserAction = (reason: CommentatorUserAbortReason): void => {
    if (disposed) return;
    userAborts += 1;
    queue.length = 0;
    if (isSpeaking) {
      activeSpeechToken += 1;
      clearSpeechWatchdog();
      try {
        speechSink.cancel();
      } catch {
        // ignore sink cancel errors
      }
      setSpeakingFlag(false);
      const nowMs = nowFn();
      lastAnyLineEndedAtMs = nowMs;
      lastAnyLineEndedWallMs = Date.now();
      nextAllowedSpeakMs = nowMs + 300;
      subtitleExpiresAtMs = nowMs + SUBTITLE_HOLD_AFTER_SPEECH_MS;
    }
    if (reason === 'quit_to_menu' || reason === 'reset_match' || reason === 'page_unload') {
      currentLine = null;
    }
    if (!isSpeaking && queue.length === 0 && currentLine === null) {
      stopDrainTimer();
    }
    sessionLlmEngine?.cancelPending();
    notifySpeechIdleWaiters();
    notifyBufferWaiters();
    emitState();
  };

  const waitForCurrentUtteranceToFinishImpl = (
    waitOptions?: WaitForUtteranceOptions,
  ): Promise<void> => {
    const rawMin = waitOptions?.minBufferMs ?? DEFAULT_TRANSITION_MIN_BUFFER_MS;
    const rawMax = waitOptions?.maxWaitMs ?? DEFAULT_TRANSITION_MAX_WAIT_MS;
    if (disposed || muted || !ttsEnabled || getVolume() <= 0.01) {
      return Promise.resolve();
    }
    const safeMax = Number.isFinite(rawMax) ? Math.max(0, rawMax) : DEFAULT_TRANSITION_MAX_WAIT_MS;
    const safeMin = Number.isFinite(rawMin)
      ? Math.max(0, Math.min(rawMin, safeMax))
      : Math.min(DEFAULT_TRANSITION_MIN_BUFFER_MS, safeMax);
    const startedWallMs = Date.now();
    const wasActiveOrRecent =
      isSpeaking ||
      (hadAnySpeechThisSession &&
        lastAnyLineEndedWallMs > 0 &&
        startedWallMs - lastAnyLineEndedWallMs < safeMin);

    if (!isSpeaking && !wasActiveOrRecent) {
      return Promise.resolve();
    }

    // Single hard outer deadline timer ensures autoplay-locked AudioContext or throttled
    // background tabs never hang phase transitions past safeMax and always clean up waiters.
    return new Promise<void>((resolve) => {
      let settled = false;
      let outerTimerId: ReturnType<typeof setTimeout> | null = null;
      let bufferTimerId: ReturnType<typeof setTimeout> | null = null;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (outerTimerId !== null) {
          clearTimeout(outerTimerId);
          outerTimerId = null;
        }
        if (bufferTimerId !== null) {
          clearTimeout(bufferTimerId);
          bufferTimerId = null;
        }
        speechIdleWaiters.delete(onSpeechIdle);
        bufferWaiters.delete(finish);
        resolve();
      };

      const startBufferOrFinish = () => {
        if (settled) return;
        if (disposed || muted || !ttsEnabled || getVolume() <= 0.01 || !wasActiveOrRecent) {
          finish();
          return;
        }
        const elapsedWallMs = Math.max(0, Date.now() - startedWallMs);
        const remainingMaxMs = Math.max(0, safeMax - elapsedWallMs);
        const sinceEndedMs =
          lastAnyLineEndedWallMs > 0 ? Math.max(0, Date.now() - lastAnyLineEndedWallMs) : 0;
        const neededBufferMs = Math.min(remainingMaxMs, Math.max(0, safeMin - sinceEndedMs));
        if (neededBufferMs <= 0) {
          finish();
          return;
        }
        bufferWaiters.add(finish);
        bufferTimerId = setTimeout(finish, neededBufferMs);
      };

      const onSpeechIdle = () => {
        speechIdleWaiters.delete(onSpeechIdle);
        startBufferOrFinish();
      };

      outerTimerId = setTimeout(finish, safeMax);

      if (isSpeaking) {
        speechIdleWaiters.add(onSpeechIdle);
      } else {
        startBufferOrFinish();
      }
    });
  };

  const resetSessionTrackers = (config: CommentatorSessionConfig): void => {
    sessionTrackName = config.trackName;
    sessionHostLocation = config.hostLocation;
    sessionBiomeLabel = config.biomeLabel;
    sessionRacerRoster = config.racerRoster;
    sessionSeasonStatsByCode = config.seasonStatsByCode;
    if (config.llmEngine !== undefined) {
      sessionLlmEngine = config.llmEngine;
    }
    if (config.localAiEnabled !== undefined) {
      localAiEnabled = config.localAiEnabled;
    }
    if (config.speechSink !== undefined) {
      speechSink = config.speechSink;
    }
    if (config.getVolume !== undefined) {
      getVolume = config.getVolume;
    }
    onSpeakingChangeCb = config.onSpeakingChange;
    knownTrackRecordMs = config.existingTrackRecordMs ?? null;

    // Reset per-race telemetry diff trackers WITHOUT interrupting any active utterance or subtitle
    prevPhase = null;
    prevLeaderCode = null;
    prevFastestMs = null;
    prevYellowActive = false;
    prevEmergencyTarget = null;
    prevDnfCodes = new Set<CountryCode>();
    finalLapAnnounced = false;
    announcedLapsRemaining = new Set<number>();
    weatherAlertAnnounced = false;
    prevReplayActive = false;
    prevQualRunnerCode = null;
    prevQualCompletedCount = 0;
    prevQualPoleCode = null;
    initialGridRankByCode.clear();
    seenDedupeKeys.clear();
    lastKindAtMs.clear();
    lastRacerP3AtMs.clear();
    recentTemplateIds.length = 0;
    spokenTemplateIds.clear();
    raceTemplateTracker.reset();
    recentSpokenLines.length = 0;
    llmInFlight = false;
    emitState();
  };

  let drainTimer: ReturnType<typeof setInterval> | null = null;
  let drainEnabled = false;
  const stopDrainTimer = (): void => {
    if (drainTimer !== null) {
      clearInterval(drainTimer);
      drainTimer = null;
    }
  };
  const ensureDrainTimer = (): void => {
    if (!drainEnabled || disposed || drainTimer !== null) return;
    if (!isSpeaking && queue.length === 0 && currentLine === null) return;
    drainTimer = setInterval(() => {
      if (disposed) {
        stopDrainTimer();
        return;
      }
      engineApi.tick(nowFn());
      if (!isSpeaking && queue.length === 0 && currentLine === null) {
        stopDrainTimer();
      }
    }, 200);
  };

  const engineApi: CommentatorEngine = {
    ingestTelemetry: (snapshot, focus) => {
      if (disposed) return;
      ingestTelemetryImpl(snapshot, focus);
    },
    enqueue,
    announceTrackRecord(params) {
      if (disposed) return;
      if (knownTrackRecordMs === null || params.newMs < knownTrackRecordMs) {
        knownTrackRecordMs = params.newMs;
      }
      const [alexLine, elenaLine] = buildTrackRecordCommentaryLines(params);
      enqueue(alexLine);
      enqueue(elenaLine);
    },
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
      if (ttsEnabled === enabled) return;
      ttsEnabled = enabled;
      if (!enabled) {
        abortForUserAction('mute_audio');
        return;
      }
      emitState();
    },
    setLocalAiEnabled(enabled) {
      localAiEnabled = enabled;
      sessionLlmEngine?.setEnabled(enabled);
    },
    setMuted(nextMuted) {
      if (muted === nextMuted) return;
      muted = nextMuted;
      if (nextMuted) {
        abortForUserAction('mute_audio');
        return;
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
    abortForUserAction,
    waitForCurrentUtteranceToFinish: waitForCurrentUtteranceToFinishImpl,
    waitForCurrentSpeechToFinish(maxWaitMs = DEFAULT_TRANSITION_MAX_WAIT_MS) {
      if (disposed || !isSpeaking || muted || !ttsEnabled || getVolume() <= 0.01) {
        return Promise.resolve();
      }
      const timeoutMs = Number.isFinite(maxWaitMs)
        ? Math.max(0, maxWaitMs)
        : DEFAULT_TRANSITION_MAX_WAIT_MS;
      return new Promise<void>((resolve) => {
        let settled = false;
        let timerId: ReturnType<typeof setTimeout> | null = null;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (timerId !== null) {
            clearTimeout(timerId);
            timerId = null;
          }
          speechIdleWaiters.delete(finish);
          resolve();
        };
        speechIdleWaiters.add(finish);
        timerId = setTimeout(finish, timeoutMs);
      });
    },
    waitForSpeechFinishWithBuffer(
      minPauseMs = DEFAULT_TRANSITION_MIN_BUFFER_MS,
      maxWaitMs = DEFAULT_TRANSITION_MAX_WAIT_MS,
    ) {
      return waitForCurrentUtteranceToFinishImpl({
        minBufferMs: minPauseMs,
        maxWaitMs,
      });
    },
    getMetrics: buildMetrics,
    getRecentTemplateIds() {
      return [...recentTemplateIds];
    },
    getUsedTemplateIds() {
      return raceTemplateTracker.getUsedIds();
    },
    getState: buildState,
    dispose() {
      if (disposed) return;
      disposed = true;
      stopDrainTimer();
      activeSpeechToken += 1;
      clearSpeechWatchdog();
      sessionLlmEngine?.cancelPending();
      queue.length = 0;
      seenDedupeKeys.clear();
      prevDnfCodes.clear();
      lastKindAtMs.clear();
      lastRacerP3AtMs.clear();
      recentTemplateIds.length = 0;
      recentSpokenLines.length = 0;
      initialGridRankByCode.clear();
      spokenTemplateIds.clear();
      raceTemplateTracker.reset();
      externalListeners.clear();
      try {
        speechSink.cancel();
      } catch {
        // ignore sink cancel errors
      }
      speechSink.dispose?.();
      setSpeakingFlag(false);
      notifySpeechIdleWaiters();
      notifyBufferWaiters();
      syncMetricsWindow();
    },
  };

  onDrainScheduleChange = ensureDrainTimer;
  syncMetricsWindow();

  return Object.assign(engineApi, {
    __attachGlobalSessionControls: {
      configureSession: resetSessionTrackers,
      detachSession: () => {
        onSpeakingChangeCb = undefined;
        getVolume = () => 1.0;
      },
      subscribe: (listener: (state: CommentatorState) => void) => {
        externalListeners.add(listener);
        listener(buildState());
        return () => {
          externalListeners.delete(listener);
        };
      },
      enableDrainTimer: () => {
        drainEnabled = true;
        ensureDrainTimer();
      },
      stopDrainTimer,
    },
  });
}

type InternalGlobalControls = {
  readonly __attachGlobalSessionControls: {
    configureSession(config: CommentatorSessionConfig): void;
    detachSession(): void;
    subscribe(listener: (state: CommentatorState) => void): () => void;
    enableDrainTimer(): void;
    stopDrainTimer(): void;
  };
};

let sharedGlobalCommentator: GlobalCommentatorController | null = null;

export function getGlobalCommentatorController(): GlobalCommentatorController {
  if (!sharedGlobalCommentator) {
    const base = createCommentatorEngine({
      trackName: 'Marble GP World Feed',
      hostLocation: 'Global Broadcast',
    }) as CommentatorEngine & InternalGlobalControls;
    const controls = base.__attachGlobalSessionControls;
    controls.enableDrainTimer();
    sharedGlobalCommentator = {
      ...base,
      configureSession(config) {
        controls.configureSession(config);
      },
      detachSession() {
        controls.detachSession();
      },
      subscribe(listener) {
        return controls.subscribe(listener);
      },
      dispose() {
        // Persistent app-level singleton: never dispose on component unmount.
        controls.detachSession();
      },
    };
  }
  return sharedGlobalCommentator;
}

export function resetGlobalCommentatorForTest(): void {
  if (!sharedGlobalCommentator) return;
  const internal = sharedGlobalCommentator as unknown as InternalGlobalControls;
  internal.__attachGlobalSessionControls.stopDrainTimer();
  sharedGlobalCommentator.abortForUserAction('reset_match');
  sharedGlobalCommentator = null;
  publishCommentatorMetricsToWindow({
    completedUtterances: 0,
    midUtteranceAborts: 0,
    userAborts: 0,
    staleEvictions: 0,
    isSpeaking: false,
  });
}
