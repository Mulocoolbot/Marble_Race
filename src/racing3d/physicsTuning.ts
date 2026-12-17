import type { LiveWeatherType } from './weatherSystem';

/**
 * Centralized Physics, Conveyor, Yellow Flag, Emergency Marble, Camera Director,
 * and Visual FX Tuning constants for Marble GP.
 *
 * Keeping these critical parameters in one documented module allows deterministic
 * pacing adjustments across all 70 tracks without hunting through engine files.
 */

export const WORLD_PHYSICS_TUNING = Object.freeze({
  /** Downward gravitational acceleration (m/s^2) tuned for fast, thrilling momentum with CCD protection. */
  gravityY: -21.5,
  /** Fixed simulation step duration (seconds) — 60 Hz deterministic physics. */
  fixedDt: 1 / 60,
  /** Maximum continuous collision detection substeps to prevent high-speed tunneling against low rails. */
  maxCcdSubsteps: 6,
  /** Standard racing marble sphere radius (meters). */
  marbleRadius: 0.22,
  /** Standard racing marble mass (kg). */
  marbleMass: 1.0,
  /** Default marble surface friction against roadbed & guardrails. */
  marbleFriction: 0.025,
  /** Low marble bounce so fast marbles hug low rails instead of hopping over them. */
  marbleRestitution: 0.1,
  /** Aerodynamic linear damping keeping fast 15-19 m/s pace while preventing wall-vault launches over marble-height rails. */
  marbleLinearDamping: 0.048,
  /** Gentle angular damping so rolling spin stays brisk. */
  marbleAngularDamping: 0.006,
  /** Default dry roadbed friction coefficient. */
  roadbedDefaultFriction: 0.018,
  /** Default roadbed restitution coefficient. */
  roadbedRestitution: 0.06,
  /** Low guardrail friction to let marbles glide around marble-height corners without snagging. */
  guardrailFriction: 0.012,
  /** Low guardrail restitution so wall contacts deflect cleanly without vertical launches or bounce. */
  guardrailRestitution: 0.08,
} as const);

export const WEATHER_PHYSICS_TUNING = Object.freeze({
  /** Track roadbed friction per normalized live weather condition. */
  frictionByWeather: Object.freeze({
    clear: 0.018,
    rain: 0.012,
    windy: 0.017,
    storm: 0.009,
  } as const satisfies Readonly<Record<LiveWeatherType, number>>),
  /** Base lateral wind acceleration (m/s^2) during windy conditions. */
  windyBaseAccel: 3.2,
  /** Longitudinal Z-axis wind ratio during windy conditions. */
  windyZRatio: 0.35,
  /** Minimum storm crosswind amplitude (m/s^2). */
  stormWindMinAmp: 2.8,
  /** Additional storm crosswind scaling amplitude (m/s^2). */
  stormWindScaleAmp: 4.4,
  /** Longitudinal Z-axis wind ratio during storms. */
  stormZRatio: 0.45,
  /** Aerodynamic storm drag coefficient applied to marble velocity. */
  stormDragCoeff: 0.08,
  /** Storm severity threshold [0..1] that starts the Red Flag timer. */
  stormRedFlagThreshold: 0.9,
  /** Sustained extreme storm duration (seconds) before Red Flagging. */
  stormRedFlagDurationSec: 8.0,
  /** Ramp duration (seconds) for storm intensity escalation. */
  stormRampDurationSec: 48.0,
} as const);

