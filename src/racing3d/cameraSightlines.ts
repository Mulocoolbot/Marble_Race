import { RACE_PACING_TUNING } from './physicsTuning';
import { samplePointAtT } from './trackSpline';
import type {
  SampledTrackData,
  SlopeZoneType,
  TrackBlueprint,
  Vec3Tuple,
} from './trackTypes';

export interface CameraSightlineSegment {
  readonly id: string;
  readonly from: Vec3Tuple;
  readonly to: Vec3Tuple;
}

/**
 * Collects all broadcast camera sightlines (authored mounts, auto apex mounts,
 * and downhill finish cam) matching CameraManager placement.
 */
export function collectCameraSightlineSegments(
  blueprint: TrackBlueprint,
  sampled: SampledTrackData,
): readonly CameraSightlineSegment[] {
  const segments: CameraSightlineSegment[] = blueprint.cameras.map((cam) => ({
    id: cam.id,
    from: cam.position,
    to: cam.lookAt,
  }));

  const zonesToCover: readonly SlopeZoneType[] = ['hairpin', 's_chicane', 'split_path'];
  for (const zone of zonesToCover) {
    const matching = sampled.samples.filter((s) => s.slopeZone === zone);
    if (matching.length === 0) continue;
    const mid = matching[Math.floor(matching.length * 0.5)]!;
    const alreadyCovered = blueprint.cameras.some(
      (m) => m.triggerT && mid.t >= m.triggerT[0] && mid.t <= m.triggerT[1],
    );
    if (alreadyCovered) continue;

    const sideOffset = zone === 'hairpin' ? 8.5 : 7.5;
    segments.push({
      id: `${blueprint.id}-auto-${zone}`,
      from: [
        mid.position[0] + mid.right[0] * sideOffset,
        mid.position[1] + 4.8,
        mid.position[2] + mid.right[2] * sideOffset,
      ],
      to: mid.position,
    });
  }

  const finishGateSample = samplePointAtT(sampled, RACE_PACING_TUNING.downhillFinishGateT);
  const finishApproachSample = samplePointAtT(
    sampled,
    Math.max(0.5, RACE_PACING_TUNING.downhillFinishGateT - 0.08),
  );
  const finishSideOffset = finishGateSample.width * 0.42 + 1.5;
  const finishFrom: Vec3Tuple = [
    finishGateSample.position[0] +
      finishGateSample.tangent[0] * 5.2 +
      finishGateSample.right[0] * finishSideOffset +
      finishGateSample.up[0] * 2.5,
    finishGateSample.position[1] +
      finishGateSample.tangent[1] * 5.2 +
      finishGateSample.right[1] * finishSideOffset +
      finishGateSample.up[1] * 2.5,
    finishGateSample.position[2] +
      finishGateSample.tangent[2] * 5.2 +
      finishGateSample.right[2] * finishSideOffset +
      finishGateSample.up[2] * 2.5,
  ];
  const rawLookX = finishGateSample.position[0] - finishGateSample.tangent[0] * 3.4 + finishGateSample.up[0] * 0.35;
  const rawLookY = finishGateSample.position[1] - finishGateSample.tangent[1] * 3.4 + finishGateSample.up[1] * 0.35;
  const rawLookZ = finishGateSample.position[2] - finishGateSample.tangent[2] * 3.4 + finishGateSample.up[2] * 0.35;
  const finishTo: Vec3Tuple = [
    rawLookX + (finishApproachSample.position[0] - rawLookX) * 0.25,
    rawLookY + (finishApproachSample.position[1] + 0.3 - rawLookY) * 0.25,
    rawLookZ + (finishApproachSample.position[2] - rawLookZ) * 0.25,
  ];
  segments.push({
    id: `${blueprint.id}-downhill-finish-cam`,
    from: finishFrom,
    to: finishTo,
  });

  return segments;
}

/**
 * Returns the closest point in 3D on segment A->B projected from XZ query (px, pz).
 */
export function closestPointOnSegmentXZ(
  px: number,
  pz: number,
  a: Vec3Tuple,
  b: Vec3Tuple,
): { readonly x: number; readonly y: number; readonly z: number; readonly distXZ: number } {
  const dx = b[0] - a[0];
  const dz = b[2] - a[2];
  const lenSq = dx * dx + dz * dz;
  const t =
    lenSq > 1e-6
      ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[2]) * dz) / lenSq))
      : 0;
  const x = a[0] + dx * t;
  const y = a[1] + (b[1] - a[1]) * t;
  const z = a[2] + dz * t;
  return { x, y, z, distXZ: Math.hypot(px - x, pz - z) };
}
