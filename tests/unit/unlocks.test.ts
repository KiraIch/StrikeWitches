/** Mission unlocks, the great shield and the limited strike, through the real step. */
import { describe, expect, it } from 'vitest';
import saveSchema from '../../schemas/save.schema.json';
import { createSimulation } from '../../src/app/simulation';
import { createDamagePort } from '../../src/combat/damage';
import { FORWARD, rotate, v3 } from '../../src/core/math';
import { EventBus } from '../../src/core/eventBus';
import type { InputSnapshot, MissionResult, Selection } from '../../src/core/types';
import { Hangar } from '../../src/hangar/hangar';
import { loadoutErrors, selectionOf } from '../../src/hangar/rules';
import { buildSnapshot } from '../../src/input/mapping';
import { touchLayout, TouchControls, NO_INSETS } from '../../src/input/touch';
import { createMagic } from '../../src/magic/magic';
import { unlock } from '../../src/hangar/transactions';
import { defaultSavedLoadout, newSave, repairSave, SaveStore, SLOT_KEYS } from '../../src/save/save';
import { input, registry } from './helpers';

const START = ['karibuchi_hikari', 'kanno_naoe', 'nikka_katajainen'];
const BY_MISSION: Record<string, string[]> = {
  mission_01: ['edytha_rossmann', 'georgette_lemare', 'shimohara_sadako'],
  mission_02: ['aleksandra_pokryshkin', 'gundula_rall', 'waltrud_krupinski'],
  mission_03: ['karibuchi_takami'],
  mission_18: ['lynette_bishop', 'miyafuji_yoshika', 'sakamoto_mio'],
  mission_22: ['erica_hartmann', 'gertrud_barkhorn', 'minna_wilcke'],
  mission_26: ['charlotte_yeager', 'francesca_lucchini', 'perrine_clostermann'],
  mission_30: ['eila_juutilainen', 'sanya_litvyak'],
};
const fresh = () => newSave(registry, saveSchema, new Date(0));
const won = (missionId: string): MissionResult => ({
  missionId,
  success: true,
  reason: 'cleared',
  timeSec: 60,
  rank: 'B',
  killRewards: { supplyPoints: 0, coreSalvage: 0 },
  gain: { supplyPoints: 0, coreSalvage: 0 },
  ammoCost: 0,
  convoySurvivors: null,
});

describe('characters join through missions', () => {
  it('starts with three of the 502nd and adds each group with its issued gear', () => {
    const hangar = new Hangar(registry, fresh(), new EventBus(), () => {});
    expect([...hangar.save.unlocked.characterIds].sort()).toEqual([...START].sort());
    hangar.selectCharacter('minna_wilcke');
    expect(hangar.characterId).toBe(START[0]);
    for (const [mission, ids] of Object.entries(BY_MISSION)) {
      expect(hangar.settle(won(mission)).sort()).toEqual(ids);
      for (const id of ids) expect(loadoutErrors(registry, hangar.save, id, hangar.save.loadouts[id]!), id).toEqual([]);
      expect(hangar.settle(won(mission))).toEqual([]);
    }
  });

  it('keeps a legal old loadout on joining and replaces an illegal one', () => {
    const old = fresh();
    const legal = { ...old.loadouts[START[0]!]!, ...registry.character('perrine_clostermann').defaultLoadout };
    // A striker nobody has researched yet.
    const illegal = { ...legal, strikerId: 'j7w1_shinden' };
    old.loadouts['perrine_clostermann'] = legal;
    old.loadouts['charlotte_yeager'] = illegal;
    const hangar = new Hangar(registry, old, new EventBus(), () => {});
    hangar.settle(won('mission_26'));
    expect(hangar.save.loadouts['perrine_clostermann']).toEqual(legal);
    expect(hangar.save.loadouts['charlotte_yeager']).not.toEqual(illegal);
    expect(loadoutErrors(registry, hangar.save, 'charlotte_yeager', hangar.save.loadouts['charlotte_yeager']!)).toEqual([]);
  });

  it('locks an older save down to its cleared missions and leaves the locked loadouts alone', () => {
    const old = fresh();
    old.unlocked.characterIds = registry.characters.map((c) => c.id);
    old.activeCharacterId = 'sanya_litvyak';
    old.missions['mission_26'] = { clearCount: 1, bestRank: 'B', bestTimeSec: 60 };
    const kept = { ...old.loadouts[START[0]!]!, ...registry.character('sanya_litvyak').defaultLoadout };
    old.loadouts['sanya_litvyak'] = kept;
    const { save } = repairSave(registry, old);
    expect([...save.unlocked.characterIds].sort()).toEqual([...START, ...BY_MISSION['mission_26']!].sort());
    // The first joined witch in data order.
    expect(save.activeCharacterId).toBe('charlotte_yeager');
    expect(save.loadouts['sanya_litvyak']).toEqual(kept);
    // Issued gear does nothing for someone who has not joined.
    expect(loadoutErrors(registry, save, 'sanya_litvyak', kept)).toContain('E_NOT_UNLOCKED');
  });
});

