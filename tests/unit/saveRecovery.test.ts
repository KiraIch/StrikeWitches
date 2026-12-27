/** Old saves that lost every striker in the migration, and saves set aside because of it (01 §1.8). */
import { describe, expect, it, vi } from 'vitest';
import v1Saves from '../fixtures/saves.v1.json';
import type { SaveData } from '../../src/core/types';
import { saveSchema } from '../../src/data/bundled';
import { MAX_SALVAGE, MAX_SUPPLY } from '../../src/hangar/settlement';
import { CORRUPT_KEY, newSave, SaveStore, SLOT_KEYS, type StorageLike } from '../../src/save/save';
import { loadNoticeLines } from '../../src/ui/screens/labels';
import { registry } from './helpers';

const NOW = new Date('2026-01-01T00:00:00.000Z');
const FREE = newSave(registry, saveSchema, NOW).unlocked.strikerIds;

function browser(entries: Record<string, string> = {}) {
  const map = new Map(Object.entries(entries));
  const storage: StorageLike = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
  return { map, storage, open: () => new SaveStore(storage, registry, saveSchema, () => NOW) };
}

/** What `newSave` of that commit wrote, after some play. */
function played(commit: keyof typeof v1Saves = 'a4e536e', revision = 40): SaveData {
  const save = structuredClone(v1Saves[commit]) as unknown as SaveData;
  save.revision = revision;
  save.resources = { supplyPoints: 54321, coreSalvage: 77 };
  for (const id of ['mission_01', 'mission_02']) save.missions[id] = { clearCount: 2, bestRank: 'A', bestTimeSec: 100 };
  return save;
}

const unused = (change: (save: SaveData) => void = () => {}): SaveData => {
  const save = { ...newSave(registry, saveSchema, NOW), revision: 1 };
  change(save);
  return save;
};

describe('version 1 saves whose only strikers are taken back', () => {
  it.each(Object.keys(v1Saves) as (keyof typeof v1Saves)[])('keeps the progress of a save from %s', (commit) => {
    const old = played(commit);
    expect(old.unlocked.strikerIds).toEqual(['a6m3a_zero22ko', 'spitfire_mk9']);
    const { map, open } = browser({ [SLOT_KEYS[0]]: JSON.stringify(old) });
    const store = open();
    const { save, status, writable } = store.load();
    expect([status, writable]).toEqual(['ok', true]);
    expect(map.has(CORRUPT_KEY)).toBe(false);
    expect(save.resources).toEqual(old.resources);
    expect(save.missions).toMatchObject(old.missions);
    expect([...save.unlocked.strikerIds].sort()).toEqual([...FREE].sort());
    store.write(save);
    expect(open().load()).toMatchObject({ status: 'ok', repairs: [], save: { resources: old.resources } });
  });

  it('a version 2 save that owned nothing but removed units keeps its progress too', () => {
    const old = { ...unused(), saveVersion: 2 };
    old.unlocked.strikerIds = ['me163'];
    const { save, status } = browser({ [SLOT_KEYS[0]]: JSON.stringify(old) }).open().load();
    expect(status).toBe('ok');
    expect([...save.unlocked.strikerIds].sort()).toEqual([...FREE].sort());
  });

  it('a refund stops at what the account can hold', () => {
    const old = { ...unused(), saveVersion: 2 };
    old.unlocked.strikerIds.push('me163');
    old.resources = { supplyPoints: MAX_SUPPLY - 10, coreSalvage: MAX_SALVAGE - 1 };
    const { save, status } = browser({ [SLOT_KEYS[0]]: JSON.stringify(old) }).open().load();
    expect(status).toBe('ok');
    expect(save.resources).toEqual({ supplyPoints: MAX_SUPPLY, coreSalvage: MAX_SALVAGE });
    const { supplyPoints, coreSalvage } = saveSchema.properties.resources.properties;
    expect([MAX_SUPPLY, MAX_SALVAGE]).toEqual([supplyPoints.maximum, coreSalvage.maximum]);
  });
});

