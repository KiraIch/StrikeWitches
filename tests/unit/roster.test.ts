/** The eight added members: issued loadouts, old saves and every new effect through the real step. */
import { describe, expect, it } from 'vitest';
import saveSchema from '../../schemas/save.schema.json';
import { createSimulation } from '../../src/app/simulation';
import { EventBus } from '../../src/core/eventBus';
import type { InputSnapshot, Loadout } from '../../src/core/types';
import type { RawData } from '../../src/data/schemaCheck';
import { rawData } from '../../src/data/bundled';
import { createRegistry } from '../../src/data/registry';
import { deriveLoadout, loadoutErrors } from '../../src/hangar/rules';
import { unlock, upgrade } from '../../src/hangar/transactions';
import { newSave, repairSave } from '../../src/save/save';
import { senseContacts } from '../../src/stats/contacts';
import { input, registry } from './helpers';

const ADDED = registry.characters.filter((c) => c.issuedDefaultLoadout).map((c) => c.id);
/** A save that has cleared the campaign, so everyone has joined. */
const fresh = () => {
  const save = newSave(registry, saveSchema, new Date(0));
  for (const m of registry.missions) save.missions[m.id] = { clearCount: 1, bestRank: 'B', bestTimeSec: 60 };
  return repairSave(registry, save).save;
};

function run(characterId: string, enemyAt: number | null = 10, patch: Partial<Loadout> = {}) {
  const bus = new EventBus();
  const events: string[] = [];
  bus.on('enemy:plateHit', () => events.push('plate'));
  bus.on('ability:rejected', () => events.push('rejected'));
  const loadout = { ...registry.character(characterId).defaultLoadout, ...patch };
  const s = createSimulation(registry, { characterId, loadout }, bus);
  const p = s.world.player;
  if (enemyAt !== null) {
    s.enemies.spawn(registry.enemies[0]!.id, { x: p.position.x, y: p.position.y, z: p.position.z - enemyAt }, { x: 0, y: 0, z: 1 });
  }
  const step = (n: number, patch: Partial<InputSnapshot> = {}) => {
    for (let i = 0; i < n; i++) s.step(input(patch));
  };
  const cast = () => step(1, { abilityPressed: true });
  return { ...s, p, events, step, cast };
}

describe('added roster', () => {
  it('lists eight members that can sortie with their issued gear', () => {
    expect(ADDED).toHaveLength(8);
    const save = fresh();
    for (const id of ADDED) {
      expect(loadoutErrors(registry, save, id, save.loadouts[id]!), id).toEqual([]);
      const loadout = save.loadouts[id]!;
      expect(deriveLoadout(registry, { characterId: id, loadout }).loadState, id).not.toBe('OVERLOAD');
    }
  });

  it('issues gear to its owner only, and lets the owner upgrade it', () => {
    const save = fresh();
    expect(save.unlocked.strikerIds).not.toContain('bf109k4');
    const borrowed = { ...save.loadouts['miyafuji_yoshika']!, strikerId: 'bf109k4' };
    expect(loadoutErrors(registry, save, 'miyafuji_yoshika', borrowed)).toContain('E_NOT_UNLOCKED');
    save.activeCharacterId = 'minna_wilcke';
    save.resources = { supplyPoints: 99999, coreSalvage: 999 };
    const u = registry.upgrades.find((x) => x.target === 'striker')!;
    expect(upgrade(registry, save, 'striker', 'bf109k4', u.id).ok).toBe(true);
  });

  it('keeps the owner upgrades when the same gear is researched later', () => {
    for (const [kind, id] of [['striker', 'bf109k4'], ['weapon', 'mg42']] as const) {
      let save = fresh();
      save.activeCharacterId = 'minna_wilcke';
      save.resources = { supplyPoints: 99999, coreSalvage: 999 };
      save.unlocked.strikerIds.push('bf109g2', 'bf109g6');
      const u = registry.upgrades.find(
        (x) => x.target === kind && (kind === 'striker' || x.appliesToKinds.includes('machine_gun')),
      )!;
      const upgraded = upgrade(registry, save, kind, id, u.id);
      expect(upgraded.ok, id).toBe(true);
      if (upgraded.ok) save = upgraded.save;
      const bought = unlock(registry, save, kind, id);
      expect(bought.ok, id).toBe(true);
      if (bought.ok) {
        const records = kind === 'striker' ? bought.save.upgradeLevels.strikers : bought.save.upgradeLevels.weapons;
        expect(records[id]![u.id], id).toBe(1);
      }
    }
  });

  it('gives a save from the three-character version the new members without unlocking research', () => {
    const data = structuredClone(rawData) as RawData;
    const list = data.characters as { items: { id: string }[] };
    list.items = list.items.filter((c) => !ADDED.includes(c.id));
    const old = newSave(createRegistry(data), saveSchema, new Date(0));
    for (const m of registry.missions) old.missions[m.id] = { clearCount: 1, bestRank: 'B', bestTimeSec: 60 };
    const { save } = repairSave(registry, old);
    for (const id of ADDED) {
      expect(save.unlocked.characterIds).toContain(id);
      expect(save.loadouts[id]).toEqual(fresh().loadouts[id]);
    }
    expect(save.unlocked.strikerIds).toEqual(old.unlocked.strikerIds);
  });
});