export const CONVEYOR_PHYSICS_TUNING = Object.freeze({
  /** Global multiplier applied to per-track conveyor beltSpeed for rapid lap turnaround. */
  beltSpeedMultiplier: 1.35,
  /** Minimum entry-funnel forward speed (m/s) to feed marbles smoothly onto the belt. */
  funnelMinSpeed: 7.5,
  /** Proportional velocity assist gain inside the entry funnel. */
  funnelBoostGain: 0.38,
  /** Conveyor belt parallel speed tracking gain (1/s). */
  beltTrackingGain: 12.0,
  /** Light downward hold force rate (m/s^2) keeping fast lifted marbles seated on cleats. */
  beltPressDownRate: 2.1,
  /** Minimum exit-ramp release speed (m/s) toward the Start/Finish straight. */
  exitMinSpeed: 8.8,
  /** Proportional velocity assist gain on the exit drop ramp. */
  exitBoostGain: 0.42,
  /** Default acceleration (m/s^2) for speed_rumble boost strips. */
  defaultSpeedRumbleBoostAccel: 15.5,
  /** Pusher cleat surface friction. */
  cleatFriction: 0.55,
  /** Main inclined conveyor bed friction. */
  beltFriction: 0.04,
  /** Entry funnel plate friction. */
  funnelFriction: 0.025,
  /** Covered exit drop ramp friction. */
  exitRampFriction: 0.03,
  /** Conveyor side-wall friction. */
  wallFriction: 0.01,
} as const);

export const YELLOW_FLAG_TUNING = Object.freeze({
  /** Initial race launch grace period (seconds) before stuck detection activates. */
  graceStartSec: 2.0,
  /** Speed threshold (m/s) below which a marble is considered stalled. */
  stuckSpeedThreshold: 0.35,
  /** Continuous stall duration (seconds) required to confirm a Yellow Flag incident. */
  stuckConfirmSec: 3.5,
  /** Rolling progress observation window (seconds). */
  progressWindowSec: 3.0,
  /** Minimum distance gain (meters) over the window before marking stalled. */
  progressWindowMinGainM: 0.4,
  /** Minimum distance gain (meters) over the window to slide the observation anchor. */
  progressWindowResetGainM: 0.45,
  /** Distance gained (meters) after being stuck to clear Yellow Flag status. */
  rescueDistanceM: 1.6,
  /** Minimum speed (m/s) required alongside rescueDistanceM to clear Yellow Flag. */
  rescueMinSpeed: 1.0,
  /** Grace period (seconds) during 1-lap Qualifying before stuck DNF checks begin. */
  qualifyingStuckGraceSec: 4.0,
  /** Continuous stall duration (seconds) in Qualifying before marking qualifying DNF. */
  qualifyingStuckConfirmSec: 8.0,
  /** Simultaneous stuck marble count triggering a Mass Crash Red Flag. */
  massCrashStuckThreshold: 4,
  /** Minimum delta-V (m/s) to emit collision spark FX & impact telemetry. */
  impactSparkThresholdDv: 3.8,
  /** Minimum delta-V (m/s) to notify Camera Director of a heavy crash incident. */
  incidentCollisionReplayDv: 8.2,
} as const);

export const EMERGENCY_MARBLE_TUNING = Object.freeze({
  /** Size multiplier relative to standard racing MARBLE_RADIUS. */
  radiusMultiplier: 1.12,
  /** Heavier dynamic mass (kg) for decisive pure-physics rescue nudges. */
  mass: 1.85,
  /** Low rolling friction so the Emergency Marble maintains momentum. */
  friction: 0.035,
  /** Crisp restitution for effective momentum transfer on contact. */
  restitution: 0.48,
  /** Normalized spline offset upstream of the stalled marble. */
  upstreamOffsetT: 0.045,
  /** Minimum normalized spline t spawn coordinate. */
  minSpawnT: 0.01,
  /** Vertical clearance above track normal when spawning upstream. */
  dropHeightOffset: 0.32,
  /** Pure-physics forward launch speed (m/s) applied via tangential impulse at spawn. */
  spawnForwardSpeed: 7.5,
  /** Lateral jitter step (meters) across consecutive respawns to avoid identical misses. */
  lateralJitterStep: 0.08,
  /** Speed threshold (m/s) below which the Emergency Marble itself counts as stalled. */
  stuckSpeedThreshold: 0.3,
  /** Duration (seconds) before a stalled Emergency Marble safely respawns upstream. */
  stuckRespawnSec: 3.5,
  /** Minimum age (seconds) before checking if Emergency Marble overshot its target. */
  passedTargetMinAgeSec: 3.0,
  /** Vertical drop threshold (meters) indicating overshoot past the target. */
  passedTargetDropY: 2.2,
  /** Horizontal distance threshold (meters) indicating overshoot past the target. */
  passedTargetDistXZ: 12.0,
  /** Respawn cooldown (seconds) after Emergency Marble goes out-of-bounds. */
  oobRespawnCooldownSec: 0.5,
  /** Respawn cooldown (seconds) after Emergency Marble stalls or overshoots. */
  stuckRespawnCooldownSec: 1.25,
} as const);

