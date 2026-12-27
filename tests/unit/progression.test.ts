/** What research buys: guns against the free one, chapter gates of the flying units, dash balance, search, debrief. */
import { describe, expect, it } from 'vitest';
import saveSchema from '../../schemas/save.schema.json';
import { followingMission, strikersOpenedBy } from '../../src/hangar/settlement';
import { isOwned } from '../../src/hangar/rules';
import { unlock } from '../../src/hangar/transactions';
import { newSave, repairSave } from '../../src/save/save';
import type { DashData, SaveData, WeaponData } from '../../src/core/types';
import { armorEfficiency, penetration, upgradeMods } from '../../src/stats/formulas';
import { firepower } from '../../src/stats/panel';
import { findStrikers, type StrikerQuery } from '../../src/ui/screens/strikerFilter';
import { registry } from './helpers';

const { tuning } = registry;
const fresh = (): SaveData => newSave(registry, saveSchema, new Date(0));
const clear = (save: SaveData, last: number) => {
  for (const m of registry.missions.filter((x) => x.order <= last)) save.missions[m.id] = { clearCount: 1, bestRank: 'B', bestTimeSec: 60 };
  return save;
};
const paid = (w: WeaponData) => w.unlockCost.supplyPoints > 0;

describe('paid guns against the free Type 99', () => {
  const FREE = registry.weapon('type99_2_2_kai');
  const guns = registry.weapons.filter((w) => w.kind === 'machine_gun' && paid(w));
  const figures = (w: WeaponData, maxed: boolean, av = tuning.combat.refArmorValue) => {
    const levels = Object.fromEntries(registry.upgrades.filter((u) => u.target === 'weapon').map((u) => [u.id, maxed ? u.maxLevel : 0]));
    const f = firepower(tuning, w, registry.ammo('ball'), false, upgradeMods(registry.upgrades, levels, 'weapon', w.kind));
    // Armour figures at another plate value.
    const k = armorEfficiency(tuning, penetration(w.ranged!.ap, av)) / armorEfficiency(tuning, penetration(w.ranged!.ap, tuning.combat.refArmorValue));
    return { armorBurst: f.armorBurst * k, armorSustained: f.armorSustained * k, coreBurst: f.coreBurst, coreSustained: f.coreSustained };
  };

  it('keeps the free gun as it was, so the opening missions are no harder', () => {
    expect(FREE.unlockCost.supplyPoints).toBe(0);
    expect(FREE.ranged).toMatchObject({ damage: 24, ap: 22, fireRateRpm: 750, magSize: 100, reloadSec: 2.8, heatPerShot: 2, coolPerSec: 13 });
  });

  it('lets the free gun open every enemy of the first eight missions with plain rounds', () => {
    const early = registry.missions.filter((m) => m.order <= 8);
    expect(early).toHaveLength(8);
    const ids = new Set(early.flatMap((m) => m.waves.flatMap((wave) => wave.spawns.map((spawn) => spawn.enemyId))));
    for (const id of ids) {
      const plates = registry.enemies.find((e) => e.id === id)!.plates;
      if (plates.length === 0) continue;
      const softest = Math.min(...plates.map((p) => p.armorValue));
      expect(armorEfficiency(tuning, penetration(FREE.ranged!.ap, softest)), id).toBeGreaterThan(tuning.combat.penFloor);
    }
  });

  it.each(guns.filter((w) => w.slots.includes('main') && (w.tier ?? 1) >= 2).map((w) => [w.id, w] as const))(
    '%s sustains at least 10%% more against armour or a core, stock',
    (_id, w) => {
      const [mine, free] = [figures(w, false), figures(FREE, false)];
      expect(Math.max(mine.armorSustained / free.armorSustained, mine.coreSustained / free.coreSustained)).toBeGreaterThanOrEqual(1.1);
      expect(w.massKg).toBeLessThan(FREE.massKg);
    },
  );

  it.each(['mg131', 'bren_mk1', 'm1919a6', 'bar_m1918', 'dp28'])('%s breaks armour better in a long fight', (id) => {
    expect(figures(registry.weapon(id), false).armorSustained).toBeGreaterThan(figures(FREE, false).armorSustained * 1.1);
  });

  it('keeps an edge once both guns are fully refitted', () => {
    for (const w of guns.filter((x) => x.slots.includes('main') && (x.tier ?? 1) >= 2)) {
      const wins = [tuning.combat.refArmorValue, 30].some((av) => {
        const [mine, free] = [figures(w, true, av), figures(FREE, true, av)];
        return (Object.keys(mine) as (keyof typeof mine)[]).some((key) => mine[key] > free[key] * 1.05);
      });
      expect(wins, w.id).toBe(true);
    }
  });

  it('sells sidearms on weight: a fifth of the free gun or less', () => {
    for (const id of ['mp40', 'suomi_m31', 'm1911a1']) expect(registry.weapon(id).massKg * 4.5, id).toBeLessThan(FREE.massKg);
  });

  it('leaves no gun best at everything', () => {
    for (const w of guns) {
      const mine = figures(w, false);
      const others = registry.weapons.filter((o) => o.kind === 'machine_gun' && o !== w);
      const best = (Object.keys(mine) as (keyof typeof mine)[]).every((key) => others.every((o) => mine[key] >= figures(o, false)[key]));
      expect(best, w.id).toBe(false);
    }
  });
});

