import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createSimulation, type Simulation } from '../../src/app/simulation';
import { AssetLibrary } from '../../src/assets/library';
import { bindSortieAudio, fnv1a, GameAudio, toneFrequency } from '../../src/audio/audio';
import { createDamagePort } from '../../src/combat/damage';
import { ammoCost, type WeaponSetup } from '../../src/combat/weapons';
import { EventBus } from '../../src/core/eventBus';
import { length, sub, v3, type Vec3 } from '../../src/core/math';
import { createRng } from '../../src/core/rng';
import type { ConvoyShip, EnemyAttackData, EnemyData, MissionData, SaveData } from '../../src/core/types';
import { rawData, saveSchema } from '../../src/data/bundled';
import { stepEnemyAi } from '../../src/enemy/ai';
import { resolveEnemyHits, startAttack } from '../../src/enemy/attacks';
import { createBoltPool, createEnemyPort, spawnEnemy, updateEnemyParts, type EnemyContext } from '../../src/enemy/enemies';
import { CLOUD_ID } from '../../src/enemy/hitbox';
import { applySettlement, missionUnlocked, nextMission } from '../../src/hangar/settlement';
import { createConvoy, createMission, formationPoints, missionGain, rankFor } from '../../src/mission/mission';
import { newSave, SaveStore } from '../../src/save/save';
import { Particles } from '../../src/vfx/particles';
import { input, registry, sim } from './helpers';

const tuning = registry.tuning;
const DT = 1 / tuning.sim.fixedHz;
const [FIRST, ESCORT, SIEGE] = registry.missions as [MissionData, MissionData, MissionData];
const DRONE = registry.enemies.find((e) => e.core === null)!;
const FIGHTER = registry.enemies.find((e) => e.behavior === 'strafe_pass')!;
const BOMBER = registry.enemies.find((e) => e.behavior === 'bomber_run')!;
const BEAM = registry.enemyAttacks.find((a) => a.pattern === 'single_track')!;
const HEALER = registry.characters[0]!;
const selection = { characterId: HEALER.id, loadout: { ...HEALER.defaultLoadout } };

const missionSim = (mission: MissionData, loadout = selection) => {
  const bus = new EventBus();
  return { ...createSimulation(registry, loadout, bus, { mission }), bus };
};

const killAll = (s: Simulation) => {
  for (const e of [...s.world.enemies]) {
    e.phaseIndex = 99;
    if (e.core) s.enemies.applyCoreDamage(e.actorId, 1e9, v3());
    else for (const p of e.plates) s.enemies.applyPlateDamage(e.actorId, p.plateId, 1e9, 1, v3());
  }
};

/** Keeps the player and the ships alive and clears every wave once `after` seconds have passed. */
function playThrough(s: Simulation, after: number) {
  while (!s.world.mission!.result) {
    s.world.player.hp = s.world.player.hpMax;
    for (const ship of s.world.convoy) ship.hp = ship.hpMax;
    if (s.world.mission!.timeSec > after) killAll(s);
    s.step(input());
    if (s.world.mission!.timeSec > 1500) throw new Error('mission never ended');
  }
  return s.world.mission!.result!;
}

