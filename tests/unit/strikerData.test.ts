import { describe, expect, it } from 'vitest';
import { createSimulation } from '../../src/app/simulation';
import { EventBus } from '../../src/core/eventBus';
import type { StrikerData } from '../../src/core/types';
import { derive, registry } from './helpers';

const { strikers } = registry;
const nations = [...new Set(strikers.map((s) => s.nationality))];
const ofCategory = (...c: StrikerData['category'][]) => strikers.filter((s) => c.includes(s.category));
const mean = (list: StrikerData[], f: (s: StrikerData) => number) => list.reduce((a, s) => a + f(s), 0) / list.length;

describe('the eight-nation research tree', () => {
  it('covers every nation with most of its aircraft', () => {
    expect(nations).toHaveLength(8);
    expect(strikers.length).toBeGreaterThan(200);
  });

  it('keeps prerequisites inside the nation and dearer than a free start', () => {
    for (const s of strikers) {
      for (const id of s.prerequisiteStrikerIds) expect(registry.striker(id).nationality, s.id).toBe(s.nationality);
    }
    const free = strikers.filter((s) => s.unlockCost.supplyPoints === 0).map((s) => s.id);
    // One weakest fighter per nation.
    expect(free).toHaveLength(8);
    expect(new Set(free.map((id) => registry.striker(id).nationality)).size).toBe(8);
  });

  it('gives categories their trade-offs', () => {
    const land = ofCategory('land_single');
    expect(mean(ofCategory('carrier'), (s) => s.boostMpPerSec)).toBeLessThan(mean(land, (s) => s.boostMpPerSec));
    expect(mean(ofCategory('jet', 'rocket'), (s) => s.boostMpPerSec)).toBeGreaterThan(1.5 * mean(land, (s) => s.boostMpPerSec));
    for (const s of ofCategory('night', 'recon_sea', 'recon_land', 'flying_boat')) expect(s.radar, s.id).toBeDefined();
  });

  it('reads the thrust of pure jets and rockets whichever field records it', () => {
    // 2700 + 0.6 x kgf, rounded to 10.
    expect(registry.striker('me262').thrustN).toBe(3900);
    expect(registry.striker('he162').thrustN).toBe(3290);
  });

  it('keeps piston-plus-rocket composites as jets with a booster', () => {
    for (const id of ['i250', 'su5']) {
      const s = registry.striker(id);
      expect(s.category, id).toBe('jet');
      expect(s.thrustN, id).toBeLessThan(registry.striker('me262').thrustN);
      expect(s.boostSpeedMul, id).toBe(1.35);
    }
  });

  it('gives the pure rocket interceptors a short, costly burn', () => {
    for (const id of ['me163', 'j8m_shusui', 'bi1']) {
      const s = registry.striker(id);
      expect(s.category, id).toBe('rocket');
      expect(s.boostMpPerSec, id).toBeGreaterThan(registry.striker('me262').boostMpPerSec);
      expect(s.jetEngine, id).toBeDefined();
    }
  });

  it('has no unit that beats every other one', () => {
    const better = (a: StrikerData, b: StrikerData) =>
      a.maxSpeedMps >= b.maxSpeedMps &&
      a.turnRateDegPerSec >= b.turnRateDegPerSec &&
      a.thrustN >= b.thrustN &&
      a.refPayloadKg >= b.refPayloadKg &&
      a.boostMpPerSec <= b.boostMpPerSec &&
      a.reqMpMax <= b.reqMpMax;
    for (const s of strikers) expect(strikers.every((o) => better(s, o)), s.id).toBe(false);
  });

  it('gives any pilot the home bonus on a Suomus unit, and Suomus pilots on any unit', () => {
    const suomus = strikers.find((s) => s.universalAffinity)!;
    const at = (character: string, striker: string) => derive({ character, striker, main: 'mg42' });
    const home = at('miyafuji_yoshika', suomus.id);
    expect(home.turnRateDegPerSec).toBeGreaterThan(0);
    const pilot = registry.characters.find((c) => c.nationality === 'suomus')!;
    const foreign = registry.striker('bf109g2');
    const expected = foreign.thrustN / derive({ character: pilot.id, striker: foreign.id, main: 'mg42' }).totalMassKg;
    expect(derive({ character: pilot.id, striker: foreign.id, main: 'mg42' }).accelMps2).toBeCloseTo(
      expected * registry.tuning.flight.accelCoef * registry.tuning.affinity.accelMul,
      6,
    );
  });

  it('starts a radar unit with passive contacts', () => {
    const night = ofCategory('night')[0]!;
    const character = registry.characters[0]!;
    const loadout = { ...character.defaultLoadout, strikerId: night.id };
    const sim = createSimulation(registry, { characterId: character.id, loadout }, new EventBus());
    expect(sim.world.player.sense?.rangeM).toBe(night.radar!.senseRangeM);
  });
});
