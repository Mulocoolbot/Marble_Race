import { clampAnthemVolume, DEFAULT_ANTHEM_VOLUME } from '../../audio/anthemEngine';
import {
  clampMarbleSfxGain,
  clampUnitGain,
  DEFAULT_COMMENTATOR_GAIN,
  DEFAULT_CROWD_GAIN,
  DEFAULT_MARBLE_SFX_GAIN,
  DEFAULT_MASTER_GAIN,
} from '../../audio/raceAudioEngine';
import { isPerformanceMode } from '../../racing3d/performancePreset';
import type {
  AudioSettingsPreferences,
  AudioSettingsSlice,
  GameSliceCreator,
} from '../types';

export const AUDIO_SETTINGS_STORAGE_KEY = 'marble_gp_audio_settings_v1';

export const DEFAULT_AUDIO_SETTINGS: AudioSettingsPreferences = {
  masterMuted: false,
  masterVolume: DEFAULT_MASTER_GAIN,
  commentatorEnabled: true,
  commentatorVolume: DEFAULT_COMMENTATOR_GAIN,
  localAiCommentaryEnabled: true,
  anthemEnabled: true,
  anthemVolume: DEFAULT_ANTHEM_VOLUME,
  crowdVolume: DEFAULT_CROWD_GAIN,
  marbleSfxVolume: DEFAULT_MARBLE_SFX_GAIN,
  performanceMode: 'auto',
};

export function normalizeAudioSettings(raw: unknown): AudioSettingsPreferences {
  if (!raw || typeof raw !== 'object') {
    return DEFAULT_AUDIO_SETTINGS;
  }
  const obj = raw as Record<string, unknown>;
  return {
    masterMuted: typeof obj.masterMuted === 'boolean' ? obj.masterMuted : DEFAULT_AUDIO_SETTINGS.masterMuted,
    masterVolume:
      typeof obj.masterVolume === 'number'
        ? clampUnitGain(obj.masterVolume)
        : DEFAULT_AUDIO_SETTINGS.masterVolume,
    commentatorEnabled:
      typeof obj.commentatorEnabled === 'boolean'
        ? obj.commentatorEnabled
        : DEFAULT_AUDIO_SETTINGS.commentatorEnabled,
    commentatorVolume:
      typeof obj.commentatorVolume === 'number'
        ? clampUnitGain(obj.commentatorVolume)
        : DEFAULT_AUDIO_SETTINGS.commentatorVolume,
    localAiCommentaryEnabled:
      typeof obj.localAiCommentaryEnabled === 'boolean'
        ? obj.localAiCommentaryEnabled
        : DEFAULT_AUDIO_SETTINGS.localAiCommentaryEnabled,
    anthemEnabled:
      typeof obj.anthemEnabled === 'boolean'
        ? obj.anthemEnabled
        : DEFAULT_AUDIO_SETTINGS.anthemEnabled,
    anthemVolume:
      typeof obj.anthemVolume === 'number'
        ? clampAnthemVolume(obj.anthemVolume)
        : DEFAULT_AUDIO_SETTINGS.anthemVolume,
    crowdVolume:
      typeof obj.crowdVolume === 'number'
        ? clampUnitGain(obj.crowdVolume)
        : DEFAULT_AUDIO_SETTINGS.crowdVolume,
    marbleSfxVolume:
      typeof obj.marbleSfxVolume === 'number'
        ? clampMarbleSfxGain(obj.marbleSfxVolume)
        : DEFAULT_AUDIO_SETTINGS.marbleSfxVolume,
    performanceMode: isPerformanceMode(obj.performanceMode)
      ? obj.performanceMode
      : DEFAULT_AUDIO_SETTINGS.performanceMode,
  };
}

export function loadAudioSettingsFromStorage(): AudioSettingsPreferences {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return DEFAULT_AUDIO_SETTINGS;
    }
    const raw = window.localStorage.getItem(AUDIO_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_AUDIO_SETTINGS;
    return normalizeAudioSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_AUDIO_SETTINGS;
  }
}

export function saveAudioSettingsToStorage(settings: AudioSettingsPreferences): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.setItem(AUDIO_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or restricted environment errors
  }
}

export function createAudioSettingsSlice(): GameSliceCreator<AudioSettingsSlice> {
  return (set, get) => ({
    audioSettings: loadAudioSettingsFromStorage(),
    settingsModalOpen: false,

    openSettingsModal() {
      set({ settingsModalOpen: true });
    },

    closeSettingsModal() {
      set({ settingsModalOpen: false });
    },

    updateAudioSettings(partial) {
      const next = normalizeAudioSettings({
        ...get().audioSettings,
        ...partial,
      });
      saveAudioSettingsToStorage(next);
      set({ audioSettings: next });
    },

    toggleMasterMute() {
      const current = get().audioSettings;
      get().updateAudioSettings({ masterMuted: !current.masterMuted });
    },

    toggleCommentatorEnabled() {
      const current = get().audioSettings;
      get().updateAudioSettings({ commentatorEnabled: !current.commentatorEnabled });
    },

    toggleLocalAiCommentary() {
      const current = get().audioSettings;
      get().updateAudioSettings({
        localAiCommentaryEnabled: !current.localAiCommentaryEnabled,
      });
    },

    toggleAnthemEnabled() {
      const current = get().audioSettings;
      get().updateAudioSettings({ anthemEnabled: !current.anthemEnabled });
    },

    resetAudioSettings() {
      saveAudioSettingsToStorage(DEFAULT_AUDIO_SETTINGS);
      set({ audioSettings: DEFAULT_AUDIO_SETTINGS });
    },
  });
}
