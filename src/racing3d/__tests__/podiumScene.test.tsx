// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorldChampionPodium } from '../../components/WorldChampionPodium';
import type { GroupStanding } from '../../types/tournament';
import { buildPodiumStageGroup, type PodiumWinnerEntry } from '../podiumScene';

const SAMPLE_WINNERS: readonly PodiumWinnerEntry[] = [
  {
    rank: 1,
    countryCode: 'IDN',
    countryName: 'Indonesia',
    racerName: 'Raka Putra',
    flagColors: ['#DC2626', '#FFFFFF'],
    marblePattern: 'split',
    points: 245,
  },
  {
    rank: 2,
    countryCode: 'JPN',
    countryName: 'Japan',
    racerName: 'Haruto Sato',
    flagColors: ['#FFFFFF', '#DC2626'],
    marblePattern: 'band',
    points: 218,
  },
  {
    rank: 3,
    countryCode: 'BRA',
    countryName: 'Brazil',
    racerName: 'Lucas Silva',
    flagColors: ['#16A34A', '#FACC15', '#1D4ED8'],
    marblePattern: 'tri',
    points: 196,
  },
];

describe('Sprint 14 — 3D World Champion Podium Ceremony & Fallback', () => {
  afterEach(() => {
    cleanup();
  });

  it('builds 3D MotoGP podium stage (#1 tallest gold, #2 silver, #3 bronze), 3 marbles, fireworks & confetti, and disposes cleanly', () => {
    const geoSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const matSpy = vi.spyOn(THREE.Material.prototype, 'dispose');
    const instancedSpy = vi.spyOn(THREE.InstancedMesh.prototype, 'dispose');
    const lightSpy = vi.spyOn(THREE.Light.prototype, 'dispose');

    try {
      const stage = buildPodiumStageGroup(SAMPLE_WINNERS);

      expect(stage.podiumTopYByRank[1]).toBeGreaterThan(stage.podiumTopYByRank[2]);
      expect(stage.podiumTopYByRank[2]).toBeGreaterThan(stage.podiumTopYByRank[3]);
      expect(stage.marbleMeshes).toHaveLength(3);
      expect(stage.marbleMeshes[0]!.position.y).toBeGreaterThan(stage.marbleMeshes[1]!.position.y);
      expect(stage.marbleMeshes[1]!.position.y).toBeGreaterThan(stage.marbleMeshes[2]!.position.y);

      const fireworks = stage.group.getObjectByName('podium-fireworks') as THREE.Points;
      const confetti = stage.group.getObjectByName('podium-confetti') as THREE.InstancedMesh;
      expect(fireworks).toBeInstanceOf(THREE.Points);
      expect(confetti).toBeInstanceOf(THREE.InstancedMesh);

      // Run several animation frames and verify all positions stay finite
      for (let i = 1; i <= 15; i += 1) {
        stage.update(1 / 60, i / 60);
      }
      const fwPos = fireworks.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let k = 0; k < fwPos.count; k += 1) {
        expect(Number.isFinite(fwPos.getX(k))).toBe(true);
        expect(Number.isFinite(fwPos.getY(k))).toBe(true);
        expect(Number.isFinite(fwPos.getZ(k))).toBe(true);
      }

      stage.dispose();
      expect(instancedSpy).toHaveBeenCalledTimes(1);
      expect(lightSpy).toHaveBeenCalledTimes(4);
      expect(geoSpy.mock.calls.length).toBeGreaterThanOrEqual(12);
      expect(matSpy.mock.calls.length).toBeGreaterThanOrEqual(12);
    } finally {
      geoSpy.mockRestore();
      matSpy.mockRestore();
      instancedSpy.mockRestore();
      lightSpy.mockRestore();
    }
  });

  it('renders WorldChampionPodium cleanly with headless/no-WebGL fallback stage and all 3 podium cards', () => {
    const standing: GroupStanding = {
      groupId: 'world-championship',
      stage: 'world_championship',
      label: 'World Championship',
      participantCodes: ['IDN', 'JPN', 'BRA'],
      completedRaces: 12,
      totalRaces: 12,
      rows: [
        {
          countryCode: 'IDN',
          rank: 1,
          points: 245,
          racesCompleted: 12,
          wins: 5,
          podiums: 9,
          fastestLaps: 4,
          dnfCount: 0,
          bestFinish: 1,
        },
        {
          countryCode: 'JPN',
          rank: 2,
          points: 218,
          racesCompleted: 12,
          wins: 3,
          podiums: 8,
          fastestLaps: 2,
          dnfCount: 0,
          bestFinish: 1,
        },
        {
          countryCode: 'BRA',
          rank: 3,
          points: 196,
          racesCompleted: 12,
          wins: 2,
          podiums: 7,
          fastestLaps: 1,
          dnfCount: 1,
          bestFinish: 2,
        },
      ],
    };

    render(
      <WorldChampionPodium
        worldChampionshipStanding={standing}
        championCode="IDN"
        racerRoster={{ IDN: 'Raka Putra', JPN: 'Haruto Sato', BRA: 'Lucas Silva' }}
      />,
    );

    expect(screen.getByRole('region', { name: 'World Champion Podium' })).toBeInTheDocument();
    expect(screen.getByTestId('podium-3d-viewport')).toBeInTheDocument();
    expect(screen.getByTestId('podium-fallback-stage')).toBeInTheDocument();
    expect(screen.getByRole('article', { name: /Podium #1: Indonesia/i })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: /Podium #2: Japan/i })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: /Podium #3: Brazil/i })).toBeInTheDocument();
  });
});
