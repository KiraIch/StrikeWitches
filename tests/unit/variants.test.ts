import { describe, expect, it } from 'vitest';
import { createSimulation } from '../../src/app/simulation';
import { EventBus } from '../../src/core/eventBus';
import { emptyInput, type CharacterData, type InputSnapshot, type StrikerData, type WitchState } from '../../src/core/types';
import { rawData, saveSchema } from '../../src/data/bundled';
import { crossCheck } from '../../src/data/crossCheck';
import type { RawData } from '../../src/data/schemaCheck';
import { jetFaultThreshold, stepFlight, type FlightContext } from '../../src/flight/flight';
import { unlock } from '../../src/hangar/transactions';
import { branchOf, dedicatedStrikers, FAMILY, familyOf, openFamilyOf, revealFamily, SQUAD, strikerCategoryTree, treeStep, variantsOf, type TreeLayout } from '../../src/hangar/tree';
import { newSave } from '../../src/save/save';
import { deriveStats } from '../../src/stats/formulas';
import { jetWarnHeat } from '../../src/ui/hud/hud';
import { registry } from './helpers';

const { strikers } = registry;
const get = (id: string) => registry.striker(id);
const added = strikers.filter((s) => s.variantClass);
const TIER_SUPPLY = [0, 600, 1200, 2200, 3400, 4800, 6400, 8500, 11000, 14000, 18000];

/** id|tier|year|mass|thrust|payload|speed|turn|boostMul|boostMp|reqMp|regen|supply|salvage of the hand-tuned units. */
const HAND = [
  'a6m3a_zero22ko|5|1943|24|2350|18|63.5|119|1.18|3.9|78|3.6|2400|5',
  'a6m5_zero52|5|1943|25|2400|18|66|116|1.2|4.2|83|3.8|2400|5',
  'n1k2j_shidenkai|6|1944|28|2620|24|74.6|106|1.22|6.3|102|4.7|3100|7',
  'j7w1_shinden|9|1945|32|3300|28|83.3|98|1.25|8.5|150|7.5|21600|48',
  'bf109g2|4|1942|26|2550|18|72|97|1.18|5.6|91|4.2|3800|8',
  'bf109g6|5|1943|27.5|2600|26|72.5|94|1.2|5.8|96|4.4|5300|12',
  'bf109k4|6|1944|28.5|2850|24|79.7|93|1.22|7|112|5.2|6950|15',
  'fw190d9|6|1944|31|2900|34|77.6|98|1.22|6.6|115|5.3|6950|15',
  'spitfire_mk9|4|1942|25.5|2550|18|74|108|1.18|5.5|97|4.5|3800|8',
  'spitfire_mk22|7|1945|30|2950|26|81|102|1.22|7.2|120|5.5|9100|20',
  'fw190d6|6|1944|30.5|2600|30|76|93|1.22|6|103|4.7|6950|15',
  'p51d|6|1944|29|2650|26|79|92|1.2|6.4|105|4.8|6950|15',
  'p51h|7|1945|28|2950|26|84|94|1.22|7.4|118|5.4|9100|20',
  'g55_centauro|5|1943|27|2560|20|73.2|97|1.18|5.6|94|4.3|5300|12',
  'g55s_strega|6|1944|28|2650|24|74.5|98|1.2|6.3|100|4.6|6950|15',
  'vg39|3|1940|25|2050|18|71|104|1.18|5.4|75|3.4|2500|6',
  'vg39bis|4|1941|25.5|2300|22|74|104|1.2|5.8|90|4.2|3750|8',
  'mig60|4|1942|29|2200|20|70|86|1.18|5.8|80|3.6|3800|8',
  'i225|6|1944|30|2750|30|76|88|1.2|6.5|100|4.6|6950|15',
  'p80_jet|8|1945|31|3600|24|98|88|1.35|7.5|115|5.2|16000|36',
];
const row = (s: StrikerData) =>
  [s.id, s.tier, s.year, s.massKg, s.thrustN, s.refPayloadKg, s.maxSpeedMps, s.turnRateDegPerSec, s.boostSpeedMul,
    s.boostMpPerSec, s.reqMpMax, s.reqMpRegenPerSec, s.unlockCost.supplyPoints, s.unlockCost.coreSalvage].join('|');