describe('mission flow', () => {
  it.each([
    [FIRST.id, FIRST, 1240, 3],
    [ESCORT.id, ESCORT, 2420, 9],
    [SIEGE.id, SIEGE, 4480, 22],
  ])('a rank B clear of %s through the real step pays the figures of 04 §4.6', (_id, mission, supply, salvage) => {
    const result = playThrough(missionSim(mission), mission.rankTimeSec.a + 1);
    expect([result.success, result.ammoCost]).toEqual([true, 0]);
    // The figures of 04 §4.6 are quoted at rank B; the sortie itself pays by its performance rank (09 A5).
    const at = (rank: 'B' | NonNullable<typeof result.rank>) => missionGain(tuning, mission.clearReward, result.killRewards, rank);
    expect(at('B')).toEqual({ supplyPoints: supply, coreSalvage: salvage });
    expect(result.gain).toEqual(at(result.rank!));
  }, 30000);

  it('waits for the previous wave before the next one, then the delay', () => {
    const s = missionSim(FIRST);
    for (let i = 0; i < 60 * 30; i++) s.step(input());
    expect(s.world.mission!.nextWave).toBe(1);
    killAll(s);
    const delay = FIRST.waves[1]!.delaySec;
    for (let i = 0; i < Math.round((delay - 0.1) / DT); i++) s.step(input());
    expect(s.world.mission!.nextWave).toBe(1);
    for (let i = 0; i < 12; i++) s.step(input());
    expect(s.world.mission!.nextWave).toBe(2);
  });

  it('defeat, time limit and a lost convoy fail; failing pays 30% of kills and no salvage', () => {
    const dead = missionSim(FIRST);
    for (let i = 0; i < 300; i++) dead.step(input());
    killAll(dead);
    dead.world.player.hp = 0;
    dead.step(input());
    const lost = dead.world.mission!.result!;
    expect([lost.success, lost.reason, lost.rank]).toEqual([false, 'defeated', null]);
    expect(lost.gain).toEqual({ supplyPoints: Math.floor(lost.killRewards.supplyPoints * 0.3), coreSalvage: 0 });
    expect(lost.killRewards.supplyPoints).toBeGreaterThan(0);

    const late = missionSim({ ...FIRST, timeLimitSec: 1 });
    for (let i = 0; i < 90; i++) late.step(input());
    expect(late.world.mission!.result?.reason).toBe('time_limit');
    // The world is frozen once the result is known.
    const tick = late.world.tick;
    late.step(input());
    expect(late.world.tick).toBe(tick);

    const sunk = missionSim(ESCORT);
    for (const ship of sunk.world.convoy) ship.alive = false;
    sunk.step(input());
    expect(sunk.world.mission!.result?.reason).toBe('convoy_lost');
  });

  it('victory wins a tie in the same step', () => {
    const s = missionSim(SIEGE);
    for (let i = 0; i < 60 * 6; i++) s.step(input());
    while (s.world.mission!.nextWave < SIEGE.waves.length) {
      killAll(s);
      s.world.player.hp = s.world.player.hpMax;
      s.step(input());
    }
    killAll(s);
    s.world.player.hp = 0;
    s.step(input());
    expect(s.world.mission!.result).toMatchObject({ success: true, reason: 'cleared' });
  });

  it('destroy_core ends on the target while others survive', () => {
    const s = missionSim(SIEGE);
    while (s.world.mission!.nextWave < SIEGE.waves.length) {
      killAll(s);
      s.world.player.hp = s.world.player.hpMax;
      s.step(input());
    }
    const target = s.world.enemies.find((e) => e.defId === SIEGE.objective.targetEnemyId)!;
    target.phaseIndex = 99;
    s.enemies.applyCoreDamage(target.actorId, 1e9, v3());
    s.step(input());
    expect(s.world.mission!.result?.success).toBe(true);
    expect(s.world.enemies.length).toBeGreaterThan(0);
  });

  it('rank limits, the lost-ship cap and the gain multipliers', () => {
    const t = FIRST.rankTimeSec;
    expect([t.s, t.a, t.b, t.b + 1].map((sec) => rankFor(sec, t, false))).toEqual(['S', 'A', 'B', 'C']);
    expect(rankFor(t.s, t, true)).toBe('A');
    expect(rankFor(t.b, t, true)).toBe('B');
    expect(missionGain(tuning, { supplyPoints: 101, coreSalvage: 2 }, { supplyPoints: 0, coreSalvage: 1 }, 'C')).toEqual({
      supplyPoints: Math.floor(101 * 0.85),
      coreSalvage: 3,
    });
  });

  it('formations keep their shape', () => {
    const c = v3(0, 600, -1000);
    expect(formationPoints('line', 3, c, 40).map((p) => p.x)).toEqual([-40, 0, 40]);
    const vee = formationPoints('vee', 3, c, 40);
    expect(vee[0]).toEqual(c);
    expect(vee.slice(1).every((p) => p.z < c.z)).toBe(true);
    for (const p of formationPoints('sphere', 8, c, 80)) expect(length(sub(p, c))).toBeCloseTo(80, 6);
  });
});

describe('resupply zone and miasma', () => {
  const at = (s: Simulation, p: readonly [number, number, number]) => {
    s.world.player.position = v3(...p);
    s.world.player.velocity = v3();
  };
  const dwell = (s: Simulation, sec: number) => {
    for (let i = 0; i < Math.round(sec / DT); i++) {
      at(s, FIRST.resupplyZone.centerM);
      s.step(input());
    }
  };

  it('refills magazines, reserve and heat after the dwell, once per visit', () => {
    const s = missionSim(FIRST);
    const w = s.world.player.weapons.main;
    Object.assign(w.hands[0]!, { rounds: 3, heat: 90, overheated: true });
    w.reserveMags = 0;
    const full = registry.weapon(w.weaponId).ranged!;
    dwell(s, FIRST.resupplyZone.dwellSec - 0.1);
    expect(w.reserveMags).toBe(0);
    dwell(s, 0.2);
    expect([w.hands[0]!.rounds, w.reserveMags, w.hands[0]!.overheated]).toEqual([full.magSize, full.reserveMags, false]);
    expect(s.world.mission!.usesLeft).toBe(FIRST.resupplyZone.uses - 1);
    dwell(s, FIRST.resupplyZone.dwellSec + 1);
    expect(s.world.mission!.usesLeft).toBe(FIRST.resupplyZone.uses - 1);
  });

  it('miasma hurts inside its sphere only', () => {
    const zone = { centerM: [0, 600, 0] as [number, number, number], radiusM: 300, damagePerSec: 6 };
    const s = missionSim({ ...FIRST, miasmaZones: [zone], waves: [{ ...FIRST.waves[0]!, delaySec: 600 }] });
    for (let i = 0; i < 60; i++) s.step(input());
    expect(s.world.player.hpMax - s.world.player.hp).toBeCloseTo(6, 6);
    at(s, [1000, 600, 0]);
    const hp = s.world.player.hp;
    s.step(input());
    expect(s.world.player.hp).toBe(hp);
  });
});

