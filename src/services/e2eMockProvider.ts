import type { GameStoreDeps } from '../store/types';
import {
  createEmptyHallOfFame,
  HallOfFameDataSchema,
  type HallOfFameData,
} from '../types/career';
import {
  extractSaveSlotMetadata,
  SAVE_SLOT_IDS,
  SaveSlotMetadataSchema,
  SLOT_ID_TO_NUMBER,
  type SaveSlotId,
  type SaveSlotMetadata,
  type SaveSlotSummary,
} from '../types/saveSlot';
import { SeasonStateSchema } from '../types/schemas';
import type { SeasonState } from '../types/tournament';
import type { AuthUser } from './authService';
import {
  applyCompletedSeasonToHallOfFame,
  applyTrackRecordToHallOfFame,
} from './careerService';
import { assertValidSlotId, type LoadedSaveSlot } from './saveSlotService';

export const E2E_USER_STORAGE_KEY = 'mgp_e2e_user';
const E2E_SLOTS_STORAGE_PREFIX = 'mgp_e2e_slots_';
const E2E_CAREER_STORAGE_PREFIX = 'mgp_e2e_career_';

const DEFAULT_MOCK_USER: AuthUser = {
  uid: 'e2e-driver-01',
  displayName: 'Test Broadcast Driver',
  email: 'driver@marblegp.test',
  photoURL: null,
};

interface StoredMockSlotEntry {
  readonly metadata: SaveSlotMetadata;
  readonly seasonState: SeasonState;
}

export function isE2eMockModeEnabled(): boolean {
  return import.meta.env.VITE_E2E_MOCK_AUTH === 'true';
}

function readStoredUser(): AuthUser | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(E2E_USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthUser>;
    if (typeof parsed.uid !== 'string' || parsed.uid.length === 0) {
      return null;
    }
    return {
      uid: parsed.uid,
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : null,
      email: typeof parsed.email === 'string' ? parsed.email : null,
      photoURL: typeof parsed.photoURL === 'string' ? parsed.photoURL : null,
    };
  } catch {
    return null;
  }
}

function writeStoredUser(user: AuthUser | null): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  if (!user) {
    window.localStorage.removeItem(E2E_USER_STORAGE_KEY);
    return;
  }
  window.localStorage.setItem(E2E_USER_STORAGE_KEY, JSON.stringify(user));
}

function readStoredSlots(uid: string): Partial<Record<SaveSlotId, StoredMockSlotEntry>> {
  if (typeof window === 'undefined' || !window.localStorage) {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(`${E2E_SLOTS_STORAGE_PREFIX}${uid}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<Record<SaveSlotId, StoredMockSlotEntry>>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStoredSlots(
  uid: string,
  slots: Partial<Record<SaveSlotId, StoredMockSlotEntry>>,
): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  window.localStorage.setItem(`${E2E_SLOTS_STORAGE_PREFIX}${uid}`, JSON.stringify(slots));
}

function readStoredHallOfFame(uid: string): HallOfFameData {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createEmptyHallOfFame();
  }
  try {
    const raw = window.localStorage.getItem(`${E2E_CAREER_STORAGE_PREFIX}${uid}`);
    if (!raw) return createEmptyHallOfFame();
    const parsed = HallOfFameDataSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : createEmptyHallOfFame();
  } catch {
    return createEmptyHallOfFame();
  }
}

function writeStoredHallOfFame(uid: string, data: HallOfFameData): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  window.localStorage.setItem(`${E2E_CAREER_STORAGE_PREFIX}${uid}`, JSON.stringify(data));
}

export function createE2eMockStoreDeps(): Partial<GameStoreDeps> {
  const authListeners = new Set<(user: AuthUser | null) => void>();

  const notifyAuthListeners = (user: AuthUser | null) => {
    for (const listener of authListeners) {
      listener(user);
    }
  };

  return {
    isFirebaseConfigured: true,
    firebaseConfigError: null,
    missingEnvKeys: [],

    subscribeAuthState(callback) {
      authListeners.add(callback);
      callback(readStoredUser());
      return () => {
        authListeners.delete(callback);
      };
    },

    async signInWithGoogle() {
      const user = readStoredUser() ?? DEFAULT_MOCK_USER;
      writeStoredUser(user);
      notifyAuthListeners(user);
      return user;
    },

    async signOutUser() {
      writeStoredUser(null);
      notifyAuthListeners(null);
    },

    async listUserSlots(uid): Promise<readonly SaveSlotSummary[]> {
      const stored = readStoredSlots(uid);
      return SAVE_SLOT_IDS.map((slotId): SaveSlotSummary => {
        const entry = stored[slotId];
        if (!entry) {
          return {
            slotId,
            slotNumber: SLOT_ID_TO_NUMBER[slotId],
            status: 'empty',
            metadata: null,
          };
        }
        const parsedMeta = SaveSlotMetadataSchema.safeParse(entry.metadata);
        if (!parsedMeta.success) {
          return {
            slotId,
            slotNumber: SLOT_ID_TO_NUMBER[slotId],
            status: 'empty',
            metadata: null,
          };
        }
        return {
          slotId,
          slotNumber: SLOT_ID_TO_NUMBER[slotId],
          status: 'occupied',
          metadata: parsedMeta.data,
        };
      });
    },

    async loadSlot(uid, slotId): Promise<LoadedSaveSlot> {
      const validSlotId = assertValidSlotId(slotId);
      const stored = readStoredSlots(uid);
      const entry = stored[validSlotId];
      if (!entry) {
        throw new Error(`Save slot ${validSlotId} is empty.`);
      }
      const metadata = SaveSlotMetadataSchema.parse(entry.metadata);
      const seasonState = SeasonStateSchema.parse(entry.seasonState);
      return { metadata, seasonState };
    },

    async saveSlot(uid, slotId, seasonState, seasonName): Promise<SaveSlotMetadata> {
      const validSlotId = assertValidSlotId(slotId);
      const resolvedName = (
        seasonName ?? `Championship 2026 — Slot ${SLOT_ID_TO_NUMBER[validSlotId]}`
      ).trim();
      if (resolvedName.length < 1 || resolvedName.length > 80) {
        throw new Error('Season name must be between 1 and 80 characters.');
      }
      const validatedState = SeasonStateSchema.parse(seasonState);
      const metadata = extractSaveSlotMetadata(
        validSlotId,
        resolvedName,
        validatedState,
        new Date().toISOString(),
      );
      const stored = readStoredSlots(uid);
      stored[validSlotId] = { metadata, seasonState: validatedState };
      writeStoredSlots(uid, stored);
      return metadata;
    },

    async deleteSlot(uid, slotId): Promise<void> {
      const validSlotId = assertValidSlotId(slotId);
      const stored = readStoredSlots(uid);
      delete stored[validSlotId];
      writeStoredSlots(uid, stored);
    },

    async loadHallOfFame(uid) {
      return readStoredHallOfFame(uid);
    },

    async recordTrackFastestLapIfBroken(uid, trackId, candidate) {
      const current = readStoredHallOfFame(uid);
      const applied = applyTrackRecordToHallOfFame(current, trackId, candidate);
      if (applied.changed) {
        writeStoredHallOfFame(uid, applied.nextHof);
      }
      return applied.result;
    },

    async recordCompletedSeason(uid, seasonState, seasonName, completedAt) {
      const current = readStoredHallOfFame(uid);
      const applied = applyCompletedSeasonToHallOfFame(
        current,
        seasonState,
        seasonName,
        completedAt,
      );
      if (applied.recorded) {
        writeStoredHallOfFame(uid, applied.hallOfFame);
      }
      return applied;
    },
  };
}