describe('basic default gear', () => {
  const STARTERS: Record<string, string> = {
    fuso: 'ki10_type95', britannia: 'nimrod', karlsland: 'he51', liberion: 'f2f',
    gallia: 's510', romagna: 'cr32', orussia: 'i16', suomus: 'fokker_d21',
  };
  const ADVANCED = ['reppumaru', 's18_at_rifle', 'lahti_l39', 'fliegerhammer', 'mg151_20', 'mg42'];

  it("gives every witch her nation's starter, a basic gun and only her own blade", () => {
    for (const c of registry.characters) {
      const l = c.defaultLoadout;
      expect(l.strikerId, c.id).toBe(STARTERS[c.nationality]);
      expect(l.mainWeaponId, c.id).toBe(c.tags.includes('precision.ballistics') ? 'boys_at_rifle' : 'type99_2_2_kai');
      expect(l.dualWield, c.id).toBe(false);
      const blade = { sakamoto_mio: 'fuso_gunto', perrine_clostermann: 'rapier' }[c.id] ?? null;
      expect(l.secondaryWeaponId, c.id).toBe(blade);
    }
  });

  it('leaves the advanced gear behind research with a reachable chain', () => {
    const save = fresh();
    for (const id of ADVANCED) {
      expect(save.unlocked.weaponIds, id).not.toContain(id);
      expect(registry.weapon(id).unlockCost.supplyPoints, id).toBeGreaterThan(0);
    }
    const reachable = (id: string): boolean => {
      const s = registry.striker(id);
      return s.prerequisiteStrikerIds.every(reachable) && (s.requiresMissionId === null || !!registry.mission(s.requiresMissionId));
    };
    for (const id of ['a6m3a_zero22ko', 'spitfire_mk9', 'n1k2j_shidenkai', 'bf109k4', 'fw190d9', 'i225', 'p51d']) {
      expect(save.unlocked.strikerIds, id).not.toContain(id);
      expect(registry.striker(id).unlockCost.supplyPoints, id).toBeGreaterThan(0);
      expect(reachable(id), id).toBe(true);
    }
  });

  it('drops formerly issued gear from an old loadout and keeps what was paid for', () => {
    const old = fresh();
    old.missions['mission_22'] = { clearCount: 1, bestRank: 'B', bestTimeSec: 60 };
    old.unlocked.strikerIds.push('a6m3a_zero22ko');
    old.resources = { supplyPoints: 123, coreSalvage: 4 };
    old.upgradeLevels.strikers['bf109k4'] = { ...old.upgradeLevels.strikers['ki10_type95']!, engine_tuning: 2 };
    old.loadouts['minna_wilcke'] = { ...old.loadouts[START[0]!]!, strikerId: 'bf109k4', mainWeaponId: 'mg42' };
    old.loadouts[START[0]!] = { ...old.loadouts[START[0]!]!, strikerId: 'a6m3a_zero22ko' };
    const { save } = repairSave(registry, old);
    expect(save.loadouts['minna_wilcke']).toEqual(defaultSavedLoadout(registry, 'minna_wilcke'));
    // Already owned, so it stays equipped.
    expect(save.loadouts[START[0]!]!.strikerId).toBe('a6m3a_zero22ko');
    expect(save.upgradeLevels.strikers['bf109k4']!.engine_tuning).toBe(2);
    expect(save.unlocked.strikerIds).toContain('a6m3a_zero22ko');
    expect(save.resources).toEqual(old.resources);
  });

  it('takes the former gifts out of a version 1 save once, and not after they are researched', () => {
    const GIFTS = ['a6m3a_zero22ko', 'spitfire_mk9'];
    const old = fresh();
    old.saveVersion = 1;
    old.revision = 4;
    old.resources = { supplyPoints: 5000, coreSalvage: 50 };
    old.unlocked.strikerIds.push(...GIFTS);
    old.upgradeLevels.strikers['spitfire_mk9'] = { ...old.upgradeLevels.strikers['ki10_type95']!, engine_tuning: 3 };
    old.loadouts[START[0]!] = { ...old.loadouts[START[0]!]!, strikerId: 'a6m3a_zero22ko' };
    const map = new Map([[SLOT_KEYS[0] as string, JSON.stringify(old)]]);
    const store = new SaveStore(
      {
        getItem: (k) => map.get(k) ?? null,
        setItem: (k, v) => void map.set(k, v),
        removeItem: (k) => void map.delete(k),
      },
      registry,
      saveSchema,
    );

    const loaded = store.load();
    expect(loaded.status).toBe('ok');
    expect(loaded.save.saveVersion).toBe(3);
    for (const id of GIFTS) expect(loaded.save.unlocked.strikerIds).not.toContain(id);
    expect(loaded.save.loadouts[START[0]!]).toEqual(defaultSavedLoadout(registry, START[0]!));
    expect(loaded.save.upgradeLevels.strikers['spitfire_mk9']!.engine_tuning).toBe(3);
    expect(loaded.save.resources).toEqual(old.resources);

    // Since the timeline pass the Mk IX is researched from the Mk V.
    loaded.save.unlocked.strikerIds.push(...registry.striker('spitfire_mk9').prerequisiteStrikerIds);
    const bought = unlock(registry, loaded.save, 'striker', 'spitfire_mk9');
    if (!bought.ok) throw new Error(bought.reason);
    store.write(bought.save);
    // The version 1 slot is still there; the newer one wins and keeps the purchase.
    const again = store.load().save;
    expect(again.unlocked.strikerIds).toContain('spitfire_mk9');
    expect(again.upgradeLevels.strikers['spitfire_mk9']!.engine_tuning).toBe(3);
  });

  it('can pay for a first upgrade from the starting supplies', () => {
    const first = registry.upgrades.filter((u) => u.target === 'striker').map((u) => u.costByLevel[0]!);
    for (const cost of first) {
      expect(cost.supplyPoints).toBeLessThanOrEqual(fresh().resources.supplyPoints);
      expect(cost.coreSalvage).toBe(0);
    }
  });
});