describe('a save set aside as damaged that can be read now', () => {
  it.each([true, false])('comes back while there is no newer progress (unused save present: %s)', (present) => {
    const old = played();
    const aside = ['{broken', JSON.stringify(played('a4e536e', 39)), JSON.stringify(old)].join('\n');
    const { map, open } = browser({
      [CORRUPT_KEY]: aside,
      // Later than the backup by revision: the result must still be writable over it.
      ...(present && { [SLOT_KEYS[1]]: JSON.stringify(unused((s) => (s.revision = 90))) }),
    });
    const store = open();
    const loaded = store.load();
    expect(loaded).toMatchObject({ status: 'recovered', writable: true, save: { resources: old.resources } });
    expect(loaded.save.missions).toMatchObject(old.missions);
    store.write(loaded.save);
    expect(map.get(CORRUPT_KEY)).toBe(aside);
    // From now on it is an ordinary save.
    expect(open().load()).toMatchObject({ status: 'ok', save: { resources: old.resources } });
  });

  it('settings and the loadouts of starting gear do not count as progress', () => {
    const save = unused((s) => {
      s.settings.masterVolume = 0.1;
      s.activeCharacterId = s.unlocked.characterIds[1]!;
      s.loadouts[s.activeCharacterId]!.strikerId = FREE[0]!;
    });
    const { open } = browser({ [CORRUPT_KEY]: JSON.stringify(played()), [SLOT_KEYS[0]]: JSON.stringify(save) });
    expect(open().load().status).toBe('recovered');
  });

  it.each<[string, (save: SaveData) => void]>([
    ['resources', (s) => (s.resources.supplyPoints += 1)],
    ['spent resources', (s) => (s.resources.supplyPoints -= 1)],
    ['salvage', (s) => (s.resources.coreSalvage += 1)],
    ['a cleared mission', (s) => (s.missions.mission_01!.clearCount = 1)],
    ['an endless record', (s) => (s.endlessRecord!.bestWave = 1)],
    ['a researched striker', (s) => s.unlocked.strikerIds.push('a6m3a_zero22ko')],
    ['a researched weapon', (s) => s.unlocked.weaponIds.push('mg42')],
    ['a refit', (s) => (s.upgradeLevels.strikers[FREE[0]!]!.engine_tuning = 1)],
  ])('stays aside when the current save has %s', (_name, change) => {
    const aside = JSON.stringify(played());
    const mine = unused(change);
    const { map, open } = browser({ [CORRUPT_KEY]: aside, [SLOT_KEYS[0]]: JSON.stringify(mine) });
    const before = [...map.entries()];
    const loaded = open().load();
    expect(loaded.status).toBe('ok');
    expect(loaded.save.resources).toEqual(mine.resources);
    expect([...map.entries()]).toEqual(before);
  });

  it('stays aside while a slot cannot be read or belongs to a newer game', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const [other, status] of [['{broken', 'ok'], ['{"saveVersion":99}', 'future']] as const) {
      const { map, open } = browser({
        [CORRUPT_KEY]: JSON.stringify(played()),
        [SLOT_KEYS[0]]: JSON.stringify(unused()),
        [SLOT_KEYS[1]]: other,
      });
      const unread = map.get(SLOT_KEYS[0]);
      expect(open().load().status).toBe(status);
      expect(map.get(SLOT_KEYS[0])).toBe(unread);
      // The damaged text joins the backup before its slot is freed; a newer game's slot stays as it is.
      const moved = status === 'ok';
      expect(map.get(SLOT_KEYS[1])).toBe(moved ? undefined : other);
      expect(map.get(CORRUPT_KEY)).toBe([JSON.stringify(played()), ...(moved ? [other] : [])].join('\n'));
    }
    vi.restoreAllMocks();
  });

  it('text that is still unreadable, newer or without progress changes nothing', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const aside = ['{broken', '', '{"saveVersion":99}', JSON.stringify(v1Saves.a4e536e), JSON.stringify(unused())].join('\n');
    const empty = browser({ [CORRUPT_KEY]: aside });
    expect(empty.open().load().status).toBe('new');
    const fresh = browser({ [CORRUPT_KEY]: aside, [SLOT_KEYS[0]]: JSON.stringify(unused()) });
    expect(fresh.open().load().status).toBe('ok');
    for (const { map } of [empty, fresh]) expect(map.get(CORRUPT_KEY)).toBe(aside);
    vi.restoreAllMocks();
  });
});