export const CAMERA_DIRECTOR_TUNING = Object.freeze({
  /** Strict minimum dwell time (milliseconds) for routine camera cuts to prevent jitter. */
  minDwellMs: 4200,
  /** Minimum hold time (seconds) before routine broadcast cuts. */
  minCutCooldownSec: 4.2,
  /** Minimum hold duration (seconds) for each Trackside sector circuit cam (4-7s TV lock). */
  sectorHoldMinSec: 4.0,
  /** Maximum hold duration (seconds) before rotating to next Trackside sector cam (4-7s TV lock). */
  sectorHoldMaxSec: 7.0,
  /** Default sector count target per circuit (6-10 permanent sector rigs). */
  sectorCountDefault: 8,
  /** Maximum hold duration (seconds) for non-base onboard/trackside shots. */
  maxShotHoldSec: 7.0,
  /** Minimum hold duration (seconds) for tight top-5 duel coverage. */
  duelHoldMinSec: 4.0,
  /** Maximum hold duration (seconds) for tight top-5 duel coverage. */
  duelHoldMaxSec: 5.2,
  /** Cooldown (seconds) between brief 3rd-person overtake duel inserts to keep >=80% Trackside share. */
  duelCooldownSec: 26.0,
  /** Gap threshold (seconds) among top 5 active racers to trigger ultra-tight overtake duel coverage (<0.15s). */
  duelGapThresholdSec: 0.15,
  /** Interval (seconds) between periodic grandstand/heli cutaways to keep <=15-20% non-trackside share. */
  cutawayIntervalSec: 34.0,
  /** Hold duration (seconds) for grandstand/heli cutaway shots. */
  cutawayHoldSec: 4.4,
  /** Minimum Trackside Circuit Cam broadcast share target during live racing (80-85%). */
  minTracksideBroadcastShare: 0.8,
  /** Duration (milliseconds) for Qualifying Launch Cam PiP on marbles #2..#22. */
  qualifyingLaunchPipDurationMs: 5000,
  /** Delay (milliseconds) after an incident before launching replay so viewers see live reaction. */
  incidentReplayDelayMs: 6500,
  /** Delay (seconds) after an incident before launching replay (within 5-10s window). */
  incidentReplayDelaySec: 6.5,
  /** Pre-incident seek offset (seconds) before incident timestamp when replay starts. */
  incidentReplayPreRollSec: 10.0,
  /** Post-incident tail (seconds) after incident timestamp so climax finishes cleanly. */
  incidentReplayPostRollSec: 1.4,
  /** Cooldown (seconds) between automatic incident replay interruptions (28s strict). */
  incidentReplayCooldownSec: 28.0,
  /** Cooldown (seconds) for direct CameraManager auto-replay fallback (28s strict). */
  autoReplayCooldownSec: 28.0,
  /** Wall-clock cap (seconds) for -10s pre-incident replay playback. */
  incidentReplayDurationSec: 10.5,
  /** Playback speed multiplier during Instant Replay climax. */
  replayPlaybackSpeed: 0.6,
  /** P1-P2 finish gap threshold (seconds) triggering Photo-Finish VAR (< 0.050s). */
  photoFinishThresholdSec: 0.05,
  /** Slow-motion playback speed multiplier during Photo-Finish VAR review. */
  photoFinishSlowMoSpeed: 0.2,
  /** Pre-finish sim-time window (seconds) played at 0.2x slow-mo during Photo-Finish VAR. */
  photoFinishPreRollSec: 0.6,
  /** Freeze-frame hold duration (seconds) at exact winning finish crossing with laser line. */
  photoFinishFreezeDurationSec: 2.4,
  /** Winner confirmation hold duration (seconds) before returning to live cool-down camera. */
  photoFinishConfirmDurationSec: 2.0,
  /** Minimum dwell time (seconds) on a trackside camera mount before switching. */
  tracksideMinDwellSec: 4.2,
  /** Minimum dwell time (seconds) on a grandstand spectator bay before switching. */
  spectatorMinDwellSec: 4.2,
} as const);

