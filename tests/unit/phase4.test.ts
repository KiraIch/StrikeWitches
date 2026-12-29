import { describe, expect, it, vi } from 'vitest';
import { createSimulation } from '../../src/app/simulation';
import { EventBus } from '../../src/core/eventBus';
import type { AmmoType, SaveData, SavedLoadout } from '../../src/core/types';
import { saveSchema } from '../../src/data/bundled';
import { checkForbiddenKeys } from '../../src/data/crossCheck';
import { Hangar, patchLoadout } from '../../src/hangar/hangar';
import { panelOf, savedPanel } from '../../src/hangar/panel';
import { deriveLoadout, loadoutErrors, selectionOf, unlockedAmmo } from '../../src/hangar/rules';
import { unlock, upgrade, zeroLevels } from '../../src/hangar/transactions';
import { MIGRATIONS, CORRUPT_KEY, newSave, repairSave, Saver, SaveStore, SLOT_KEYS, type StorageLike } from '../../src/save/save';
import { GHOST_CLICK_MS, isGhostClick } from '../../src/ui/screens/dom';
import { CASES, input, registry, testRegistry, type Case } from './helpers';

const NOW = new Date('2026-01-01T00:00:00.000Z');
const HEALER = 'miyafuji_yoshika';
const SWORD = 'sakamoto_mio';

/** A new save that has cleared the mission after which the healer and the swordswoman join. */
function fresh(reg = registry): SaveData {
  const save = newSave(reg, saveSchema, NOW);
  save.missions[reg.character(HEALER).requiresMissionId!] = { clearCount: 1, bestRank: 'B', bestTimeSec: 60 };
  const repaired = repairSave(reg, save).save;
  // The cases below were written for the former free starters; they are researched units now.
  for (const id of ['a6m3a_zero22ko', 'spitfire_mk9']) {
    repaired.unlocked.strikerIds.push(id);
    repaired.upgradeLevels.strikers[id] = zeroLevels(reg, 'striker');
  }
  repaired.loadouts[HEALER]!.strikerId = 'a6m3a_zero22ko';
  return repaired;
}

const memory = () => {
  const map = new Map<string, string>();
  const storage: StorageLike = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
  return { map, storage };
};
const storeOn = (storage: StorageLike | null) => new SaveStore(storage, registry, saveSchema, () => NOW);

/** Everything researched and every upgrade at its limit. */
function everything(reg = registry): SaveData {
  const save = fresh(reg);
  save.unlocked = {
    characterIds: reg.characters.map((c) => c.id),
    strikerIds: reg.strikers.map((s) => s.id),
    weaponIds: reg.weapons.map((w) => w.id),
  };
  const max = (target: 'striker' | 'weapon') =>
    Object.fromEntries(reg.upgrades.filter((u) => u.target === target).map((u) => [u.id, u.maxLevel]));
  save.upgradeLevels = {
    strikers: Object.fromEntries(reg.strikers.map((s) => [s.id, max('striker')])),
    weapons: Object.fromEntries(reg.weapons.filter((w) => w.ranged).map((w) => [w.id, max('weapon')])),
  };
  return save;
}

const loadoutOf = (patch: Partial<SavedLoadout> = {}): SavedLoadout => ({ ...fresh().loadouts[HEALER]!, ...patch });

const HAND_TUNED =
  'a6m3a_zero22ko a6m5_zero52 n1k2j_shidenkai j7w1_shinden bf109g2 bf109g6 bf109k4 fw190d9 spitfire_mk9 spitfire_mk22 ' +
  'fw190d6 p51d p51h g55_centauro g55s_strega vg39 vg39bis mig60 i225 p80_jet';

const STARTERS = ['ki10_type95', 'nimrod', 'he51', 'f2f', 's510', 'cr32', 'i16', 'fokker_d21'];

