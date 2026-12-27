/** 05 §5.5: damage values, armour and core, enemy behaviour and attacks. */
import { describe, expect, it } from 'vitest';
import { createProjectilePool, spawnProjectile, stepProjectiles } from '../../src/combat/projectiles';
import { createSimulation } from '../../src/app/simulation';
import { createDamagePort } from '../../src/combat/damage';
import { EventBus } from '../../src/core/eventBus';
import { normalize, rotate, sub, v3, type Vec3 } from '../../src/core/math';
import { createRng } from '../../src/core/rng';
import type { EnemyState, InputSnapshot } from '../../src/core/types';
import { beamDirections, resolveEnemyHits, startAttack } from '../../src/enemy/attacks';
import {
  createBoltPool,
  createEnemyPort,
  spawnEnemy,
  updateEnemyParts,
  type EnemyContext,
} from '../../src/enemy/enemies';
import { stepEnemyAi } from '../../src/enemy/ai';
import { createBlastPool, stepTactics } from '../../src/enemy/tactics';
import { armorEfficiency, overpenRatio, penetration } from '../../src/stats/formulas';
import { input, registry, sim } from './helpers';

const { tuning } = registry;
const DRONE = registry.enemies.find((e) => e.core === null)!;
const FIGHTER = registry.enemies.find((e) => e.behavior === 'strafe_pass')!;
const BOMBER = registry.enemies.find((e) => e.behavior === 'bomber_run')!;
const FORT = registry.enemies.find((e) => e.behavior === 'fortress')!;

function setup(...spawns: [string, Vec3?][]) {
  const bus = new EventBus();
  const ctx: EnemyContext = {
    tuning,
    bus,
    rng: createRng(1),
    enemyData: registry.enemy,
    attackData: registry.enemyAttack,
    list: [],
    bolts: createBoltPool(),
    hpMul: 1,
    damageMul: 1,
    ids: { actor: 0, attack: 0 },
    convoy: [],
    destroyed: [],
  };
  for (const [id, at] of spawns) spawnEnemy(ctx, id, at ?? v3(0, 600, 0), v3(0, 0, -1));
  return { ctx, bus, port: createEnemyPort(ctx), enemy: ctx.list[0]! };
}

const plate = (e: EnemyState, id: string) => e.plates.find((p) => p.plateId === id)!;
const open = (s: ReturnType<typeof setup>, ...ids: string[]) => {
  for (const id of ids) s.port.applyPlateDamage(s.enemy.actorId, id, 1e9, 1, v3());
};
const steps = (s: ReturnType<typeof setup>, seconds: number) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) updateEnemyParts(s.ctx, 1 / 60);
};

/** Fires one round at a fixed point and lets it fly. */
function shoot(s: ReturnType<typeof setup>, weapon: string, ammo: string, from: Vec3, to: Vec3) {
  const pool = createProjectilePool();
  spawnProjectile(pool, from, normalize(sub(to, from)), registry.weapon(weapon).ranged!, registry.ammo(ammo));
  const hits: { part: string; damage: number }[] = [];
  s.bus.flush();
  s.bus.on('enemy:plateHit', (e) => hits.push({ part: e.plateId, damage: e.damage }));
  s.bus.on('enemy:coreHit', (e) => hits.push({ part: 'core', damage: e.damage }));
  for (let i = 0; i < 300 && pool.activeCount > 0; i++) {
    stepProjectiles(pool, [], tuning, s.bus, 'p', 0, 1 / 60, s.port);
  }
  s.bus.flush();
  return hits;
}

/** One large plate of the given AV around the origin, with enough HP to survive. */
function armourTarget(armorValue: number) {
  const data = {
    ...FIGHTER,
    core: null,
    plates: [{ ...FIGHTER.plates[0]!, id: 'slab', offsetM: [0, 0, 0] as const, sizeM: [20, 20, 2] as const, armorValue, hp: 9999 }],
  };
  const s = setup();
  s.ctx.enemyData = () => data as unknown as typeof FIGHTER;
  spawnEnemy(s.ctx, FIGHTER.id, v3(0, 600, 0), v3(0, 0, -1));
  return s;
}

