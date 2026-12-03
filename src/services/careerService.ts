import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { COUNTRY_BY_CODE } from '../data/countries';
import { TRACK_BY_ID } from '../racing3d/tracks';
import {
  CAREER_SCHEMA_VERSION,
  ChampionRecordSchema,
  createEmptyHallOfFame,
  HALL_OF_FAME_DOC_ID,
  HallOfFameDataSchema,
  TrackRecordEntrySchema,
  type ChampionRecord,
  type HallOfFameData,
  type NationMedalEntry,
  type PodiumEntry,
  type RecordCompletedSeasonResult,
  type TrackRecordBreakResult,
  type TrackRecordCandidate,
  type TrackRecordRegion,
} from '../types/career';
import {
  estimateUtf8ByteSize,
  MAX_SAFE_PAYLOAD_BYTES,
  normalizeFirestoreTimestamp,
  stripUndefinedDeep,
} from '../types/saveSlot';
import { TrackIdSchema } from '../types/schemas';
import type { CountryCode, SeasonState, StandingRow } from '../types/tournament';
import { requireFirebaseDb } from './firebase';

const careerWriteLocks = new Map<string, Promise<unknown>>();

async function withCareerWriteLock<T>(uid: string, task: () => Promise<T>): Promise<T> {
  const previous = careerWriteLocks.get(uid) ?? Promise.resolve();
  const next = previous.then(task, task);
  careerWriteLocks.set(uid, next);
  try {
    return await next;
  } finally {
    if (careerWriteLocks.get(uid) === next) {
      careerWriteLocks.delete(uid);
    }
  }
}

function parseHallOfFameDoc(rawData: Record<string, unknown>): HallOfFameData {
  return HallOfFameDataSchema.parse({
    ...rawData,
    updatedAt: normalizeFirestoreTimestamp(rawData.updatedAt),
  });
}

async function persistHallOfFame(uid: string, data: HallOfFameData): Promise<HallOfFameData> {
  const validated = HallOfFameDataSchema.parse(data);
  const sanitized = stripUndefinedDeep(validated);
  const payloadBytes = estimateUtf8ByteSize(sanitized);
  if (payloadBytes > MAX_SAFE_PAYLOAD_BYTES) {
    throw new Error(
      `Hall of Fame payload size (${payloadBytes} bytes) exceeds the safe Firestore limit (${MAX_SAFE_PAYLOAD_BYTES} bytes).`,
    );
  }

  const db = requireFirebaseDb();
  const hallRef = doc(db, 'users', uid, 'career', HALL_OF_FAME_DOC_ID);
  // Keys must match `hasOnly` in firestore.rules exactly.
  await setDoc(hallRef, {
    schemaVersion: CAREER_SCHEMA_VERSION,
    champions: sanitized.champions,
    medalTally: sanitized.medalTally,
    trackRecords: sanitized.trackRecords,
    updatedAt: serverTimestamp(),
  });

  return sanitized;
}

export async function loadHallOfFame(uid: string): Promise<HallOfFameData> {
  const db = requireFirebaseDb();
  const hallRef = doc(db, 'users', uid, 'career', HALL_OF_FAME_DOC_ID);
  const snapshot = await getDoc(hallRef);
  if (!snapshot.exists()) {
    return createEmptyHallOfFame();
  }
  return parseHallOfFameDoc(snapshot.data({ serverTimestamps: 'estimate' }));
}

function resolveTrackRegion(
  trackId: string,
  candidateRegion?: TrackRecordRegion,
): TrackRecordRegion {
  if (candidateRegion) {
    return candidateRegion;
  }
  const blueprint = TRACK_BY_ID[trackId];
  if (blueprint?.regionId) {
    return blueprint.regionId;
  }
  if (blueprint?.stadiumTheme) {
    return blueprint.stadiumTheme;
  }
  return 'world_championship';
}