describe('new save', () => {
  it('equals the initial content of 01 §1.8', () => {
    const save = newSave(registry, saveSchema, NOW);
    expect(save.resources).toEqual({ supplyPoints: 1000, coreSalvage: 0 });
    expect(save.unlocked).toEqual({
      characterIds: registry.characters.filter((c) => c.availability === 'mvp' && !c.requiresMissionId).map((c) => c.id),
      strikerIds: registry.strikers.filter((s) => STARTERS.includes(s.id)).map((s) => s.id),
      weaponIds: ['type99_2_2_kai', 'boys_at_rifle', 'fuso_gunto'],
    });
    expect(Object.keys(save.upgradeLevels.weapons)).toEqual(['type99_2_2_kai', 'boys_at_rifle']);
    expect(save.activeCharacterId).toBe('karibuchi_hikari');
    expect(Object.keys(save.loadouts)).toEqual(['karibuchi_hikari', 'kanno_naoe', 'nikka_katajainen']);
    for (const id of save.unlocked.characterIds) expect(loadoutErrors(registry, save, id, save.loadouts[id]!), id).toEqual([]);
    expect(fresh().loadouts[SWORD]).toEqual({
      strikerId: 'ki10_type95',
      mainWeaponId: 'type99_2_2_kai',
      dualWield: false,
      mainAmmoType: 'ball',
      secondaryWeaponId: 'fuso_gunto',
      secondaryAmmoType: null,
    });
    expect(save.settings).toEqual({
      masterVolume: 0.8,
      bgmVolume: 0.7,
      sfxVolume: 0.8,
      mouseSensitivity: 1,
      invertY: false,
      reduceFlashes: false,
      holdToShield: true,
      holdToAim: false,
      quality: 'medium',
      difficulty: 'normal',
      showTips: true,
      wingmen: true,
    });
    expect(repairSave(registry, save)).toEqual({ save, repairs: [] });
    expect(checkForbiddenKeys('save.schema.json', saveSchema)).toEqual([]);
  });
});