describe('chapter gates of the late units', () => {
  const GATE: Record<number, number> = { 5: 8, 6: 13, 7: 18, 8: 18 };
  const order = (id: string | null) => (id ? registry.mission(id).order : 0);
  /** Latest mission anywhere on the way to a unit. */
  const latest = (id: string): number => {
    const s = registry.striker(id);
    return Math.max(order(s.requiresMissionId), ...s.prerequisiteStrikerIds.map(latest));
  };

  it('opens tier V to VIII no earlier than its chapter, whatever the path', () => {
    for (const s of registry.strikers.filter((x) => GATE[x.tier])) expect(latest(s.id), s.id).toBeGreaterThanOrEqual(GATE[s.tier]!);
  });

  it('never lets money skip a tier: a rich beginner stops at tier IV', () => {
    const save = fresh();
    save.resources = { supplyPoints: 9e6, coreSalvage: 9e4 };
    let now = save;
    for (let changed = true; changed; ) {
      changed = false;
      for (const s of registry.strikers) {
        const done = unlock(registry, now, 'striker', s.id);
        if (done.ok) [now, changed] = [done.save, true];
      }
    }
    expect(Math.max(...now.unlocked.strikerIds.map((id) => registry.striker(id).tier))).toBe(4);
    expect(now.unlocked.strikerIds.length).toBeGreaterThan(150);
  });

  it('gives every nation something to research from the start', () => {
    for (const nation of new Set(registry.strikers.map((s) => s.nationality))) {
      const open = registry.strikers.filter((s) => s.nationality === nation && s.tier >= 3 && latest(s.id) === 0);
      expect(open.length, nation).toBeGreaterThan(2);
    }
  });

  it('leaves a unit researched before the gates in place', () => {
    const old = fresh();
    const gated = registry.striker('a6m5_zero52');
    expect(gated.requiresMissionId).not.toBeNull();
    old.unlocked.strikerIds.push(gated.id);
    const pilot = old.activeCharacterId;
    old.loadouts[pilot] = { ...old.loadouts[pilot]!, strikerId: gated.id };
    const { save } = repairSave(registry, old);
    expect(isOwned(registry, save, pilot, 'striker', gated.id)).toBe(true);
    expect(save.loadouts[pilot]!.strikerId).toBe(gated.id);
  });
});

