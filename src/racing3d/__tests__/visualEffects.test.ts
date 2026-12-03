// @vitest-environment node
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { VISUAL_FX_TUNING } from '../physicsTuning';
import type { MarbleTransformSnapshot } from '../raceController';
import { createRaceVisualEffects } from '../visualEffects';

function makeTransform(
  code: string,
  pos: readonly [number, number, number],
  vel: readonly [number, number, number],
  sampleT = 0.35,
  status: MarbleTransformSnapshot['status'] = 'racing',
): MarbleTransformSnapshot {
  return {
    code,
    position: pos,
    quaternion: [0, 0, 0, 1],
    velocity: vel,
    sampleT,
    status,
    isStuck: false,
  };
}

describe('Sprint 14 — 3D Visual FX System (Pooled Sparks & High-Speed Trails)', () => {
  it('uses fixed-size spark object pooling without reallocating buffers and decays cleanly to zero', () => {
    const fx = createRaceVisualEffects({
      participants: [
        { code: 'IDN', primaryColor: '#DC2626', secondaryColor: '#FFFFFF' },
        { code: 'JPN', primaryColor: '#FFFFFF', secondaryColor: '#DC2626' },
      ],
      sparkPoolSize: 32,
      trailSegments: 10,
    });

    const points = fx.group.getObjectByName('collision-sparks-pool') as THREE.Points;
    expect(points).toBeInstanceOf(THREE.Points);
    const posAttr = points.geometry.getAttribute('position') as THREE.BufferAttribute;
    const colAttr = points.geometry.getAttribute('color') as THREE.BufferAttribute;
    const initialPosArray = posAttr.array;
    const initialColArray = colAttr.array;
    expect(posAttr.count).toBe(32);

    // Sub-threshold impact emits zero sparks
    expect(fx.emitImpactSparks([0, 2, 0], VISUAL_FX_TUNING.sparkImpactDvMin - 0.5)).toBe(0);
    expect(fx.getStats().activeSparkCount).toBe(0);
    expect(points.visible).toBe(false);

    // Flood pool with 10 high-energy impacts -> activeSparkCount stays capped at sparkPoolSize (32)
    for (let i = 0; i < 10; i += 1) {
      const emitted = fx.emitImpactSparks([i, 5, 0], 11.5, '#DC2626');
      expect(emitted).toBeGreaterThanOrEqual(VISUAL_FX_TUNING.sparksPerImpactMin);
    }

    const statsPeak = fx.getStats();
    expect(statsPeak.sparkPoolSize).toBe(32);
    expect(statsPeak.activeSparkCount).toBeLessThanOrEqual(32);
    expect(statsPeak.activeSparkCount).toBeGreaterThan(0);
    expect(points.visible).toBe(true);

    // Exact same TypedArray buffers (zero GC reallocation)
    expect(posAttr.array).toBe(initialPosArray);
    expect(colAttr.array).toBe(initialColArray);

    // Advance past max spark lifetime -> all pooled sparks return to inactive & park cleanly
    for (let s = 0; s < 60; s += 1) {
      fx.update(1 / 60, [], null, true);
    }
    expect(fx.getStats().activeSparkCount).toBe(0);
    expect(points.visible).toBe(false);

    fx.dispose();
  });

  it('activates trails only above speed threshold or for Fastest Lap holder and resets on teleport', () => {
    const fx = createRaceVisualEffects({
      participants: [
        { code: 'IDN', primaryColor: '#DC2626', secondaryColor: '#FFFFFF' },
        { code: 'JPN', primaryColor: '#FFFFFF', secondaryColor: '#DC2626' },
      ],
      trailSegments: 8,
    });

    const trailsMesh = fx.group.getObjectByName('marble-trails-pool') as THREE.Mesh;
    expect(trailsMesh).toBeInstanceOf(THREE.Mesh);
    expect(fx.group.children.length).toBe(2);

    const trailPosAttr = trailsMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const trailColAttr = trailsMesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    const initialTrailPosArray = trailPosAttr.array;
    const initialTrailColArray = trailColAttr.array;

    // Both moving slowly (3 m/s) -> trails stay hidden
    for (let i = 0; i < 6; i += 1) {
      fx.update(
        0.02,
        [
          makeTransform('IDN', [0, 5, i * 0.06], [0, 0, 3.0]),
          makeTransform('JPN', [1, 5, i * 0.06], [0, 0, 3.0]),
        ],
        null,
        true,
      );
    }
    expect(fx.getStats().activeTrailCount).toBe(0);
    expect(fx.getStats().activeDrawCalls).toBe(0);
    expect(fx.isTrailActive('IDN')).toBe(false);
    expect(fx.isTrailActive('JPN')).toBe(false);
    expect(trailsMesh.visible).toBe(false);

    // IDN hits high speed (14 m/s > threshold), JPN holds Fastest Lap at moderate speed (6 m/s)
    for (let i = 0; i < 6; i += 1) {
      fx.update(
        0.02,
        [
          makeTransform('IDN', [0, 5, 1 + i * 0.28], [0, 0, 14.0]),
          makeTransform('JPN', [1, 5, 1 + i * 0.12], [0, 0, 6.0]),
        ],
        'JPN',
        true,
      );
    }
    expect(fx.getStats().activeTrailCount).toBe(2);
    expect(fx.getStats().activeDrawCalls).toBe(1);
    expect(fx.getStats().maxDrawCalls).toBe(2);
    expect(fx.isTrailActive('IDN')).toBe(true);
    expect(fx.isTrailActive('JPN')).toBe(true);
    expect(trailsMesh.visible).toBe(true);
    expect(trailPosAttr.array).toBe(initialTrailPosArray);
    expect(trailColAttr.array).toBe(initialTrailColArray);

    for (let k = 0; k < trailPosAttr.count; k += 1) {
      expect(Number.isFinite(trailPosAttr.getX(k))).toBe(true);
      expect(Number.isFinite(trailPosAttr.getY(k))).toBe(true);
      expect(Number.isFinite(trailPosAttr.getZ(k))).toBe(true);
    }

    // Large teleport jump resets IDN trail cleanly without stretched vertices while JPN stays active
    fx.update(
      0.02,
      [
        makeTransform('IDN', [0, 35, -4], [0, 0, 14.0]),
        makeTransform('JPN', [1, 5, 2.0], [0, 0, 6.0]),
      ],
      'JPN',
      true,
    );
    expect(fx.isTrailActive('IDN')).toBe(false);
    expect(fx.isTrailActive('JPN')).toBe(true);

    fx.reset();
    expect(fx.getStats().activeTrailCount).toBe(0);
    expect(trailsMesh.visible).toBe(false);
    fx.dispose();
  });

  it('disposes all BufferGeometries and Materials cleanly and handles post-dispose calls safely', () => {
    const geoDisposeSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const matDisposeSpy = vi.spyOn(THREE.Material.prototype, 'dispose');

    try {
      const fx = createRaceVisualEffects({
        participants: [
          { code: 'IDN', primaryColor: '#DC2626', secondaryColor: '#FFFFFF' },
          { code: 'BRA', primaryColor: '#16A34A', secondaryColor: '#FACC15' },
          { code: 'AUS', primaryColor: '#1D4ED8', secondaryColor: '#FACC15' },
        ],
      });

      fx.emitImpactSparks([0, 2, 0], 9.0);
      fx.update(0.02, [makeTransform('IDN', [0, 2, 1], [0, 0, 15])], 'IDN', true);

      fx.dispose();
      // Second dispose must be idempotent
      fx.dispose();

      // 1 pooled spark geometry + 1 batched trail geometry = 2; 1 spark material + 1 batched trail material = 2
      expect(geoDisposeSpy).toHaveBeenCalledTimes(2);
      expect(matDisposeSpy).toHaveBeenCalledTimes(2);
      expect(fx.getStats().disposed).toBe(true);
      expect(fx.getStats().activeSparkCount).toBe(0);
      expect(fx.getStats().activeTrailCount).toBe(0);
      expect(fx.getStats().activeDrawCalls).toBe(0);

      // Post-dispose calls are safe no-ops
      expect(fx.emitImpactSparks([0, 0, 0], 10)).toBe(0);
      expect(() => fx.update(0.02, [], null, true)).not.toThrow();
      expect(() => fx.reset()).not.toThrow();
    } finally {
      geoDisposeSpy.mockRestore();
      matDisposeSpy.mockRestore();
    }
  });
});