describe('save file', () => {
  it('round-trips deeply equal, alternating the two slots', () => {
    const { map, storage } = memory();
    const store = storeOn(storage);
    expect(store.load().status).toBe('new');
    const first = store.write(fresh());
    const second = store.write({ ...first, resources: { supplyPoints: 7, coreSalvage: 2 } });
    expect([first.revision, second.revision]).toEqual([1, 2]);
    expect([...map.keys()].sort()).toEqual([...SLOT_KEYS]);
    const loaded = storeOn(storage).load();
    expect(loaded.status).toBe('ok');
    expect(loaded.repairs).toEqual([]);
    expect(loaded.save).toEqual(second);
    // The next write replaces the older slot.
    store.write(second);
    expect(JSON.parse(map.get(SLOT_KEYS[0])!).revision).toBe(3);
    expect(JSON.parse(map.get(SLOT_KEYS[1])!).revision).toBe(2);
  });

  it('fills in the companion setting for a save from before it, and keeps a choice', () => {
    const { map, storage } = memory();
    const old = JSON.parse(JSON.stringify(storeOn(storage).write(fresh())));
    delete old.settings.wingmen;
    map.set(SLOT_KEYS[0], JSON.stringify(old));
    const loaded = storeOn(storage).load();
    expect(loaded.status).toBe('ok');
    expect(loaded.repairs).toEqual([]);
    expect(loaded.save.settings.wingmen).toBe(true);
    const store = storeOn(storage);
    store.load();
    store.write({ ...loaded.save, settings: { ...loaded.save.settings, wingmen: false } });
    expect(storeOn(storage).load().save.settings.wingmen).toBe(false);
  });

  it.each(['{', 'null', '[]', '{"saveVersion":1}'])('reads the other slot when one holds %s', (junk) => {
    const { map, storage } = memory();
    const good = storeOn(storage).write(fresh());
    map.set(SLOT_KEYS[1], junk);
    const loaded = storeOn(storage).load();
    expect(loaded.status).toBe('ok');
    expect(loaded.save).toEqual(good);
    // The damaged slot is the one written next.
    storeOn(storage).write(loaded.save);
    expect(JSON.parse(map.get(SLOT_KEYS[1])!).revision).toBe(2);
    expect(JSON.parse(map.get(SLOT_KEYS[0])!).revision).toBe(1);
  });

  it('keeps the original text when both slots are damaged', () => {
    const { map, storage } = memory();
    map.set(SLOT_KEYS[0], '{broken');
    map.set(SLOT_KEYS[1], '{"saveVersion":1,"__proto__":{}}');
    const loaded = storeOn(storage).load();
    expect(loaded.status).toBe('corrupt');
    expect(loaded.writable).toBe(true);
    expect(map.get(CORRUPT_KEY)).toContain('{broken');
    expect(map.get(CORRUPT_KEY)).toContain('__proto__');
    expect(SLOT_KEYS.some((k) => map.has(k))).toBe(false);
  });

  it('writes nothing when the damaged text cannot be moved aside', () => {
    const { map, storage } = memory();
    map.set(SLOT_KEYS[0], '{broken');
    const full: StorageLike = {
      ...storage,
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
    };
    const store = storeOn(full);
    expect(store.load()).toMatchObject({ status: 'corrupt', writable: false });
    expect(() => store.write(fresh())).toThrow('readonly');
    expect(map.get(SLOT_KEYS[0])).toBe('{broken');
  });

  it('refuses a newer version and leaves it in place', () => {
    const { map, storage } = memory();
    const newer = JSON.stringify({ ...fresh(), saveVersion: 4 });
    map.set(SLOT_KEYS[0], newer);
    const store = storeOn(storage);
    expect(store.load()).toMatchObject({ status: 'future', writable: false });
    expect(() => store.write(fresh())).toThrow('readonly');
    expect(map.get(SLOT_KEYS[0])).toBe(newer);
  });

  it('migrates an older version step by step before validating', () => {
    const { map, storage } = memory();
    const { resources, ...rest } = fresh();
    map.set(SLOT_KEYS[0], JSON.stringify({ ...rest, saveVersion: 0, money: resources.supplyPoints }));
    const store = new SaveStore(storage, registry, saveSchema, () => NOW, {
      ...MIGRATIONS,
      0: ({ money, ...old }) => ({ ...old, saveVersion: 1, resources: { supplyPoints: money, coreSalvage: 0 } }),
    });
    expect(store.load().save.resources.supplyPoints).toBe(1000);
  });

  it('repairs ids that no data file knows, over-levels and illegal loadouts', () => {
    const { storage } = memory();
    const save = fresh();
    save.unlocked.weaponIds.push('removed_gun', 'constructor');
    save.upgradeLevels.weapons.removed_gun = zeroLevels(registry, 'weapon');
    save.upgradeLevels.weapons.type99_2_2_kai!.ammo_conversion = 2;
    delete save.upgradeLevels.strikers.spitfire_mk9;
    save.loadouts[HEALER]!.mainWeaponId = 'removed_gun';
    save.loadouts.removed_witch = loadoutOf();
    save.activeCharacterId = 'removed_witch';
    storage.setItem(SLOT_KEYS[0], JSON.stringify(save));
    const loaded = storeOn(storage).load();
    expect(loaded.status).toBe('ok');
    expect(loaded.repairs.length).toBeGreaterThan(3);
    expect(loaded.save.unlocked.weaponIds).not.toContain('removed_gun');
    expect(loaded.save.upgradeLevels.weapons.removed_gun).toBeUndefined();
    expect(loaded.save.upgradeLevels.strikers.spitfire_mk9).toEqual(zeroLevels(registry, 'striker'));
    expect(loaded.save.loadouts[HEALER]!.mainWeaponId).toBe('type99_2_2_kai');
    expect(loaded.save.loadouts.removed_witch).toBeUndefined();
    expect(loaded.save.activeCharacterId).toBe(HEALER);
  });

  it('drops only the dual wield of a character who may not use it', () => {
    const save = everything();
    save.loadouts[HEALER] = loadoutOf({ mainWeaponId: 'mg42', dualWield: true });
    const repaired = repairSave(registry, save);
    expect(repaired.save.loadouts[HEALER]).toEqual({ ...save.loadouts[HEALER], dualWield: false });
    expect(repaired.repairs).toContain(`取消雙持 ${HEALER}`);
  });

  it('drops the dual wield of a character who has not joined yet', () => {
    const save = fresh();
    const waiting = registry.characters.find((c) => c.requiresMissionId && !save.unlocked.characterIds.includes(c.id))!;
    save.loadouts[waiting.id] = loadoutOf({ mainWeaponId: 'mg42', dualWield: true });
    expect(repairSave(registry, save).save.loadouts[waiting.id]).toEqual({ ...save.loadouts[waiting.id], dualWield: false });
  });

  it('lets only Barkhorn dual wield', () => {
    expect(registry.characters.filter((c) => c.tags.includes('weapon.dual')).map((c) => c.id)).toEqual(['gertrud_barkhorn']);
  });

  it('keeps a loadout that is only too heavy', () => {
    // testRegistry: the golden striker numbers, under which this loadout is too heavy.
    const save = everything(testRegistry);
    save.loadouts[HEALER] = loadoutOf({ mainWeaponId: 'mg151_20', dualWield: true, secondaryWeaponId: 'type99_2_2_kai', secondaryAmmoType: 'ball' });
    for (const record of Object.values(save.upgradeLevels.weapons)) Object.assign(record, zeroLevels(testRegistry, 'weapon'));
    Object.assign(save.upgradeLevels.strikers.a6m3a_zero22ko!, zeroLevels(testRegistry, 'striker'));
    expect(loadoutErrors(testRegistry, save, HEALER, save.loadouts[HEALER]!)).toEqual(['E_TWR_TOO_LOW']);
    expect(repairSave(testRegistry, save).save.loadouts[HEALER]).toEqual(save.loadouts[HEALER]);
  });

  it('reports a quota error, keeps the memory state and can retry', () => {
    vi.useFakeTimers();
    const { map, storage } = memory();
    let full = true;
    const store = storeOn({
      ...storage,
      setItem: (k, v) => {
        if (full) throw new DOMException('full', 'QuotaExceededError');
        storage.setItem(k, v);
      },
    });
    store.load();
    const bus = new EventBus();
    const events: string[] = [];
    bus.on('save:failed', (e) => events.push(e.reason));
    let save = fresh();
    const saver = new Saver(store, {
      get: () => save,
      written: (s) => (save = s),
      failed: (reason) => bus.emit('save:failed', { reason }),
    });
    save.resources.supplyPoints = 5;
    saver.request(false);
    expect(events).toEqual([]);
    vi.advanceTimersByTime(1000);
    bus.flush();
    expect(events).toEqual(['QuotaExceededError']);
    expect(save.resources.supplyPoints).toBe(5);
    expect(saver.pending).toBe(true);
    full = false;
    expect(saver.flush()).toBe(true);
    expect(JSON.parse(map.get(SLOT_KEYS[0])!).resources.supplyPoints).toBe(5);
    vi.useRealTimers();
  });

  it('never writes over a newer version that appeared after loading', () => {
    const { map, storage } = memory();
    const store = storeOn(storage);
    const mine = store.write(store.load().save);
    const newer = JSON.stringify({ ...mine, saveVersion: 4 });
    map.set(SLOT_KEYS[1], newer);
    expect(() => store.write(mine)).toThrow('readonly');
    map.delete(SLOT_KEYS[1]);
    expect(() => store.write(mine)).toThrow('readonly');
    expect(map.has(SLOT_KEYS[1])).toBe(false);
  });

  it('refuses a stale write after another tab saved', () => {
    const { map, storage } = memory();
    const first = storeOn(storage);
    const second = storeOn(storage);
    const mine = first.load().save;
    const theirs = second.load().save;
    const saved = second.write({ ...theirs, resources: { supplyPoints: 5, coreSalvage: 0 } });
    second.write(saved);
    const before = [...map.entries()];
    expect(() => first.write(mine)).toThrow('stale');
    expect([...map.entries()]).toEqual(before);
    // After reloading, this tab may write again.
    expect(() => first.write(first.load().save)).not.toThrow();
  });

  it('runs in memory when storage is refused', () => {
    expect(storeOn(null).load()).toMatchObject({ status: 'unavailable', writable: false });
  });
});