export function applyTrackRecordToHallOfFame(
  currentHof: HallOfFameData,
  trackId: string,
  candidate: TrackRecordCandidate,
): { readonly changed: boolean; readonly result: TrackRecordBreakResult; readonly nextHof: HallOfFameData } {
  const validTrackId = TrackIdSchema.parse(trackId);
  const blueprint = TRACK_BY_ID[validTrackId];
  const resolvedTrackName = candidate.trackName?.trim() || blueprint?.name || validTrackId;
  const resolvedRegion = resolveTrackRegion(validTrackId, candidate.region);
  const recordedAt = candidate.recordedAt ?? new Date().toISOString();

  const candidateEntry = TrackRecordEntrySchema.parse({
    trackId: validTrackId,
    trackName: resolvedTrackName,
    region: resolvedRegion,
    fastestLapMs: candidate.fastestLapMs,
    racerName: candidate.racerName,
    countryCode: candidate.countryCode,
    weather: candidate.weather,
    recordedAt,
  });

  const existing = currentHof.trackRecords[validTrackId] ?? null;
  const previousMs = existing?.fastestLapMs ?? null;

  if (existing !== null && candidateEntry.fastestLapMs >= existing.fastestLapMs) {
    return {
      changed: false,
      nextHof: currentHof,
      result: {
        isNewRecord: false,
        trackId: validTrackId,
        trackName: existing.trackName,
        previousMs,
        newMs: candidateEntry.fastestLapMs,
        racerName: candidateEntry.racerName,
        countryCode: candidateEntry.countryCode,
        weather: candidateEntry.weather,
        hallOfFame: currentHof,
      },
    };
  }

  const nextHof: HallOfFameData = {
    schemaVersion: CAREER_SCHEMA_VERSION,
    champions: currentHof.champions,
    medalTally: currentHof.medalTally,
    trackRecords: {
      ...currentHof.trackRecords,
      [validTrackId]: candidateEntry,
    },
    updatedAt: new Date().toISOString(),
  };

  return {
    changed: true,
    nextHof,
    result: {
      isNewRecord: true,
      trackId: validTrackId,
      trackName: candidateEntry.trackName,
      previousMs,
      newMs: candidateEntry.fastestLapMs,
      racerName: candidateEntry.racerName,
      countryCode: candidateEntry.countryCode,
      weather: candidateEntry.weather,
      hallOfFame: nextHof,
    },
  };
}

export async function recordTrackFastestLapIfBroken(
  uid: string,
  trackId: string,
  candidate: TrackRecordCandidate,
): Promise<TrackRecordBreakResult> {
  // Validate inputs upfront even before Firestore read.
  const validTrackId = TrackIdSchema.parse(trackId);
  const blueprint = TRACK_BY_ID[validTrackId];
  TrackRecordEntrySchema.parse({
    trackId: validTrackId,
    trackName: candidate.trackName?.trim() || blueprint?.name || validTrackId,
    region: resolveTrackRegion(validTrackId, candidate.region),
    fastestLapMs: candidate.fastestLapMs,
    racerName: candidate.racerName,
    countryCode: candidate.countryCode,
    weather: candidate.weather,
    recordedAt: candidate.recordedAt ?? new Date().toISOString(),
  });

  return withCareerWriteLock(uid, async () => {
    const currentHof = await loadHallOfFame(uid);
    const evaluation = applyTrackRecordToHallOfFame(currentHof, validTrackId, candidate);
    if (!evaluation.changed) {
      return evaluation.result;
    }

    const savedHof = await persistHallOfFame(uid, evaluation.nextHof);
    return {
      ...evaluation.result,
      hallOfFame: savedHof,
    };
  });
}

function buildPodiumEntry(
  row: StandingRow,
  racerRoster?: Readonly<Record<CountryCode, string>>,
): PodiumEntry {
  const countryName = COUNTRY_BY_CODE[row.countryCode]?.name ?? row.countryCode;
  return {
    countryCode: row.countryCode,
    racerName: racerRoster?.[row.countryCode]?.trim() || countryName,
    points: row.points,
  };
}