function sortie(characterId: string, patch: Partial<Selection> = {}, secondary?: string) {
  const bus = new EventBus();
  const loadout = { ...registry.character(characterId).defaultLoadout };
  if (secondary) loadout.secondaryWeaponId = secondary;
  const s = createSimulation(registry, { characterId, loadout, ...patch }, bus);
  const p = s.world.player;
  const step = (n: number, snapshot: Partial<InputSnapshot> = {}) => {
    for (let i = 0; i < n; i++) s.step(input(snapshot));
  };
  const spawn = (enemyId: string, ahead: number) =>
    s.enemies.spawn(enemyId, v3(p.position.x, p.position.y, p.position.z - ahead), v3(0, 0, 1));
  return { ...s, bus, p, step, spawn };
}

describe('the great shield', () => {
  const GUARDIAN = 'miyafuji_yoshika';
  /** Shield up through the real step, then one hit on the witch or on a ship nearby. */
  const shielded = (id: string) => {
    const s = sortie(id);
    s.step(60, { shield: true });
    expect(s.p.shieldState).toBe('UP');
    return s;
  };

  it('costs 0.4 times as much to hold and to block', () => {
    const [strong, plain] = [shielded(GUARDIAN), shielded('lynette_bishop')];
    const spent = (s: typeof strong) => {
      const before = s.p.mp;
      s.damage.applyToActor(s.p.actorId, 30, { sourceId: 'e', toSource: rotate(s.p.orientation, FORWARD) });
      return (before - s.p.mp) / (30 * s.p.derived.blockMpPerDamage);
    };
    expect(spent(strong)).toBeCloseTo(0.4);
    expect(spent(plain)).toBeCloseTo(1);
  });

  it('blocks for a ship within reach, and only from the side it faces', () => {
    const s = shielded(GUARDIAN);
    const character = registry.character(GUARDIAN);
    const ship = (x: number) => ({
      actorId: 'ship', kind: 'convoy' as const, faction: 'ally' as const, defId: 'ship', position: v3(s.p.position.x + x, s.p.position.y, s.p.position.z),
      orientation: s.p.orientation, velocity: v3(), hp: 100, hpMax: 100, alive: true,
    });
    const ahead = rotate(s.p.orientation, FORWARD);
    const hit = (target: ReturnType<typeof ship>, toSource = ahead) => {
      const magic = createMagic(s.p, character, registry.tuning, s.bus);
      createDamagePort(s.p, magic, registry.tuning, s.bus, [target], character.shieldCoverM).applyToActor('ship', 40, { sourceId: 'e', toSource });
      return target.hp;
    };
    expect(hit(ship(100))).toBe(100);
    expect(hit(ship(400))).toBe(60);
    expect(hit(ship(100), v3(-ahead.x, -ahead.y, -ahead.z))).toBe(60);
  });
});

