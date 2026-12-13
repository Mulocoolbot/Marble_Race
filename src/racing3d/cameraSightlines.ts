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

export interface SideOnFinishCamPose {
  readonly from: Vec3Tuple;
  readonly to: Vec3Tuple;
  readonly gatePosition: Vec3Tuple;
  readonly fov: number;
}

/**
 * Computes a strictly perpendicular side-on camera pose (`tangent` offset = 0)
 * at the downhill finish line so P1/P2 photo-finish gaps are undistorted.
 */
export function computeSideOnFinishCamPose(sampled: SampledTrackData): SideOnFinishCamPose {
  const finishGateSample = samplePointAtT(sampled, RACE_PACING_TUNING.downhillFinishGateT);
  const sideDist = finishGateSample.width * 0.5 + 5.2;
  const from: Vec3Tuple = [
    finishGateSample.position[0] +
      finishGateSample.right[0] * sideDist +
      finishGateSample.up[0] * 2.15,
    finishGateSample.position[1] +
      finishGateSample.right[1] * sideDist +
      finishGateSample.up[1] * 2.15,
    finishGateSample.position[2] +
      finishGateSample.right[2] * sideDist +
      finishGateSample.up[2] * 2.15,
  ];
  const to: Vec3Tuple = [
    finishGateSample.position[0] + finishGateSample.up[0] * 0.38,
    finishGateSample.position[1] + finishGateSample.up[1] * 0.38,
    finishGateSample.position[2] + finishGateSample.up[2] * 0.38,
  ];
  return {
    from,
    to,
    gatePosition: finishGateSample.position,
    fov: 40,
  };
}

/**
 * Collects all broadcast camera sightlines (authored mounts, auto apex mounts,
 * and side-on downhill finish cam) matching CameraManager placement.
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

  const finishPose = computeSideOnFinishCamPose(sampled);
  segments.push({
    id: `${blueprint.id}-downhill-finish-cam`,
    from: finishPose.from,
    to: finishPose.to,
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