describe('damage values (05 §5.3)', () => {
  it.each([
    ['DM-1', 'type99_2_2_kai', 'ball', 25, 0.784, 18.816],
    ['DM-2', 'type99_2_2_kai', 'api', 36, 0.685, 18.084],
    ['DM-3', 'mg42', 'ball', 36, 0.1, 1.7],
    ['DM-4', 'boys_at_rifle', 'ball', 36, 1.25, 275],
  ])('%s', (_n, weapon, ammo, av, eta, damage) => {
    const s = armourTarget(av);
    const efficiencies: number[] = [];
    s.bus.on('enemy:plateHit', (e) => efficiencies.push(e.efficiency));
    const hits = shoot(s, weapon, ammo, v3(0, 600, -200), v3(0, 600, 0));
    expect(hits.map((h) => h.part)).toEqual(['slab']);
    expect(hits[0]!.damage).toBeCloseTo(damage, 2);
    expect(efficiencies[0]).toBeCloseTo(eta, 3);
  });

  it.each([
    ['DM-5', 'ball', 352],
    ['DM-6', 'magic', 528],
  ])('%s: rifle round into the exposed core', (_n, ammo, expected) => {
    const s = setup([FIGHTER.id]);
    open(s, 'front');
    const hits = shoot(s, 'boys_at_rifle', ammo, v3(0, 600, -200), v3(0, 600, 0));
    expect(hits.filter((h) => h.part === 'core')[0]!.damage).toBeCloseTo(expected, 6);
  });

  it('DM-7: through two plates into the hidden core', () => {
    // A synthetic nested target: 36 outer, 28 inner, core behind both.
    const base = FIGHTER;
    const data = {
      ...base,
      plates: [
        { ...base.plates[0]!, id: 'outer', sector: 'sector_a', layer: 0, offsetM: [0, 0, 0] as const, sizeM: [20, 20, 20] as const, armorValue: 36, hp: 9999 },
        { ...base.plates[0]!, id: 'inner', sector: 'sector_a', layer: 1, offsetM: [0, 0, 0] as const, sizeM: [10, 10, 10] as const, armorValue: 28, hp: 9999 },
      ],
    };
    const s = setup();
    s.ctx.enemyData = () => data as unknown as typeof base;
    spawnEnemy(s.ctx, base.id, v3(0, 600, 0), v3(0, 0, -1));
    const hits = shoot(s, 'boys_at_rifle', 'ball', v3(0, 600, -200), v3(0, 600, 0));
    expect(hits.map((h) => h.part)).toEqual(['outer', 'inner', 'core']);
    expect(hits[2]!.damage).toBeCloseTo(88, 6);
  });

  it('a hidden core cannot be damaged without over-penetration', () => {
    const s = setup([FIGHTER.id]);
    const hits = shoot(s, 'type99_2_2_kai', 'ball', v3(0, 600, -200), v3(0, 600, 0));
    expect(hits.map((h) => h.part)).toEqual(['front']);
    expect(s.enemy.core!.hp).toBe(600);
  });

  it.each([
    ['DM-8', 850, 16.8],
    // Just inside maxRangeM, so accumulated rounding cannot push it over.
    ['DM-9', 1200 - 1e-6, 9.6],
    ['DM-9', 1200.01, null],
  ])('%s: a round fired %s m from the core surface', (_n, distance, damage) => {
    const s = setup([FIGHTER.id]);
    open(s, 'front');
    const surface = -FIGHTER.core!.diameterM / 2;
    const hits = shoot(s, 'type99_2_2_kai', 'ball', v3(0, 600, surface - distance), v3(0, 600, 0));
    const core = hits.filter((h) => h.part === 'core');
    if (damage === null) expect(core).toEqual([]);
    else expect(core[0]!.damage).toBeCloseTo(damage, 4);
  });

  it('P-06: more AP never lowers efficiency or over-penetration', () => {
    let eta = 0;
    let psi = 0;
    for (let ap = 0; ap <= 300; ap++) {
      const p = penetration(ap, 36);
      expect(armorEfficiency(tuning, p)).toBeGreaterThanOrEqual(eta);
      expect(overpenRatio(tuning, p)).toBeGreaterThanOrEqual(psi);
      eta = armorEfficiency(tuning, p);
      psi = overpenRatio(tuning, p);
      expect(eta).toBeGreaterThanOrEqual(0.1);
      expect(eta).toBeLessThanOrEqual(1.25);
      expect(psi).toBeGreaterThanOrEqual(0);
      expect(psi).toBeLessThanOrEqual(0.5);
    }
  });
});