const strikerErrors = (mutate: (items: StrikerData[]) => void) => {
  const raw = structuredClone(rawData) as RawData;
  const items = (raw.strikers as { items: StrikerData[] }).items;
  mutate(items);
  return crossCheck(raw).errors.filter((e) => e.file === 'strikers.json');
};
const pick = (items: StrikerData[], id: string) => items.find((s) => s.id === id)!;

describe('refits and paper units', () => {
  it('counts the units and pins the hand-tuned ones', () => {
    expect(strikers).toHaveLength(560);
    expect(HAND).toHaveLength(20);
    expect(added).toHaveLength(340);
    expect(HAND.map((r) => row(get(r.split('|')[0]!)))).toEqual(HAND);
    expect(get('n1k2j_shidenkai').displayName).toBe('紫電改（試製機）');
    expect(get('n1k2j_model21').variantOf).toBe('n1k1j_shiden');
  });

  it('reports broken families and pilots as V-18', () => {
    const rules = (f: (items: StrikerData[]) => void) => strikerErrors(f).map((e) => e.rule);
    const bonus = (ids: string[]) => ({ characterIds: ids, note: 'x', speedMul: 1, accelMul: 1, turnMul: 1, reqMul: 1 });
    const id = 'a6m2_zero21_tainan';
    expect(rules((i) => (pick(i, id).variantOf = 'nothing'))).toContain('V-18');
    expect(rules((i) => (pick(i, id).variantOf = 'bf109g6'))).toContain('V-18');
    expect(rules((i) => (pick(i, id).variantOf = 'a6m3_zero32'))).toContain('V-18');
    expect(rules((i) => (pick(i, id).pilotBonus = [bonus(['nobody'])]))).toContain('V-18');
    expect(rules((i) => (pick(i, id).pilotBonus = [bonus(['sakamoto_mio']), bonus(['sakamoto_mio'])]))).toContain('V-18');
    expect(rules((i) => (pick(i, id).prerequisiteStrikerIds = ['ki43_hayabusa']))).toContain('V-18');
    expect(rules((i) => (pick(i, 'a6m5_zero52').prerequisiteStrikerIds = [id]))).toContain('V-18');
  });

  it('allows an equal prerequisite tier only for variants', () => {
    const lift = (i: StrikerData[], id: string) => {
      const s = pick(i, id);
      s.tier = pick(i, s.prerequisiteStrikerIds[0]!).tier;
    };
    expect(strikerErrors((i) => lift(i, 'a6m2_zero21'))).toEqual([]);
    expect(strikerErrors((i) => lift(i, 'bf109g6')).map((e) => e.rule)).toContain('V-05');
  });

  it('makes every new jet harder to get than the early American one', () => {
    const early = strikers.find((s) => s.category === 'jet' && s.requiredCharacterTag)!;
    const jets = added.filter((s) => s.jetEngine?.spoolSec !== undefined);
    expect(jets.length).toBeGreaterThan(20);
    for (const s of jets) {
      expect(s.tier, s.id).toBeGreaterThan(early.tier);
      expect(s.unlockCost.supplyPoints, s.id).toBeGreaterThan(early.unlockCost.supplyPoints);
      expect(s.unlockCost.coreSalvage, s.id).toBeGreaterThan(early.unlockCost.coreSalvage);
      expect(s.requiresMissionId, s.id).not.toBeNull();
    }
  });

  it('gates the older generated jets and rocket hybrids behind the campaign, unlike the early American one', () => {
    for (const id of ['i250', 'su5']) {
      const s = get(id);
      expect(s.requiresMissionId, id).not.toBeNull();
      expect(s.unlockCost.supplyPoints, id).toBeGreaterThan(get('p80_jet').unlockCost.supplyPoints);
    }
    expect(get('p80_jet').requiresMissionId).toBeNull();
    // The 1944 P-59 is gated too, and priced below the 1945 P-80 (prices follow the years).
    expect(get('p59_airacomet').requiresMissionId).not.toBeNull();
    expect(get('p59_airacomet').unlockCost.supplyPoints).toBeLessThan(get('p80_jet').unlockCost.supplyPoints);
  });

  it('prices refits below a full unit of the same tier and year', () => {
    for (const s of added.filter((x) => x.variantClass !== 'paper' && !x.jetEngine?.spoolSec)) {
      expect(s.unlockCost.supplyPoints, s.id).toBeLessThan(TIER_SUPPLY[s.tier]! + Math.max(0, s.year - 1935) * 60);
    }
  });
});