describe('ammunition fee (04 §4.6)', () => {
  const fire = (s: ReturnType<typeof sim>, steps: number, patch = {}) => {
    for (let i = 0; i < steps; i++) s.step(input({ firePrimary: true, ...patch }));
  };
  const setups = (s: ReturnType<typeof sim>) => ({
    main: { data: registry.weapon(s.world.player.weapons.main.weaponId) } as WeaponSetup,
    secondary: null,
  });
  const fee = (s: ReturnType<typeof sim>) => ammoCost(s.world.player, setups(s));
  const perMag = (s: ReturnType<typeof sim>) => registry.weapon(s.world.player.weapons.main.weaponId).ranged!.supplyCostPerMag;

  it('counts the first magazine only once it is fired, and each reload that is used', () => {
    const s = sim('TC-A');
    expect(fee(s)).toBe(0);
    fire(s, 1);
    expect(fee(s)).toBe(perMag(s));
    s.step(input({ reloadPressed: true }));
    for (let i = 0; i < 600; i++) s.step(input());
    // The new magazine is untouched: still one.
    expect(fee(s)).toBe(perMag(s));
    fire(s, 30);
    expect(fee(s)).toBe(2 * perMag(s));
  });

  it('counts both guns of a pair and charges the dearest round of a magazine', () => {
    const dual = sim('TC-I');
    fire(dual, 60);
    expect(fee(dual)).toBe(2 * perMag(dual));
    const mixed = sim('TC-A');
    fire(mixed, 1);
    fire(mixed, 30, { ammoSelect: 'magic' });
    expect(fee(mixed)).toBe(Math.ceil(perMag(mixed) * registry.ammo('magic').costMul));
  });
});

describe('settlement and the campaign save', () => {
  const fresh = () => newSave(registry, saveSchema, new Date('2026-01-01T00:00:00.000Z'));
  const result = (patch = {}) => ({
    missionId: FIRST.id,
    success: true,
    reason: 'cleared' as const,
    timeSec: 100,
    rank: 'A' as const,
    killRewards: { supplyPoints: 0, coreSalvage: 0 },
    gain: { supplyPoints: 500, coreSalvage: 2 },
    ammoCost: 100,
    convoySurvivors: null,
    ...patch,
  });

  it('pays, records the best rank and time, and opens the next mission', () => {
    const start = fresh();
    expect(missionUnlocked(registry, start, ESCORT.id)).toBe(false);
    expect(nextMission(registry, start)).toBe(FIRST.id);
    const once = applySettlement(start, result());
    expect(start.missions[FIRST.id]!.clearCount).toBe(0);
    expect(once.resources).toEqual({ supplyPoints: 1400, coreSalvage: 2 });
    expect(nextMission(registry, once)).toBe(ESCORT.id);
    const twice = applySettlement(once, result({ rank: 'B', timeSec: 80 }));
    expect(twice.missions[FIRST.id]).toEqual({ clearCount: 2, bestRank: 'A', bestTimeSec: 80 });
  });

  it('a fee above the balance leaves zero, a failure records no clear', () => {
    const poor = applySettlement(fresh(), result({ success: false, rank: null, gain: { supplyPoints: 0, coreSalvage: 0 }, ammoCost: 99999 }));
    expect(poor.resources.supplyPoints).toBe(0);
    expect(poor.missions[FIRST.id]!.clearCount).toBe(0);
  });

  it('a Phase 4 save, which only knew one mission, loads with the campaign added and nothing reported', () => {
    const old: SaveData = fresh();
    old.missions = { [SIEGE.id]: { clearCount: 1, bestRank: 'B', bestTimeSec: 60 } };
    const map = new Map([['sw.save.a', JSON.stringify(old)]]);
    const loaded = new SaveStore(
      { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) },
      registry,
      saveSchema,
    ).load();
    expect([loaded.status, loaded.repairs]).toEqual(['ok', []]);
    expect(Object.keys(loaded.save.missions).sort()).toEqual([...registry.missions, ...registry.sideMissions].map((m) => m.id).sort());
    expect(loaded.save.missions[SIEGE.id]!.clearCount).toBe(1);
  });
});