describe('plates and core (04 §4.2)', () => {
  const state = (s: ReturnType<typeof setup>) => {
    updateEnemyParts(s.ctx, 1 / 60);
    return s.enemy.core!.state;
  };

  it('one layer keeps the core hidden; a whole sector exposes it', () => {
    const s = setup([BOMBER.id]);
    open(s, 'dorsal_outer');
    expect(state(s)).toBe('HIDDEN');
    open(s, 'ventral_outer');
    expect(state(s)).toBe('HIDDEN');
    open(s, 'dorsal_inner');
    expect(state(s)).toBe('EXPOSED');
  });

  it('an opened sector admits fire only from that side', () => {
    const fromFront = setup([FIGHTER.id]);
    open(fromFront, 'front');
    expect(shoot(fromFront, 'type99_2_2_kai', 'ball', v3(0, 600, 200), v3(0, 600, 0)).map((h) => h.part)).toEqual(['rear']);
    expect(shoot(fromFront, 'type99_2_2_kai', 'ball', v3(0, 600, -200), v3(0, 600, 0)).map((h) => h.part)).toContain('core');
  });

  it('cracks, breaks, then regrows after delay plus regen time', () => {
    const s = setup([FIGHTER.id]);
    s.port.applyPlateDamage(s.enemy.actorId, 'front', 200, 1, v3());
    expect(plate(s.enemy, 'front').state).toBe('CRACKED');
    open(s, 'front');
    expect(plate(s.enemy, 'front').state).toBe('BROKEN');
    steps(s, FIGHTER.plateRegenDelaySec);
    expect(plate(s.enemy, 'front')).toMatchObject({ state: 'REGENERATING' });
    // A regrowing plate neither closes the sector nor survives being emptied.
    expect(s.enemy.core!.state).toBe('EXPOSED');
    steps(s, FIGHTER.plateRegenSec);
    expect(plate(s.enemy, 'front')).toMatchObject({ state: 'INTACT', hp: 400 });
    expect(s.enemy.core!.state).toBe('HIDDEN');
  });

  it('enemyHpMul scales core health and its regeneration rate (04 §4.5)', () => {
    const s = setup();
    s.ctx.hpMul = 2;
    spawnEnemy(s.ctx, FIGHTER.id, v3(0, 600, 0), v3(0, 0, -1));
    const enemy = s.ctx.list[0]!;
    s.port.applyCoreDamage(enemy.actorId, 1000, v3());
    const { regenDelaySec, regenPerSec } = FIGHTER.core!;
    for (let i = 0; i < 60 * (regenDelaySec + 1); i++) updateEnemyParts(s.ctx, 1 / 60);
    // The delay, then about 1 s at regenPerSec x 2 from 200.
    expect(enemy.core!.hp).toBeGreaterThan(200 + regenPerSec * 2 - 2);
    expect(enemy.core!.hp).toBeLessThan(200 + regenPerSec * 2 + 3);
  });

  it('core regeneration stops at lowestHp + regenCapRatio x max', () => {
    const s = setup([FIGHTER.id]);
    s.port.applyCoreDamage(s.enemy.actorId, 500, v3());
    const { regenDelaySec, regenCapRatio } = FIGHTER.core!;
    steps(s, regenDelaySec - 0.1);
    expect(s.enemy.core!.hp).toBe(100);
    steps(s, 30);
    expect(s.enemy.core!.hp).toBeCloseTo(100 + regenCapRatio * 600, 6);
  });

  it('destroying the core ends the enemy, its beams and its collision in the same step', () => {
    const s = setup([FIGHTER.id]);
    startAttack(s.ctx, s.enemy, 'beam_track_m', v3(), { actorId: 'player', position: v3(0, 600, -300) });
    s.port.applyCoreDamage(s.enemy.actorId, 600, v3());
    expect([s.enemy.alive, s.enemy.attack, s.enemy.core!.state]).toEqual([false, null, 'DESTROYED']);
    expect(s.port.raycast(v3(0, 600, -100), v3(0, 0, 1), 500)).toEqual([]);
  });

  it('a coreless drone dies when every plate is broken', () => {
    const s = setup([DRONE.id]);
    open(s, 'hull');
    expect(s.enemy.alive).toBe(false);
  });

  it('spawns all four enemy types with their data', () => {
    const s = setup([DRONE.id], [FIGHTER.id], [BOMBER.id], [FORT.id]);
    expect(s.ctx.list.map((e) => e.plates.length)).toEqual([1, 2, 6, 8]);
    expect(s.ctx.list.map((e) => e.core?.hp ?? 0)).toEqual([0, 600, 1800, 3000]);
  });
});

