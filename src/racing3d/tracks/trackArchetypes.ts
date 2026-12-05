import {
  LOW_RISK_GUARDRAIL_HEIGHT,
  STANDARD_GUARDRAIL_HEIGHT,
} from '../trackBuilder';
import type { SlopeZoneType, TrackArchetypeId } from '../trackTypes';

export interface PlanNode {
  readonly x: number;
  readonly z: number;
  readonly slopeWeight: number;
  readonly width: number;
  readonly bankAngleDeg: number;
  readonly guardrailLeftHeight: number;
  readonly guardrailRightHeight: number;
  readonly slopeZone: SlopeZoneType;
  readonly hasKerb: boolean;
  readonly isSplitPath: boolean;
}

export interface ArchetypeRecipeView {
  readonly globalRound: number;
  readonly difficulty: 1 | 2 | 3 | 4 | 5;
  readonly handedness: 1 | -1;
  readonly conveyorWidth: number;
  readonly archetype: TrackArchetypeId;
}

interface RawWaypoint {
  readonly x: number;
  readonly z: number;
  readonly slopeWeight: number;
  readonly width: number;
  readonly slopeZone: SlopeZoneType;
  readonly hasKerb: boolean;
  readonly isSplitPath?: boolean;
  readonly lowOuter?: boolean;
  readonly bankBoost?: number;
}

function buildWaypointMorph(recipe: ArchetypeRecipeView): {
  readonly scaleX: number;
  readonly scaleZ: number;
  readonly phase: number;
} {
  const scaleX = 0.92 + ((recipe.globalRound * 7) % 11) * 0.016;
  const scaleZ = 0.92 + ((recipe.globalRound * 11) % 11) * 0.016;
  const phase = (recipe.globalRound * 0.67) % (Math.PI * 2);
  return { scaleX, scaleZ, phase };
}

function buildConveyorApproach(
  hand: 1 | -1,
  zEntry: number,
  cw: number,
): RawWaypoint[] {
  return [
    { x: -hand * 17, z: zEntry + 2, slopeWeight: 0.95, width: cw + 0.7, slopeZone: 'recovery_chute', hasKerb: false },
    { x: -hand * 13, z: zEntry - 9, slopeWeight: 0.9, width: cw + 0.65, slopeZone: 'recovery_chute', hasKerb: false },
    { x: -hand * 5, z: zEntry - 13.5, slopeWeight: 0.85, width: cw + 0.6, slopeZone: 'recovery_chute', hasKerb: false },
    { x: 0, z: zEntry - 9.5, slopeWeight: 0.82, width: cw + 0.35, slopeZone: 'recovery_chute', hasKerb: false },
    { x: 0, z: zEntry - 4.5, slopeWeight: 0.8, width: cw, slopeZone: 'recovery_chute', hasKerb: false },
    { x: 0, z: zEntry - 0.5, slopeWeight: 0.75, width: cw, slopeZone: 'recovery_chute', hasKerb: false },
  ];
}

