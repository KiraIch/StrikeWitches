import { describe, expect, it } from 'vitest';
import { createSimulation } from '../../src/app/simulation';
import { FixedClock } from '../../src/core/clock';
import { EventBus } from '../../src/core/eventBus';
import { v3 } from '../../src/core/math';
import type { InputSnapshot } from '../../src/core/types';
import { input, registry, sim } from '../unit/helpers';

const STEPS = 60 * 60;

/** A scripted minute covering movement, looking, boost, brake, evade and firing. */
function scripted(i: number): InputSnapshot {
  const phase = Math.floor(i / 120) % 6;
  return input({
    move: { x: phase === 2 ? 1 : 0, y: phase === 3 ? 1 : phase === 4 ? -1 : 0, z: phase === 5 ? 1 : -1 },
    lookDelta: { x: phase === 1 ? 0.8 : 0, y: phase === 3 ? 2.5 : 0 },
    boost: phase === 1,
    brake: phase === 4 && i % 120 > 60,
    evadePressed: i % 200 === 100,
    firePrimary: i % 300 < 200,
    aim: phase === 0,
    reloadPressed: i % 1000 === 999,
  });
}

function play(fps: number, name: string) {
  const s = sim(name);
  const clock = new FixedClock(60, 5);
  let i = 0;
  while (i < STEPS) {
    clock.advance(1 / fps, () => {
      if (i < STEPS) s.step(scripted(i++));
    });
  }
  return s.world;
}

describe('determinism', () => {
  it('P-08: same seed and inputs give the same world at 30, 60 and 144 fps', () => {
    const reference = JSON.stringify(play(60, 'TC-F'));
    expect(JSON.stringify(play(60, 'TC-F'))).toBe(reference);
    expect(JSON.stringify(play(30, 'TC-F'))).toBe(reference);
    expect(JSON.stringify(play(144, 'TC-F'))).toBe(reference);
  });

  it('P-09 (ammo) / P-10: state stays finite and the quaternions stay unit length', () => {
    for (const name of ['TC-A', 'TC-C', 'TC-I']) {
      const s = sim(name);
      for (let i = 0; i < STEPS; i++) {
        s.step(scripted(i));
        const p = s.world.player;
        const values = [...Object.values(p.position), ...Object.values(p.velocity), ...Object.values(p.orientation)];
        expect(values.every(Number.isFinite)).toBe(true);
        for (const q of [p.orientation, s.world.look.orientation]) {
          expect(Math.abs(Math.hypot(q.x, q.y, q.z, q.w) - 1)).toBeLessThanOrEqual(1e-6);
        }
        for (const hand of p.weapons.main.hands) expect(hand.rounds).toBeGreaterThanOrEqual(0);
        expect(p.weapons.main.reserveMags).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('P-08 with an enemy: hits and attacks replay the same at 30, 60 and 144 fps', () => {
    const bomber = registry.enemies.find((e) => e.behavior === 'bomber_run')!;
    const fight = (fps: number) => {
      const bus = new EventBus();
      const counts = { hits: 0, attacks: 0 };
      bus.on('enemy:plateHit', () => counts.hits++);
      bus.on('enemy:attackPhaseChanged', () => counts.attacks++);
      const character = registry.characters[0]!;
      const s = createSimulation(registry, { characterId: character.id, loadout: character.defaultLoadout }, bus, {
        spawns: [{ enemyId: bomber.id, position: v3(0, 600, -500) }],
      });
      const clock = new FixedClock(60, 5);
      let i = 0;
      while (i < 1200) {
        clock.advance(1 / fps, () => {
          if (i < 1200) {
            s.step(input({ firePrimary: i % 300 < 240, shield: i % 400 > 300, move: { x: i % 240 < 120 ? 0.2 : -0.2, y: 0, z: 0 } }));
            i++;
          }
        });
      }
      return { world: JSON.stringify(s.world), counts };
    };
    const reference = fight(60);
    expect(reference.counts.hits).toBeGreaterThan(0);
    expect(reference.counts.attacks).toBeGreaterThan(0);
    for (const fps of [30, 144]) expect(fight(fps)).toEqual(reference);
  });

  it('drops time beyond maxSubsteps per frame', () => {
    let steps = 0;
    new FixedClock(60, 5).advance(2, () => steps++);
    expect(steps).toBe(5);
  });
});