// ---- later enemy traits (04 §4.0) ----

function enemyWorld(patch: Partial<EnemyData>, attack?: Partial<EnemyAttackData>, convoy: ConvoyShip[] = []) {
  const bus = new EventBus();
  const ctx: EnemyContext = {
    tuning,
    bus,
    rng: createRng(3),
    enemyData: (id) => (id === FIGHTER.id ? { ...FIGHTER, ...patch, id } : registry.enemy(id)),
    attackData: (id) => ({ ...registry.enemyAttack(id), ...attack }) as EnemyAttackData,
    list: [],
    bolts: createBoltPool(),
    hpMul: 1,
    damageMul: 1,
    ids: { actor: 0, attack: 0 },
    convoy,
    destroyed: [],
  };
  const enemy = spawnEnemy(ctx, FIGHTER.id, v3(0, 600, -400), v3(0, 0, 1));
  return { ctx, bus, enemy, port: createEnemyPort(ctx) };
}

/** A real witch at (0, 600, 0) with the real HP writer and no magic in the way. */
function victim(bus: EventBus, convoy: ConvoyShip[] = []) {
  const w = sim().world.player;
  const magic = { trySpend: () => true, spendContinuous: () => 1, canSpend: () => true, has: () => true, recover: () => {},
    grant: () => {}, absorb: (_: string, d: number) => d };
  return { w, damage: createDamagePort(w, magic, tuning, bus, convoy) };
}

describe('split', () => {
  it('hides the core among decoys once', () => {
    const s = enemyWorld({ traits: { ...FIGHTER.traits, split: { childEnemyId: DRONE.id, count: 3, triggerCoreHpBelow: 0.5 } } });
    for (const p of s.enemy.plates) s.port.applyPlateDamage(s.enemy.actorId, p.plateId, 1e9, 1, v3());
    s.port.applyCoreDamage(s.enemy.actorId, FIGHTER.core!.hp * 0.6, v3());
    updateEnemyParts(s.ctx, DT);
    expect(s.ctx.list.map((e) => e.defId)).toEqual([FIGHTER.id, DRONE.id, DRONE.id]);
    expect(s.ctx.list.slice(1).every((e) => e.parentId === s.enemy.actorId)).toBe(true);
    expect(s.enemy.plates.every((p) => p.state === 'INTACT')).toBe(true);
    expect(s.enemy.core!.state).toBe('HIDDEN');
    updateEnemyParts(s.ctx, DT);
    expect(s.ctx.list).toHaveLength(3);
    expect(s.port.countAlive([s.enemy.actorId])).toBeGreaterThan(0);
  });
});

describe('true core', () => {
  it('re-forms once when the first core falls, then dies for good', () => {
    const trueCore = { ...FIGHTER.core!, hp: 200, offsetM: [0, 3, 0] as [number, number, number] };
    const s = enemyWorld({ traits: { ...FIGHTER.traits, trueCore } });
    for (const p of s.enemy.plates) s.port.applyPlateDamage(s.enemy.actorId, p.plateId, 1e9, 1, v3());
    s.port.applyCoreDamage(s.enemy.actorId, 1e9, v3());
    expect([s.enemy.alive, s.enemy.coreStage, s.enemy.core!.hp]).toEqual([true, 1, 200]);
    expect(s.enemy.plates.every((p) => p.state === 'INTACT')).toBe(true);
    expect(s.port.takeDestroyed()).toEqual([]);
    s.port.applyCoreDamage(s.enemy.actorId, 1e9, v3());
    expect(s.enemy.alive).toBe(false);
    expect(s.port.takeDestroyed()).toHaveLength(1);
  });
});

describe('disguise', () => {
  const traits = { ...FIGHTER.traits, disguise: { kind: 'cloud', revealRangeM: 200 } };

  it('cannot be locked and does not attack until the player is close or hits it', () => {
    const s = enemyWorld({ traits });
    const { w } = victim(s.bus);
    expect(s.port.targets()).toEqual([]);
    for (let i = 0; i < 600; i++) stepEnemyAi(s.ctx, { ...w, position: v3(0, 600, 2000) }, DT);
    expect([s.enemy.disguised, s.enemy.attack]).toEqual([true, null]);
    s.port.applyPlateDamage(s.enemy.actorId, s.enemy.plates[0]!.plateId, 1, 1, v3());
    expect(s.enemy.disguised).toBe(false);

    const near = enemyWorld({ traits });
    stepEnemyAi(near.ctx, { ...w, position: v3(0, 600, -250) }, DT);
    expect(near.enemy.disguised).toBe(false);
  });
});

