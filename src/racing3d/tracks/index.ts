import type { RaceRecord } from '../../types/tournament';
import type { TrackBlueprint } from '../trackTypes';
import { TRACKS_PART_1 } from './tracksPart1';
import { TRACKS_PART_2 } from './tracksPart2';
import { TRACKS_PART_3 } from './tracksPart3';
import { TRACKS_PART_4 } from './tracksPart4';

export const ALL_TRACKS: readonly TrackBlueprint[] = [
  ...TRACKS_PART_1,
  ...TRACKS_PART_2,
  ...TRACKS_PART_3,
  ...TRACKS_PART_4,
];

export const TRACK_BY_ID: Readonly<Record<string, TrackBlueprint>> = Object.fromEntries(
  ALL_TRACKS.map((track) => [track.id, track]),
);

export const TRACK_BY_ROUND: Readonly<Record<number, TrackBlueprint>> = Object.fromEntries(
  ALL_TRACKS.map((track) => [track.globalRound, track]),
);

export function getTrackForRound(globalRound: number): TrackBlueprint {
  const track = TRACK_BY_ROUND[globalRound];
  if (!track) {
    throw new Error(`No 3D track registered for globalRound ${globalRound}.`);
  }
  return track;
}

export function getTrackForRace(
  race: Pick<RaceRecord, 'globalRound' | 'trackId'>,
): TrackBlueprint {
  if (race.trackId && TRACK_BY_ID[race.trackId]) {
    return TRACK_BY_ID[race.trackId]!;
  }
  return getTrackForRound(race.globalRound);
}

/**
 * Generates a structural fingerprint of a track's 3D geometry & obstacle layout
 * to verify uniqueness across all 70 blueprints.
 */
export function getTrackGeometryFingerprint(track: TrackBlueprint): string {
  const segSig = track.segmentSummary.join(',');
  const cpSig = track.controlPoints
    .map((cp) => `${cp.position[0]}:${cp.position[1]}:${cp.position[2]}:${cp.bankAngleDeg}`)
    .join('|');
  const obsSig = track.obstacles
    .map((o) => `${o.type}@${o.t}:${o.lateralRatio}`)
    .join(',');
  return `${track.archetype}#${segSig}#${obsSig}#${cpSig}`;
}

export { TRACKS_PART_1, TRACKS_PART_2, TRACKS_PART_3, TRACKS_PART_4 };
