import { describe, expect, it } from 'vitest';
import { MAX_PROJECTILES } from '../../src/combat/projectiles';
import { rangeFactor } from '../../src/stats/formulas';
import type { InputSnapshot } from '../../src/core/types';
import { input, registry, sim } from './helpers';

type Sim = ReturnType<typeof sim>;
const run = (s: Sim, steps: number, patch: Partial<InputSnapshot> = {}) => {
  for (let i = 0; i < steps; i++) s.step(input(patch));
};
const fire = { firePrimary: true };
const gun = (s: Sim, hand = 0) => s.world.player.weapons.main.hands[hand]!;

function record(s: Sim) {
  const log: { type: string; time: number; hand?: number }[] = [];
  for (const type of ['weapon:fired', 'weapon:overheated', 'weapon:cooledDown', 'weapon:reloadStarted', 'weapon:reloadFinished'] as const) {
    s.bus.on(type, (e) => log.push({ type, time: e.simTime, hand: 'hand' in e ? e.hand : undefined }));
  }
  return { log, of: (type: string) => log.filter((e) => e.type === type) };
}

/** MG42 on a standard loadout. */
const mg42 = () => sim('TC-G');

describe('firing', () => {
  it('MG42 overheats after 5.4–5.7 s and fires again after 5.0 s (±1 step)', () => {
    const s = mg42();
    const r = record(s);
    run(s, 60 * 12, fire);
    const overheated = r.of('weapon:overheated')[0]!.time;
    const first = r.of('weapon:fired')[0]!.time;
    expect(overheated - first).toBeGreaterThanOrEqual(5.4);
    expect(overheated - first).toBeLessThanOrEqual(5.7);
    const cooled = r.of('weapon:cooledDown')[0]!.time;
    expect(Math.abs(cooled - overheated - 5)).toBeLessThanOrEqual(1 / 60 + 1e-9);
    const next = r.of('weapon:fired').find((e) => e.time > overheated)!.time;
    expect(next).toBeCloseTo(cooled, 6);
  });

  it('automatic fire keeps the weapon rate (1200 and 750 rpm)', () => {
    for (const [name, shots] of [['TC-G', 40], ['TC-A', 25]] as const) {
      const s = sim(name);
      const r = record(s);
      run(s, 120, fire);
      expect(r.of('weapon:fired')).toHaveLength(shots);
    }
  });

  it('dual guns alternate with half an interval of offset', () => {
    const s = sim('TC-F');
    const r = record(s);
    run(s, 61, fire);
    const shots = r.of('weapon:fired');
    expect(shots[0]!.hand).toBe(0);
    expect(shots[1]!.hand).toBe(1);
    expect(shots[1]!.time).toBeGreaterThan(shots[0]!.time);
    expect(Math.abs(shots.filter((e) => e.hand === 0).length - shots.filter((e) => e.hand === 1).length)).toBeLessThanOrEqual(1);
  });

  it.each([
    ['a reload', 'weapon:reloadFinished'],
    ['an evade', 'evade'],
    ['overheating', 'weapon:cooledDown'],
  ])('dual guns still alternate after %s with the trigger held', (_name, cause) => {
    const s = sim('TC-F');
    const r = record(s);
    let resumedAt = 0;
    if (cause === 'weapon:reloadFinished') {
      for (const g of s.world.player.weapons.main.hands) g.rounds = 5;
      run(s, 60 * 5, fire);
      resumedAt = r.of(cause)[0]!.time;
    } else if (cause === 'evade') {
      run(s, 60, fire);
      run(s, 1, { ...fire, evadePressed: true });
      run(s, 120, fire);
      resumedAt = 1.5;
    } else {
      run(s, 60 * 14, fire);
      const cooled = r.of(cause);
      // The second of the two guns to recover is when the pair is whole again.
      resumedAt = cooled.find((e) => e.hand !== cooled[0]!.hand)!.time;
    }
    const shots = r.of('weapon:fired').filter((e) => e.time > resumedAt + 0.05).slice(0, 12);
    expect(shots).toHaveLength(12);
    for (let i = 1; i < shots.length; i++) {
      expect(shots[i]!.time).toBeGreaterThan(shots[i - 1]!.time);
      expect(shots[i]!.hand).not.toBe(shots[i - 1]!.hand);
    }
  });

  it.each([
    ['around the camera', 0, 3],
    ['between the camera and the body', 3, 1],
  ])('a target %s does not turn shots backwards', (_name, along, radiusM) => {
    const s = sim();
    const { distanceM, heightM } = registry.tuning.camera;
    const p = s.world.player.position;
    s.world.targets[0]!.position = { x: p.x, y: p.y + heightM, z: p.z + distanceM - along };
    s.world.targets[0]!.radiusM = radiusM;
    const directions: number[] = [];
    s.bus.on('weapon:fired', (e) => directions.push(e.direction.z));
    run(s, 30, fire);
    expect(directions.length).toBeGreaterThan(0);
    for (const z of directions) expect(z).toBeLessThan(-0.99);
  });

  it('semi-automatic fires once per press, with a 0.1 s buffer', () => {
    const s = sim('TC-D');
    const r = record(s);
    run(s, 180, fire);
    expect(r.of('weapon:fired')).toHaveLength(1);
    run(s, 1);
    run(s, 1, fire);
    expect(r.of('weapon:fired')).toHaveLength(2);
    // Pressed 0.067 s before the 2 s interval ends: buffered.
    run(s, 115);
    run(s, 1, fire);
    expect(r.of('weapon:fired')).toHaveLength(2);
    run(s, 10);
    expect(r.of('weapon:fired')).toHaveLength(3);
  });

  it('auto reloads when empty; each gun consumes one spare magazine', () => {
    const s = sim('TC-H');
    const r = record(s);
    for (const g of s.world.player.weapons.main.hands) g.rounds = 2;
    run(s, 10, fire);
    expect(r.of('weapon:reloadStarted')).toHaveLength(1);
    run(s, 204);
    expect(r.of('weapon:reloadFinished')).toHaveLength(1);
    expect(s.world.player.weapons.main.reserveMags).toBe(6);
    expect(gun(s, 1).rounds).toBe(200);
  });

  it('manual reload discards the magazine; evading cancels it without cost', () => {
    const s = sim();
    run(s, 1, fire);
    run(s, 1, { reloadPressed: true });
    expect(s.world.player.weapons.main.reloadTimer).toBeGreaterThan(0);
    run(s, 1, { evadePressed: true, firePrimary: true });
    expect(s.world.player.weapons.main.reloadTimer).toBe(0);
    expect(s.world.player.weapons.main.reserveMags).toBe(9);
    expect(gun(s).rounds).toBe(99);
    run(s, 40);
    run(s, 1, { reloadPressed: true });
    run(s, 170);
    expect(gun(s).rounds).toBe(100);
    expect(s.world.player.weapons.main.reserveMags).toBe(8);
  });

  it('secondary firearm fires with its own magazine; a melee weapon does not fire', () => {
    const gunner = sim('TC-A2');
    run(gunner, 60, { fireSecondary: true });
    expect(gunner.world.player.weapons.secondary!.hands[0]!.rounds).toBe(87);
    expect(gun(gunner).rounds).toBe(100);
    const swordsman = sim('TC-C');
    const r = record(swordsman);
    run(swordsman, 60, { fireSecondary: true });
    expect(r.log).toEqual([]);
  });

  it('projectiles hit a target ahead, respect the pool size and expire', () => {
    const s = sim();
    run(s, 60, fire);
    run(s, 60);
    expect(s.world.targets[0]!.hits).toBeGreaterThan(0);
    run(s, 60 * 5);
    expect(s.world.projectiles.activeCount).toBe(0);
    expect(s.world.projectiles.items).toHaveLength(MAX_PROJECTILES);
    expect(rangeFactor(registry.tuning, 850, 500, 1200)).toBeCloseTo(0.7, 9);
    expect(rangeFactor(registry.tuning, 1200.01, 500, 1200)).toBe(0);
  });

  it('recoil accumulates within the cap and decays', () => {
    const s = sim('TC-I');
    run(s, 180, fire);
    const w = s.world.player;
    expect(w.recoilPitchDeg).toBeGreaterThan(1);
    expect(w.recoilPitchDeg + Math.abs(w.recoilYawDeg)).toBeLessThanOrEqual(12 + 1e-9);
    run(s, 300);
    expect(w.recoilPitchDeg).toBeLessThan(0.01);
  });
});