export const VISUAL_FX_TUNING = Object.freeze({
  /** Pre-allocated spark particle pool capacity (zero GC allocation per frame). */
  sparkPoolSize: 160,
  /** Minimum spark particles spawned for a threshold impact. */
  sparksPerImpactMin: 6,
  /** Maximum spark particles spawned for a high-energy impact. */
  sparksPerImpactMax: 16,
  /** Minimum impact delta-V (m/s) required to spawn collision sparks. */
  sparkImpactDvMin: 3.8,
  /** High-energy impact delta-V (m/s) mapping to maximum spark burst count. */
  sparkImpactDvHigh: 10.5,
  /** Spark particle lifetime (seconds). */
  sparkLifetimeSec: 0.38,
  /** Spark ballistic downward gravity (m/s^2). */
  sparkGravityY: -14.0,
  /** Spark velocity air drag factor (1/s). */
  sparkDrag: 1.6,
  /** Spark point sprite size (world units). */
  sparkSize: 0.24,
  /** Marble speed (m/s) above which high-speed steep-descent trails appear. */
  trailSpeedThreshold: 13.5,
  /** Minimum speed (m/s) for the Fastest Lap holder to display their purple-accented trail. */
  trailFastestLapMinSpeed: 4.2,
  /** Number of ribbon history segments pre-allocated per marble trail. */
  trailSegments: 14,
  /** Base ribbon half-width (meters) for high-speed trails. */
  trailBaseWidth: 0.14,
  /** Wider ribbon half-width (meters) for the Fastest Lap holder. */
  trailFastestLapWidth: 0.19,
  /** Sampling interval (seconds) between ribbon history points. */
  trailSampleIntervalSec: 0.018,
  /** Distance threshold (meters) triggering an instant trail reset (e.g., grid warp). */
  trailTeleportResetDist: 4.0,
  /** Peak trail opacity/intensity scalar. */
  trailMaxOpacity: 0.55,
} as const);

export const RACE_PACING_TUNING = Object.freeze({
  /** Default lap count for Championship main races. */
  defaultTotalLaps: 10,
  /** Default Track Intro flyover duration (seconds). */
  trackIntroDurationSec: 9.0,
  /** Default Lights-Out grid countdown duration (seconds). */
  gridCountdownSec: 3.0,
  /** Maximum qualifying sprint timeout (seconds). */
  qualifyingTimeoutSec: 70.0,
  /** Grace window (seconds) after first qualifier finishes 1 lap. */
  qualifyingFinishGraceSec: 18.0,
  /** Per-runner timeout (seconds) — deprecated; qualifying DNF uses OOB or real >=5s stall only. */
  soloQualifyingTimeoutSec: 24.0,
  /** Short handover delay (seconds) between consecutive Solo Qualifying runners. */
  soloQualifyingTransitionSec: 0.45,
  /** Grace period (seconds) before Solo Qualifying stuck checks begin. */
  soloQualifyingStuckGraceSec: 2.0,
  /** Continuous stall duration (seconds) before Solo Qualifying marks a runner DNF. */
  soloQualifyingStuckConfirmSec: 5.0,
  /** Normalized spline coordinate for the downhill finish gate before the conveyor funnel. */
  downhillFinishGateT: 0.96,
  /** Grace window (seconds) after race leader crosses the finish line. */
  finishGraceSec: 20.0,
  /** Natural post-qualifying cool-down buffer (seconds, within 5-7s) before LogoWipeTransition. */
  postQualifyingCooldownSec: 6.0,
  /** Natural post-main-race cool-down buffer (seconds, within 5-7s) before LogoWipeTransition. */
  postRaceCooldownSec: 6.0,
  /** Distance bucket resolution (meters) for smooth leader timestamp gaps. */
  timeBucketStepM: 2.0,
  /** Distance margin (meters) for immediate leaderboard overtake swap. */
  rankHysteresisMeters: 0.35,
  /** Minimum lead hold duration (seconds) for marginal overtakes (< margin). */
  rankHysteresisSec: 0.12,
} as const);

