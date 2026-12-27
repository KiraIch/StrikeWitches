/** The campaign's economy, flown in order from a fresh save through the real hangar and save store. */
import { describe, expect, it } from 'vitest';
import { EventBus } from '../../src/core/eventBus';
import type { Cost, MissionData, Rank, SaveData, StrikerData } from '../../src/core/types';
import { saveSchema } from '../../src/data/bundled';
import { Hangar } from '../../src/hangar/hangar';
import { waitingPilot } from '../../src/hangar/roster';
import { deriveLoadout, selectionOf, trainingOf } from '../../src/hangar/rules';
import { nextMission } from '../../src/hangar/settlement';
import { missionGain } from '../../src/mission/mission';
import { SaveStore, Saver, SLOT_KEYS, type StorageLike } from '../../src/save/save';
import { trainingMul } from '../../src/stats/formulas';
import { registry } from './helpers';

const campaign = registry.missions.filter((m) => m.objective.type !== 'endless');
/** Below this a pilot has to pick her units with care; everyone else may fly the newest one. */
const LOW_MP = 100;
const NOTHING: Cost = { supplyPoints: 0, coreSalvage: 0 };
const NATIONS = [...new Set(registry.strikers.map((s) => s.nationality))];
const FIGHTERS = ['carrier', 'land_single', 'land_twin', 'night', 'jet', 'seaplane_fighter'];
const order = (id: string | null | undefined) => (id ? registry.mission(id).order : 0);
const isSpecial = (s: StrikerData) => s.variantClass === 'unit' || s.variantClass === 'ace';

/** A unit with everything that has to be researched before it, oldest first. */
const chain = (id: string): string[] => [...new Set([...registry.striker(id).prerequisiteStrikerIds.flatMap(chain), id])];
/** The mission that opens the last gate on the way to a unit. */
const gate = (id: string) => Math.max(...chain(id).map((x) => order(registry.striker(x).requiresMissionId)));
const total = (costs: Cost[]): Cost =>
  costs.reduce((a, c) => ({ supplyPoints: a.supplyPoints + c.supplyPoints, coreSalvage: a.coreSalvage + c.coreSalvage }), NOTHING);
const covers = (have: Cost, cost: Cost) => have.supplyPoints >= cost.supplyPoints && have.coreSalvage >= cost.coreSalvage;
const missing = (save: SaveData, id: string) => chain(id).filter((x) => !save.unlocked.strikerIds.includes(x));
const priceOf = (ids: string[]) => total(ids.map((id) => registry.striker(id).unlockCost));

const memory = (): StorageLike => {
  const slots = new Map<string, string>();
  return { getItem: (k) => slots.get(k) ?? null, setItem: (k, v) => void slots.set(k, v), removeItem: (k) => void slots.delete(k) };
};

/** A new game that writes at once and flies the campaign in order. Shot-down enemies pay nothing: the poorest clear. */
function newGame() {
  const storage = memory();
  const open = () => new SaveStore(storage, registry, saveSchema as object);
  const store = open();
  const failures: string[] = [];
  const saver = new Saver(store, {
    get: () => hangar.save,
    written: (save) => (hangar.save = save),
    failed: (reason) => failures.push(reason),
  });
  const bus = new EventBus();
  // The bus is emptied with every write: a player's purchases never share one frame.
  const hangar: Hangar = new Hangar(registry, store.load().save, bus, () => {
    bus.flush();
    saver.request(true);
  });
  const fly = (mission: MissionData, rank: Rank) => {
    expect(nextMission(registry, hangar.save)).toBe(mission.id);
    return hangar.settle({
      missionId: mission.id, success: true, reason: 'cleared', timeSec: 200, rank, killRewards: NOTHING,
      gain: missionGain(registry.tuning, mission.clearReward, NOTHING, rank), ammoCost: 0, convoySurvivors: null,
    });
  };
  const research = (id: string) => {
    for (const step of missing(hangar.save, id)) expect(hangar.unlock('striker', step).ok, step).toBe(true);
  };
  return { hangar, storage, open, failures, fly, research };
}

/** Income of the clears alone after each mission, the starting funds included. */
const earned = (rank: Rank) => {
  let sum: Cost = { supplyPoints: registry.tuning.economy.startSupplyPoints, coreSalvage: registry.tuning.economy.startCoreSalvage };
  return [sum, ...campaign.map((m) => (sum = total([sum, missionGain(registry.tuning, m.clearReward, NOTHING, rank)])))];
};

