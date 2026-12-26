import { describe, expect, it } from 'vitest';
import type { DerivedStats } from '../../src/core/types';
import { deriveStats, gripPenalty, loadState, magicLoad, overloadMultipliers, recoilPeakDeg, recoilPerShotDeg } from '../../src/stats/formulas';
import { CASES, derive, registry, testRegistry } from './helpers';

/** 05 §5.1: 0.1 % relative tolerance; the tables are also rounded to their last digit. */
function near(actual: number, expected: number, decimals: number): void {
  const tolerance = Math.max(Math.abs(expected) * 1e-3, 0.5 * 10 ** -decimals) + 1e-9;
  expect(Math.abs(actual - expected), `${actual} vs ${expected}`).toBeLessThanOrEqual(tolerance);
}

const MOBILITY: [string, number, number, number, number, number, number][] = [
  ['TC-A', 96.0, 1.8051, 58.737, 18.062, 114.973, 85.17],
  ['TC-B', 104.0, 3.2345, 85.669, 32.365, 104.982, 137.07],
  ['TC-C', 105.6, 3.1855, 85.018, 31.875, 103.866, 136.03],
  ['TC-D', 93.0, 2.3018, 73.196, 23.032, 105.455, 109.79],
  ['TC-E', 97.5, 3.0842, 83.831, 30.862, 104.838, 129.94],
  ['TC-F', 109.0, 2.6653, 78.269, 26.147, 78.49, 121.32],
  ['TC-G', 95.0, 3.0581, 83.838, 30.6, 104.811, 129.95],
  ['TC-H', 109.0, 2.6653, 78.269, 26.67, 98.728, 121.32],
  ['TC-I', 166.0, 1.0439, 44.667, 10.446, 70.527, 64.77],
  ['TC-J', 127.5, 1.679, 62.513, 16.8, 84.557, 93.77],
];

const HANDLING: [string, number, number, number, number, number, number, number, number][] = [
  // case, magicLoad, mpCostMul, shieldDecayMul, mpRegenPerSec, blockMpPerDamage, gripPenalty, recoilPeakDeg, spreadDeg
  ['TC-A', 0.3637, 1, 1, 8, 0.3125, 1, 2.098, 0.55],
  ['TC-B', 0.9094, 1, 1, 8, 0.3125, 1, 2.016, 0.55],
  ['TC-C', 1.6167, 2.3053, 0.5747, 3.1125, 2.175, 1, 2.0, 0.55],
  ['TC-D', 0.7055, 1, 1, 5, 0.5556, 1, 4.162, 0.08],
  ['TC-E', 1.067, 1.105, 0.9256, 4.8325, 0.6002, 1, 4.064, 0.08],
  ['TC-F', 0.7188, 1, 1, 8, 0.3125, 1.1333, 7.558, 1.1475],
  ['TC-G', 0.8407, 1, 1, 6, 0.5, 1, 1.272, 0.75],
  ['TC-H', 0.8407, 1, 1, 6, 0.5, 1, 2.43, 0.7762],
  ['TC-I', 0.3637, 1, 1, 8, 0.3125, 3, 12, 2.43],
  ['TC-J', 0.7055, 1, 1, 5, 0.5556, 1.9333, 9.63, 0.232],
];

describe('golden loadouts (05 §5.3)', () => {
  it.each(MOBILITY)('%s mobility', (name, mass, twr, vmax, accel, turn, boost) => {
    const d = derive(CASES[name]!);
    near(d.totalMassKg, mass, 1);
    near(d.twr, twr, 4);
    near(d.maxSpeedMps, vmax, 3);
    near(d.accelMps2, accel, 3);
    near(d.turnRateDegPerSec, turn, 3);
    near(d.boostSpeedMps, boost, 2);
  });

  it.each(HANDLING)('%s magic, grip, recoil, spread', (name, load, kmp, ksh, rmp, bmp, grip, peak, spread) => {
    const d = derive(CASES[name]!);
    near(d.magicLoad, load, 4);
    near(d.mpCostMul, kmp, 4);
    near(d.shieldDecayMul, ksh, 4);
    near(d.mpRegenPerSec, rmp, 4);
    near(d.blockMpPerDamage, bmp, 4);
    near(d.gripPenalty, grip, 4);
    near(d.recoilPeakDeg, peak, 3);
    near(d.spreadDeg, spread, 4);
  });

  it.each([
    ['output_amplifier', 104, 3.2345, 90.8093, 1.0458, 1.0708, 7.8169, 0.2637],
    ['magic_circuit', 104, 3.0728, 83.5, 0.773, 1, 8.8, 0.3125],
    ['engine_tuning', 105.5, 3.6668, 91.2145, 0.9094, 1, 8, 0.3125],
  ] as const)('TC-B with %s level 5', (id, mass, twr, vmax, load, kmp, rmp, bmp) => {
    const d = derive(CASES['TC-B']!, { [id]: 5 });
    near(d.totalMassKg, mass, 4);
    near(d.twr, twr, 4);
    near(d.maxSpeedMps, vmax, 4);
    near(d.magicLoad, load, 4);
    near(d.mpCostMul, kmp, 4);
    near(d.mpRegenPerSec, rmp, 4);
    near(d.blockMpPerDamage, bmp, 4);
  });
});

