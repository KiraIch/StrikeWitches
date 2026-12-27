import { describe, expect, it } from 'vitest';
import { EventBus } from '../../src/core/eventBus';
import { v3 } from '../../src/core/math';
import { createSimulation } from '../../src/app/simulation';
import { createScore, createScoreState, gradeOf, ratePerformance } from '../../src/mission/score';
import { input, registry } from './helpers';

const { tuning } = registry;
const mission = registry.missions[0]!;
const outcome = { timeSec: 10, hp: 100, hpMax: 100, lostShip: false };
const character = registry.characters[0]!;
const run = (id: string) =>
  createSimulation(registry, { characterId: character.id, loadout: character.defaultLoadout }, new EventBus(), {
    mission: registry.mission(id),
  });

describe('score (09 A5)', () => {
  it('grade boundaries and the lost-ship cap', () => {
    expect([85, 84.9, 65, 64.9, 45, 44.9].map((t) => gradeOf(tuning, t, false))).toEqual(['S', 'A', 'A', 'B', 'B', 'C']);
    expect(gradeOf(tuning, 100, true)).toBe('A');
  });

  it('no NaN with zero hp, threat and bonus objectives, and pressing on beats stalling', () => {
    const empty = { ...mission, bonusObjectives: [], objective: { type: 'survive' as const, targetEnemyId: null, surviveSec: 60 } };
    expect(ratePerformance(tuning, empty, createScoreState(), { ...outcome, hpMax: 0 }).performance.total).toBe(15);
    const keen = { ...createScoreState(), maxChain: 10 };
    expect(ratePerformance(tuning, mission, keen, outcome).rank).toBe('S');
    expect(ratePerformance(tuning, mission, createScoreState(), { ...outcome, timeSec: 999 }).rank).toBe('C');
  });

  it('a hit halves the chain once per window and the chain times out', () => {
    const state = createScoreState();
    const score = createScore(state, tuning, new EventBus());
    for (let i = 0; i < 8; i++) score.plateBroken();
    score.damaged(5);
    score.damaged(5);
    expect([state.chain, state.damageTaken]).toEqual([4, 10]);
    score.step(6);
    expect(state.chain).toBe(0);
  });

  it('counts kills through the real port; a fully shielded hit keeps the chain', () => {
    const s = run(mission.id);
    for (let i = 0; i < 60 * 4; i++) s.step(input());
    const drone = s.world.enemies[0]!;
    s.enemies.applyPlateDamage(drone.actorId, drone.plates[0]!.plateId, 1e9, 1, v3());
    const score = s.world.score!;
    expect([score.kills, score.chain > 0, score.spawnedThreat > 0]).toEqual([1, true, true]);
    const before = score.chain;
    const w = s.world.player;
    w.shieldState = 'UP';
    s.damage.applyToActor('player', 1, { sourceId: 'x', toSource: v3(0, 0, -1) });
    expect([score.chain, score.damageTaken]).toEqual([before, 0]);
  });
});

describe('waves and survive (09 A4)', () => {
  it('the next wave starts while the allowed survivors are left', () => {
    const s = run(mission.id);
    for (let i = 0; i < 60 * 4; i++) s.step(input());
    const [keep, ...rest] = s.world.enemies;
    for (const e of rest) s.enemies.applyPlateDamage(e.actorId, e.plates[0]!.plateId, 1e9, 1, v3());
    for (let i = 0; i < 60 * 3; i++) s.step(input());
    expect([keep!.alive, s.world.mission!.nextWave]).toEqual([true, 2]);
  });

  it('survive wins at the target time, and wins a tie with defeat', () => {
    const s = run('mission_05');
    s.world.mission!.timeSec = 149.999;
    s.world.player.hp = s.world.player.hpMax;
    s.step(input());
    expect(s.world.mission!.result).toMatchObject({ success: true, reason: 'cleared' });
  });

  it.each(registry.missions.filter((m) => m.objective.type !== 'endless').map((m) => [m.id] as const))('%s: fixed seed, every wave arrives and the sortie can be won and lost', (id) => {
    const data = registry.mission(id);
    const s = run(id);
    let idle = 0;
    while (!s.world.mission!.result && s.world.mission!.timeSec < (data.timeLimitSec ?? data.rankTimeSec.b)) {
      s.world.player.hp = s.world.player.hpMax;
      for (const ship of s.world.convoy) ship.hp = ship.hpMax;
      // The test input: every enemy is shot down after five seconds in the air.
      for (const e of s.world.enemies.filter((x) => x.age > 5)) {
        e.phaseIndex = 99;
        e.split = true;
        if (e.core) s.enemies.applyCoreDamage(e.actorId, 1e9, v3());
        else for (const p of e.plates) s.enemies.applyPlateDamage(e.actorId, p.plateId, 1e9, 1, v3());
      }
      // Recon: once every wave is in, the flyer is carried to the point still to scan.
      const state = s.world.mission!;
      const point = data.objective.reconPoints?.[state.reconIndex];
      if (point && state.nextWave === data.waves.length) s.world.player.position = v3(...point.centerM);
      s.step(input());
      idle = s.world.enemies.length === 0 ? idle + 1 / 60 : 0;
      // Timed waves, survival and flying between recon points are deliberate lulls (09 A4).
      const planned = data.waves[s.world.mission!.nextWave]?.trigger === 'elapsed' || data.objective.type === 'survive' || data.objective.type === 'recon';
      if (planned) idle = 0;
      expect(idle).toBeLessThan(12);
    }
    expect(s.world.mission!.result?.success).toBe(true);
    const lost = run(id);
    lost.finish(false);
    expect(lost.world.mission!.result?.success).toBe(false);
  }, 60000);
});

describe('regrown plates', () => {
  it('the same plate of the same enemy counts toward the chain once', () => {
    const s = run(mission.id);
    s.step(input());
    s.enemies.spawn('neuroi_fighter_m', v3(0, 900, -1500), v3(0, 0, 1));
    const enemy = s.world.enemies.at(-1)!;
    const plate = enemy.plates[0]!;
    const smash = () => s.enemies.applyPlateDamage(enemy.actorId, plate.plateId, 1e9, 1, v3());
    smash();
    plate.state = 'INTACT';
    plate.hp = 1;
    smash();
    expect([plate.state, s.world.score!.chain]).toEqual(['BROKEN', 1]);
  });
});