describe('reaching the units', () => {
  it('leaves no unit out of reach once the campaign is won', () => {
    const { hangar, fly, research } = newGame();
    for (const m of campaign) fly(m, 'B');
    hangar.save.resources = { supplyPoints: 9_999_999, coreSalvage: 99_999 };
    for (const s of registry.strikers) if (!hangar.save.unlocked.strikerIds.includes(s.id)) research(s.id);
    expect(hangar.save.unlocked.strikerIds).toHaveLength(registry.strikers.length);
  });

  it('lets one pass at rank C pay for any single unit, at most four sorties after its gate', () => {
    const income = earned('C');
    const late = registry.strikers
      .filter((s) => gate(s.id) >= 8)
      .filter((s) => !covers(income[Math.min(campaign.length, gate(s.id) + 4)]!, priceOf(chain(s.id))));
    expect(late.map((s) => s.id)).toEqual([]);
  });

  it('gives every locked unit and weapon a pilot who joins', () => {
    for (const item of [...registry.strikers, ...registry.weapons]) {
      const tag = item.requiredCharacterTag;
      if (tag) expect(registry.characters.some((c) => c.availability === 'mvp' && c.tags.includes(tag)), item.id).toBe(true);
    }
  });

  it("opens all of Shimohara's Tainan and 251 units with the first chapter and pays for them all early in the third", () => {
    const hers = registry.strikers.filter((s) => /台南航空隊|第二五一航空隊/.test(s.displayName));
    expect(hers.length).toBeGreaterThanOrEqual(12);
    for (const s of hers) {
      expect(s.pilotBonus!.some((b) => b.characterIds.includes('shimohara_sadako')), s.id).toBe(true);
      expect(gate(s.id), s.id).toBeLessThanOrEqual(8);
    }
    const everything = [...new Set(hers.flatMap((s) => chain(s.id)))];
    expect(covers(earned('B')[15]!, priceOf(everything))).toBe(true);
  });
});