describe('transactions', () => {
  const rich = () => {
    const save = fresh();
    save.resources = { supplyPoints: 99999, coreSalvage: 999 };
    return save;
  };
  /** The last striker of the longest tree, with its requirements met and exactly its price. */
  const top = registry.striker('j7w1_shinden');
  const ready = () => {
    const save = fresh();
    save.unlocked.strikerIds.push(...top.prerequisiteStrikerIds);
    save.missions[top.requiresMissionId!] = { clearCount: 1, bestRank: 'B', bestTimeSec: 60 };
    save.resources = { ...top.unlockCost };
    return save;
  };

  it.each([
    ['a missing prerequisite', 'prerequisite', (s: SaveData) => (s.unlocked.strikerIds = ['a6m3a_zero22ko'])],
    ['the mission not cleared', 'prerequisite', (s: SaveData) => (s.missions[top.requiresMissionId!]!.clearCount = 0)],
    ['one supply point short', 'insufficient', (s: SaveData) => (s.resources.supplyPoints -= 1)],
    ['one salvage short', 'insufficient', (s: SaveData) => (s.resources.coreSalvage -= 1)],
  ])('refuses research with %s and takes nothing', (_name, reason, spoil) => {
    const save = ready();
    spoil(save);
    const before = structuredClone(save);
    expect(unlock(registry, save, 'striker', top.id)).toEqual({ ok: false, reason });
    expect(save).toEqual(before);
  });

  it('succeeds with exactly enough, leaving nothing', () => {
    const result = unlock(registry, ready(), 'striker', top.id);
    expect(result.ok && result.save.resources).toEqual({ supplyPoints: 0, coreSalvage: 0 });
    expect(result.ok && result.save.unlocked.strikerIds).toContain(top.id);
    expect(result.ok && result.save.upgradeLevels.strikers[top.id]).toEqual(zeroLevels(registry, 'striker'));
  });

  it('reports every other refusal', () => {
    const save = rich();
    const reason = (r: ReturnType<typeof unlock>) => (r.ok ? 'ok' : r.reason);
    expect(reason(unlock(registry, save, 'striker', 'nothing'))).toBe('not_found');
    expect(reason(unlock(registry, save, 'weapon', 'nothing'))).toBe('not_found');
    expect(reason(unlock(registry, save, 'weapon', 'boys_at_rifle'))).toBe('already_owned');
    expect(reason(upgrade(registry, save, 'weapon', 'fuso_gunto', 'feed_system'))).toBe('not_found');
    expect(reason(upgrade(registry, save, 'weapon', 'mg42', 'engine_tuning'))).toBe('not_found');
    expect(reason(upgrade(registry, save, 'weapon', 'mg42', 'feed_system'))).toBe('prerequisite');
    save.upgradeLevels.strikers.a6m3a_zero22ko!.engine_tuning = 5;
    expect(reason(upgrade(registry, save, 'striker', 'a6m3a_zero22ko', 'engine_tuning'))).toBe('max_level');
    save.resources = { supplyPoints: 0, coreSalvage: 0 };
    expect(reason(upgrade(registry, save, 'striker', 'spitfire_mk9', 'engine_tuning'))).toBe('insufficient');
  });

  it('takes each level price in turn and writes at once', () => {
    const bus = new EventBus();
    const writes: boolean[] = [];
    const hangar = new Hangar(registry, rich(), bus, (immediate) => writes.push(immediate));
    const events: string[] = [];
    bus.on('hangar:transactionCompleted', (e) => events.push(`ok ${e.targetId}`));
    bus.on('hangar:transactionRejected', (e) => events.push(e.reason));
    for (let i = 0; i < 6; i++) hangar.upgrade('striker', 'a6m3a_zero22ko', 'engine_tuning');
    bus.flush();
    expect(events.at(-1)).toBe('max_level');
    expect(events.filter((e) => e.startsWith('ok'))).toHaveLength(5);
    expect(writes).toEqual([true, true, true, true, true]);
    expect(hangar.save.upgradeLevels.strikers.a6m3a_zero22ko!.engine_tuning).toBe(5);
    expect(hangar.save.resources).toEqual({ supplyPoints: 99999 - 5900, coreSalvage: 999 - 20 });
  });

  it('research of a gun creates its records; of a melee weapon none', () => {
    const gun = unlock(registry, rich(), 'weapon', 'mg42');
    expect(gun.ok && gun.save.upgradeLevels.weapons.mg42).toEqual(zeroLevels(registry, 'weapon'));
    const blade = unlock(registry, rich(), 'weapon', 'reppumaru');
    expect(blade.ok && blade.save.upgradeLevels.weapons.reppumaru).toBeUndefined();
  });
});