describe('pilot bonus', () => {
  const unit = get('n1k2j_343_301');
  const derive = (character: CharacterData, striker: StrikerData) =>
    deriveStats({
      tuning: registry.tuning,
      character,
      striker,
      main: registry.weapon(character.defaultLoadout.mainWeaponId),
      dualWield: false,
      secondary: null,
      upgrades: registry.upgrades,
    });
  const plain: StrikerData = { ...unit, pilotBonus: undefined };

  const check = (pilot: CharacterData, striker: StrikerData) => {
    const bonus = striker.pilotBonus!.find((b) => b.characterIds.includes(pilot.id))!;
    const [with_, without] = [derive(pilot, striker), derive(pilot, { ...striker, pilotBonus: undefined })];
    expect(with_.maxSpeedMps / without.maxSpeedMps).toBeCloseTo(bonus.speedMul);
    expect(with_.accelMps2 / without.accelMps2).toBeCloseTo(bonus.accelMul);
    expect(with_.turnRateDegPerSec / without.turnRateDegPerSec).toBeCloseTo(bonus.turnMul);
    expect(with_.magicLoad).toBeLessThan(without.magicLoad);
  };

  it('helps the named pilots only, on top of the same-nation bonus', () => {
    const named = registry.character('kanno_naoe');
    expect(named.nationality).toBe(unit.nationality);
    check(named, unit);
    check(registry.character('miyafuji_yoshika'), unit);
    const other = registry.character('lynette_bishop');
    expect(derive(other, unit)).toEqual(derive(other, plain));
  });

  it('takes its ids from data', () => {
    const pilot = { ...registry.character('lynette_bishop'), id: 'someone_else' };
    check(pilot, { ...unit, id: 'some_unit', pilotBonus: [{ ...unit.pilotBonus![0]!, characterIds: ['someone_else'] }] });
  });
});

describe('unfolded refit families', () => {
  const refit = get('p80a');
  const nation = refit.nationality;

  it('keeps the automatically opened family after equipping another unit', () => {
    const open = new Map<string, string | null>();
    expect(openFamilyOf(registry, open, nation, refit.id)).toBe('p80_jet');
    expect(openFamilyOf(registry, open, nation, 'p51h')).toBe('p80_jet');
  });

  it('stores nothing while no refit is equipped and respects a folded choice', () => {
    const open = new Map<string, string | null>();
    expect(openFamilyOf(registry, open, nation, 'p80_jet')).toBeNull();
    expect(open.size).toBe(0);
    open.set(nation, null);
    expect(openFamilyOf(registry, open, nation, refit.id)).toBeNull();
  });

  it('unfolds the family of a refit sent to the loadout', () => {
    const open = new Map<string, string | null>([[nation, null]]);
    revealFamily(registry, open, 'p80_jet');
    expect(open.get(nation)).toBeNull();
    revealFamily(registry, open, refit.id);
    expect(open.get(nation)).toBe('p80_jet');
  });
});