describe('keeping one line up to date', () => {
  const GUN = 'mg42';
  const CANNON = 'mg151_20';
  const levelsOf = (target: 'striker' | 'weapon', kind = '') =>
    registry.upgrades.filter((u) => u.target === target && (target === 'striker' || u.appliesToKinds.includes(kind as never)));

  /** Buys the gun, then the cheapest fighter of the best open tier, then refits what it flies. */
  function follow(nation: StrikerData['nationality'], rank: Rank) {
    const game = newGame();
    const { hangar } = game;
    // She flies foreign lines without the home bonus, so a pilot of ordinary magic stands for the player here.
    const pilot = registry.characters.find((c) => !c.requiresMissionId && c.availability === 'mvp' && c.mpMax >= LOW_MP)!;
    hangar.selectCharacter(pilot.id);
    const lags: { lag: number; allowed: number }[] = [];
    const boughtAt: Record<string, number> = {};
    /** Missions after which the unit and the gun flown had every refit. */
    const refitted: number[] = [];
    let opened = 0;
    let best = 0;
    const shop = (n: number) => {
      const buyGun = (id: string) => {
        if (!hangar.save.unlocked.weaponIds.includes(id) && hangar.unlock('weapon', id).ok) boughtAt[id] = n;
      };
      buyGun(GUN);
      const line = registry.strikers.filter(
        (s) => s.nationality === nation && FIGHTERS.includes(s.category) && !isSpecial(s) && !s.requiredCharacterTag && gate(s.id) <= n,
      );
      const top = Math.max(...line.map((s) => s.tier));
      const cost = (s: StrikerData) => priceOf(missing(hangar.save, s.id)).supplyPoints;
      if (top > best) {
        if (gate(line.filter((s) => s.tier === top)[0]!.id) === n) opened = n;
        const target = line.filter((s) => s.tier === top).sort((a, b) => cost(a) - cost(b))[0]!;
        if (!covers(hangar.save.resources, priceOf(missing(hangar.save, target.id)))) return;
        game.research(target.id);
        best = top;
        hangar.setLoadout({ strikerId: target.id });
        // A line that leads through a unit only one pilot may fly (the P-80) costs a tier more.
        const detour = chain(target.id).some((id) => registry.striker(id).requiredCharacterTag);
        lags.push({ lag: n - opened, allowed: opened === 0 ? 6 : detour ? 7 : 4 });
      }
      buyGun(CANNON);
      if (boughtAt[CANNON] !== undefined) hangar.setLoadout({ mainWeaponId: CANNON });
      const { strikerId, mainWeaponId } = hangar.loadout;
      for (let level = 1; level <= 5; level++) {
        for (const u of levelsOf('striker')) if ((hangar.save.upgradeLevels.strikers[strikerId]?.[u.id] ?? 0) < level) hangar.upgrade('striker', strikerId, u.id);
        for (const u of levelsOf('weapon', registry.weapon(mainWeaponId).kind)) {
          if ((hangar.save.upgradeLevels.weapons[mainWeaponId]?.[u.id] ?? 0) < level) hangar.upgrade('weapon', mainWeaponId, u.id);
        }
      }
      const full = (levels: Record<string, number>, list: typeof registry.upgrades) => list.every((u) => levels[u.id] === u.maxLevel);
      if (
        full(hangar.save.upgradeLevels.strikers[strikerId] ?? {}, levelsOf('striker')) &&
        full(hangar.save.upgradeLevels.weapons[mainWeaponId] ?? {}, levelsOf('weapon', registry.weapon(mainWeaponId).kind))
      ) refitted.push(n);
      const sortie = hangar.sortie();
      expect(sortie.errors, `${nation} after ${n}`).toEqual([]);
      // Buying the next tier must never be a punishment for the one who flies it.
      expect(sortie.overload, `${nation} after ${n}: ${strikerId}`).toBe(false);
    };
    shop(0);
    for (const m of campaign) {
      game.fly(m, rank);
      shop(m.order);
    }
    return { ...game, lags, boughtAt, refitted };
  }

  it.each(NATIONS)('%s: a rank C pilot flies the newest tier soon after it opens, with sorties left at full refit', (nation) => {
    const { lags, boughtAt, refitted } = follow(nation, 'C');
    expect(lags.length).toBeGreaterThanOrEqual(3);
    // The first tiers are open from the start and saved up for.
    for (const { lag, allowed } of lags) expect(lag).toBeLessThanOrEqual(allowed);
    expect(boughtAt[GUN]).toBe(0);
    expect(boughtAt[CANNON]).toBeLessThanOrEqual(12);
    expect(refitted.length).toBeGreaterThanOrEqual(4);
  });

  it('asks no salvage for the first two refits and more with every level after them', () => {
    for (const u of registry.upgrades) {
      expect(u.costByLevel[0]!.coreSalvage, u.id).toBe(0);
      if (u.target === 'striker') expect(u.costByLevel[1]!.coreSalvage, u.id).toBe(0);
      const salvage = u.costByLevel.slice(1).map((c) => c.coreSalvage);
      salvage.slice(1).forEach((x, i) => expect(x, u.id).toBeGreaterThan(salvage[i]!));
    }
  });

  it('spends salvage at about the rate it comes in, and never short of it', () => {
    const income = earned('C');
    const refit = total(levelsOf('striker').flatMap((u) => u.costByLevel));
    for (const nation of NATIONS) {
      const late = registry.strikers.filter((s) => s.nationality === nation && gate(s.id) >= 13 && !isSpecial(s));
      for (const s of late) {
        const need = total([priceOf(chain(s.id)), refit]);
        const paid = income.find((x) => x.supplyPoints >= need.supplyPoints)!;
        expect(paid.coreSalvage, s.id).toBeGreaterThanOrEqual(need.coreSalvage);
        expect(need.coreSalvage / paid.coreSalvage, s.id).toBeGreaterThan(0.5);
      }
    }
  });
});

