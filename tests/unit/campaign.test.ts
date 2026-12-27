/** The chaptered campaign and its recon and hunt objectives, through the real step. */
import { describe, expect, it } from 'vitest';
import { createSimulation } from '../../src/app/simulation';
import { EventBus } from '../../src/core/eventBus';
import { v3 } from '../../src/core/math';
import type { MissionData } from '../../src/core/types';
import { rawData } from '../../src/data/bundled';
import { crossCheck } from '../../src/data/crossCheck';
import { input, registry } from './helpers';

const campaign = registry.missions.filter((m) => m.objective.type !== 'endless');
const RECON = campaign.find((m) => m.objective.type === 'recon')!;
const HUNT = campaign.find((m) => m.objective.type === 'hunt')!;

function run(mission: MissionData) {
  const character = registry.characters[0]!;
  const s = createSimulation(registry, { characterId: character.id, loadout: character.defaultLoadout }, new EventBus(), { mission });
  const p = s.world.player;
  const step = (sec: number, hold?: [number, number, number]) => {
    for (let i = 0; i < Math.round(sec * 60); i++) {
      p.hp = p.hpMax;
      if (hold) p.position = v3(...hold);
      s.step(input());
    }
  };
  return { ...s, p, step, state: s.world.mission! };
}

describe('the campaign', () => {
  it('is one chain of 36 sorties with every chapter in a single block and rising rewards', () => {
    expect(campaign.map((m) => m.id)).toEqual(Array.from({ length: 36 }, (_, i) => `mission_${String(i + 1).padStart(2, '0')}`));
    campaign.forEach((m, i) => expect(m.prerequisiteMissionId).toBe(i === 0 ? null : campaign[i - 1]!.id));
    const chapters = registry.missions.map((m) => m.chapter).filter((c, i, all) => c !== all[i - 1]);
    expect(chapters).toHaveLength(new Set(chapters).size);
    // A chapter's last sortie pays extra, so the climb is measured by chapter average.
    const average = chapters.slice(0, -1).map((chapter) => {
      const paid = campaign.filter((m) => m.chapter === chapter).map((m) => m.clearReward.supplyPoints);
      return paid.reduce((sum, x) => sum + x, 0) / paid.length;
    });
    average.slice(1).forEach((x, i) => expect(x).toBeGreaterThan(average[i]!));
  });

  it('keeps its last enemy for the final sortie, with a sealed hull and called escorts at the turns', () => {
    const last = campaign.at(-1)!;
    const target = last.objective.targetEnemyId!;
    expect(campaign.filter((m) => m.waves.some((w) => w.spawns.some((x) => x.enemyId === target))).map((m) => m.id)).toEqual([last.id]);
    const phases = registry.enemy(target).phases!;
    expect(phases.every((p) => p.sealSec! > 0)).toBe(true);
    expect(phases.filter((p) => p.summon).length).toBeGreaterThanOrEqual(3);
  });

  it('hands the true Reppuken over after Sakamoto has joined', () => {
    const joins = registry.mission(registry.character('sakamoto_mio').requiresMissionId!);
    const sword = registry.mission(registry.weapon('reppumaru').ultimate!.requiresMissionId);
    expect(sword.order).toBeGreaterThan(joins.order);
  });
});

describe('recon', () => {
  const points = RECON.objective.reconPoints!;
  const dwell = RECON.objective.reconDwellSec!;

  it('scans the points in order, restarts an interrupted stay and wins with enemies still flying', () => {
    const s = run(RECON);
    s.step(dwell / 2, points[0]!.centerM);
    expect(s.state.reconSec).toBeGreaterThan(0);
    s.step(0.1, RECON.playerSpawnM);
    expect([s.state.reconIndex, s.state.reconSec]).toEqual([0, 0]);
    // The second point does not count before the first.
    s.step(dwell + 1, points[1]!.centerM);
    expect(s.state.reconIndex).toBe(0);
    points.forEach((point) => s.step(dwell + 0.1, point.centerM));
    expect(s.world.enemies.length).toBeGreaterThan(0);
    expect(s.state.result).toMatchObject({ success: true, reason: 'cleared' });
  });

  it('is not won by shooting everything down', () => {
    const s = run({ ...RECON, waves: [] });
    s.step(1);
    expect(s.state.result).toBeNull();
  });
});

describe('hunt', () => {
  const { targetEnemyId, targetCount } = HUNT.objective;

  it('counts only its target and wins at the quota', () => {
    const s = run({ ...HUNT, waves: [] });
    const kill = (enemyId: string) => {
      s.enemies.spawn(enemyId, v3(0, 900, -1500), v3(0, 0, 1));
      const enemy = s.world.enemies.at(-1)!;
      for (const plate of enemy.plates) s.enemies.applyPlateDamage(enemy.actorId, plate.plateId, 1e9, 1, v3());
      if (enemy.core) s.enemies.applyCoreDamage(enemy.actorId, 1e9, v3());
      s.step(0.1);
    };
    kill('neuroi_fighter_m');
    expect(s.state.huntKills).toBe(0);
    for (let i = 1; i < targetCount!; i++) kill(targetEnemyId!);
    expect([s.state.huntKills, s.state.result]).toEqual([targetCount! - 1, null]);
    kill(targetEnemyId!);
    expect(s.state.result).toMatchObject({ success: true, reason: 'cleared' });
  });
});

describe('objective data', () => {
  const broken = (edit: (m: MissionData) => void, id: string) => {
    const raw = structuredClone(rawData) as { missions: { items: MissionData[] } };
    edit(raw.missions.items.find((m) => m.id === id)!);
    return crossCheck(raw as never).errors.filter((e) => e.file === 'missions.json');
  };

  it('rejects a recon point outside the arena and a quota the waves cannot fill', () => {
    expect(broken((m) => (m.objective.reconPoints![0]!.centerM = [9000, 900, 0]), RECON.id)).not.toEqual([]);
    expect(broken((m) => delete m.objective.reconDwellSec, RECON.id)).not.toEqual([]);
    expect(broken((m) => (m.objective.targetCount = 99), HUNT.id)).not.toEqual([]);
    expect(broken(() => {}, HUNT.id)).toEqual([]);
  });
});
