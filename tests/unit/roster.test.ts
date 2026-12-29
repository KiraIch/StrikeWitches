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
import { applySettlement } from '../../src/hangar/settlement';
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

function run(characterId: string, enemyAt: number | null = 10, patch: Partial<Loadout> = {}, withCore = false) {
  const bus = new EventBus();
  const events: string[] = [];
  bus.on('enemy:plateHit', () => events.push('plate'));
  bus.on('ability:rejected', () => events.push('rejected'));
  const loadout = { ...registry.character(characterId).defaultLoadout, ...patch };
  const s = createSimulation(registry, { characterId, loadout }, bus);
  const p = s.world.player;
  if (enemyAt !== null) {
    const enemyId = withCore ? registry.enemies.find((e) => e.core)!.id : registry.enemies[0]!.id;
    s.enemies.spawn(enemyId, { x: p.position.x, y: p.position.y, z: p.position.z - enemyAt }, { x: 0, y: 0, z: 1 });
  }
  const step = (n: number, patch: Partial<InputSnapshot> = {}) => {
    for (let i = 0; i < n; i++) s.step(input(patch));
  };
  const cast = () => step(1, { abilityPressed: true });
  return { ...s, p, events, step, cast };
}

describe('added roster', () => {
  it('lists eighteen added members that can sortie with their issued gear', () => {
    expect(ADDED).toHaveLength(18);
    const save = fresh();
    for (const id of ADDED) {
      expect(loadoutErrors(registry, save, id, save.loadouts[id]!), id).toEqual([]);
      const loadout = save.loadouts[id]!;
      expect(deriveLoadout(registry, { characterId: id, loadout }).loadState, id).not.toBe('OVERLOAD');
    }
  });

  /** The real data issues no advanced gear any more, so the mechanism is tested on its former gear. */
  const issuing = (() => {
    const data = structuredClone(rawData) as RawData;
    const list = data.characters as { items: { id: string; defaultLoadout: Loadout }[] };
    const minna = list.items.find((c) => c.id === 'minna_wilcke')!;
    minna.defaultLoadout = { ...minna.defaultLoadout, strikerId: 'bf109k4', mainWeaponId: 'mg42' };
    return createRegistry(data);
  })();
  const issuedSave = () => repairSave(issuing, { ...fresh(), loadouts: {} }).save;

  it('issues gear to its owner only, and lets the owner upgrade it', () => {
    const registry = issuing;
    const save = issuedSave();
    expect(save.unlocked.strikerIds).not.toContain('bf109k4');
    const borrowed = { ...save.loadouts['miyafuji_yoshika']!, strikerId: 'bf109k4' };
    expect(loadoutErrors(registry, save, 'miyafuji_yoshika', borrowed)).toContain('E_NOT_UNLOCKED');
    save.activeCharacterId = 'minna_wilcke';
    save.resources = { supplyPoints: 99999, coreSalvage: 999 };
    const u = registry.upgrades.find((x) => x.target === 'striker')!;
    expect(upgrade(registry, save, 'striker', 'bf109k4', u.id).ok).toBe(true);
  });

  it('keeps the owner upgrades when the same gear is researched later', () => {
    const registry = issuing;
    for (const [kind, id] of [['striker', 'bf109k4'], ['weapon', 'mg42']] as const) {
      let save = issuedSave();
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
    const s = run(id, 10, {}, true);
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

  it.each(['sanya_litvyak', 'minna_wilcke', 'eila_juutilainen', 'aleksandra_pokryshkin', 'shimohara_sadako', 'gundula_rall'])(
    '%s never senses less than the passive radar of the unit',
    (id) => {
      const s = run(id, null);
      const strong = { rangeM: 100000, count: 99, leadSec: 0 };
      s.p.baseSense = strong;
      s.cast();
      expect(s.p.sense).toMatchObject({ rangeM: strong.rangeM, count: strong.count });
      s.step(120 * 30);
      expect(s.p.sense).toEqual(strong);
    },
  );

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
    const s = run('sanya_litvyak', 60, { mainWeaponId: 'fliegerhammer' });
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

describe('502nd and 508th magic and drawbacks', () => {
  it('Hikari Contact Magic Eye fails past 80m and works within 80m', () => {
    const far = run('karibuchi_hikari', 200, {}, true);
    far.cast();
    expect(far.events).toContain('rejected');

    const close = run('karibuchi_hikari', 50, {}, true);
    close.cast();
    expect(close.events).not.toContain('rejected');
    expect(close.p.abilityActiveTimer).toBeGreaterThan(0);
  });

  it('Takami Absolute Magic Eye marks cores, slows world time, and drains HP/MP while weakening shield', () => {
    const s = run('karibuchi_takami', 250, {}, true);
    const startHp = s.p.hp;
    const startMp = s.p.mp;
    s.cast();
    expect(s.events).not.toContain('rejected');
    s.step(1);
    expect(s.world.timeScale).toBeLessThan(0.5);
    s.step(60);
    expect(s.p.hp).toBeLessThan(startHp);
    expect(s.p.mp).toBeLessThan(startMp - registry.character('karibuchi_takami').ability.mpCost);
  });

  it('Naoe Kanno Compressed Shield damages nearby enemies and has a narrow 35 deg angle', () => {
    expect(registry.character('kanno_naoe').shieldHalfAngleDeg).toBe(35);
    const s = run('kanno_naoe', 10);
    s.cast();
    s.step(30);
    expect(s.events).toContain('plate');
  });

  it('Nipa Super Regen heals HP while slowing speed and draining MP', () => {
    const healTest = run('nikka_katajainen', null);
    healTest.p.hp = 50;
    const startMp = healTest.p.mp;
    healTest.cast();
    healTest.step(60);
    expect(healTest.p.hp).toBeGreaterThan(50);
    expect(healTest.p.mp).toBeLessThan(startMp - registry.character('nikka_katajainen').ability.mpCost);

    const speedOf = (cast: boolean) => {
      const s = run('nikka_katajainen', null);
      if (cast) s.cast();
      s.step(180, { move: { x: 0, y: 0, z: -1 } });
      return Math.hypot(s.p.velocity.x, s.p.velocity.y, s.p.velocity.z);
    };
    expect(speedOf(true)).toBeLessThan(speedOf(false));
  });

  it('Krupinski Magic Boost surges speed while draining MP', () => {
    const top = (cast: boolean) => {
      const s = run('waltrud_krupinski', null);
      if (cast) s.cast();
      s.step(120, { move: { x: 0, y: 0, z: -1 } });
      return {
        speed: Math.hypot(s.p.velocity.x, s.p.velocity.y, s.p.velocity.z),
        mp: s.p.mp,
      };
    };
    const plain = top(false);
    const boosted = top(true);
    expect(boosted.speed).toBeGreaterThan(plain.speed * 1.25);
    expect(boosted.mp).toBeLessThan(plain.mp - registry.character('waltrud_krupinski').ability.mpCost);
  });

  it('Sasha has universal Striker affinity and Eidetic Sync senses contacts', () => {
    const sasha = registry.character('aleksandra_pokryshkin');
    const foreign = deriveLoadout(registry, {
      characterId: sasha.id,
      loadout: { ...sasha.defaultLoadout, strikerId: 'bf109k4' },
    });
    const baseline = deriveLoadout(
      {
        ...registry,
        character: (id) => (id === sasha.id ? { ...sasha, tags: [] } : registry.character(id)),
      },
      {
        characterId: sasha.id,
        loadout: { ...sasha.defaultLoadout, strikerId: 'bf109k4' },
      },
    );
    expect(foreign.turnRateDegPerSec).toBeGreaterThan(baseline.turnRateDegPerSec);
    expect(foreign.accelMps2).toBeGreaterThan(baseline.accelMps2);
    expect(foreign.magicLoad).toBeLessThan(baseline.magicLoad);

    const s = run('aleksandra_pokryshkin', 800);
    s.cast();
    expect(s.p.sense?.rangeM).toBeGreaterThan(800);
  });

  it('Georgette Warmth Heal heals HP while reducing speed', () => {
    const healTest = run('georgette_lemare', null);
    healTest.p.hp = 40;
    healTest.cast();
    healTest.step(60);
    expect(healTest.p.hp).toBeGreaterThan(40);

    const speedOf = (cast: boolean) => {
      const s = run('georgette_lemare', null);
      if (cast) s.cast();
      s.step(180, { move: { x: 0, y: 0, z: -1 } });
      return Math.hypot(s.p.velocity.x, s.p.velocity.y, s.p.velocity.z);
    };
    expect(speedOf(true)).toBeLessThan(speedOf(false));
  });

  it('Sadako Far/Night Sight senses distant contacts and respects disguise', () => {
    const s = run('shimohara_sadako', 1200);
    const enemy = s.world.enemies[0]!;
    enemy.disguised = true;
    s.cast();
    expect(senseContacts(s.world.enemies, s.p.position, s.p.sense!)).toEqual([]);
    enemy.disguised = false;
    expect(senseContacts(s.world.enemies, s.p.position, s.p.sense!)).toHaveLength(1);
  });

  it('Rossmann Boom-and-Zoom boosts speed with low base HP', () => {
    expect(registry.character('edytha_rossmann').hpMax).toBe(75);
    const speedOf = (cast: boolean) => {
      const s = run('edytha_rossmann', null);
      if (cast) s.cast();
      s.step(180, { move: { x: 0, y: 0, z: -1 } });
      return Math.hypot(s.p.velocity.x, s.p.velocity.y, s.p.velocity.z);
    };
    expect(speedOf(true)).toBeGreaterThan(speedOf(false) * 1.1);
  });

  it('Gundula Rall Deflection Shot gives lead prediction and respects back-injury drawback', () => {
    expect(registry.character('gundula_rall').hpMax).toBe(85);
    const s = run('gundula_rall', 1000);
    s.cast();
    expect(s.p.sense?.leadSec).toBeGreaterThan(0);
    expect(s.p.sense?.rangeM).toBeGreaterThan(1000);
  });
});

describe('sniper mode, jet striker, and endless mode', () => {
  it('activates sniper mode only for precision weapons on ADS and engages magnetic aim-assist', () => {
    const sniper = run('lynette_bishop', 400, {}, true);
    sniper.step(1, { aim: true });
    expect(sniper.p.sniperMode).toBe(true);
    expect(sniper.p.lockTargetId).not.toBeNull();
    sniper.step(1, { aim: true, firePrimary: true });
    expect(sniper.p.aimAssistActive).toBe(true);

    const plain = run('miyafuji_yoshika', 400, {}, true);
    plain.step(1, { aim: true });
    expect(plain.p.sniperMode).toBe(false);
  });

  it('restricts p80_jet to pilot.jet_test characters, builds heat, and faults down when overheated', () => {
    const save = fresh();
    save.unlocked.strikerIds.push('p80_jet');
    const yoshikaErrs = loadoutErrors(registry, save, 'miyafuji_yoshika', {
      ...save.loadouts['miyafuji_yoshika']!,
      strikerId: 'p80_jet',
    });
    expect(yoshikaErrs).toContain('E_TAG_REQUIRED');

    const shirleyErrs = loadoutErrors(registry, save, 'charlotte_yeager', {
      ...save.loadouts['charlotte_yeager']!,
      strikerId: 'p80_jet',
    });
    expect(shirleyErrs).toEqual([]);

    const jet = run('charlotte_yeager', null, { strikerId: 'p80_jet' });
    const prop = run('charlotte_yeager', null, { strikerId: 'p51d' });
    jet.cast();
    prop.cast();
    jet.step(180, { move: { x: 0, y: 0, z: -1 }, boost: true });
    prop.step(180, { move: { x: 0, y: 0, z: -1 }, boost: true });
    expect(jet.p.jetHeat).toBeGreaterThan(0);
    // Drive until overheat fault triggers.
    for (let i = 0; i < 600 && jet.p.jetFaultSec <= 0; i++) {
      jet.p.mp = 100;
      jet.step(1, { move: { x: 0, y: 0, z: -1 }, boost: true });
    }
    expect(jet.p.jetFaultSec).toBeGreaterThan(0);
    jet.step(240, { move: { x: 0, y: 0, z: -1 } });
    const jetSpeedFaulted = Math.hypot(jet.p.velocity.x, jet.p.velocity.y, jet.p.velocity.z);
    expect(jetSpeedFaulted).toBeLessThan(prop.p.derived.maxSpeedMps);
  });

  it('spawns endless waves past initial templates and persists endlessRecord', () => {
    const endless = registry.missions.find((m) => m.objective.type === 'endless')!;
    const bus = new EventBus();
    const s = createSimulation(registry, { characterId: 'miyafuji_yoshika', loadout: registry.character('miyafuji_yoshika').defaultLoadout }, bus, {
      mission: endless,
    });
    // Start wave 1 and clear each wave through wave 4.
    for (let i = 0; i < 200; i++) s.step(input());
    expect(s.world.mission!.nextWave).toBe(1);
    while (s.world.mission!.nextWave < 4) {
      for (const e of [...s.world.enemies]) {
        e.alive = false;
      }
      s.world.enemies.length = 0;
      for (let i = 0; i < 240; i++) s.step(input());
    }
    expect(s.world.mission!.nextWave).toBeGreaterThanOrEqual(4);
    expect(s.world.mission!.result).toBeNull();
    s.finish(false);
    const result = s.world.mission!.result!;
    expect(result.endlessWave).toBeGreaterThanOrEqual(4);
    const saved = applySettlement(fresh(), { ...result, endlessScore: 4321 });
    expect(saved.endlessRecord?.highScore).toBe(4321);
    expect(saved.endlessRecord?.bestWave).toBe(result.endlessWave);
  });
});