describe('properties', () => {
  const weaponsFor = (slot: 'main' | 'secondary') => testRegistry.weapons.filter((w) => w.slots.includes(slot));

  it('P-01: every combination gives finite, positive results', () => {
    const levelSets = [0, 5].map((level) => Object.fromEntries(testRegistry.upgrades.map((u) => [u.id, level])));
    let count = 0;
    const bad: string[] = [];
    for (const character of testRegistry.characters)
      for (const striker of testRegistry.strikers)
        for (const main of weaponsFor('main'))
          for (const dualWield of main.dualWieldable ? [false, true] : [false])
            for (const secondary of [null, ...weaponsFor('secondary')])
              for (const levels of levelSets) {
                const d = deriveStats({
                  tuning: testRegistry.tuning, character, striker, main, dualWield, secondary,
                  upgrades: testRegistry.upgrades, strikerLevels: levels, mainLevels: levels, secondaryLevels: levels,
                });
                count++;
                const finite = Object.values(d).every((v) => typeof v !== 'number' || Number.isFinite(v));
                if (!finite || !(d.maxSpeedMps > 0 && d.accelMps2 > 0 && d.turnRateDegPerSec > 0 && d.mpRegenPerSec > 0)) {
                  bad.push(`${character.id}/${striker.id}/${main.id}`);
                }
              }
    expect(count).toBeGreaterThan(1000);
    expect(bad).toEqual([]);
  });

  it('P-03: heavier main weapon never improves speed, acceleration or turn', () => {
    const base = registry.weapon('type99_2_2_kai');
    const at = (massKg: number): DerivedStats =>
      deriveStats({
        tuning: registry.tuning, character: registry.characters[0]!, striker: registry.striker('a6m3a_zero22ko'),
        main: { ...base, massKg }, dualWield: false, secondary: null, upgrades: registry.upgrades,
      });
    const f = registry.tuning.flight;
    let previous = at(5);
    for (let mass = 6; mass <= 80; mass++) {
      const next = at(mass);
      for (const key of ['maxSpeedMps', 'accelMps2', 'turnRateDegPerSec'] as const) {
        expect(next[key]).toBeLessThanOrEqual(previous[key]);
      }
      expect(next.accelMps2).toBeLessThan(previous.accelMps2);
      const speedFactor = next.massRatio ** f.speedExp;
      if (speedFactor > f.speedFactorMin && previous.massRatio ** f.speedExp < f.speedFactorMax) {
        expect(next.maxSpeedMps).toBeLessThan(previous.maxSpeedMps);
      }
      const turnFactor = next.handlingRatio ** f.turnExp;
      if (turnFactor > f.turnFactorMin && previous.handlingRatio ** f.turnExp < f.turnFactorMax) {
        expect(next.turnRateDegPerSec).toBeLessThan(previous.turnRateDegPerSec);
      }
      previous = next;
    }
  });

  it('P-05: strength reduces dual penalties but not speed or acceleration', () => {
    const at = (strengthOffset: number) =>
      deriveStats({
        tuning: registry.tuning, character: { ...registry.characters[0]!, strengthOffset },
        striker: registry.striker('fw190d9'), main: registry.weapon('mg42'), dualWield: true,
        secondary: null, upgrades: registry.upgrades,
      });
    let previous = at(0);
    for (let i = 1; i <= 20; i++) {
      const next = at(i / 20);
      expect(next.recoilPerShotDeg).toBeLessThanOrEqual(previous.recoilPerShotDeg);
      expect(next.spreadDeg).toBeLessThanOrEqual(previous.spreadDeg);
      expect(next.turnRateDegPerSec).toBeGreaterThanOrEqual(previous.turnRateDegPerSec);
      expect(next.maxSpeedMps).toBe(previous.maxSpeedMps);
      expect(next.accelMps2).toBe(previous.accelMps2);
      previous = next;
    }
  });

  it('P-07: zero inputs stay finite', () => {
    const t = registry.tuning;
    const values = [
      magicLoad(t, 80, 3.5, 1, 0, 0),
      ...Object.values(overloadMultipliers(t, 3)),
      gripPenalty(t, 0, 0),
      recoilPerShotDeg(t, 1, 0, true, 0, 1),
      recoilPeakDeg(t, 0, 0),
    ];
    for (const v of values) expect(Number.isFinite(v)).toBe(true);
    expect(loadState(t, 1)).toBe('WARNING');
  });
});