describe('sortie checks (03 §3.7)', () => {
  const check = (patch: Partial<SavedLoadout>, save = everything(), character = HEALER) =>
    loadoutErrors(registry, save, character, loadoutOf(patch));

  it('has a case for every error code', () => {
    expect(check({ strikerId: 'j7w1_shinden' }, fresh())).toEqual(['E_NOT_UNLOCKED']);
    expect(check({ mainAmmoType: 'api' }, fresh())).toEqual(['E_NOT_UNLOCKED']);
    expect(check({ mainWeaponId: 'nothing' })).toEqual(['E_NOT_UNLOCKED']);
    const reserved = everything(testRegistry);
    const character = testRegistry.character('fixture_strength_dual');
    expect(
      loadoutErrors(testRegistry, reserved, character.id, {
        ...character.defaultLoadout,
        mainAmmoType: 'ball',
        secondaryAmmoType: null,
      }),
    ).toEqual(['E_RESERVED_CHARACTER']);
    expect(check({ mainWeaponId: 'fuso_gunto' }, everything(), SWORD)).toContain('E_SLOT_MISMATCH');
    expect(check({ mainWeaponId: 'boys_at_rifle', dualWield: true })).toEqual(['E_DUAL_NOT_ALLOWED']);
    expect(check({ secondaryWeaponId: 'reppumaru' })).toEqual(['E_TAG_REQUIRED']);
    expect(check({ secondaryWeaponId: 'mg42' })).toEqual(['E_SECONDARY_AMMO']);
    expect(check({ secondaryAmmoType: 'ball' })).toEqual(['E_SECONDARY_AMMO']);
    expect(check({ secondaryWeaponId: 'fuso_gunto', secondaryAmmoType: 'ball' }, everything(), SWORD)).toEqual(['E_SECONDARY_AMMO']);
  });

  it('lists all errors together and blocks the sortie', () => {
    const save = fresh();
    save.activeCharacterId = HEALER;
    save.loadouts[HEALER] = loadoutOf({ mainWeaponId: 'boys_at_rifle', dualWield: true, secondaryWeaponId: 'reppumaru' });
    const sortie = new Hangar(registry, save, new EventBus(), () => {}).sortie();
    expect(sortie.errors).toEqual(['E_NOT_UNLOCKED', 'E_DUAL_NOT_ALLOWED', 'E_TAG_REQUIRED']);
    expect(sortie.selection).toBeNull();
  });

  it('allows an overloaded loadout but asks for confirmation', () => {
    const save = everything();
    for (const record of Object.values(save.upgradeLevels.strikers)) Object.assign(record, zeroLevels(registry, 'striker'));
    save.activeCharacterId = SWORD;
    save.loadouts[SWORD]!.strikerId = 'j7w1_shinden';
    const sortie = new Hangar(registry, save, new EventBus(), () => {}).sortie();
    expect(sortie.errors).toEqual([]);
    expect(sortie.overload).toBe(true);
    expect(sortie.selection).not.toBeNull();
  });

  it('P-02: exactly the combinations below TWR 1 are blocked', () => {
    const save = everything();
    for (const record of Object.values(save.upgradeLevels.strikers)) Object.assign(record, zeroLevels(registry, 'striker'));
    for (const record of Object.values(save.upgradeLevels.weapons)) Object.assign(record, zeroLevels(registry, 'weapon'));
    let blocked = 0;
    for (const s of registry.strikers) {
      for (const main of registry.weapons.filter((w) => w.slots.includes('main'))) {
        for (const dualWield of main.dualWieldable ? [false, true] : [false]) {
          for (const second of [null, ...registry.weapons.filter((w) => w.slots.includes('secondary'))]) {
            const loadout = loadoutOf({
              strikerId: s.id,
              mainWeaponId: main.id,
              dualWield,
              secondaryWeaponId: second?.id ?? null,
              secondaryAmmoType: second?.ranged ? 'ball' : null,
            });
            const twr = deriveLoadout(registry, selectionOf(registry, save, SWORD, loadout)).twr;
            const isBlocked = loadoutErrors(registry, save, SWORD, loadout).includes('E_TWR_TOO_LOW');
            expect(isBlocked, `${s.id} ${main.id} ${dualWield} ${second?.id} ${twr}`).toBe(twr < 1);
            if (isBlocked) blocked++;
          }
        }
      }
    }
    expect(blocked).toBeGreaterThan(0);
    const heavy = loadoutOf({ mainWeaponId: 'mg151_20', dualWield: true });
    expect(loadoutErrors(testRegistry, save, HEALER, heavy)).toEqual([]);
    expect(check(heavy, save)).toEqual(['E_DUAL_NOT_ALLOWED']);
    const tooHeavy = { ...heavy, secondaryWeaponId: 'type99_2_2_kai', secondaryAmmoType: 'ball' as AmmoType };
    expect(deriveLoadout(testRegistry, selectionOf(testRegistry, save, HEALER, tooHeavy)).twr).toBeCloseTo(0.9218, 3);
    expect(loadoutErrors(testRegistry, save, HEALER, tooHeavy)).toEqual(['E_TWR_TOO_LOW']);
  });

  it('P-01: every combination with upgrades at 0 or maximum stays finite and positive', () => {
    const strikerUpgrades = testRegistry.upgrades.filter((u) => u.target === 'striker');
    const weaponUpgrades = testRegistry.upgrades.filter((u) => u.target === 'weapon');
    const strikerSets = strikerUpgrades.reduce<Record<string, number>[]>(
      (sets, u) => sets.flatMap((s) => [s, { ...s, [u.id]: u.maxLevel }]),
      [{}],
    );
    const weaponSets = [{}, Object.fromEntries(weaponUpgrades.map((u) => [u.id, u.maxLevel]))];
    const bad: string[] = [];
    // The hand-tuned units get the whole cross product; the generated ones (hundreds) are checked at the
    // two extremes of upgrades and carried weight, which bound every combination in between.
    const handTuned = new Set(HAND_TUNED.split(' '));
    const heaviest = [...testRegistry.weapons].sort((a, b) => b.massKg - a.massKg)[0]!;
    const maxStriker = strikerSets[strikerSets.length - 1]!;
    for (const c of testRegistry.characters)
      for (const k of testRegistry.strikers) {
        const full = handTuned.has(k.id);
        for (const main of testRegistry.weapons.filter((w) => w.ranged))
          for (const dualWield of [false, true])
            for (const second of full ? [null, ...testRegistry.weapons] : [null, heaviest])
              for (const striker of full ? strikerSets : [{}, maxStriker])
                for (const guns of weaponSets) {
                  const stats = deriveLoadout(testRegistry, {
                    characterId: c.id,
                    loadout: { strikerId: k.id, mainWeaponId: main.id, dualWield, secondaryWeaponId: second?.id ?? null },
                    levels: { striker, main: guns, secondary: guns },
                  });
                  const positive = [stats.maxSpeedMps, stats.accelMps2, stats.turnRateDegPerSec, stats.mpRegenPerSec];
                  const finite = Object.values(stats).every((v) => typeof v !== 'number' || Number.isFinite(v));
                  if (!finite || positive.some((v) => !(v > 0))) bad.push(`${c.id} ${k.id} ${main.id} ${second?.id}`);
                }
      }
    expect(bad).toEqual([]);
  }, 180_000);
});