describe('damaged slots and other tabs', () => {
  const full = () => {
    throw new DOMException('full', 'QuotaExceededError');
  };
  const quietly = (body: () => void) => () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      body();
    } finally {
      vi.restoreAllMocks();
    }
  };

  it.each([0, 1])('sets only the damaged slot %i aside, tells the player and goes on with the other', (bad) => quietly(() => {
    const good = JSON.stringify({ ...played(), revision: 7 });
    const { map, open } = browser({ [SLOT_KEYS[bad]!]: '{broken', [SLOT_KEYS[1 - bad]!]: good, [CORRUPT_KEY]: 'earlier' });
    const store = open();
    const loaded = store.load();
    expect(loaded).toMatchObject({ status: 'ok', writable: true, damaged: true });
    expect(loadNoticeLines(loaded).join()).toContain(CORRUPT_KEY);
    expect(map.get(CORRUPT_KEY)).toBe('earlier\n{broken');
    expect(map.has(SLOT_KEYS[bad]!)).toBe(false);
    expect(map.get(SLOT_KEYS[1 - bad]!)).toBe(good);
    // The freed slot is written next, and nothing is set aside twice.
    expect(store.write(loaded.save).revision).toBe(8);
    expect(map.get(SLOT_KEYS[1 - bad]!)).toBe(good);
    expect(map.get(CORRUPT_KEY)).toBe('earlier\n{broken');
    expect(open().load()).toMatchObject({ status: 'ok', damaged: false });
  })());

  it('writes nothing in this session when the damaged slot cannot be set aside', quietly(() => {
    const good = JSON.stringify(played());
    const { map, storage } = browser({ [SLOT_KEYS[0]]: good, [SLOT_KEYS[1]]: '{broken' });
    let blocked = true;
    const setItem = (k: string, v: string) => (blocked ? full() : storage.setItem(k, v));
    const store = new SaveStore({ ...storage, setItem }, registry, saveSchema, () => NOW);
    const before = [...map.entries()];
    const loaded = store.load();
    expect(loaded).toMatchObject({ status: 'ok', writable: false, damaged: true, save: { resources: played().resources } });
    expect(loadNoticeLines(loaded).join()).toContain('不會寫入');
    blocked = false;
    expect(() => store.write(loaded.save)).toThrow('readonly');
    expect([...map.entries()]).toEqual(before);
  }));

  it('a slot damaged after loading is set aside before the write, or the write is refused', quietly(() => {
    for (const blocked of [false, true]) {
      const { map, storage } = browser({ [SLOT_KEYS[0]]: JSON.stringify(played()) });
      const setItem = (k: string, v: string) => (blocked ? full() : storage.setItem(k, v));
      const store = new SaveStore({ ...storage, setItem }, registry, saveSchema, () => NOW);
      const { save } = store.load();
      map.set(SLOT_KEYS[1], '{broken');
      if (blocked) expect(() => store.write(save)).toThrow('readonly');
      else store.write(save);
      expect(map.get(blocked ? SLOT_KEYS[1] : CORRUPT_KEY)).toBe('{broken');
    }
  }));

  it('a recovered save does not overwrite what another tab saved meanwhile', () => {
    const { map, open } = browser({ [CORRUPT_KEY]: JSON.stringify(played()), [SLOT_KEYS[0]]: JSON.stringify(unused()) });
    const mine = open();
    const recovered = mine.load();
    expect(recovered).toMatchObject({ status: 'recovered', save: { revision: 40 } });
    // Written at a far lower revision than the recovered save carries.
    map.set(SLOT_KEYS[1], JSON.stringify(unused((s) => ((s.revision = 2), (s.resources.supplyPoints += 500)))));
    const before = [...map.entries()];
    expect(() => mine.write(recovered.save)).toThrow('stale');
    expect([...map.entries()]).toEqual(before);
  });

  it('after its own writes a tab goes on writing and still notices another', () => {
    const { open } = browser({ [CORRUPT_KEY]: JSON.stringify(played()) });
    const mine = open();
    let save = mine.write(mine.load().save);
    save = mine.write(save);
    expect(save.revision).toBe(42);
    const other = open();
    other.write(other.load().save);
    expect(() => mine.write(save)).toThrow('stale');
  });

  it('notices another tab even when a damaged slot put its write at a revision already seen', quietly(() => {
    const { map, open } = browser();
    const mine = open();
    let save = mine.write(mine.load().save);
    save = mine.write(save);
    const newest = SLOT_KEYS.findIndex((key) => map.get(key)!.includes(`"revision":${save.revision}`));
    map.set(SLOT_KEYS[newest]!, '{broken');
    const other = open();
    const loaded = other.load().save;
    loaded.resources.supplyPoints += 500;
    const theirs = other.write(loaded);
    expect(theirs.revision).toBeLessThanOrEqual(save.revision);
    expect(() => mine.write(save)).toThrow('stale');
  }));

  it('two damaged slots give way to an older readable backup, and to a new save without one', quietly(() => {
    const slots = { [SLOT_KEYS[0]]: '{broken a', [SLOT_KEYS[1]]: '{broken b' };
    const old = JSON.stringify(played());
    const backed = browser({ ...slots, [CORRUPT_KEY]: old });
    const store = backed.open();
    const loaded = store.load();
    expect(loaded).toMatchObject({ status: 'recovered', writable: true, damaged: true, save: { resources: played().resources } });
    expect(backed.map.get(CORRUPT_KEY)).toBe([old, '{broken a', '{broken b'].join('\n'));
    store.write(loaded.save);
    expect(backed.open().load()).toMatchObject({ status: 'ok', save: { resources: played().resources } });

    expect(browser(slots).open().load()).toMatchObject({ status: 'corrupt', writable: true });

    // Unable to set them aside, it does not take the backup either: nothing could be saved.
    const stuck = browser({ ...slots, [CORRUPT_KEY]: old });
    const before = [...stuck.map.entries()];
    const locked = new SaveStore({ ...stuck.storage, setItem: full }, registry, saveSchema, () => NOW).load();
    expect(locked).toMatchObject({ status: 'corrupt', writable: false });
    expect(loadNoticeLines(locked).join()).toContain('不會寫入');
    expect([...stuck.map.entries()]).toEqual(before);
  }));
});
