import { describe, expect, it } from 'vitest';
import { createSimulation } from '../../src/app/simulation';
import { EventBus } from '../../src/core/eventBus';
import type { PilotBonus, StrikerData } from '../../src/core/types';
import { deriveStats } from '../../src/stats/formulas';
import { bonusText } from '../../src/ui/screens/labels';
import { registry } from './helpers';

/** Full audit of refits, squadron units and leader units against the unit they come from (10 §12). */
const { strikers } = registry;
const get = (id: string) => registry.striker(id);
const isSpecial = (s: StrikerData) => s.variantClass === 'unit' || s.variantClass === 'ace';
const isJet = (s: StrikerData) => s.category === 'jet' || s.jetEngine?.spoolSec !== undefined;
const parent = (s: StrikerData) => get(s.prerequisiteStrikerIds[0]!);
const variants = strikers.filter((s) => s.variantOf);
const special = variants.filter(isSpecial);
const plain = variants.filter((s) => !isSpecial(s));
const yearTier = (y: number) => (y <= 1936 ? 1 : y <= 1938 ? 2 : y <= 1940 ? 3 : y <= 1942 ? 4 : y === 1943 ? 5 : y === 1944 ? 6 : 7);
const TIER_SUPPLY = [0, 600, 1200, 2200, 3400, 4800, 6400, 8500, 11000, 14000, 18000];
const PRICE = { refit: 0.45, unit: 0.5, ace: 0.6, paper: 1.6 };

describe('trade-offs against the parent', () => {
  it('makes a radar or oblique-gun night conversion heavier, slower and no more agile', () => {
    const nights = plain.filter((s) => s.category === 'night' && parent(s).category !== 'night');
    expect(nights.length).toBeGreaterThan(15);
    for (const s of nights) {
      // The parent may be another refit; the conversion is measured against that one.
      const p = parent(s);
      expect(s.massKg, s.id).toBeGreaterThan(p.massKg);
      expect(s.maxSpeedMps, s.id).toBeLessThan(p.maxSpeedMps);
      expect(s.turnRateDegPerSec, s.id).toBeLessThanOrEqual(p.turnRateDegPerSec);
      expect(s.radar, s.id).toBeDefined();
    }
  });

  it('charges heavier armament with weight and turning', () => {
    // The A-36 is a lighter low-level airframe with another engine, not a heavier P-51.
    const armed = plain.filter((s) => s.refPayloadKg - parent(s).refPayloadKg >= 4 && s.id !== 'a36a');
    expect(armed.length).toBeGreaterThan(20);
    for (const s of armed) {
      expect(s.massKg, s.id).toBeGreaterThan(parent(s).massKg);
      expect(s.turnRateDegPerSec, s.id).toBeLessThanOrEqual(parent(s).turnRateDegPerSec);
    }
    expect(get('a36a').maxSpeedMps).toBeLessThan(get('p51b').maxSpeedMps);
    expect(get('a36a').thrustN).toBeLessThan(get('p51b').thrustN);
  });

  it('lets a lightened refit turn at least as well', () => {
    // The Zero 22A keeps the hand-set 24 kg of the first phase, below its generated parent.
    const light = plain.filter((s) => !isJet(s) && s.massKg <= parent(s).massKg - 0.5 && s.id !== 'a6m3a_zero22ko');
    expect(light.length).toBeGreaterThan(3);
    for (const s of light) expect(s.turnRateDegPerSec, s.id).toBeGreaterThanOrEqual(parent(s).turnRateDegPerSec);
  });

  it('asks for more magic whenever a refit is faster and stronger', () => {
    for (const s of plain.filter((x) => x.maxSpeedMps > parent(x).maxSpeedMps && x.thrustN > parent(x).thrustN)) {
      if (s.refPayloadKg >= parent(s).refPayloadKg && s.turnRateDegPerSec >= parent(s).turnRateDegPerSec) {
        expect(s.reqMpMax, s.id).toBeGreaterThan(parent(s).reqMpMax);
      }
    }
  });
});