describe('cloud shield', () => {
  it('takes the core hits until broken and then returns', () => {
    const s = enemyWorld({ traits: { ...FIGHTER.traits, cloudShield: { hp: 100, armorValue: 10, regenDelaySec: 2 } } });
    for (const p of s.enemy.plates) s.port.applyPlateDamage(s.enemy.actorId, p.plateId, 1e9, 1, v3());
    const ray = () => s.port.raycast(v3(0, 600, -300), v3(0, 0, -1), 500).map((h) => h.plateId || 'core');
    expect(ray()).toEqual([CLOUD_ID, 'core']);
    s.port.applyPlateDamage(s.enemy.actorId, CLOUD_ID, 100, 1, v3());
    expect(ray()).toEqual(['core']);
    for (let i = 0; i < 121; i++) updateEnemyParts(s.ctx, DT);
    expect(ray()).toEqual([CLOUD_ID, 'core']);
  });
});

const run = (s: ReturnType<typeof enemyWorld>, v: ReturnType<typeof victim>, sec: number) => {
  for (let i = 0; i < Math.round(sec / DT); i++) {
    stepEnemyAi(s.ctx, v.w, DT);
    resolveEnemyHits(s.ctx, v.w, v.damage, 60, DT);
  }
};

describe('late attacks', () => {

  it('freeze_cone damages inside its cone and lowers thrust, not the element of anything', () => {
    const cone = { pattern: 'freeze_cone' as const, spreadDeg: 40, thrustMul: 0.5, slowSec: 2, rangeM: 1200 };
    const s = enemyWorld({ speedMps: 0 }, cone);
    const v = victim(s.bus);
    startAttack(s.ctx, s.enemy, BEAM.id, v3(), v.w);
    run(s, v, BEAM.telegraphSec + BEAM.chargeSec + 0.1);
    expect(v.w.hp).toBeLessThan(v.w.hpMax);
    expect([v.w.chillSec, v.w.chillMul]).toEqual([2, 0.5]);
  });

  it('a chilled flyer is slower and recovers when the time is up', () => {
    const cruise = (chill: number) => {
      const s = sim();
      s.world.player.chillSec = chill;
      s.world.player.chillMul = 0.5;
      for (let i = 0; i < 240; i++) s.step(input({ move: v3(0, 0, -1) }));
      return s;
    };
    const normal = length(cruise(0).world.player.velocity);
    expect(length(cruise(10).world.player.velocity)).toBeCloseTo(normal / 2, 0);
    expect(length(cruise(1).world.player.velocity)).toBeGreaterThan(normal * 0.95);
  });

  it('rocket_salvo steers toward its target; plain bolts do not', () => {
    const miss = (pattern: 'burst' | 'rocket_salvo') => {
      const bolt = registry.enemyAttacks.find((a) => a.pattern === 'burst')!;
      const s = enemyWorld({ speedMps: 0, attacks: [] }, { pattern, spreadDeg: 0, homingDegPerSec: 60 });
      const v = victim(s.bus);
      startAttack(s.ctx, s.enemy, bolt.id, v3(), v.w);
      run(s, v, bolt.telegraphSec + bolt.chargeSec + 0.05);
      // The player steps aside after the launch.
      v.w.position = v3(60, 600, 0);
      run(s, v, 4);
      return v.w.hpMax - v.w.hp;
    };
    expect(miss('burst')).toBe(0);
    expect(miss('rocket_salvo')).toBeGreaterThan(0);
  });

  it('bomb_run flies at its target at its own height, passes and turns away', () => {
    const s = enemyWorld({ behavior: 'bomb_run', attacks: [] });
    const v = victim(s.bus);
    s.enemy.position = v3(0, 900, -900);
    s.enemy.spawnY = 900;
    let passed = false;
    let closest = Infinity;
    for (let i = 0; i < 60 * 40; i++) {
      stepEnemyAi(s.ctx, v.w, DT);
      closest = Math.min(closest, Math.hypot(s.enemy.position.x, s.enemy.position.z));
      passed ||= s.enemy.aiState === 'REPOSITION';
    }
    expect(passed).toBe(true);
    expect(closest).toBeLessThan(tuning.ai.breakAwayM + 5);
    expect(s.enemy.position.y).toBeGreaterThan(700);
  });
});