describe('clicks left over from the previous screen', () => {
  it('drops pointer clicks just after showing, but never keyboard or gamepad ones', () => {
    expect(isGhostClick(1, 0)).toBe(true);
    expect(isGhostClick(1, GHOST_CLICK_MS)).toBe(false);
    expect(isGhostClick(0, 0)).toBe(false);
  });
});

describe('upgrades in the panel (TC-K to TC-M)', () => {
  const tcb = (levels: Record<string, number>) =>
    deriveLoadout(registry, {
      characterId: HEALER,
      loadout: { strikerId: 'j7w1_shinden', mainWeaponId: 'type99_2_2_kai', dualWield: false, secondaryWeaponId: null },
      levels: { striker: levels, main: {}, secondary: {} },
    });
  it.each([
    ['output_amplifier', 104, 3.2345, 90.8093, 1.0458, 1.0708, 7.8169, 0.2637],
    ['magic_circuit', 104, 3.0728, 83.5, 0.773, 1, 8.8, 0.3125],
    ['engine_tuning', 105.5, 3.6668, 91.2145, 0.9094, 1, 8, 0.3125],
  ])('%s at level 5', (id, mass, twr, speed, load, mpCost, regen, block) => {
    const s = tcb({ [id]: 5 });
    const got = [s.totalMassKg, s.twr, s.maxSpeedMps, s.magicLoad, s.mpCostMul, s.mpRegenPerSec, s.blockMpPerDamage];
    [mass, twr, speed, load, mpCost, regen, block].forEach((want, i) => expect(Math.abs(got[i]! / want - 1)).toBeLessThan(0.001));
  });
});

