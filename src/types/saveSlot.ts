import { z } from 'zod';
import { CountryCodeSchema, SeasonStateSchema, StageIdSchema } from './schemas';
import type { CountryCode, SeasonState, StageId } from './tournament';

export const SAVE_SLOT_IDS = ['slot_1', 'slot_2', 'slot_3'] as const;

export type SaveSlotId = (typeof SAVE_SLOT_IDS)[number];

export type SaveSlotNumber = 1 | 2 | 3;

export const SAVE_SLOT_SCHEMA_VERSION = 1 as const;

export const MAX_SAFE_PAYLOAD_BYTES = 900_000;

export const SLOT_ID_TO_NUMBER: Readonly<Record<SaveSlotId, SaveSlotNumber>> = {
  slot_1: 1,
  slot_2: 2,
  slot_3: 3,
};

export const SLOT_NUMBER_TO_ID: Readonly<Record<SaveSlotNumber, SaveSlotId>> = {
  1: 'slot_1',
  2: 'slot_2',
  3: 'slot_3',
};

export const STAGE_LABELS: Readonly<Record<StageId, string>> = {
  group_stage: 'Group Stage',
  regional_finals: 'Regional Finals',
  playoff: 'Play-off',
  world_championship: 'World Championship',
  completed: 'Completed',
};

export function isSaveSlotId(value: string): value is SaveSlotId {
  return value === 'slot_1' || value === 'slot_2' || value === 'slot_3';
}

export const SaveSlotIdSchema = z.enum(SAVE_SLOT_IDS);

export interface SaveSlotMetadata {
  readonly slotId: SaveSlotId;
  readonly slotNumber: SaveSlotNumber;
  readonly seasonName: string;
  readonly seasonId: string;
  readonly currentStage: StageId;
  readonly completedRaces: number;
  readonly totalRaces: 70;
  readonly champion: CountryCode | null;
  readonly schemaVersion: 1;
  readonly updatedAt: string;
}

export const SaveSlotMetadataSchema: z.ZodType<SaveSlotMetadata> = z
  .object({
    slotId: SaveSlotIdSchema,
    slotNumber: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    seasonName: z.string().trim().min(1).max(80),
    seasonId: z.string().trim().min(1).max(128),
    currentStage: StageIdSchema,
    completedRaces: z.number().int().min(0).max(70),
    totalRaces: z.literal(70),
    champion: CountryCodeSchema.nullable(),
    schemaVersion: z.literal(SAVE_SLOT_SCHEMA_VERSION),
    updatedAt: z.iso.datetime(),
  })
  .superRefine((metadata, ctx) => {
    const expectedSlotNumber = SLOT_ID_TO_NUMBER[metadata.slotId];
    if (metadata.slotNumber !== expectedSlotNumber) {
      ctx.addIssue({
        code: 'custom',
        path: ['slotNumber'],
        message: `slotNumber (${metadata.slotNumber}) does not match ${metadata.slotId}.`,
      });
    }
  });

export interface SaveSlotPayload {
  readonly schemaVersion: 1;
  readonly seasonState: SeasonState;
  readonly updatedAt: string;
}

export const SaveSlotPayloadSchema: z.ZodType<SaveSlotPayload> = z.object({
  schemaVersion: z.literal(SAVE_SLOT_SCHEMA_VERSION),
  seasonState: SeasonStateSchema,
  updatedAt: z.iso.datetime(),
});

export type SaveSlotSummary =
  | {
      readonly slotId: SaveSlotId;
      readonly slotNumber: SaveSlotNumber;
      readonly status: 'empty';
      readonly metadata: null;
    }
  | {
      readonly slotId: SaveSlotId;
      readonly slotNumber: SaveSlotNumber;
      readonly status: 'occupied';
      readonly metadata: SaveSlotMetadata;
    };

export function createEmptySaveSlots(): readonly SaveSlotSummary[] {
  return SAVE_SLOT_IDS.map((slotId) => ({
    slotId,
    slotNumber: SLOT_ID_TO_NUMBER[slotId],
    status: 'empty',
    metadata: null,
  }));
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

/**
 * Recursively strips keys whose values are `undefined` so plain objects can be
 * persisted to Cloud Firestore without triggering invalid-argument errors.
 */
export function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as T;
  }
  if (!isPlainRecord(value)) {
    return value;
  }

  const cleaned: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry !== undefined) {
      cleaned[key] = stripUndefinedDeep(entry);
    }
  }
  return cleaned as T;
}

export function extractSaveSlotMetadata(
  slotId: SaveSlotId,
  seasonName: string,
  seasonState: SeasonState,
  updatedAt: string,
): SaveSlotMetadata {
  const trimmedName = seasonName.trim();
  const metadata: SaveSlotMetadata = {
    slotId,
    slotNumber: SLOT_ID_TO_NUMBER[slotId],
    seasonName: trimmedName,
    seasonId: seasonState.seasonId,
    currentStage: seasonState.currentStage,
    completedRaces: seasonState.completedRacesCount,
    totalRaces: seasonState.totalPlannedRaces,
    champion: seasonState.champion,
    schemaVersion: SAVE_SLOT_SCHEMA_VERSION,
    updatedAt,
  };
  return SaveSlotMetadataSchema.parse(metadata);
}

export function estimateUtf8ByteSize(value: unknown): number {
  const json = JSON.stringify(value) ?? '';
  return new TextEncoder().encode(json).length;
}

interface FirestoreTimestampLike {
  readonly toDate: () => Date;
}

interface FirestoreMillisLike {
  readonly toMillis: () => number;
}

interface PlainSecondsTimestamp {
  readonly seconds?: unknown;
  readonly nanoseconds?: unknown;
  readonly _seconds?: unknown;
  readonly _nanoseconds?: unknown;
}

function hasToDateMethod(value: unknown): value is FirestoreTimestampLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate?: unknown }).toDate === 'function'
  );
}

function hasToMillisMethod(value: unknown): value is FirestoreMillisLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    'toMillis' in value &&
    typeof (value as { toMillis?: unknown }).toMillis === 'function'
  );
}

function parsePlainSecondsTimestamp(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const obj = value as PlainSecondsTimestamp;
  const rawSeconds =
    typeof obj.seconds === 'number'
      ? obj.seconds
      : typeof obj._seconds === 'number'
        ? obj._seconds
        : null;
  if (rawSeconds === null || !Number.isFinite(rawSeconds)) {
    return null;
  }
  const rawNanos =
    typeof obj.nanoseconds === 'number'
      ? obj.nanoseconds
      : typeof obj._nanoseconds === 'number'
        ? obj._nanoseconds
        : 0;
  const millis = rawSeconds * 1000 + Math.floor((Number.isFinite(rawNanos) ? rawNanos : 0) / 1_000_000);
  const date = new Date(millis);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function normalizeFirestoreTimestamp(
  value: unknown,
  fallbackIso: string = new Date().toISOString(),
): string {
  if (hasToDateMethod(value)) {
    const date = value.toDate();
    if (!Number.isNaN(date.getTime())) {
      return date.toISOString();
    }
  }
  if (hasToMillisMethod(value)) {
    const ms = value.toMillis();
    if (Number.isFinite(ms)) {
      const date = new Date(ms);
      if (!Number.isNaN(date.getTime())) {
        return date.toISOString();
      }
    }
  }
  const plainIso = parsePlainSecondsTimestamp(value);
  if (plainIso !== null) {
    return plainIso;
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      return date.toISOString();
    }
  }
  if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }
  return fallbackIso;
}

export function timestampToEpochMs(value: unknown): number {
  return new Date(normalizeFirestoreTimestamp(value)).getTime();
}