export const PHYSICS_TUNING = Object.freeze({
  world: WORLD_PHYSICS_TUNING,
  weather: WEATHER_PHYSICS_TUNING,
  conveyor: CONVEYOR_PHYSICS_TUNING,
  yellowFlag: YELLOW_FLAG_TUNING,
  emergencyMarble: EMERGENCY_MARBLE_TUNING,
  cameraDirector: CAMERA_DIRECTOR_TUNING,
  visualFx: VISUAL_FX_TUNING,
  racePacing: RACE_PACING_TUNING,
} as const);

/**
 * Returns the configured roadbed friction for a live weather condition.
 */
export function getWeatherFriction(weather: LiveWeatherType): number {
  return WEATHER_PHYSICS_TUNING.frictionByWeather[weather];
}

/**
 * Computes the pure-physics tangential launch impulse (N*s) for the Emergency Marble.
 */
export function computeEmergencySpawnImpulse(mass: number = EMERGENCY_MARBLE_TUNING.mass): number {
  return mass * EMERGENCY_MARBLE_TUNING.spawnForwardSpeed;
}

/**
 * Verifies critical invariants across all tuning groups so regressions fail fast in unit tests.
 */
export function validatePhysicsTuning(): {
  readonly valid: boolean;
  readonly issues: readonly string[];
} {
  const issues: string[] = [];

  if (!(WORLD_PHYSICS_TUNING.gravityY < 0)) {
    issues.push('WORLD_PHYSICS_TUNING.gravityY must be negative.');
  }
  if (!(WORLD_PHYSICS_TUNING.fixedDt > 0)) {
    issues.push('WORLD_PHYSICS_TUNING.fixedDt must be positive.');
  }
  if (WORLD_PHYSICS_TUNING.maxCcdSubsteps < 4) {
    issues.push('WORLD_PHYSICS_TUNING.maxCcdSubsteps must be >= 4 to prevent tunneling.');
  }
  if (
    WORLD_PHYSICS_TUNING.guardrailRestitution < 0 ||
    WORLD_PHYSICS_TUNING.guardrailRestitution > 0.12
  ) {
    issues.push('WORLD_PHYSICS_TUNING.guardrailRestitution must be within 0..0.12 for anti-bumpy wall flow.');
  }
  if (
    WORLD_PHYSICS_TUNING.guardrailFriction < 0 ||
    WORLD_PHYSICS_TUNING.guardrailFriction > 0.05
  ) {
    issues.push('WORLD_PHYSICS_TUNING.guardrailFriction must be within 0..0.05 for smooth wall gliding.');
  }
  const { clear, rain, storm } = WEATHER_PHYSICS_TUNING.frictionByWeather;
  if (!(storm <= rain && rain < clear)) {
    issues.push('Weather friction ordering must satisfy storm <= rain < clear.');
  }
  if (CONVEYOR_PHYSICS_TUNING.beltSpeedMultiplier < 1.0) {
    issues.push('CONVEYOR_PHYSICS_TUNING.beltSpeedMultiplier must be >= 1.0.');
  }
  if (!(EMERGENCY_MARBLE_TUNING.spawnForwardSpeed > 0)) {
    issues.push('EMERGENCY_MARBLE_TUNING.spawnForwardSpeed must be positive.');
  }
  if (!(CAMERA_DIRECTOR_TUNING.minCutCooldownSec > 0)) {
    issues.push('CAMERA_DIRECTOR_TUNING.minCutCooldownSec must be positive.');
  }
  if (
    CAMERA_DIRECTOR_TUNING.sectorHoldMinSec < 4.0 ||
    CAMERA_DIRECTOR_TUNING.sectorHoldMaxSec > 7.0 ||
    !(CAMERA_DIRECTOR_TUNING.sectorHoldMinSec < CAMERA_DIRECTOR_TUNING.sectorHoldMaxSec)
  ) {
    issues.push('CAMERA_DIRECTOR_TUNING.sectorHoldMinSec/MaxSec must define a valid 4.0..7.0s window.');
  }
  if (
    !(CAMERA_DIRECTOR_TUNING.duelGapThresholdSec > 0) ||
    CAMERA_DIRECTOR_TUNING.duelGapThresholdSec > 0.15
  ) {
    issues.push('CAMERA_DIRECTOR_TUNING.duelGapThresholdSec must be within (0, 0.15] seconds.');
  }
  if (
    CAMERA_DIRECTOR_TUNING.minTracksideBroadcastShare < 0.8 ||
    CAMERA_DIRECTOR_TUNING.minTracksideBroadcastShare > 0.9
  ) {
    issues.push('CAMERA_DIRECTOR_TUNING.minTracksideBroadcastShare must be within 0.8..0.9.');
  }
  if (!(CAMERA_DIRECTOR_TUNING.duelHoldMinSec < CAMERA_DIRECTOR_TUNING.duelHoldMaxSec)) {
    issues.push('CAMERA_DIRECTOR_TUNING.duelHoldMinSec must be < duelHoldMaxSec.');
  }
  if (CAMERA_DIRECTOR_TUNING.incidentReplayCooldownSec < 25) {
    issues.push('CAMERA_DIRECTOR_TUNING.incidentReplayCooldownSec must be >= 25.');
  }
  if (
    CAMERA_DIRECTOR_TUNING.incidentReplayDurationSec < 8.0 ||
    CAMERA_DIRECTOR_TUNING.incidentReplayDurationSec > 14.0
  ) {
    issues.push('CAMERA_DIRECTOR_TUNING.incidentReplayDurationSec must be within 8.0..14.0 seconds.');
  }
  if (CAMERA_DIRECTOR_TUNING.qualifyingLaunchPipDurationMs !== 5000) {
    issues.push('CAMERA_DIRECTOR_TUNING.qualifyingLaunchPipDurationMs must be 5000 ms.');
  }
  if (
    CAMERA_DIRECTOR_TUNING.incidentReplayDelayMs < 5000 ||
    CAMERA_DIRECTOR_TUNING.incidentReplayDelayMs > 10000
  ) {
    issues.push('CAMERA_DIRECTOR_TUNING.incidentReplayDelayMs must be within 5000..10000 ms.');
  }
  if (CAMERA_DIRECTOR_TUNING.incidentReplayPreRollSec !== 10.0) {
    issues.push('CAMERA_DIRECTOR_TUNING.incidentReplayPreRollSec must be 10.0 seconds.');
  }
  if (CAMERA_DIRECTOR_TUNING.photoFinishThresholdSec !== 0.05) {
    issues.push('CAMERA_DIRECTOR_TUNING.photoFinishThresholdSec must be 0.05 seconds.');
  }
  if (CAMERA_DIRECTOR_TUNING.photoFinishSlowMoSpeed !== 0.2) {
    issues.push('CAMERA_DIRECTOR_TUNING.photoFinishSlowMoSpeed must be 0.2x.');
  }
  if (
    RACE_PACING_TUNING.postQualifyingCooldownSec < 5.0 ||
    RACE_PACING_TUNING.postQualifyingCooldownSec > 7.0
  ) {
    issues.push('RACE_PACING_TUNING.postQualifyingCooldownSec must be within 5.0..7.0 seconds.');
  }
  if (
    RACE_PACING_TUNING.postRaceCooldownSec < 5.0 ||
    RACE_PACING_TUNING.postRaceCooldownSec > 7.0
  ) {
    issues.push('RACE_PACING_TUNING.postRaceCooldownSec must be within 5.0..7.0 seconds.');
  }
  if (!(VISUAL_FX_TUNING.sparkPoolSize > 0)) {
    issues.push('VISUAL_FX_TUNING.sparkPoolSize must be positive.');
  }
  if (VISUAL_FX_TUNING.trailSegments < 4) {
    issues.push('VISUAL_FX_TUNING.trailSegments must be >= 4.');
  }

  return {
    valid: issues.length === 0,
    issues,
  };
}