describe('weapon and striker upgrades in combat', () => {
  const run = (max: boolean) => {
    const save = everything();
    if (!max) {
      for (const record of Object.values(save.upgradeLevels.strikers)) Object.assign(record, zeroLevels(registry, 'striker'));
      for (const record of Object.values(save.upgradeLevels.weapons)) Object.assign(record, zeroLevels(registry, 'weapon'));
    }
    const loadout = loadoutOf({ secondaryWeaponId: 'mg42', secondaryAmmoType: 'ball' });
    return createSimulation(registry, selectionOf(registry, save, HEALER, loadout), new EventBus());
  };
  const total = (stat: string) =>
    registry.upgrades
      .filter((u) => u.effects.some((e) => e.stat === stat))
      .reduce((m, u) => m * u.effects.find((e) => e.stat === stat)!.valueByLevel[u.maxLevel - 1]!, 1);
  const dt = 1 / registry.tuning.sim.fixedHz;

  it.each([
    ['main', 'firePrimary', 'type99_2_2_kai'],
    ['secondary', 'fireSecondary', 'mg42'],
  ] as const)('%s weapon: heat, cooling, magazine and reload time', (slot, trigger, weaponId) => {
    const data = registry.weapon(weaponId).ranged!;
    for (const max of [false, true]) {
      const sim = run(max);
      const state = sim.world.player.weapons[slot]!;
      const gun = state.hands[0]!;
      const mul = (stat: string) => (max ? total(stat) : 1);
      expect(gun.rounds).toBe(Math.floor(data.magSize * mul('magSize') + 1e-9));
      sim.step(input({ [trigger]: true }));
      expect(gun.heat).toBeCloseTo(data.heatPerShot * mul('heatPerShot'), 9);
      const hot = gun.heat;
      sim.step(input());
      expect(hot - gun.heat).toBeCloseTo(data.coolPerSec * mul('coolPerSec') * dt, 9);
      sim.step(input({ reloadPressed: true }));
      expect(state.reloadTimer).toBeCloseTo(data.reloadSec * mul('reloadSec'), 9);
    }
    expect(total('heatPerShot')).toBeLessThan(1);
    expect(total('reloadSec')).toBeLessThan(1);
  });

  it('boost drains the upgraded amount of MP', () => {
    const striker = registry.striker('a6m3a_zero22ko');
    for (const max of [false, true]) {
      const sim = run(max);
      const p = sim.world.player;
      const boost = input({ boost: true, move: { x: 0, y: 0, z: -1 } });
      sim.step(boost);
      expect(p.flightState).toBe('BOOST');
      const before = p.mp;
      sim.step(boost);
      const rate = striker.boostMpPerSec * (max ? total('boostMpPerSec') : 1) * p.derived.mpCostMul;
      expect(before - p.mp).toBeCloseTo(rate * dt, 9);
    }
    expect(total('boostMpPerSec')).toBeGreaterThan(1);
  });
});