/** A player at rest and a fortress `range` metres ahead starting the given attack. */
function duel(attackId: string, range = 700) {
  const s = sim();
  const w = s.world.player;
  const foe = setup([FORT.id, v3(0, 600, -range)]);
  const damage = createDamagePort(w, { ...passThrough }, tuning, foe.bus);
  startAttack(foe.ctx, foe.enemy, attackId, v3(), w);
  return { foe, w, damage };
}
const passThrough = {
  trySpend: () => true,
  spendContinuous: () => 1,
  canSpend: () => true,
  has: () => true,
  recover: () => {},
    grant: () => {},
  absorb: (_a: string, d: number) => d,
};

/** Runs attack phases and hits without moving the enemy. */
function playAttack(d: ReturnType<typeof duel>, seconds: number) {
  const before = d.w.hp;
  const enemy = d.foe.enemy;
  const frozen = { ...enemy.position };
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    enemy.aiState = 'APPROACH';
    stepEnemyAi(d.foe.ctx, d.w, 1 / 60);
    enemy.position = { ...frozen };
    resolveEnemyHits(d.foe.ctx, d.w, d.damage, 90, 1 / 60);
  }
  return before - d.w.hp;
}

describe('attacks (04 §4.4)', () => {
  it.each(registry.enemyAttacks.map((a) => [a.id] as const))('%s: harmless until ACTIVE, then does damage', (id) => {
    // Close enough that the cone of a burst still covers the player.
    const data = registry.enemyAttack(id);
    // Rockets need room to steer in from their wide cone.
    const rockets = data.pattern === 'rocket_salvo';
    const d = duel(id, rockets ? 300 : 50);
    d.foe.ctx.blasts = createBlastPool();
    expect(playAttack(d, data.telegraphSec + data.chargeSec - 0.02)).toBe(0);
    expect(d.foe.enemy.attack!.phase).toBe('CHARGE');
    const hp = d.w.hp;
    // A ram hurts by its own movement, which playAttack holds still: let the hull sweep one step.
    if (data.pattern === 'ram') {
      playAttack(d, 0.05);
      d.foe.enemy.position = { ...d.w.position };
      d.foe.enemy.velocity = v3(0, 0, 60);
      resolveEnemyHits(d.foe.ctx, d.w, d.damage, 90, 1 / 60);
    }
    playAttack(d, data.activeSec + 0.1);
    expect(d.foe.enemy.attack).toBeNull();
    // Marked spots only go off after their fuse, not while they are being marked.
    if (data.pattern === 'barrage') {
      expect(d.w.hp).toBe(hp);
      for (let t = 0; t < data.fuseSec! + 0.1; t += 1 / 60) stepTactics(d.foe.ctx, d.w, d.foe.port, d.damage, 1 / 60);
    }
    // Rockets already in the air keep flying without their owner doing anything else.
    if (rockets) for (let i = 0; i < 240; i++) resolveEnemyHits(d.foe.ctx, d.w, d.damage, 90, 1 / 60);
    expect(hp - d.w.hp).toBeGreaterThan(0);
    expect(d.foe.enemy.attackCooldowns[id]).toBeGreaterThan(0);
  });

  it('a held beam deals damage per second, counted once even when beams overlap', () => {
    const d = duel('beam_grid_xl');
    const data = registry.enemyAttack('beam_grid_xl');
    playAttack(d, data.telegraphSec + data.chargeSec);
    const attack = d.foe.enemy.attack!;
    const directions = beamDirections(data, attack);
    expect(directions).toHaveLength(10);
    // Stack every beam on the player.
    attack.beams = directions.map(() => ({ origin: d.foe.enemy.position, direction: attack.axis, lengthM: data.rangeM }));
    const before = d.w.hp;
    resolveEnemyHits(d.foe.ctx, d.w, d.damage, 90, 1 / 60);
    expect(before - d.w.hp).toBeCloseTo(data.damage / 60, 9);
  });

  it('a raised shield cuts the beam in front of the player', () => {
    const d = duel('beam_track_m');
    const data = registry.enemyAttack('beam_track_m');
    d.w.shieldState = 'UP';
    playAttack(d, data.telegraphSec + data.chargeSec + 0.2);
    expect(d.foe.enemy.attack!.beams[0]!.lengthM).toBeLessThan(700);
    expect(rotate(d.w.orientation, v3(0, 0, -1)).z).toBeCloseTo(-1, 6);
  });

  it('bolts of a destroyed enemy fade harmlessly within 0.5 s', () => {
    const d = duel('bolt_radial_xl');
    const data = registry.enemyAttack('bolt_radial_xl');
    playAttack(d, data.telegraphSec + data.chargeSec + 0.5);
    expect(d.foe.ctx.bolts.activeCount).toBeGreaterThan(5);
    d.foe.enemy.phaseIndex = 99;
    d.foe.port.applyCoreDamage(d.foe.enemy.actorId, 1e6, v3());
    const hp = d.w.hp;
    for (let i = 0; i < 31; i++) resolveEnemyHits(d.foe.ctx, d.w, d.damage, 90, 1 / 60);
    expect([d.foe.ctx.bolts.activeCount, d.w.hp]).toEqual([0, hp]);
  });

  it('respects the attack token limit, the spawn grace and one attack per enemy', () => {
    const s = setup(...Array.from({ length: 6 }, (_, i) => [DRONE.id, v3(i * 40 - 100, 600, -300)] as [string, Vec3]));
    const w = sim().world.player;
    for (let i = 0; i < 119; i++) stepEnemyAi(s.ctx, w, 1 / 60);
    expect(s.ctx.list.every((e) => !e.attack)).toBe(true);
    for (let i = 0; i < 10; i++) stepEnemyAi(s.ctx, w, 1 / 60);
    expect(s.ctx.list.filter((e) => e.attack)).toHaveLength(tuning.ai.attackTokenCount);
  });
});

