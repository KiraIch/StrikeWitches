import { describe, expect, it } from 'vitest';
import { emptyInput, type StrikerData } from '../../src/core/types';
import { createSimulation } from '../../src/app/simulation';
import { EventBus } from '../../src/core/eventBus';
import { saveSchema } from '../../src/data/bundled';
import { stepFlight, type FlightContext } from '../../src/flight/flight';
import { newSave, SaveStore, SLOT_KEYS } from '../../src/save/save';
import { deriveStats } from '../../src/stats/formulas';
import { registry } from './helpers';

const { strikers } = registry;
const get = (id: string) => registry.striker(id);
const special = (s: StrikerData) => s.variantClass === 'unit' || s.variantClass === 'ace';
const free = (s: StrikerData) => s.unlockCost.supplyPoints === 0 && s.unlockCost.coreSalvage === 0;

describe('timeline', () => {
  it('never requires a later or higher-tier unit', () => {
    for (const s of strikers) {
      for (const p of s.prerequisiteStrikerIds.map(get)) {
        expect(p.year, `${p.id} > ${s.id}`).toBeLessThanOrEqual(s.year);
        expect(p.tier, `${p.id} > ${s.id}`).toBeLessThanOrEqual(s.tier);
        expect(p.nationality, s.id).toBe(s.nationality);
      }
    }
  });

  it('keeps a later unit of a nation and category at most one tier below an earlier one', () => {
    const groups = new Map<string, StrikerData[]>();
    for (const s of strikers) {
      const key = `${s.nationality}/${s.category}`;
      groups.set(key, [...(groups.get(key) ?? []), s]);
    }
    const broken = [...groups.values()].flatMap((list) =>
      list.flatMap((a) => list.filter((b) => a.year! < b.year! && b.tier < a.tier - 1).map((b) => `${a.id} > ${b.id}`)),
    );
    expect(broken).toEqual([]);
  });

  it('prices a full unit of a higher tier above one of a lower tier', () => {
    const full = strikers.filter((s) => !s.variantClass && !free(s) && s.category !== 'liaison');
    for (const nation of new Set(full.map((s) => s.nationality))) {
      const plain = full.filter((s) => s.nationality === nation && s.category !== 'jet' && s.id !== 'j7w1_shinden');
      for (const a of plain) {
        for (const b of plain.filter((x) => x.tier > a.tier)) {
          expect(b.unlockCost.supplyPoints, `${a.id} < ${b.id}`).toBeGreaterThan(a.unlockCost.supplyPoints);
        }
      }
    }
  });

  it('develops the Zero and Shiden in order and keeps Shinden near the top', () => {
    const line = (id: string) => {
      const out = [id];
      for (let p = get(id).prerequisiteStrikerIds[0]; p; p = get(p).prerequisiteStrikerIds[0]) out.unshift(p);
      return out;
    };
    expect(line('a6m7_zero63').slice(1)).toEqual([
      'a6m2_zero11', 'a6m2_zero21', 'a6m3_zero32', 'a6m3_zero22', 'a6m3a_zero22ko', 'a6m5_zero52',
      'a6m5a_zero52ko', 'a6m5b_zero52otsu', 'a6m5c_zero52hei', 'a6m6c_zero53', 'a6m7_zero63',
    ]);
    expect(line('n1k2j_model21').slice(-4)).toEqual(['n1k1j_shiden', 'n1k1ja_shiden', 'n1k2j_shidenkai', 'n1k2j_model21']);
    const shinden = get('j7w1_shinden');
    expect(shinden.tier).toBeGreaterThanOrEqual(9);
    expect(shinden.requiresMissionId).not.toBeNull();
  });

  it('hangs squadron and ace units beside the line: nothing requires them', () => {
    const branches = new Set(strikers.filter(special).map((s) => s.id));
    expect(branches.size).toBeGreaterThan(20);
    for (const s of strikers) {
      for (const p of s.prerequisiteStrikerIds) expect(branches.has(p), `${p} > ${s.id}`).toBe(false);
    }
    for (const s of strikers.filter(special)) {
      const pre = get(s.prerequisiteStrikerIds[0]!);
      expect(pre.id === s.variantOf || pre.variantOf === s.variantOf, s.id).toBe(true);
    }
  });

  it('never makes a successor worse in speed, thrust and turning at once', () => {
    // A change of role (another category, or these four rebuilt airframes) may trade all three away.
    const otherRole = new Set(['roc', 'defiant_mk1', 'fw189', 'beaufighter_mk10']);
    const worse = strikers.flatMap((s) =>
      s.prerequisiteStrikerIds
        .map(get)
        .filter(
          (p) =>
            p.category === s.category &&
            !otherRole.has(s.id) &&
            s.maxSpeedMps < p.maxSpeedMps &&
            s.thrustN < p.thrustN &&
            s.turnRateDegPerSec < p.turnRateDegPerSec,
        )
        .map((p) => `${p.id} > ${s.id}`),
    );
    expect(worse).toEqual([]);
  });

  it('keeps the retuned units on the same scale as their neighbours', () => {
    const atLeast = (a: string, b: string, keys: ('maxSpeedMps' | 'thrustN' | 'turnRateDegPerSec')[]) => {
      for (const k of keys) expect(get(a)[k], `${a} ${k} < ${b}`).toBeGreaterThanOrEqual(get(b)[k]);
    };
    atLeast('a6m3a_zero22ko', 'a6m3_zero22', ['maxSpeedMps', 'thrustN']);
    atLeast('a6m5_zero52', 'a6m3a_zero22ko', ['maxSpeedMps', 'thrustN']);
    atLeast('n1k2j_shidenkai', 'n1k1ja_shiden', ['maxSpeedMps', 'thrustN', 'turnRateDegPerSec']);
    atLeast('n1k2j_shidenkai', 'ki44_shoki', ['maxSpeedMps', 'thrustN', 'turnRateDegPerSec']);
    atLeast('bf109g2', 'bf109f', ['maxSpeedMps', 'thrustN', 'turnRateDegPerSec']);
    atLeast('bf109g6', 'bf109g2', ['maxSpeedMps', 'thrustN']);
    atLeast('spitfire_mk9', 'spitfire_mk5', ['maxSpeedMps', 'thrustN', 'turnRateDegPerSec']);
    atLeast('g55_centauro', 'c205v', ['maxSpeedMps', 'thrustN', 'turnRateDegPerSec']);
  });

  it('keeps rocket interceptors behind a chapter gate and composites with the jets', () => {
    const rockets = strikers.filter((s) => s.category === 'rocket');
    expect(rockets.length).toBeGreaterThan(0);
    for (const s of rockets) expect(s.requiresMissionId, s.id).not.toBeNull();
    for (const id of ['i250', 'su5']) expect(get(id).category).toBe('jet');
  });
});