describe('panel figures (03 §3.7 table)', () => {
  const panel = (c: Case) => {
    return panelOf(testRegistry, {
      characterId: c.character,
      loadout: { strikerId: c.striker, mainWeaponId: c.main, dualWield: c.dual ?? false, secondaryWeaponId: c.secondary ?? null },
    });
  };
  it.each([
    ['TC-A', 235, 122, 22, 300, 156],
    ['TC-B', 235, 122, 22, 300, 156],
    ['TC-C', 235, 122, 22, 300, 156],
    ['TC-D', 138, 106, 90, 176, 135],
    ['TC-E', 138, 106, 90, 176, 135],
    ['TC-F', 183, 80, 16, 468, 205],
    ['TC-G', 92, 40, 16, 234, 102],
    ['TC-H', 183, 80, 16, 468, 205],
    ['TC-I', 1050, 466, 34, 924, 410],
    ['TC-J', 281, 210, 120, 360, 269],
  ])('%s', (name, burst, sustained, av, core, coreSustained) => {
    const p = panel(CASES[name]!);
    expect([p.armorBurst, p.armorSustained, p.coreBurst, p.coreSustained].map(Math.round)).toEqual([burst, sustained, core, coreSustained]);
    expect(p.pierceArmor).toBeCloseTo(av, 1);
  });

  it('shows exactly the stats the sortie runs with', () => {
    const save = everything();
    save.loadouts[HEALER] = loadoutOf({ strikerId: 'j7w1_shinden', mainWeaponId: 'mg42', dualWield: true, mainAmmoType: 'api' });
    const loadout = save.loadouts[HEALER]!;
    const sim = createSimulation(registry, selectionOf(registry, save, HEALER, loadout), new EventBus());
    expect(sim.world.player.derived).toEqual(savedPanel(registry, save, HEALER, loadout).stats);
    // Upgrades and the chosen ammunition reach the weapon.
    const gun = sim.world.player.weapons.main;
    expect(gun.ammoType).toBe('api');
    expect(gun.loaded).toBe('api');
    expect(gun.hands[0]!.rounds).toBe(Math.floor(registry.weapon('mg42').ranged!.magSize * 1.5));
  });

  it('keeps locked ammunition out of the sortie', () => {
    const save = fresh();
    const sim = createSimulation(registry, selectionOf(registry, save, HEALER, save.loadouts[HEALER]!), new EventBus());
    for (const patch of [{ ammoSelect: 'api' as const }, { ammoSelect: 'magic' as const }, { ammoCycle: 1 as const }]) {
      sim.step(input(patch));
      expect(sim.world.player.weapons.main.ammoType).toBe('ball');
    }
  });

  it('opens ammunition level by level', () => {
    const gun = registry.weapon('type99_2_2_kai');
    expect(unlockedAmmo(registry, gun)).toEqual(['ball']);
    expect(unlockedAmmo(registry, gun, { ammo_conversion: 1 })).toEqual(['ball', 'api']);
    expect(unlockedAmmo(registry, gun, { ammo_conversion: 2 })).toEqual(['ball', 'api', 'magic']);
  });

  it('drops settings that the new weapon cannot keep', () => {
    const save = everything();
    const from = loadoutOf({ dualWield: true, mainAmmoType: 'api', secondaryWeaponId: 'mg42', secondaryAmmoType: 'ball' });
    save.upgradeLevels.weapons.boys_at_rifle!.ammo_conversion = 0;
    expect(patchLoadout(registry, save, from, { mainWeaponId: 'boys_at_rifle', secondaryWeaponId: null })).toMatchObject({
      dualWield: false,
      mainAmmoType: 'ball',
      secondaryAmmoType: null,
    });
  });
});
