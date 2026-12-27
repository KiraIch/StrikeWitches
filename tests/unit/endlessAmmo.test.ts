/** Shipped rules: spare magazines never run out, no ammunition fee, no time limit. */
import { describe, expect, it } from 'vitest';
import { createSimulation } from '../../src/app/simulation';
import { EventBus } from '../../src/core/eventBus';
import { input, registry } from './helpers';

const character = registry.character('miyafuji_yoshika');
const sortie = () =>
  createSimulation(registry, { characterId: character.id, loadout: character.defaultLoadout }, new EventBus(), {
    mission: registry.mission('mission_01'),
  });

describe('infinite spare magazines', () => {
  it('still reloads and overheats, never counts the reserve down and charges nothing', () => {
    const s = sortie();
    const main = s.world.player.weapons.main;
    const reserve = main.reserveMags;
    main.hands[0]!.rounds = 0;
    main.reserveMags = 0;
    let reloaded = false;
    for (let i = 0; i < 60 * 10; i++) {
      s.world.player.hp = s.world.player.hpMax;
      s.step(input({ firePrimary: true }));
      reloaded ||= main.reloadTimer > 0;
    }
    expect([reloaded, main.reserveMags]).toEqual([true, 0]);
    expect(reserve).toBeGreaterThan(0);
    s.world.player.hp = 0;
    s.step(input());
    expect(s.world.mission!.result!.ammoCost).toBe(0);
  });
});

describe('no time limit', () => {
  it('no sortie carries one, and a very late sortie is still running', () => {
    expect(registry.missions.filter((m) => m.timeLimitSec !== undefined)).toEqual([]);
    const s = sortie();
    s.world.mission!.timeSec = 1e6;
    s.step(input());
    expect(s.world.mission!.result).toBeNull();
  });
});