function resolveSeasonCompletedAt(seasonState: SeasonState, explicitCompletedAt?: string): string {
  if (explicitCompletedAt) {
    return explicitCompletedAt;
  }
  const latestTimestamp = seasonState.races
    .map((race) => race.completedAt)
    .filter((value): value is string => typeof value === 'string' && value.length > 0)
    .sort()
    .at(-1);
  return latestTimestamp ?? new Date().toISOString();
}

function incrementMedalEntry(
  tally: Record<string, NationMedalEntry>,
  countryCode: CountryCode,
  medal: 'gold' | 'silver' | 'bronze',
): void {
  const current = tally[countryCode] ?? {
    countryCode,
    gold: 0,
    silver: 0,
    bronze: 0,
    totalTitles: 0,
  };
  tally[countryCode] = {
    countryCode,
    gold: current.gold + (medal === 'gold' ? 1 : 0),
    silver: current.silver + (medal === 'silver' ? 1 : 0),
    bronze: current.bronze + (medal === 'bronze' ? 1 : 0),
    totalTitles: current.totalTitles + (medal === 'gold' ? 1 : 0),
  };
}

export function applyCompletedSeasonToHallOfFame(
  currentHof: HallOfFameData,
  seasonState: SeasonState,
  seasonName?: string,
  completedAt?: string,
): RecordCompletedSeasonResult {
  const wcRows = seasonState.standings.worldChampionship?.rows ?? [];
  const normalizedSeasonId = seasonState.seasonId.trim();
  if (
    seasonState.status !== 'completed' ||
    !seasonState.champion ||
    normalizedSeasonId.length === 0 ||
    wcRows.length < 3
  ) {
    return { recorded: false, hallOfFame: currentHof };
  }

  if (currentHof.champions.some((entry) => entry.seasonId.trim() === normalizedSeasonId)) {
    return { recorded: false, hallOfFame: currentHof };
  }

  const sortedRows = [...wcRows].sort((a, b) => a.rank - b.rank);
  const p1 = sortedRows[0]!;
  const p2 = sortedRows[1]!;
  const p3 = sortedRows[2]!;
  const resolvedSeasonName = seasonName?.trim() || `Championship (${normalizedSeasonId})`;

  const championRecord: ChampionRecord = ChampionRecordSchema.parse({
    seasonId: normalizedSeasonId,
    seasonName: resolvedSeasonName.slice(0, 80),
    completedAt: resolveSeasonCompletedAt(seasonState, completedAt),
    champion: buildPodiumEntry(p1, seasonState.racerRoster),
    runnerUp: buildPodiumEntry(p2, seasonState.racerRoster),
    thirdPlace: buildPodiumEntry(p3, seasonState.racerRoster),
  });

  const nextMedalTally: Record<string, NationMedalEntry> = { ...currentHof.medalTally };
  incrementMedalEntry(nextMedalTally, p1.countryCode, 'gold');
  incrementMedalEntry(nextMedalTally, p2.countryCode, 'silver');
  incrementMedalEntry(nextMedalTally, p3.countryCode, 'bronze');

  const nextHof: HallOfFameData = {
    schemaVersion: CAREER_SCHEMA_VERSION,
    champions: [...currentHof.champions, championRecord],
    medalTally: nextMedalTally,
    trackRecords: currentHof.trackRecords,
    updatedAt: new Date().toISOString(),
  };

  return { recorded: true, hallOfFame: nextHof };
}

export async function recordCompletedSeason(
  uid: string,
  seasonState: SeasonState,
  seasonName?: string,
  completedAt?: string,
): Promise<RecordCompletedSeasonResult> {
  return withCareerWriteLock(uid, async () => {
    const currentHof = await loadHallOfFame(uid);
    const applied = applyCompletedSeasonToHallOfFame(
      currentHof,
      seasonState,
      seasonName,
      completedAt,
    );
    if (!applied.recorded) {
      return applied;
    }

    const savedHof = await persistHallOfFame(uid, applied.hallOfFame);
    return { recorded: true, hallOfFame: savedHof };
  });
}
