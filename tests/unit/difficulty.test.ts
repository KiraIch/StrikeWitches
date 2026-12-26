import { describe, expect, it } from 'vitest';
import { createSimulation } from '../../src/app/simulation';
import { EventBus } from '../../src/core/eventBus';
import type { Difficulty } from '../../src/core/types';
import { rawData, saveSchema } from '../../src/data/bundled';
import { telegraph } from '../../src/enemy/attacks';
import { missionGain } from '../../src/mission/mission';
import { newSave, SaveStore } from '../../src/save/save';
import { input, registry } from './helpers';

const character = registry.characters[0]!;
const LEVELS: Difficulty[] = ['relaxed', 'normal', 'hard', 'ace'];
const run = (difficulty?: Difficulty) => {
  const s = createSimulation(registry, { characterId: character.id, loadout: character.defaultLoadout }, new EventBus(), {
    mission: registry.missions[0]!,
    difficulty,
  });
  for (let i = 0; i < 60 * 8; i++) s.step(input());
  return s.world;
};

describe('difficulty (09 A7)', () => {
  it('is deterministic at every level and standard matches the default', () => {
    expect(rawData).toBeDefined();
    for (const level of LEVELS) expect(run(level)).toEqual(run(level));
    expect(run('normal')).toEqual(run());
    expect(run('ace').enemies[0]!.hpMax).toBeGreaterThan(run('relaxed').enemies[0]!.hpMax);
  });

  it('floors the warning and scales only the supply of a success', () => {
    expect([telegraph(1, 0.7), telegraph(0.4, 0.7), telegraph(0.2, 1)]).toEqual([0.7, 0.35, 0.2]);
    const cost = { supplyPoints: 100, coreSalvage: 2 };
    expect(missionGain(registry.tuning, cost, cost, 'B', 1.4)).toEqual({ supplyPoints: 280, coreSalvage: 4 });
  });

  it('loads a save written before the two settings existed, without a repair', () => {
    const old = newSave(registry, saveSchema, new Date(0)) as unknown as { settings: Record<string, unknown> };
    delete old.settings.difficulty;
    delete old.settings.showTips;
    const stored = new Map([['sw.save.a', JSON.stringify(old)]]);
    const storage = { getItem: (k: string) => stored.get(k) ?? null, setItem: () => {}, removeItem: () => {} };
    const store = new SaveStore(storage, registry, saveSchema);
    const slotKey = [...stored.keys()][0]!;
    let asked = '';
    const loaded = new SaveStore({ ...storage, getItem: (k) => ((asked ||= k), k === asked ? stored.get(slotKey)! : null) }, registry, saveSchema).load();
    expect(store).toBeDefined();
    expect([loaded.status, loaded.repairs, loaded.save.settings.difficulty, loaded.save.settings.showTips]).toEqual(['ok', [], 'normal', true]);
  });
});