describe('squadron and leader units', () => {
  it('stay within a few percent of the production model they are based on', () => {
    expect(special.length).toBeGreaterThan(100);
    for (const s of special) {
      const p = parent(s);
      const within = (key: 'maxSpeedMps' | 'turnRateDegPerSec' | 'thrustN', max: number) => {
        expect(s[key] / p[key], `${s.id} ${key}`).toBeLessThanOrEqual(1 + max);
        expect(s[key] / p[key], `${s.id} ${key}`).toBeGreaterThanOrEqual(0.97);
      };
      within('maxSpeedMps', 0.021);
      within('turnRateDegPerSec', 0.032);
      within('thrustN', 0.041);
      expect(s.refPayloadKg - p.refPayloadKg, s.id).toBeLessThanOrEqual(2);
    }
  });

  it('never beat an ordinary unit two tiers higher everywhere, even with their own pilot', () => {
    const vector = (s: StrikerData, b?: PilotBonus) => [
      s.maxSpeedMps * (b?.speedMul ?? 1),
      s.turnRateDegPerSec * (b?.turnMul ?? 1),
      (s.thrustN / (registry.tuning.flight.pilotMassKg + s.massKg)) * (b?.accelMul ?? 1),
      s.refPayloadKg,
    ];
    const beaten = variants.flatMap((s) =>
      [undefined, ...(s.pilotBonus ?? [])].flatMap((b) => {
        const mine = vector(s, b);
        return strikers
          .filter((o) => !isSpecial(o) && o.nationality === s.nationality && o.category === s.category && o.tier >= s.tier + 2)
          .filter((o) => vector(o).every((v, i) => mine[i]! >= v))
          .map((o) => `${s.id} > ${o.id}`);
      }),
    );
    expect(beaten).toEqual([]);
  });

  it('caps the pilot bonus at the ace grade', () => {
    for (const s of strikers) {
      for (const b of s.pilotBonus ?? []) {
        expect((b.speedMul * b.accelMul * b.turnMul) / b.reqMul, s.id).toBeLessThanOrEqual((1.02 * 1.05 * 1.06) / 0.9 + 1e-9);
      }
    }
  });
});

describe('tiers, prices and names of variants', () => {
  it('follows the year, or the parent when that is higher', () => {
    for (const s of variants.filter((x) => !isJet(x) && !isJet(get(x.variantOf!)) && x.variantClass !== 'paper')) {
      expect(s.tier, s.id).toBe(Math.max(yearTier(s.year), parent(s).tier));
    }
    for (const s of variants) expect(s.tier, s.id).toBeGreaterThanOrEqual(yearTier(s.year));
  });

  it('prices every variant by class, tier and year', () => {
    for (const s of variants) {
      const full = TIER_SUPPLY[s.tier]! + Math.max(0, s.year - 1935) * 60;
      expect(s.unlockCost.supplyPoints, s.id).toBe(Math.round((full * (isJet(s) ? 1.8 : PRICE[s.variantClass!])) / 50) * 50);
    }
  });

  it('uses one name per unit and the full name of a formation', () => {
    expect(new Set(strikers.map((s) => s.displayName)).size).toBe(strikers.length);
    for (const s of special) {
      expect(s.displayName, s.id).toMatch(/（.+）$/);
      expect(s.displayName, s.id).not.toMatch(/(\d|[〇一二三四五六七八九])空/);
    }
    for (const s of strikers) expect(s.displayName, s.id).not.toMatch(/噴火式|颶風式|Bf109|Fw190|\bG55/);
  });
});

describe('the fourth batch', () => {
  const BATCH = [
    'f4u1p', 'f4u1a_vf17_ldr', 'f4u1a_vmf214_ldr', 'f4u4b', 'p38f', 'p40f', 'p40f_325fg', 'p61a_422', 'p63c', 'f8f1b', 'f2a3_vmf221',
    'bf109e7', 'bf109g2_lelv34', 'fw190f8', 'fw190a8_jg26', 'he219_njg1', 'ju88g6', 'do335a6', 'me410b2', 'hurricane_mk2d',
    'hurricane_mk2d_6sqn', 'spitfire_mk5_tangmere', 'spitfire_mk14_41', 'seafire_mk17', 'meteor_f3_616', 'yak9k', 'yak9p', 'la5fn_240iap',
    'i16_tip29', 'yak3p', 'c205v_51stormo', 're2002_5stormo', 'g50bis', 'c200_54stormo', 'cr32quater', 'h75_gc25', 'ms406_gc12',
    'c714_gc145', 'fr_d21_wasp', 'b239_lelv24_bw393',
  ];
  const batch = BATCH.map(get);

  it('fills gaps outside Fuso, with leaders on the special branch', () => {
    expect(new Set(BATCH).size).toBe(40);
    expect(new Set(batch.map((s) => s.nationality)).size).toBe(7);
    expect(batch.filter((s) => s.variantClass === 'ace').length).toBeGreaterThanOrEqual(6);
    for (const s of batch) {
      expect(s.nationality, s.id).not.toBe('fuso');
      expect(s.year, s.id).toBeGreaterThanOrEqual(parent(s).year);
      if (isSpecial(s)) expect(strikers.some((o) => o.prerequisiteStrikerIds.includes(s.id)), s.id).toBe(false);
    }
  });

  it('never beats an ordinary unit of its own tier in every figure without costing more magic', () => {
    const figures = (s: StrikerData) => [s.maxSpeedMps, s.turnRateDegPerSec, s.thrustN / (registry.tuning.flight.pilotMassKg + s.massKg), s.refPayloadKg];
    const beaten = batch.flatMap((s) =>
      strikers
        .filter((o) => o !== s && !isSpecial(o) && o.nationality === s.nationality && o.category === s.category && o.tier === s.tier)
        .filter((o) => s.reqMpMax <= o.reqMpMax && figures(o).every((v, i) => figures(s)[i]! >= v))
        .map((o) => `${s.id} > ${o.id}`),
    );
    expect(beaten).toEqual([]);
  });
});