describe('dash balance', () => {
  it('keeps the compressed shield the hardest hit, within half again of the next', () => {
    const hits = registry.characters
      .flatMap((c) => (c.ability.params['dash'] ? [[c.id, (c.ability.params['dash'] as DashData).damage] as const] : []))
      .sort((a, b) => b[1] - a[1]);
    expect(hits[0]![0]).toBe('kanno_naoe');
    expect(hits[0]![1]).toBeLessThanOrEqual(hits[1]![1] * 1.5);
    expect(hits[0]![1]).toBeLessThanOrEqual(hits[hits.length - 1]![1] * 4);
  });
});

describe('search over the units', () => {
  const find = (patch: Partial<StrikerQuery>, save = fresh(), pilot = 'miyafuji_yoshika') =>
    findStrikers(registry, save, pilot, { text: '', filter: 'all', sort: 'tier', ...patch });

  it('finds names whatever the case, width or punctuation', () => {
    for (const text of ['bf109g6', 'BF 109 g-6', 'ｂｆ１０９Ｇ６']) expect(find({ text }).map((s) => s.id), text).toContain('bf109g6');
    expect(find({ text: 'no such unit' })).toEqual([]);
    expect(find({ text: '   ' })).toHaveLength(registry.strikers.length);
  });

  it('combines words over nation, category, year and pilot', () => {
    const nights = find({ text: '扶桑 夜間 1944' });
    expect(nights.length).toBeGreaterThan(0);
    for (const s of nights) expect([s.nationality, s.category, s.year]).toEqual(['fuso', 'night', 1944]);
    expect(find({ text: registry.character('sakamoto_mio').displayName }).map((s) => s.id)).toContain('a6m2_zero21_tainan');
  });

  it('filters by what the save owns and can pay for, and by the pilot', () => {
    const save = fresh();
    expect(find({ filter: 'owned' }, save).map((s) => s.id).sort()).toEqual([...save.unlocked.strikerIds].sort());
    expect(find({ filter: 'ready' }, save)).toEqual([]);
    expect(find({ filter: 'poor' }, save).length).toBeGreaterThan(0);
    save.resources = { supplyPoints: 99999, coreSalvage: 999 };
    expect(find({ filter: 'poor' }, save)).toEqual([]);
    const ready = find({ filter: 'ready' }, save);
    expect(ready.length).toBeGreaterThan(0);
    for (const s of ready) expect(unlock(registry, save, 'striker', s.id).ok, s.id).toBe(true);
    for (const s of find({ filter: 'mine' }, save, 'sakamoto_mio')) {
      expect(s.pilotBonus!.some((b) => b.characterIds.includes('sakamoto_mio')), s.id).toBe(true);
    }
  });

  it('orders by the chosen figure without touching the registry', () => {
    const before = registry.strikers.map((s) => s.id);
    const speeds = find({ sort: 'speed' }).map((s) => s.maxSpeedMps);
    expect(speeds).toEqual([...speeds].sort((a, b) => b - a));
    const costs = find({ sort: 'cost' }).map((s) => s.unlockCost.supplyPoints);
    expect(costs).toEqual([...costs].sort((a, b) => a - b));
    expect(registry.strikers.map((s) => s.id)).toEqual(before);
  });
});

describe('what follows a debrief', () => {
  it('offers the next mission only once it is open', () => {
    expect(followingMission(registry, fresh(), 'mission_01')).toBeNull();
    expect(followingMission(registry, clear(fresh(), 1), 'mission_01')).toBe('mission_02');
    // Flying an old mission again still leads to the one after it.
    expect(followingMission(registry, clear(fresh(), 5), 'mission_01')).toBe('mission_02');
    expect(followingMission(registry, clear(fresh(), 99), 'mission_36')).toBeNull();
    expect(followingMission(registry, clear(fresh(), 99), 'mission_endless')).toBeNull();
  });

  it('names the units a chapter opens', () => {
    expect(strikersOpenedBy(registry, 'mission_08').length).toBeGreaterThan(20);
    expect(strikersOpenedBy(registry, 'mission_01')).toEqual([]);
  });
});