describe('jet and low-speed flight', () => {
  const flyer = () =>
    createSimulation(registry, { characterId: 'sakamoto_mio', loadout: registry.character('sakamoto_mio').defaultLoadout }, new EventBus());

  const context = (striker: StrikerData, rng: FlightContext['rng']) =>
    ({
      tuning: registry.tuning,
      jetEngine: striker.jetEngine,
      lowSpeed: striker.lowSpeed,
      rng,
      magic: { has: () => true, canSpend: () => true, trySpend: () => true, spendContinuous: () => 1 },
      damage: { apply: () => undefined },
      bus: new EventBus(),
      boostMpPerSec: 0,
      arenaRadiusM: 1e6,
    }) as unknown as FlightContext;

  const step = (striker: StrikerData, w: WitchState, input: InputSnapshot) => {
    const { world } = flyer();
    stepFlight(w, world.look.orientation, input, context(striker, world.rng), 1 / 60);
  };

  function fly(striker: StrikerData, seconds: number, opts: { heat?: number } = {}) {
    const { world } = flyer();
    const w = world.player;
    const ctx = context(striker, world.rng);
    w.velocity = { x: 0, y: 0, z: 0 };
    const input = { ...emptyInput(), move: { x: 0, y: 0, z: -1 } };
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      if (opts.heat !== undefined) w.jetHeat = opts.heat;
      stepFlight(w, world.look.orientation, input, ctx, 1 / 60);
    }
    return w;
  }
  const speed = (s: StrikerData, t: number) => Math.hypot(...Object.values(fly(s, t).velocity));
  const jet = get('kikka_kai');
  const instant: StrikerData = { ...jet, jetEngine: { ...jet.jetEngine!, spoolSec: undefined } };

  it('spools up slowly, then catches up', () => {
    expect(speed(jet, 1)).toBeLessThan(speed(instant, 1));
    expect(speed(jet, 20)).toBeCloseTo(speed(instant, 20), 0);
    expect(fly(jet, 1).jetSpool).toBeGreaterThan(0);
  });

  it('leaves braking and coasting at full strength while the engine is spooled down', () => {
    for (const input of [{ brake: true }, { brake: false }]) {
      const after = (s: StrikerData) => {
        const w = fly(s, 0);
        w.jetSpool = 0;
        w.velocity = { x: 0, y: 0, z: -40 };
        step(s, w, { ...emptyInput(), ...input });
        return Math.hypot(...Object.values(w.velocity));
      };
      expect(after(jet)).toBeLessThan(40);
      expect(after(jet)).toBeCloseTo(after(instant), 9);
    }
  });

  it('bleeds flameout overspeed at full strength even with the throttle held', () => {
    const after = (s: StrikerData) => {
      const w = fly(s, 0);
      w.jetSpool = 0;
      w.jetFaultSec = 3;
      w.velocity = { x: 0, y: 0, z: -200 };
      step(s, w, { ...emptyInput(), move: { x: 0, y: 0, z: -1 } });
      return Math.hypot(...Object.values(w.velocity));
    };
    expect(after(jet)).toBeCloseTo(after(instant), 9);
  });

  it('warns before the worn fault threshold', () => {
    const engine = jet.jetEngine!;
    expect(jetWarnHeat(engine)).toBeLessThan(engine.overheatThreshold);
    expect(jetWarnHeat(engine, 10)).toBe(jetWarnHeat(engine) - 10);
    expect(jetWarnHeat(engine, 100)).toBeLessThan(jetFaultThreshold(engine, 100));
  });

  it('wears the overheat threshold down, never below 40', () => {
    const once = fly(jet, 1 / 60, { heat: 150 });
    expect(once.jetWear).toBe(jet.jetEngine!.wearPerFault);
    const worn = fly(jet, 200, { heat: 150 });
    expect(worn.jetWear).toBeGreaterThan(once.jetWear!);
    expect(worn.jetHeat).toBeGreaterThanOrEqual(40 * 0.6 - 1e-9);
  });

  it('writes no jet fields for units without them', () => {
    const w = fly(get('a6m2_zero21'), 1);
    expect('jetSpool' in w).toBe(false);
    expect('jetWear' in w).toBe(false);
  });

  it('turns worse below the low-speed share of top speed', () => {
    const rate = jet.lowSpeed!.turnMul;
    const turned = (striker: StrikerData) => {
      const { world } = flyer();
      const w = world.player;
      w.velocity = { x: 0, y: 0, z: 0 };
      const before = { ...w.orientation };
      stepFlight(
        w,
        { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 },
        emptyInput(),
        { tuning: registry.tuning, lowSpeed: striker.lowSpeed, bus: new EventBus(), magic: { has: () => false }, arenaRadiusM: 1e6 } as unknown as FlightContext,
        1 / 60,
      );
      const q = w.orientation;
      const dot = Math.abs(before.x * q.x + before.y * q.y + before.z * q.z + before.w * q.w);
      return 2 * Math.acos(Math.min(1, dot));
    };
    expect(turned(jet) / turned({ ...jet, lowSpeed: undefined })).toBeCloseTo(rate, 3);
  });
});

describe('researching a refit', () => {
  it('needs its base and its mission, then charges once', () => {
    const target = get('me262a2a');
    const save = newSave(registry, saveSchema, new Date(0));
    save.resources = { supplyPoints: 99999, coreSalvage: 999 };
    const done = { [target.requiresMissionId!]: { clearCount: 1 } } as unknown as typeof save.missions;
    expect(unlock(registry, { ...save, missions: done }, 'striker', target.id).ok).toBe(false);
    const based = { ...save, unlocked: { ...save.unlocked, strikerIds: [...save.unlocked.strikerIds, ...target.prerequisiteStrikerIds] } };
    expect(unlock(registry, based, 'striker', target.id).ok).toBe(false);
    const result = unlock(registry, { ...based, missions: done }, 'striker', target.id);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.save.resources.supplyPoints).toBe(99999 - target.unlockCost.supplyPoints);
      expect(result.save.resources.coreSalvage).toBe(999 - target.unlockCost.coreSalvage);
    }
  });
});