describe('convoy', () => {
  it('sails toward -Z and stops short of the arena edge', () => {
    const convoy = createConvoy(ESCORT);
    const bus = new EventBus();
    const s = enemyWorld({});
    const mission = createMission({
      mission: { ...ESCORT, waves: [], arenaRadiusM: 300 },
      tuning,
      bus,
      enemies: s.port,
      damage: victim(bus).damage,
      convoy,
      rewardsOf: () => ({ supplyPoints: 0, coreSalvage: 0 }),
      ammoCost: () => 0,
    });
    for (let i = 0; i < 100; i++) mission.stepSpawns(1);
    expect(convoy[1]!.position.z).toBeLessThan(0);
    expect(convoy[1]!.position.z).toBeGreaterThanOrEqual(-270);
  });

  it('ships are attacked, lose HP to beams and bolts and can sink', () => {
    const convoy = createConvoy(ESCORT);
    convoy[1]!.position = v3(0, 600, -100);
    for (const i of [0, 2]) convoy[i]!.alive = false;
    const s = enemyWorld({ speedMps: 0 }, undefined, convoy);
    const v = victim(s.bus, convoy);
    v.w.position = v3(2000, 600, 0);
    startAttack(s.ctx, s.enemy, BEAM.id, v3(), convoy[1]!);
    expect(s.enemy.attack!.targetId).toBe(convoy[1]!.actorId);
    run(s, v, BEAM.telegraphSec + BEAM.chargeSec + 0.5);
    expect(convoy[1]!.hp).toBeLessThan(convoy[1]!.hpMax);
    v.damage.applyToActor(convoy[1]!.actorId, 1e9, { sourceId: 'x', toSource: v3() });
    expect(convoy[1]!.alive).toBe(false);
  });

  it('a sunk target keeps the beam on its last position and ends rocket homing', () => {
    const convoy = createConvoy(ESCORT);
    convoy[1]!.position = v3(0, 600, -100);
    for (const i of [0, 2]) convoy[i]!.alive = false;
    const s = enemyWorld({ speedMps: 0 }, undefined, convoy);
    const v = victim(s.bus, convoy);
    v.w.position = v3(2000, 600, 0);
    startAttack(s.ctx, s.enemy, BEAM.id, v3(), convoy[1]!);
    stepEnemyAi(s.ctx, v.w, DT);
    const axis = { ...s.enemy.attack!.axis };
    convoy[1]!.alive = false;
    for (let i = 0; i < 30; i++) stepEnemyAi(s.ctx, v.w, DT);
    expect(length(sub(s.enemy.attack!.axis, axis))).toBeLessThan(0.05);

    const bolt = s.ctx.bolts.acquire();
    Object.assign(bolt, { position: v3(0, 600, 500), velocity: v3(0, 0, -50), traveledM: 0, rangeM: 5000, damage: 1, radiusM: 1, fadeSec: 0, homingDegPerSec: 90, targetId: convoy[1]!.actorId });
    for (let i = 0; i < 30; i++) resolveEnemyHits(s.ctx, v.w, v.damage, 60, DT);
    expect([bolt.homingDegPerSec, bolt.velocity.x, bolt.velocity.z]).toEqual([0, 0, -50]);
  });

  it('about half the attacks go to the nearest ship, the rest to the player', () => {
    const convoy = createConvoy(ESCORT);
    const s = enemyWorld({ speedMps: 0 }, undefined, convoy);
    for (const ship of convoy) ship.position = v3(ship.position.x, 600, -300);
    const v = victim(s.bus, convoy);
    const targets: string[] = [];
    s.bus.on('enemy:attackPhaseChanged', (e) => {
      if (e.phase === 'TELEGRAPH') targets.push(s.enemy.attack!.targetId);
    });
    for (let i = 0; i < 60 * 600; i++) {
      stepEnemyAi(s.ctx, v.w, DT);
      s.bus.flush();
    }
    const atShips = targets.filter((id) => id !== v.w.actorId).length / targets.length;
    expect(targets.length).toBeGreaterThan(30);
    expect(atShips).toBeGreaterThan(0.3);
    expect(atShips).toBeLessThan(0.7);
  });

  it('a bomber circles above the convoy instead of the player', () => {
    const convoy = createConvoy(ESCORT);
    const s = enemyWorld({}, undefined, convoy);
    const bomber = spawnEnemy(s.ctx, BOMBER.id, v3(900, 400, 0), v3(-1, 0, 0));
    const v = victim(s.bus, convoy);
    v.w.position = v3(3000, 900, 3000);
    for (let i = 0; i < 60 * 60; i++) stepEnemyAi(s.ctx, v.w, DT);
    const centreZ = convoy[1]!.position.z;
    expect(Math.hypot(bomber.position.x, bomber.position.z - centreZ)).toBeLessThan(900);
    expect(bomber.position.y).toBeGreaterThan(250);
  });
});

// ---- presentation ----