describe('added magic in the simulation step', () => {
  it.each(ADDED)('%s casts and pays MP', (id) => {
    const s = run(id);
    const mp = s.p.mp;
    s.cast();
    expect(s.events).not.toContain('rejected');
    expect(s.p.mp).toBeLessThan(mp);
  });

  it('strength magic lowers recoil and speeds up fire, then restores', () => {
    const shots = (cast: boolean) => {
      const s = run('gertrud_barkhorn', null);
      if (cast) s.cast();
      else s.step(1);
      const rounds = s.p.weapons.main.hands[0]!.rounds;
      s.step(240, { firePrimary: true });
      return { s, used: rounds - s.p.weapons.main.hands[0]!.rounds };
    };
    const plain = shots(false);
    const strong = shots(true);
    expect(strong.used).toBeGreaterThan(plain.used);
    expect(strong.s.p.derived.recoilPerShotDeg).toBeLessThan(plain.s.p.derived.recoilPerShotDeg);
    strong.s.step(1200);
    expect(strong.s.p.derived).toEqual(plain.s.p.derived);
  });

  it.each(['erica_hartmann', 'francesca_lucchini', 'perrine_clostermann'])('%s damages a nearby enemy', (id) => {
    const s = run(id, 8);
    s.cast();
    s.step(40);
    expect(s.events).toContain('plate');
  });

  it.each(['erica_hartmann', 'charlotte_yeager', 'francesca_lucchini'])('%s flies faster while active', (id) => {
    const top = (cast: boolean) => {
      const s = run(id, null);
      if (cast) s.cast();
      s.step(180, { move: { x: 0, y: 0, z: -1 } });
      return Math.hypot(s.p.velocity.x, s.p.velocity.y, s.p.velocity.z);
    };
    expect(top(true)).toBeGreaterThan(top(false) * 1.1);
  });

  it.each(['sanya_litvyak', 'minna_wilcke', 'eila_juutilainen'])('%s reports contacts until the end', (id) => {
    const s = run(id, 600);
    s.cast();
    expect(s.p.sense?.rangeM).toBeGreaterThan(600);
    s.step(120 * 20);
    expect(s.p.sense).toBeNull();
  });

  it('foresight dodges every hit while it lasts', () => {
    const hp = (cast: boolean) => {
      const s = run('eila_juutilainen', 150);
      for (let i = 0; i < 5; i++) s.enemies.spawn(registry.enemies[0]!.id, { x: i * 20 - 40, y: s.p.position.y, z: s.p.position.z - 150 }, { x: 0, y: 0, z: 1 });
      // Keep the effect up for the whole window.
      if (cast) s.cast();
      for (let i = 0; i < 1200; i++) {
        if (cast) s.p.abilityActiveTimer = Math.max(s.p.abilityActiveTimer, 1);
        s.step(1);
      }
      return s.p.hp;
    };
    const max = registry.character('eila_juutilainen').hpMax;
    expect(hp(false)).toBeLessThan(max);
    expect(hp(true)).toBe(max);
  });

  it('a rocket bursts on the shell', () => {
    const s = run('sanya_litvyak', 60);
    s.step(120, { firePrimary: true });
    expect(s.events).toContain('plate');
    expect(s.world.projectiles.items.every((x) => !x.active || x.blastM === 12)).toBe(true);
  });

  it('a dodged attack does not slow, and it does without foresight', () => {
    const chill = (cast: boolean) => {
      const s = run('eila_juutilainen', null);
      if (cast) s.cast();
      s.damage.slow(s.p.actorId, 0.5, 2);
      return s.p.chillSec;
    };
    expect(chill(false)).toBeGreaterThan(0);
    expect(chill(true)).toBe(0);
  });

  it.each(['sanya_litvyak', 'minna_wilcke', 'eila_juutilainen'])('%s neither reports nor exposes a disguised enemy', (id) => {
    const s = run(id, 600);
    const enemy = s.world.enemies[0]!;
    enemy.disguised = true;
    s.cast();
    expect(enemy.disguised).toBe(true);
    expect(senseContacts(s.world.enemies, s.p.position, s.p.sense!)).toEqual([]);
    enemy.disguised = false;
    expect(senseContacts(s.world.enemies, s.p.position, s.p.sense!)).toHaveLength(1);
  });
});