describe('the limited strike', () => {
  const SWORD = 'sakamoto_mio';
  const open = () => sortie(SWORD, { ultimate: true }, 'reppumaru');
  const strike = (s: ReturnType<typeof open>) => {
    s.step(1, { ultimatePressed: true });
    s.step(100);
  };

  it('opens with mission_20 and only with its sword', () => {
    const save = fresh();
    const own = defaultSavedLoadout(registry, SWORD);
    const loadout = { ...own, secondaryWeaponId: 'reppumaru' };
    // Joined already, so only the sword's mission is left to open the strike.
    save.missions[registry.character(SWORD).requiresMissionId!] = { clearCount: 1, bestRank: 'B', bestTimeSec: 60 };
    save.unlocked.characterIds.push(SWORD);
    save.loadouts[SWORD] = own;
    expect(selectionOf(registry, save, SWORD, loadout).ultimate).toBe(false);
    save.missions['mission_20'] = { clearCount: 1, bestRank: 'B', bestTimeSec: 60 };
    expect(selectionOf(registry, save, SWORD, loadout).ultimate).toBe(true);
    expect(selectionOf(registry, save, SWORD, own).ultimate).toBe(false);
    expect(sortie(SWORD, { ultimate: true }).p.ultimate).toBeNull();
    expect(sortie(SWORD, {}, 'reppumaru').p.ultimate).toBeNull();
  });

  it('draws visibly, strips every plate of a large enemy, and works twice', () => {
    const s = open();
    s.spawn('neuroi_bomber_l', 120);
    const enemy = s.world.enemies[0]!;
    s.step(1, { ultimatePressed: true });
    expect(s.p.ultimate!.chargeSec).toBeGreaterThan(0.5);
    expect(enemy.plates.every((x) => x.state === 'INTACT')).toBe(true);
    s.step(100);
    expect(enemy.plates.every((x) => x.state === 'BROKEN')).toBe(true);
    // The core was still covered, so it survives the first strike.
    expect(enemy.alive).toBe(true);
    expect(s.p.ultimate!.usesLeft).toBe(1);
    s.step(120);
    strike(s);
    expect(s.p.ultimate!.usesLeft).toBe(0);
    s.step(120);
    s.step(1, { ultimatePressed: true });
    expect(s.p.ultimate!.chargeSec).toBe(0);
  });

  it('kills an exposed core, spares what is behind or too far, and leaves ships alone', () => {
    const s = open();
    s.spawn('neuroi_fighter_m', 100);
    s.spawn('neuroi_fighter_m', 600);
    s.spawn('neuroi_fighter_m', -100);
    const [near, far, behind] = s.world.enemies;
    // Shell already off: the core is exposed when the strike lands.
    for (const plate of near!.plates) s.enemies.applyPlateDamage(near!.actorId, plate.plateId, 1e6, 1, near!.position);
    strike(s);
    expect(near!.alive).toBe(false);
    for (const e of [far!, behind!]) expect(e.plates.every((x) => x.state === 'INTACT')).toBe(true);
    expect(s.world.convoy).toEqual([]);
  });

  it('has a key, a pad button and a touch button', () => {
    const base = { keys: new Set<string>(), pressed: new Set<string>(), mouseDx: 0, mouseDy: 0, pad: null, prevPadButtons: [] };
    const read = (patch: object) => buildSnapshot({ ...base, ...patch }, registry.tuning, 1, 1 / 60).ultimatePressed;
    expect(read({ pressed: new Set(['KeyG']) })).toBe(true);
    expect(read({ pad: { axes: [], buttons: Array.from({ length: 16 }, (_, i) => i === 8) } })).toBe(true);
    for (const [w, h] of [[812, 375], [667, 375]] as const) {
      const layout = touchLayout(w, h, NO_INSETS, registry.tuning.touch.stickRadiusPx, true);
      const controls = new TouchControls();
      const at = layout.buttons.ultimate;
      controls.down(1, at.x, at.y, layout);
      expect(read({ touch: controls.sample(registry.tuning.touch.stickRadiusPx) })).toBe(true);
      const all = Object.values(layout.buttons);
      for (const other of all) if (other !== at) expect(Math.hypot(other.x - at.x, other.y - at.y)).toBeGreaterThan(other.r + at.r);
      expect(Math.hypot(layout.stickHome.x - at.x, layout.stickHome.y - at.y)).toBeGreaterThan(layout.stickHome.r + at.r);
    }
    expect(touchLayout(812, 375, NO_INSETS, 60).buttons.ultimate).toBeUndefined();
  });
});