function generateArchetypeWaypoints(
  recipe: ArchetypeRecipeView,
  zEntry: number,
  hand: 1 | -1,
): RawWaypoint[] {
  const cw = recipe.conveyorWidth;
  const wide = Math.min(5.3, 4.7 + (recipe.difficulty <= 2 ? 0.3 : 0));
  const tight = Math.max(3.3, 3.7 - recipe.difficulty * 0.06);
  const std = 3.9;
  const tail = buildConveyorApproach(hand, zEntry, cw);

  switch (recipe.archetype) {
    case 'figure_8_overpass':
      return [
        { x: 0, z: 0, slopeWeight: 0.9, width: 4.6, slopeZone: 'grid_launch', hasKerb: false },
        { x: 0, z: 7, slopeWeight: 0.95, width: 4.5, slopeZone: 'grid_launch', hasKerb: false },
        { x: 0, z: 14, slopeWeight: 1.05, width: 4.3, slopeZone: 'steep_straight', hasKerb: false },
        // Upper overpass crossing at (hand*7, 24)
        { x: hand * 7, z: 24, slopeWeight: 1.15, width: std, slopeZone: 'steep_straight', hasKerb: false },
        { x: hand * 14, z: 34, slopeWeight: 1.05, width: std, slopeZone: 'tactical_gentle', hasKerb: true },
        // North-East loop
        { x: hand * 25, z: 40, slopeWeight: 0.95, width: std, slopeZone: 'banked_sweeper', hasKerb: true, lowOuter: recipe.difficulty >= 3 },
        { x: hand * 31, z: 28, slopeWeight: 0.95, width: std, slopeZone: 'hairpin', hasKerb: true },
        { x: hand * 26, z: 14, slopeWeight: 1.1, width: std, slopeZone: 'banked_sweeper', hasKerb: true },
        // Underpass crossing beneath (hand*7, 24) with >= 8m vertical bridge clearance
        { x: hand * 16, z: 15, slopeWeight: 1.2, width: std, slopeZone: 'steep_straight', hasKerb: false },
        { x: hand * 7, z: 24, slopeWeight: 1.2, width: std, slopeZone: 'steep_straight', hasKerb: false },
        { x: -hand * 9, z: 32, slopeWeight: 1.0, width: std, slopeZone: 'tactical_gentle', hasKerb: true },
        // West sweeping loop
        { x: -hand * 22, z: 35, slopeWeight: 0.95, width: std, slopeZone: 'hairpin', hasKerb: true, lowOuter: recipe.difficulty >= 4 },
        { x: -hand * 30, z: 22, slopeWeight: 0.95, width: std, slopeZone: 'banked_sweeper', hasKerb: true },
        { x: -hand * 27, z: 4, slopeWeight: 1.15, width: std, slopeZone: 'steep_straight', hasKerb: false },
        { x: -hand * 22, z: -15, slopeWeight: 1.05, width: 3.6, slopeZone: 'tactical_gentle', hasKerb: true },
        ...tail,
      ];

    case 'snake_switchbacks':
      return [
        { x: 0, z: 0, slopeWeight: 0.9, width: 4.6, slopeZone: 'grid_launch', hasKerb: false },
        { x: 0, z: 7, slopeWeight: 0.95, width: 4.5, slopeZone: 'grid_launch', hasKerb: false },
        { x: 0, z: 14, slopeWeight: 1.05, width: 4.3, slopeZone: 'steep_straight', hasKerb: false },
        // Flowing Turn 1 lead-in into S-curve snake
        { x: hand * 9, z: 24, slopeWeight: 1.0, width: std + 0.2, slopeZone: 's_chicane', hasKerb: true },
        { x: hand * 15, z: 34, slopeWeight: 0.95, width: std, slopeZone: 's_chicane', hasKerb: true, lowOuter: recipe.difficulty >= 4 },
        { x: hand * 6, z: 42, slopeWeight: 1.0, width: std + 0.1, slopeZone: 's_chicane', hasKerb: true },
        { x: -hand * 3, z: 49, slopeWeight: 0.95, width: std, slopeZone: 's_chicane', hasKerb: true },
        { x: hand * 7, z: 56, slopeWeight: 1.0, width: std + 0.1, slopeZone: 'hairpin', hasKerb: true },
        // Summit hairpin onto outer -hand return snake
        { x: -hand * 5, z: 60, slopeWeight: 0.95, width: std + 0.1, slopeZone: 'hairpin', hasKerb: true, lowOuter: recipe.difficulty >= 3 },
        { x: -hand * 18, z: 53, slopeWeight: 1.0, width: std + 0.1, slopeZone: 'banked_sweeper', hasKerb: true },
        { x: -hand * 24, z: 40, slopeWeight: 1.0, width: std, slopeZone: 's_chicane', hasKerb: true },
        { x: -hand * 17, z: 25, slopeWeight: 1.0, width: std, slopeZone: 's_chicane', hasKerb: true },
        { x: -hand * 28, z: 11, slopeWeight: 1.0, width: std + 0.1, slopeZone: 's_chicane', hasKerb: true, lowOuter: recipe.difficulty >= 3 },
        { x: -hand * 18, z: -4, slopeWeight: 1.05, width: std, slopeZone: 's_chicane', hasKerb: true },
        { x: -hand * 26, z: -20, slopeWeight: 1.1, width: std, slopeZone: 's_chicane', hasKerb: true },
        ...tail,
      ];

    case 'double_hairpin_backstraight':
      return [
        { x: 0, z: 0, slopeWeight: 0.9, width: 4.6, slopeZone: 'grid_launch', hasKerb: false },
        { x: 0, z: 7, slopeWeight: 0.95, width: 4.5, slopeZone: 'grid_launch', hasKerb: false },
        { x: 0, z: 14, slopeWeight: 1.15, width: 4.3, slopeZone: 'steep_straight', hasKerb: false },
        // Smooth sweeping lead-in into Hairpin 1
        { x: hand * 9, z: 24, slopeWeight: 1.0, width: std, slopeZone: 'banked_sweeper', hasKerb: true },
        { x: hand * 22, z: 32, slopeWeight: 0.95, width: std, slopeZone: 'hairpin', hasKerb: true },
        { x: hand * 27, z: 43, slopeWeight: 0.9, width: std, slopeZone: 'hairpin', hasKerb: true, lowOuter: recipe.difficulty >= 3 && recipe.globalRound < 69 },
        { x: hand * 17, z: 50, slopeWeight: 0.9, width: std, slopeZone: 'hairpin', hasKerb: true },
        { x: hand * 9, z: 40, slopeWeight: 1.05, width: tight + 0.3, slopeZone: 'tactical_gentle', hasKerb: true },
        // Inner bend into Hairpin 2
        { x: hand * 5, z: 29, slopeWeight: 1.05, width: std, slopeZone: 'tactical_gentle', hasKerb: true },
        { x: -hand * 4, z: 26, slopeWeight: 0.95, width: std, slopeZone: 'hairpin', hasKerb: true },
        { x: -hand * 13, z: 33, slopeWeight: 0.9, width: std, slopeZone: 'hairpin', hasKerb: true, lowOuter: recipe.difficulty >= 4 },
        { x: -hand * 12, z: 45, slopeWeight: 0.95, width: std, slopeZone: 'hairpin', hasKerb: true },
        // Crest onto Long Steep Backstraight along -hand flank
        { x: -hand * 22, z: 51, slopeWeight: 1.05, width: std, slopeZone: 'banked_sweeper', hasKerb: true },
        { x: -hand * 29, z: 38, slopeWeight: 1.4, width: std, slopeZone: 'steep_straight', hasKerb: false },
        { x: -hand * 28, z: 12, slopeWeight: 1.5, width: std, slopeZone: 'steep_straight', hasKerb: false },
        { x: -hand * 25, z: -14, slopeWeight: 1.45, width: 3.7, slopeZone: 'steep_straight', hasKerb: false },
        ...tail,
      ];

    case 'street_chicanes_90':
      return [
        { x: 0, z: 0, slopeWeight: 0.9, width: 4.6, slopeZone: 'grid_launch', hasKerb: false },
        { x: 0, z: 7, slopeWeight: 0.95, width: 4.5, slopeZone: 'grid_launch', hasKerb: false },
        { x: 0, z: 14, slopeWeight: 1.1, width: 4.3, slopeZone: 'steep_straight', hasKerb: false },
        // 90° Right turn onto boulevard
        { x: hand * 6, z: 22, slopeWeight: 0.95, width: tight + 0.4, slopeZone: 's_chicane', hasKerb: true },
        { x: hand * 16, z: 23, slopeWeight: 1.15, width: tight + 0.4, slopeZone: 'steep_straight', hasKerb: false },
        { x: hand * 26, z: 24, slopeWeight: 1.0, width: tight + 0.4, slopeZone: 'tactical_gentle', hasKerb: true },
        // 90° Left heading North
        { x: hand * 30, z: 30, slopeWeight: 0.9, width: tight + 0.35, slopeZone: 'hairpin', hasKerb: true, lowOuter: recipe.difficulty >= 3 },
        { x: hand * 30, z: 42, slopeWeight: 1.1, width: tight + 0.35, slopeZone: 'steep_straight', hasKerb: false },
        { x: hand * 27, z: 49, slopeWeight: 0.9, width: tight + 0.35, slopeZone: 'hairpin', hasKerb: true },
        // 90° Technical Chicane West
        { x: hand * 17, z: 51, slopeWeight: 0.95, width: tight + 0.3, slopeZone: 's_chicane', hasKerb: true },
        { x: hand * 6, z: 49, slopeWeight: 1.0, width: tight + 0.3, slopeZone: 'tactical_gentle', hasKerb: true },
        { x: 0, z: 41, slopeWeight: 0.95, width: tight + 0.3, slopeZone: 's_chicane', hasKerb: true },
        { x: -hand * 12, z: 40, slopeWeight: 1.0, width: tight + 0.3, slopeZone: 's_chicane', hasKerb: true },
        { x: -hand * 24, z: 41, slopeWeight: 0.95, width: tight + 0.35, slopeZone: 'tactical_gentle', hasKerb: true },
        // 90° Left down Harbor Straight + final 90° Chicane
        { x: -hand * 29, z: 34, slopeWeight: 1.15, width: tight + 0.4, slopeZone: 'steep_straight', hasKerb: false },
        { x: -hand * 29, z: 10, slopeWeight: 1.3, width: tight + 0.4, slopeZone: 'steep_straight', hasKerb: false },
        { x: -hand * 28, z: -12, slopeWeight: 1.05, width: tight + 0.35, slopeZone: 's_chicane', hasKerb: true, lowOuter: recipe.difficulty >= 4 },
        { x: -hand * 18, z: -21, slopeWeight: 0.95, width: tight + 0.35, slopeZone: 's_chicane', hasKerb: true },
        { x: -hand * 18, z: -34, slopeWeight: 1.0, width: 3.5, slopeZone: 'recovery_chute', hasKerb: false },
        ...tail,
      ];

    case 'split_twin_canyon':
      return [
        { x: 0, z: 0, slopeWeight: 0.9, width: 4.6, slopeZone: 'grid_launch', hasKerb: false },
        { x: 0, z: 7, slopeWeight: 0.95, width: 4.5, slopeZone: 'grid_launch', hasKerb: false },
        { x: 0, z: 14, slopeWeight: 1.05, width: 4.5, slopeZone: 'steep_straight', hasKerb: false },
        // Split Canyon 1
        { x: hand * 6, z: 24, slopeWeight: 1.1, width: wide, slopeZone: 'split_path', hasKerb: true, isSplitPath: true },
        { x: hand * 13, z: 34, slopeWeight: 1.1, width: wide, slopeZone: 'split_path', hasKerb: true, isSplitPath: true },
        { x: hand * 18, z: 45, slopeWeight: 1.05, width: 4.3, slopeZone: 'banked_sweeper', hasKerb: true },
        // High canyon ridge curve
        { x: hand * 8, z: 52, slopeWeight: 0.95, width: std, slopeZone: 'hairpin', hasKerb: true, lowOuter: recipe.difficulty >= 3 },
        { x: -hand * 10, z: 51, slopeWeight: 0.95, width: std, slopeZone: 'banked_sweeper', hasKerb: true },
        { x: -hand * 22, z: 40, slopeWeight: 1.05, width: std, slopeZone: 'tactical_gentle', hasKerb: true },
        { x: -hand * 26, z: 25, slopeWeight: 1.05, width: 4.4, slopeZone: 'tactical_gentle', hasKerb: true },
        // Split Canyon 2
        { x: -hand * 26, z: 9, slopeWeight: 1.15, width: wide, slopeZone: 'split_path', hasKerb: true, isSplitPath: true },
        { x: -hand * 26, z: -7, slopeWeight: 1.15, width: wide, slopeZone: 'split_path', hasKerb: true, isSplitPath: true },
        // Return chute
        { x: -hand * 23, z: -25, slopeWeight: 1.1, width: 3.9, slopeZone: 'steep_straight', hasKerb: false },
        ...tail,
      ];

    case 'staircase_sweeper':
      return [
        { x: 0, z: 0, slopeWeight: 0.9, width: 4.6, slopeZone: 'grid_launch', hasKerb: false },
        { x: 0, z: 7, slopeWeight: 1.1, width: 4.5, slopeZone: 'grid_launch', hasKerb: false },
        { x: 0, z: 14, slopeWeight: 1.6, width: 4.3, slopeZone: 'steep_straight', hasKerb: false },
        // Staircase Drop 1 -> Shelf 1 -> Drop 2 -> Shelf 2
        { x: hand * 8, z: 24, slopeWeight: 1.65, width: std, slopeZone: 'steep_straight', hasKerb: false },
        { x: hand * 17, z: 32, slopeWeight: 0.55, width: std, slopeZone: 'tactical_gentle', hasKerb: true },
        { x: hand * 24, z: 42, slopeWeight: 1.65, width: std, slopeZone: 'steep_straight', hasKerb: false },
        { x: hand * 16, z: 50, slopeWeight: 0.6, width: std + 0.2, slopeZone: 'tactical_gentle', hasKerb: true },
        // Banked Parabolic Sweeper Bowl
        { x: hand * 3, z: 54, slopeWeight: 0.95, width: 4.2, slopeZone: 'banked_sweeper', hasKerb: true, bankBoost: 3 },
        { x: -hand * 12, z: 52, slopeWeight: 0.95, width: 4.2, slopeZone: 'banked_sweeper', hasKerb: true, bankBoost: 3, lowOuter: recipe.difficulty >= 3 },
        { x: -hand * 24, z: 41, slopeWeight: 1.0, width: 4.1, slopeZone: 'banked_sweeper', hasKerb: true, bankBoost: 3 },
        { x: -hand * 29, z: 25, slopeWeight: 1.05, width: std, slopeZone: 'banked_sweeper', hasKerb: true },
        // Final Staircase Drop 3 -> Shelf -> Drop 4
        { x: -hand * 28, z: 8, slopeWeight: 1.65, width: std, slopeZone: 'steep_straight', hasKerb: false },
        { x: -hand * 24, z: -10, slopeWeight: 0.6, width: 3.7, slopeZone: 'tactical_gentle', hasKerb: true },
        { x: -hand * 20, z: -28, slopeWeight: 1.55, width: 3.6, slopeZone: 'steep_straight', hasKerb: false },
        ...tail,
      ];

    case 'pinball_chicane_arena':
      return [
        { x: 0, z: 0, slopeWeight: 0.9, width: 4.6, slopeZone: 'grid_launch', hasKerb: false },
        { x: 0, z: 7, slopeWeight: 0.95, width: 4.5, slopeZone: 'grid_launch', hasKerb: false },
        { x: 0, z: 14, slopeWeight: 1.05, width: 4.3, slopeZone: 'steep_straight', hasKerb: false },
        // Entry zigzag (smooth sweeping chicanes)
        { x: hand * 9, z: 23, slopeWeight: 1.0, width: std + 0.1, slopeZone: 's_chicane', hasKerb: true },
        { x: hand * 5, z: 33, slopeWeight: 1.0, width: std + 0.1, slopeZone: 's_chicane', hasKerb: true },
        { x: hand * 16, z: 42, slopeWeight: 1.0, width: std + 0.2, slopeZone: 's_chicane', hasKerb: true },
        // Broad Pinball Arena plateau
        { x: hand * 11, z: 51, slopeWeight: 0.9, width: wide, slopeZone: 'tactical_gentle', hasKerb: true },
        { x: -hand * 4, z: 53, slopeWeight: 0.9, width: wide, slopeZone: 'tactical_gentle', hasKerb: true },
        { x: -hand * 18, z: 46, slopeWeight: 0.95, width: wide - 0.1, slopeZone: 'banked_sweeper', hasKerb: true, lowOuter: recipe.difficulty >= 4 },
        // Exit zigzag down -hand canyon
        { x: -hand * 26, z: 33, slopeWeight: 1.05, width: std + 0.1, slopeZone: 's_chicane', hasKerb: true },
        { x: -hand * 17, z: 19, slopeWeight: 1.05, width: std, slopeZone: 's_chicane', hasKerb: true },
        { x: -hand * 28, z: 4, slopeWeight: 1.05, width: std + 0.1, slopeZone: 's_chicane', hasKerb: true, lowOuter: recipe.difficulty >= 3 },
        { x: -hand * 19, z: -13, slopeWeight: 1.05, width: std, slopeZone: 's_chicane', hasKerb: true },
        { x: -hand * 21, z: -31, slopeWeight: 1.05, width: 3.7, slopeZone: 'recovery_chute', hasKerb: false },
        ...tail,
      ];

    case 'asymmetric_gp':
      return [
        { x: 0, z: 0, slopeWeight: 0.9, width: 4.6, slopeZone: 'grid_launch', hasKerb: false },
        { x: 0, z: 7, slopeWeight: 0.95, width: 4.5, slopeZone: 'grid_launch', hasKerb: false },
        { x: 0, z: 14, slopeWeight: 1.1, width: 4.3, slopeZone: 'steep_straight', hasKerb: false },
        // Maggotts-Becketts flowing esses
        { x: hand * 9, z: 25, slopeWeight: 1.05, width: std + 0.1, slopeZone: 's_chicane', hasKerb: true },
        { x: hand * 19, z: 34, slopeWeight: 1.0, width: std + 0.1, slopeZone: 's_chicane', hasKerb: true },
        { x: hand * 14, z: 44, slopeWeight: 1.0, width: std + 0.1, slopeZone: 's_chicane', hasKerb: true },
        { x: hand * 22, z: 53, slopeWeight: 0.95, width: std + 0.2, slopeZone: 'banked_sweeper', hasKerb: true, lowOuter: recipe.difficulty >= 3 && recipe.globalRound < 69 },
        // Far Spoon sweeper
        { x: hand * 11, z: 58, slopeWeight: 0.95, width: 4.2, slopeZone: 'banked_sweeper', hasKerb: true },
        { x: -hand * 5, z: 57, slopeWeight: 0.95, width: 4.2, slopeZone: 'banked_sweeper', hasKerb: true },
        { x: -hand * 16, z: 47, slopeWeight: 1.0, width: std + 0.1, slopeZone: 'hairpin', hasKerb: true },
        // Infield stadium hook
        { x: -hand * 12, z: 34, slopeWeight: 1.0, width: std, slopeZone: 'hairpin', hasKerb: true },
        { x: -hand * 22, z: 24, slopeWeight: 1.0, width: std + 0.1, slopeZone: 'tactical_gentle', hasKerb: true },
        { x: -hand * 30, z: 12, slopeWeight: 1.1, width: std + 0.1, slopeZone: 'banked_sweeper', hasKerb: true, lowOuter: recipe.difficulty >= 4 && recipe.globalRound < 69 },
        // Parabolica high-speed return
        { x: -hand * 28, z: -8, slopeWeight: 1.3, width: std, slopeZone: 'steep_straight', hasKerb: false },
        { x: -hand * 22, z: -28, slopeWeight: 1.25, width: 3.8, slopeZone: 'steep_straight', hasKerb: false },
        ...tail,
      ];
  }
}