describe('magic demand of the newest unit', () => {
  const { magic } = registry.tuning;
  const pilots = registry.characters.filter((c) => c.availability === 'mvp');
  const CHAPTERS = [0, 8, 13, 18, 20, 23, 26, 27, 31, 36];
  const circuit = registry.upgrades.find((u) => u.effects.some((e) => e.stat === 'reqMagic' && e.valueByLevel[0]! < 1))!.id;
  const load = (characterId: string, strikerId: string, training: number, level = 0) =>
    deriveLoadout(registry, {
      characterId,
      training,
      loadout: { ...registry.character(characterId).defaultLoadout, strikerId },
      levels: { striker: { [circuit]: level }, main: {}, secondary: {} },
    }).magicLoad;
  const fighters = (nation: string, n: number) =>
    registry.strikers.filter((s) => s.nationality === nation && FIGHTERS.includes(s.category) && !isSpecial(s) && !s.requiredCharacterTag && gate(s.id) <= n);
  /** The same choice as `follow`: the cheapest fighter of the best open tier. */
  const newest = (nation: string, n: number) => {
    const line = fighters(nation, n);
    const top = Math.max(...line.map((s) => s.tier));
    return line.filter((s) => s.tier === top).sort((a, b) => priceOf(chain(a.id)).supplyPoints - priceOf(chain(b.id)).supplyPoints)[0]!;
  };
  const cases = pilots.flatMap((c) =>
    CHAPTERS.filter((n) => n >= order(c.requiresMissionId)).map((n) => ({ c, n, unit: newest(c.nationality, n) })),
  );

  it('stays within reach of every pilot of ordinary magic, unrefitted, in every chapter', () => {
    for (const { c, n, unit } of cases.filter((x) => x.c.mpMax >= LOW_MP)) {
      expect(load(c.id, unit.id, n), `${c.id} ${unit.id} after ${n}`).toBeLessThanOrEqual(magic.loadOver);
    }
    const start = pilots.find((c) => !c.requiresMissionId && c.mpMax >= LOW_MP)!;
    for (const nation of NATIONS) {
      for (const n of CHAPTERS) expect(load(start.id, newest(nation, n).id, n), `${start.id} ${nation} after ${n}`).toBeLessThanOrEqual(magic.loadOver);
    }
  });

  it('is mostly in the safe band with the two refits that cost no salvage', () => {
    const safe = cases.filter(({ c, n, unit }) => load(c.id, unit.id, n, 2) <= magic.loadWarn);
    expect(safe.length / cases.length).toBeGreaterThan(0.85);
  });

  it('leaves the pilots of little magic a current fighter in every chapter, but not the heavy jets', () => {
    const low = pilots.filter((c) => c.mpMax < LOW_MP);
    expect(low.length).toBeGreaterThan(1);
    for (const c of low) {
      for (const n of CHAPTERS.filter((x) => x >= order(c.requiresMissionId))) {
        const top = newest(c.nationality, n).tier;
        const near = fighters(c.nationality, n).filter((s) => s.tier >= top - 1);
        expect(near.some((s) => load(c.id, s.id, n, 2) <= magic.loadOver), `${c.id} after ${n}`).toBe(true);
      }
    }
    const weakest = [...low].sort((a, b) => a.mpMax - b.mpMax)[0]!;
    const jets = fighters(weakest.nationality, 36).filter((s) => s.category === 'jet' && s.tier === 10);
    expect(jets.length).toBeGreaterThan(0);
    for (const s of jets) expect(load(weakest.id, s.id, 36, 2), s.id).toBeGreaterThan(magic.loadOver);
    // Without a campaign behind her nobody of ordinary magic tames them either.
    for (const s of jets) expect(load('kanno_naoe', s.id, 0, 2), s.id).toBeGreaterThan(magic.loadOver);
  });

  it('eases with every new mission, not with repeats or the endless mode', () => {
    const { hangar, fly } = newGame();
    const seen = [trainingOf(registry, hangar.save)];
    for (const m of campaign) {
      fly(m, 'C');
      seen.push(trainingOf(registry, hangar.save));
    }
    expect(seen).toEqual(seen.map((_, i) => i));
    const endless = registry.missions.find((m) => m.objective.type === 'endless')!;
    for (const id of [endless.id, campaign[0]!.id]) hangar.save.missions[id] = { clearCount: 9, bestRank: 'S', bestTimeSec: 1 };
    expect(trainingOf(registry, hangar.save)).toBe(campaign.length);
    expect(selectionOf(registry, hangar.save, hangar.characterId, hangar.loadout).training).toBe(campaign.length);
    const muls = seen.map((n) => trainingMul(registry.tuning, n));
    expect(muls[0]).toBe(1);
    muls.slice(1).forEach((x, i) => {
      expect(x).toBeLessThanOrEqual(muls[i]!);
      expect(muls[i]! - x).toBeLessThan(0.03);
    });
    expect(Math.min(...muls)).toBe(magic.trainMin);
  });
});