describe('folded refit families', () => {
  const nations = [...new Set(strikers.map((s) => s.nationality))];
  const branch = (base: string, kind: 'refit' | 'special') => variantsOf(registry, base).filter((v) => branchOf(v) === kind);
  const familiesOf = (nation: string, kind: 'refit' | 'special') =>
    strikers.filter((s) => s.nationality === nation && !s.variantOf && branch(s.id, kind).length > 0).map((s) => s.id);
  const reachable = (t: TreeLayout, from: string) => {
    const seen = new Set([from]);
    for (const id of seen) {
      for (const d of ['up', 'down', 'left', 'right'] as const) {
        const next = treeStep(t, id, d);
        if (next) seen.add(next);
      }
    }
    return seen;
  };
  // Folded, each branch alone, and both together, for one family or two different ones.
  const states = nations.flatMap((nation) => {
    const refits = familiesOf(nation, 'refit');
    const squads = familiesOf(nation, 'special');
    return [
      { open: null, squad: null },
      ...refits.map((open) => ({ open, squad: squads.includes(open) ? open : null })),
      ...refits.map((open) => ({ open, squad: null })),
      ...squads.map((squad) => ({ open: null, squad })),
      ...squads.map((squad) => ({ open: refits[0] ?? null, squad })),
    ].map((state) => ({ nation, ...state }));
  });
  const shownUnits = (nation: string, open: string | null, squad: string | null) =>
    strikers.filter(
      (s) => s.nationality === nation && (!s.variantOf || s.variantOf === (branchOf(s) === 'refit' ? open : squad)),
    );

  it('shows bases and both folders when folded, and one family per unfolded branch', () => {
    for (const { nation, open, squad } of states) {
      const t = strikerCategoryTree(registry, nation, open, squad);
      const own = shownUnits(nation, open, squad);
      const wanted = [
        ...own.map((s) => s.id),
        ...familiesOf(nation, 'refit').map((id) => FAMILY + id),
        ...familiesOf(nation, 'special').map((id) => SQUAD + id),
      ];
      expect(t.nodes.map((n) => n.id).sort()).toEqual(wanted.sort());
      expect(new Set(t.nodes.map((n) => `${n.col},${n.row}`)).size).toBe(t.nodes.length);
      const ids = new Set(wanted);
      for (const e of t.edges) expect(ids.has(e.from) && ids.has(e.to), `${e.from}>${e.to}`).toBe(true);
      for (const s of own) {
        for (const p of s.prerequisiteStrikerIds) {
          let from = s.variantOf === p ? (branchOf(s) === 'refit' ? FAMILY : SQUAD) + p : p;
          if (!ids.has(from)) from = SQUAD + s.variantOf;
          expect(t.edges).toContainEqual({ from, to: s.id });
        }
      }
    }
  });

  it('reads every column oldest first, with prerequisites above', () => {
    for (const { nation, open, squad } of states) {
      const t = strikerCategoryTree(registry, nation, open, squad);
      const year = (id: string) => get(id.replace(FAMILY, '').replace(SQUAD, '')).year;
      const node = new Map(t.nodes.map((n) => [n.id, n]));
      for (const col of new Set(t.nodes.map((n) => n.col))) {
        const years = t.nodes.filter((n) => n.col === col).sort((a, b) => a.row - b.row).map((n) => year(n.id));
        expect(years, `${nation} ${open} ${squad} col ${col}`).toEqual([...years].sort((a, b) => a - b));
      }
      for (const e of t.edges) expect(node.get(e.from)!.row, `${e.from}>${e.to}`).toBeLessThan(node.get(e.to)!.row);
      for (const n of t.nodes) {
        const band = t.tiers.find((x) => n.row >= x.start && n.row < x.start + x.span)!;
        expect(year(n.id)).toBeGreaterThanOrEqual(band.tier);
        expect(year(n.id)).toBeLessThanOrEqual(band.last!);
      }
      // Bands cover the rows without a gap, and over the whole tree no row is older than the one above it.
      let end = 0;
      let newest = 0;
      for (const band of t.tiers) {
        expect(band.start).toBe(end);
        end += band.span;
        expect(band.tier).toBeGreaterThanOrEqual(newest);
        newest = band.last!;
      }
      const byRow = [...t.nodes].sort((a, b) => a.row - b.row);
      newest = 0;
      for (let row = 0; row < end; row++) {
        // A folder has the year of the base above it, so only units say how old a row is.
        const years = byRow.filter((n) => n.row === row && !n.id.startsWith(FAMILY) && !n.id.startsWith(SQUAD)).map((n) => year(n.id));
        if (years.length === 0) continue;
        expect(Math.min(...years), `${nation} ${open} ${squad} row ${row}`).toBeGreaterThanOrEqual(newest);
        newest = Math.max(...years);
      }
    }
  });

  it('keeps refits in the lane of their base and special units in the lane beside it', () => {
    for (const { nation, open, squad } of states) {
      const t = strikerCategoryTree(registry, nation, open, squad);
      const node = (id: string) => t.nodes.find((n) => n.id === id)!;
      for (const id of familiesOf(nation, 'refit')) {
        expect(node(FAMILY + id)).toEqual({ id: FAMILY + id, col: node(id).col, row: node(id).row + 1 });
      }
      for (const id of familiesOf(nation, 'special')) expect(node(SQUAD + id).col).toBe(node(id).col + 1);
      if (open) for (const v of branch(open, 'refit')) expect(node(v.id).col).toBe(node(open).col);
      if (squad) for (const v of branch(squad, 'special')) expect(node(v.id).col).toBe(node(squad).col + 1);
    }
  });

  it('unfolds the branch of the equipped or revealed special unit only', () => {
    const unit = get('n1k2j_343_301');
    const refits = new Map<string, string | null>();
    const squads = new Map<string, string | null>();
    expect(openFamilyOf(registry, refits, unit.nationality, unit.id, 'refit')).toBeNull();
    expect(openFamilyOf(registry, squads, unit.nationality, unit.id, 'special')).toBe(unit.variantOf);
    revealFamily(registry, refits, unit.id, 'refit');
    expect(refits.size).toBe(0);
    squads.set(unit.nationality, null);
    revealFamily(registry, squads, unit.id, 'special');
    expect(squads.get(unit.nationality)).toBe(unit.variantOf);
  });

  it('lists the dedicated units of a pilot', () => {
    const list = dedicatedStrikers(registry, 'kanno_naoe');
    expect(list.map((s) => s.id)).toContain('n1k2j_343_301');
    for (const s of list) expect(s.pilotBonus!.some((b) => b.characterIds.includes('kanno_naoe')), s.id).toBe(true);
    expect(dedicatedStrikers(registry, 'nobody')).toEqual([]);
  });

  it('reaches every node, and so every striker, with direction steps', () => {
    const shown = new Set<string>();
    for (const { nation, open, squad } of states) {
      const t = strikerCategoryTree(registry, nation, open, squad);
      const seen = reachable(t, t.nodes[0]!.id);
      expect(seen.size, `${nation} ${open} ${squad}`).toBe(t.nodes.length);
      for (const id of seen) if (!id.startsWith(FAMILY) && !id.startsWith(SQUAD)) shown.add(id);
    }
    expect([...shown].sort()).toEqual(strikers.map((s) => s.id).sort());
    for (const s of strikers) expect(familyOf(registry, s.id)).toBe(s.variantOf ?? s.id);
  });

  it('can research every striker in prerequisite order', () => {
    const save = newSave(registry, saveSchema, new Date(0));
    save.resources = { ...save.resources, supplyPoints: 1e9, coreSalvage: 1e9 };
    for (const m of registry.missions) save.missions[m.id] = { clearCount: 1, bestRank: null, bestTimeSec: null };
    let current = save;
    let pending = strikers.map((s) => s.id).filter((id) => !current.unlocked.strikerIds.includes(id));
    while (pending.length > 0) {
      const left = pending.filter((id) => {
        const result = unlock(registry, current, 'striker', id);
        if (result.ok) current = result.save;
        return !result.ok;
      });
      expect(left.length).toBeLessThan(pending.length);
      pending = left;
    }
  });
});