describe('asset hot swap (01 §1.7)', () => {
  const ID = registry.weapons[1]!.visualId;
  const listed = (url: string | null) =>
    registry.assets.map((a) =>
      a.id === ID && url ? { ...a, source: { url, format: 'glb' as const, scale: 2, rotationDeg: [0, 180, 0] as [number, number, number], anchors: {} } } : a,
    );
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const model = () => {
    const map = new THREE.Texture();
    return new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ map }));
  };

  it('keeps the placeholder and reports a file that does not load', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const used: string[] = [];
    const library = new AssetLibrary(listed('nope.glb'), (id) => used.push(id), () => Promise.reject(new Error('404')));
    const node = library.node(ID);
    await settle();
    expect(used).toEqual([ID]);
    expect(node.children).toHaveLength(1);
  });

  it('swaps inside the same node and frees what it replaces, twenty times over', async () => {
    const made = new Set<object>();
    const gone = new Set<object>();
    const library = new AssetLibrary(listed(null), undefined, async () => {
      const mesh = model();
      for (const r of [mesh.geometry, mesh.material, mesh.material.map!]) {
        made.add(r);
        r.addEventListener('dispose', () => gone.add(r));
      }
      return mesh;
    });
    const node = library.node(ID);
    for (let i = 0; i < 20; i++) {
      library.update(listed(`v${i}.glb`));
      await settle();
      expect(node.children).toHaveLength(1);
      expect(made.size - gone.size).toBe(3);
    }
    library.update(listed(null));
    expect(made.size - gone.size).toBe(0);
    library.release(node);
  });

  it('throws away a load that finishes after the node was released', async () => {
    let finish!: (o: THREE.Object3D) => void;
    const library = new AssetLibrary(listed('late.glb'), undefined, () => new Promise((r) => (finish = r)));
    const node = library.node(ID);
    library.releaseAll();
    finish(model());
    await settle();
    expect(node.children).toHaveLength(0);
  });
});

describe('effects and sound', () => {
  it('particles stay in their fixed buffer', () => {
    const p = new Particles(100);
    for (let i = 0; i < 50; i++) p.emit(v3(), { count: 40, speed: 5, life: 1, color: '#ffffff' });
    expect(p.active).toBe(100);
    expect(p.points.geometry.getAttribute('position').count).toBe(100);
    p.update(2);
    expect(p.active).toBe(0);
  });

  const fakeContext = () => {
    const started: number[] = [];
    const gains: { value: number }[] = [];
    const param = () => ({ value: 1, setValueAtTime() {}, exponentialRampToValueAtTime() {} });
    const node = () => ({ connect() {}, disconnect() {}, start() {}, stop() {} });
    const context = {
      currentTime: 0,
      state: 'running',
      destination: {},
      createGain() {
        const gain = param();
        gains.push(gain);
        return { ...node(), gain };
      },
      createOscillator() {
        const frequency = param();
        return { ...node(), type: '', frequency, start: () => started.push(frequency.value) };
      },
    };
    return { context, started, gains };
  };

  it('synthesises placeholder tones from the id and applies the volumes', () => {
    expect(fnv1a('a')).toBe(0xe40c292c);
    const id = registry.weapons[1]!.sfxId;
    expect(toneFrequency(id)).toBe(220 + (fnv1a(id) % 24) * 20);
    const f = fakeContext();
    const audio = new GameAudio(registry.asset, undefined, () => f.context as unknown as AudioContext);
    audio.play(id);
    expect(f.started).toEqual([]);
    audio.setVolumes({ masterVolume: 0.5, bgmVolume: 0.4, sfxVolume: 0.2 });
    audio.unlock();
    expect(f.gains.slice(0, 2).map((g) => g.value)).toEqual([0.1, 0.2]);
    const bus = new EventBus();
    bindSortieAudio(audio, bus, registry);
    bus.emit('weapon:fired', { actorId: 'p', slot: 'main', hand: 0, weaponId: registry.weapons[1]!.id, ammoType: 'ball', muzzle: v3() as Vec3, direction: v3() });
    bus.emit('weapon:fired', { actorId: 'p', slot: 'main', hand: 1, weaponId: registry.weapons[1]!.id, ammoType: 'ball', muzzle: v3() as Vec3, direction: v3() });
    bus.flush();
    // The second shot within the gap is dropped.
    expect(f.started).toEqual([toneFrequency(id)]);
  });

  const settle = () => new Promise((done) => setTimeout(done, 0));

  it('resumes interrupted audio, fetches a failed sound once and reloads after a hot swap', async () => {
    const f = fakeContext();
    const resume = vi.fn(() => Promise.resolve());
    const context = Object.assign(f.context, {
      resume,
      decodeAudioData: () => Promise.resolve({}),
      createBufferSource: () => ({ connect() {}, start() { f.started.push(-1); }, stop() {}, buffer: null }),
    });
    const fetched: string[] = [];
    let ok = false;
    vi.stubGlobal('fetch', (url: string) => {
      fetched.push(url);
      return Promise.resolve({ ok, status: 404, arrayBuffer: () => Promise.resolve(new ArrayBuffer(1)) });
    });
    const id = registry.weapons[1]!.sfxId;
    const listed = { ...registry.asset(id)!, source: { url: 'a.ogg', format: 'ogg' as const, scale: 1, rotationDeg: [0, 0, 0] as [number, number, number], anchors: {} } };
    const audio = new GameAudio(() => listed, undefined, () => context as unknown as AudioContext);
    audio.unlock();
    expect(resume).not.toHaveBeenCalled();
    context.state = 'interrupted';
    audio.unlock();
    expect(resume).toHaveBeenCalledTimes(1);
    context.state = 'closed';
    audio.unlock();
    expect(resume).toHaveBeenCalledTimes(1);

    const playLater = async () => {
      context.currentTime += 1;
      audio.play(id);
      await settle();
    };
    await playLater();
    await playLater();
    expect(fetched).toEqual(['assets/a.ogg']);
    ok = true;
    audio.update([listed]);
    await playLater();
    await playLater();
    expect(fetched).toEqual(['assets/a.ogg', 'assets/a.ogg?v=1']);
    expect(f.started.at(-1)).toBe(-1);
    audio.update([{ ...listed, source: null }]);
    await playLater();
    expect([fetched.length, f.started.at(-1)]).toEqual([2, toneFrequency(id)]);
    vi.unstubAllGlobals();
  });

  it('every bundled asset starts as a placeholder', () => {
    expect((rawData.assets as { items: { source: unknown }[] }).items.every((a) => a.source === null)).toBe(true);
  });
});