describe('units nobody can fly yet', () => {
  it('names who will, until she joins', () => {
    const { hangar, fly } = newGame();
    const tagged = [...registry.strikers, ...registry.weapons].filter((x) => x.requiredCharacterTag);
    expect(tagged.length).toBeGreaterThan(0);
    expect(waitingPilot(registry, hangar.save, null)).toBeNull();
    let warned = 0;
    for (const m of campaign) {
      for (const { id, requiredCharacterTag: tag } of tagged) {
        const able = registry.characters.filter((c) => c.availability === 'mvp' && c.tags.includes(tag!));
        const joined = able.some((c) => hangar.save.unlocked.characterIds.includes(c.id));
        const pilot = waitingPilot(registry, hangar.save, tag);
        expect(pilot === null, `${id} before ${m.id}`).toBe(joined);
        if (!pilot) continue;
        warned++;
        expect(able).toContain(pilot);
        expect(order(pilot.requiresMissionId)).toBe(Math.min(...able.map((c) => order(c.requiresMissionId))));
      }
      fly(m, 'B');
    }
    expect(warned).toBeGreaterThan(0);
    for (const x of tagged) expect(waitingPilot(registry, hangar.save, x.requiredCharacterTag), x.id).toBeNull();
  });
});

describe('late research', () => {
  it('opens something new for every nation after chapter three, and leaves no hole in the late tiers', () => {
    for (const nation of NATIONS) {
      const own = registry.strikers.filter((s) => s.nationality === nation && !isSpecial(s));
      expect(own.filter((s) => gate(s.id) > 18).length, nation).toBeGreaterThan(0);
      for (const tier of [7, 8, 9]) expect(own.some((s) => s.tier === tier), `${nation} ${tier}`).toBe(true);
    }
    for (const nation of ['suomus', 'gallia']) {
      expect(new Set(registry.strikers.filter((s) => s.nationality === nation).map((s) => gate(s.id)).filter((n) => n > 18)).size, nation).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('who joins when', () => {
  it('follows the campaign: three at the start, the rest of the 502nd in chapter one, the 501st from mission 18', () => {
    const { hangar, fly } = newGame();
    expect(hangar.save.unlocked.characterIds).toHaveLength(3);
    const joined = campaign.flatMap((m) => fly(m, 'B').map((id) => [m.order, registry.character(id).unit] as const));
    expect([...new Set(joined.map(([n]) => n))]).toEqual([1, 2, 3, 18, 22, 26, 30]);
    for (const [n, unit] of joined) if (n >= 18) expect(unit).toBe('501');
    expect(hangar.save.unlocked.characterIds).toHaveLength(registry.characters.filter((c) => c.availability === 'mvp').length);
  });
});

describe('the save over a whole campaign', () => {
  const plain = (save: SaveData) => {
    const copy = JSON.parse(JSON.stringify(save)) as SaveData;
    copy.unlocked.characterIds.sort();
    return copy;
  };

  it('reads back unchanged after every sortie and stays small', () => {
    const { hangar, storage, open, failures, fly } = newGame();
    for (const m of campaign) {
      fly(m, 'B');
      for (const s of registry.strikers) if (gate(s.id) <= m.order && hangar.save.resources.supplyPoints > 20_000) hangar.unlock('striker', s.id);
      const loaded = open().load();
      expect([loaded.status, loaded.repairs], m.id).toEqual(['ok', []]);
      expect(plain(loaded.save), m.id).toEqual(plain(hangar.save));
    }
    expect(failures).toEqual([]);
    for (const key of SLOT_KEYS) expect(storage.getItem(key)!.length).toBeLessThan(40_000);
  });

  it.each([1, 2])('carries a version %i save from the middle of the campaign over, refunding refits at the old price', (version) => {
    const { hangar, fly } = newGame();
    for (const m of campaign.slice(0, 18)) fly(m, 'B');
    const old = JSON.parse(JSON.stringify(hangar.save)) as SaveData;
    old.unlocked.strikerIds.push('me163');
    old.upgradeLevels.strikers['me163'] = Object.fromEntries(levelIds().map((id) => [id, id === levelIds()[0] ? 5 : 0]));
    const storage = memory();
    storage.setItem(SLOT_KEYS[0], JSON.stringify({ ...old, saveVersion: version }));
    const store = new SaveStore(storage, registry, saveSchema as object);
    const { save, status } = store.load();
    expect(status).toBe('ok');
    expect(save.resources).toEqual(total([old.resources, { supplyPoints: 12450, coreSalvage: 28 }, { supplyPoints: 5900, coreSalvage: 7 }]));
    expect(save.missions).toEqual(old.missions);
    const written = store.write(save);
    expect(plain(new SaveStore(storage, registry, saveSchema as object).load().save)).toEqual(plain(written));
  });
  const levelIds = () => registry.upgrades.filter((u) => u.target === 'striker').map((u) => u.id);
});