describe('the requested refits', () => {
  it('has the night, carrier and escort lines with their formations', () => {
    for (const id of ['f4u2', 'f4u2_vf75n', 'f4u2_vf101n', 'f4u2_vmf532n', 'f6f3n', 'f6f5n']) {
      expect(get(id).category, id).toBe('night');
      expect(get(id).radar, id).toBeDefined();
    }
    for (const id of ['f4u1a', 'f4u1d', 'f4u4', 'p38g', 'p38j', 'p38l', 'p38m', 'p51d_vlr', 'p47d30', 'p47n']) {
      expect(get(id).variantClass, id).toBe('refit');
    }
    expect(get('f4u2').maxSpeedMps).toBeLessThan(get('f4u_corsair').maxSpeedMps);
  });
});

describe('Tainan and 251st units', () => {
  const pilot = registry.character('shimohara_sadako');
  const units = strikers.filter((s) => /台南航空隊|第二五一航空隊/.test(s.displayName));
  const bonusOf = (s: StrikerData, id: string) => s.pilotBonus?.find((b) => b.characterIds.includes(id));

  it('all favour Shimohara: regeneration, search, turning and magic cost', () => {
    expect(units.map((s) => s.id)).toEqual(
      expect.arrayContaining(['a6m2_zero21_tainan', 'a6m3_zero32_tainan', 'j1n1s_gekko_251', 'a6m3_zero22_251', 'j1n1r_tainan']),
    );
    expect(units.length).toBeGreaterThanOrEqual(11);
    for (const s of units) {
      const b = bonusOf(s, pilot.id);
      expect(b, s.id).toBeDefined();
      expect(b!.mpRegenMul, s.id).toBeGreaterThan(1);
      expect(b!.searchMul, s.id).toBeGreaterThan(1);
      expect(b!.turnMul, s.id).toBeGreaterThan(1);
      expect(b!.boostCostMul, s.id).toBeLessThan(1);
      expect(b!.reqMul, s.id).toBeLessThan(1);
    }
  });

  it('keep the pilots they already had', () => {
    expect(bonusOf(get('a6m2_zero21_tainan'), 'sakamoto_mio')!.turnMul).toBe(1.06);
    expect(bonusOf(get('a6m3_zero32_tainan'), 'sakamoto_mio')!.turnMul).toBe(1.04);
  });

  it('extend lock and radar range in the sortie for her only', () => {
    const unit = get('j1n1s_gekko_251');
    const derive = (id: string) => {
      const character = registry.character(id);
      const main = registry.weapon(character.defaultLoadout.mainWeaponId);
      return deriveStats({ tuning: registry.tuning, character, striker: unit, main, dualWield: false, secondary: null, upgrades: registry.upgrades });
    };
    expect(derive(pilot.id).searchMul).toBe(bonusOf(unit, pilot.id)!.searchMul);
    expect(derive('miyafuji_yoshika').searchMul).toBeUndefined();
    const range = (id: string) => {
      const loadout = { ...registry.character(id).defaultLoadout, strikerId: unit.id };
      return createSimulation(registry, { characterId: id, loadout }, new EventBus()).world.player.sense!.rangeM;
    };
    expect(range(pilot.id)).toBeCloseTo(unit.radar!.senseRangeM * 1.25);
    expect(range('miyafuji_yoshika')).toBe(unit.radar!.senseRangeM);
    expect(bonusText(bonusOf(unit, pilot.id)!)).toContain('索敵距離 +25%');
  });
});