describe('pilot bonus extras', () => {
  const unit = get('n1k2j_343_301');
  const pilot = registry.character('kanno_naoe');
  const derive = (striker: StrikerData) =>
    deriveStats({
      tuning: registry.tuning,
      character: pilot,
      striker,
      main: registry.weapon(pilot.defaultLoadout.mainWeaponId),
      dualWield: false,
      secondary: null,
      upgrades: registry.upgrades,
    });
  const bonus = { ...unit.pilotBonus![0]!, characterIds: [pilot.id], boostCostMul: 0.8, mpRegenMul: 1.2, faultMul: 0.5 };

  it('applies magic cost, regeneration and reliability to the derived stats', () => {
    const [with_, without] = [derive({ ...unit, pilotBonus: [bonus] }), derive({ ...unit, pilotBonus: undefined })];
    expect(with_.boostCostMul).toBe(0.8);
    expect(with_.faultMul).toBe(0.5);
    expect(with_.mpRegenPerSec / without.mpRegenPerSec).toBeGreaterThanOrEqual(1.2 - 1e-9);
    expect(without.boostCostMul).toBeUndefined();
  });

  it('heats the engine and spends boost magic less in flight', () => {
    const fly = (boostCostMul: number, faultMul: number) => {
      const { world } = createSimulation(
        registry,
        { characterId: pilot.id, loadout: pilot.defaultLoadout },
        new EventBus(),
      );
      const w = world.player;
      w.derived = { ...w.derived, boostCostMul, faultMul };
      let spent = 0;
      const ctx = {
        tuning: registry.tuning,
        jetEngine: get('kikka').jetEngine,
        magic: {
          has: () => true,
          canSpend: () => true,
          trySpend: () => true,
          spendContinuous: (_: number, rate: number, dt: number) => (spent += rate * dt),
        },
        damage: { apply: () => undefined },
        bus: new EventBus(),
        boostMpPerSec: 10,
        arenaRadiusM: 1e6,
      } as unknown as FlightContext;
      const input = { ...emptyInput(), move: { x: 0, y: 0, z: -1 }, boost: true };
      for (let i = 0; i < 30; i++) stepFlight(w, world.look.orientation, input, ctx, 1 / 60);
      return { spent, heat: w.jetHeat };
    };
    const [plain, helped] = [fly(1, 1), fly(0.8, 0.5)];
    expect(plain.spent).toBeGreaterThan(0);
    expect(helped.spent / plain.spent).toBeCloseTo(0.8);
    expect(helped.heat / plain.heat).toBeCloseTo(0.5);
  });
});

describe('save migration to version 3', () => {
  it('refunds removed units and their upgrades and puts their pilot back on the default', () => {
    const old = newSave(registry, saveSchema, new Date(0));
    const pilot = old.activeCharacterId;
    const upgrade = registry.upgrades.find((u) => u.target === 'striker')!;
    old.saveVersion = 2;
    old.resources = { supplyPoints: 100, coreSalvage: 1 };
    old.unlocked.strikerIds.push('me163');
    old.upgradeLevels.strikers.me163 = { [upgrade.id]: 1 };
    old.loadouts[pilot] = { ...old.loadouts[pilot]!, strikerId: 'me163' };
    const map = new Map([[SLOT_KEYS[0] as string, JSON.stringify(old)]]);
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    };
    const loaded = new SaveStore(storage, registry, saveSchema).load();
    expect(loaded.status).toBe('ok');
    expect(loaded.save.saveVersion).toBe(3);
    expect(loaded.save.resources).toEqual({
      supplyPoints: 100 + 12450 + upgrade.costByLevel[0]!.supplyPoints,
      coreSalvage: 1 + 28 + upgrade.costByLevel[0]!.coreSalvage,
    });
    expect(loaded.save.unlocked.strikerIds).not.toContain('me163');
    expect(loaded.save.upgradeLevels.strikers).not.toHaveProperty('me163');
    expect(loaded.save.loadouts[pilot]!.strikerId).toBe(registry.character(pilot).defaultLoadout.strikerId);
  });
});