export function buildArchetypePlanNodes(
  recipe: ArchetypeRecipeView,
  zEntry: number,
): PlanNode[] {
  const hand = recipe.handedness;
  const raw = generateArchetypeWaypoints(recipe, zEntry, hand);
  const morph = buildWaypointMorph(recipe);
  const n = raw.length;

  // Preserve collinear start straight (idx 0..2) and final conveyor approach (last 6)
  const morphed = raw.map((wp, idx) => {
    if (idx <= 2 || idx >= n - 6) {
      return wp;
    }
    const jitter = Math.sin(morph.phase + idx * 1.15) * 0.65;
    const scaledZ = wp.z > 14 ? 14 + (wp.z - 14) * morph.scaleZ : wp.z;
    return {
      ...wp,
      x: wp.x * morph.scaleX + jitter,
      z: scaledZ,
    };
  });

  // Compute raw inward banking & marble-height guardrails from consecutive waypoint turn angles
  const rawBank = new Array<number>(n).fill(0);
  const leftHeights = new Array<number>(n).fill(STANDARD_GUARDRAIL_HEIGHT);
  const rightHeights = new Array<number>(n).fill(STANDARD_GUARDRAIL_HEIGHT);

  for (let i = 0; i < n; i += 1) {
    const curr = morphed[i]!;
    const prev = morphed[Math.max(0, i - 1)]!;
    const next = morphed[Math.min(n - 1, i + 1)]!;

    const dx1 = curr.x - prev.x;
    const dz1 = curr.z - prev.z;
    const dx2 = next.x - curr.x;
    const dz2 = next.z - curr.z;
    const len1 = Math.hypot(dx1, dz1) || 1;
    const len2 = Math.hypot(dx2, dz2) || 1;

    const crossY = (dx1 * dz2 - dz1 * dx2) / (len1 * len2);
    const dot = Math.max(-1, Math.min(1, (dx1 * dx2 + dz1 * dz2) / (len1 * len2)));
    const turnAngleDeg = (Math.acos(dot) * 180) / Math.PI;

    if (i >= 3 && i <= n - 3 && turnAngleDeg > 6) {
      const mag = Math.min(15, turnAngleDeg * 0.28 + (curr.bankBoost ?? 0));
      rawBank[i] = Math.sign(crossY) * mag;
    }

    const allowLowOuter =
      curr.lowOuter &&
      i >= 5 &&
      i <= n - 8 &&
      !(recipe.globalRound >= 69 && i <= 6);

    if (allowLowOuter && Math.abs(crossY) > 0.08) {
      if (crossY > 0) {
        leftHeights[i] = LOW_RISK_GUARDRAIL_HEIGHT;
      } else {
        rightHeights[i] = LOW_RISK_GUARDRAIL_HEIGHT;
      }
    }
  }

  // 3-point smooth banking so roadbed quads never corkscrew
  const nodes: PlanNode[] = [];
  for (let i = 0; i < n; i += 1) {
    const curr = morphed[i]!;
    const smoothedBank =
      i <= 2 || i >= n - 2
        ? 0
        : 0.25 * rawBank[i - 1]! + 0.5 * rawBank[i]! + 0.25 * rawBank[i + 1]!;

    nodes.push({
      x: curr.x,
      z: curr.z,
      slopeWeight: curr.slopeWeight,
      width: curr.width,
      bankAngleDeg: smoothedBank,
      guardrailLeftHeight: leftHeights[i]!,
      guardrailRightHeight: rightHeights[i]!,
      slopeZone: curr.slopeZone,
      hasKerb: curr.hasKerb,
      isSplitPath: Boolean(curr.isSplitPath),
    });
  }

  return nodes;
}