describe('soak (05 §5.8)', () => {
  it('ten minutes of firing, resupply and respawning waves keeps every pool fixed and the heap flat', () => {
    setFlagsFromString('--expose-gc');
    const gc = runInNewContext('gc') as () => void;
    const wave = { ...SIEGE.waves[2]!, trigger: 'previous_wave_cleared' as const, delaySec: 1 };
    const s = missionSim({
      ...SIEGE,
      timeLimitSec: 1800,
      objective: { type: 'destroy_all', targetEnemyId: null },
      resupplyZone: { ...SIEGE.resupplyZone, uses: 1000 },
      waves: Array.from({ length: 60 }, () => wave),
    });
    const count = { shots: 0, resupplies: 0, waves: 0, destroyed: 0 };
    s.bus.on('weapon:fired', () => count.shots++);
    s.bus.on('mission:resupplied', () => count.resupplies++);
    s.bus.on('mission:waveSpawned', () => count.waves++);
    s.bus.on('enemy:destroyed', () => count.destroyed++);
    const [x, y, z] = SIEGE.resupplyZone.centerM;
    const home = { ...s.world.player.position };
    const visit = Math.ceil((SIEGE.resupplyZone.dwellSec + 0.5) / DT);
    let maxEnemies = 0;
    let step = 0;
    const run = (minutes: number) => {
      for (let i = 0; i < minutes * 3600; i++, step++) {
        s.world.player.hp = s.world.player.hpMax;
        // Every 30 s the flyer visits the zone, then the standing wave is shot down.
        const phase = step % 1800;
        if (phase < visit) s.world.player.position = v3(x, y, z);
        else if (phase === visit) s.world.player.position = { ...home };
        if (phase === 1500) killAll(s);
        s.step(input({ firePrimary: true }));
        maxEnemies = Math.max(maxEnemies, s.world.enemies.length);
      }
      gc();
      return process.memoryUsage().heapUsed;
    };
    const before = run(1);
    const sizes = [s.world.projectiles.items.length, s.world.bolts.items.length];
    const early = { ...count };
    const peak = maxEnemies;
    const after = run(9);
    expect(s.world.mission!.result).toBeNull();
    // Each of the last nine minutes holds two visits and two waves.
    expect(count.shots - early.shots).toBeGreaterThan(500);
    expect(count.resupplies - early.resupplies).toBeGreaterThanOrEqual(17);
    expect(count.waves - early.waves).toBeGreaterThanOrEqual(17);
    expect(count.destroyed - early.destroyed).toBeGreaterThanOrEqual(17);
    expect([s.world.projectiles.items.length, s.world.bolts.items.length]).toEqual(sizes);
    expect(maxEnemies).toBeLessThanOrEqual(peak * 2);
    expect(after - before).toBeLessThan(10 * 1024 * 1024);
  }, 120000);
});