describe('test scene', () => {
  const scripted = (i: number): InputSnapshot =>
    input({
      move: { x: Math.floor(i / 90) % 2 ? 1 : -1, y: 0, z: -1 },
      firePrimary: i % 200 < 150,
      shield: i % 500 > 400,
      evadePressed: i % 170 === 0,
    });
  const play = (enemyId: string) => {
    const s = createSimulation(registry, { characterId: 'miyafuji_yoshika', loadout: registry.characters[0]!.defaultLoadout }, new EventBus(), {
      spawns: [{ enemyId, position: v3(0, 600, -700) }],
      respawnSec: 5,
    });
    for (let i = 0; i < 1800; i++) {
      s.step(scripted(i));
      const all = [s.world.player, ...s.world.enemies];
      expect(all.every((a) => [...Object.values(a.position), ...Object.values(a.orientation), a.hp].every(Number.isFinite))).toBe(true);
    }
    return s.world;
  };

  it.each(registry.enemies.map((e) => [e.id] as const))('%s runs 30 s deterministically', (id) => {
    expect(JSON.stringify(play(id))).toBe(JSON.stringify(play(id)));
  });
});

describe('covering a ship', () => {
  it('uses the direction back along the beam that hit, not the attack axis', () => {
    const d = duel('beam_grid_xl');
    const data = registry.enemyAttack('beam_grid_xl');
    playAttack(d, data.telegraphSec + data.chargeSec);
    const attack = d.foe.enemy.attack!;
    const ship = { actorId: 'ship_0', kind: 'convoy', faction: 'ally', defId: 'x', position: v3(500, 5, 0), orientation: d.w.orientation, velocity: v3(), hp: 100, hpMax: 100, alive: true } as const;
    d.foe.ctx.convoy = [{ ...ship }];
    // One beam from straight above the ship, away from the player and unlike the attack axis.
    attack.beams = [{ origin: v3(500, 305, 0), direction: v3(0, -1, 0), lengthM: 600 }];
    const seen: Vec3[] = [];
    const port = { ...d.damage, applyToActor: (id: string, _n: number, source: { toSource: Vec3 }) => id === 'ship_0' && seen.push(source.toSource) };
    resolveEnemyHits(d.foe.ctx, d.w, port, 90, 1 / 60);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.y).toBeCloseTo(1, 9);
    expect(Math.hypot(seen[0]!.x, seen[0]!.z)).toBeCloseTo(0, 9);
  });
});
