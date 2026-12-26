import { describe, expect, it } from 'vitest';
import { length, rotate, FORWARD, UP, v3 } from '../../src/core/math';
import { allowAllMagicPort } from '../../src/core/ports';
import type { FlightState, InputSnapshot } from '../../src/core/types';
import { updateLook } from '../../src/flight/look';
import { forward, input, sim } from './helpers';

type Sim = ReturnType<typeof sim>;
const run = (s: Sim, steps: number, patch: Partial<InputSnapshot> = {}) => {
  for (let i = 0; i < steps; i++) s.step(input(patch));
};
const speed = (s: Sim) => length(s.world.player.velocity);
const state = (s: Sim) => s.world.player.flightState;
/** Steps until the predicate holds. */
const until = (s: Sim, patch: Partial<InputSnapshot>, done: () => boolean, max = 3000) => {
  let steps = 0;
  while (!done() && steps < max) {
    s.step(input(patch));
    steps++;
  }
  return steps;
};
const travelled = (s: Sim, from: { x: number; z: number }) =>
  Math.hypot(s.world.player.position.x - from.x, s.world.player.position.z - from.z);

/** Enter a given Phase 1 state from CRUISE. */
const ENTER: Record<'CRUISE' | 'BOOST' | 'BRAKE' | 'EVADE', Partial<InputSnapshot>> = {
  CRUISE: { move: forward },
  BOOST: { move: forward, boost: true },
  BRAKE: { brake: true },
  EVADE: { evadePressed: true },
};

describe('state machine transitions (02 §2.3)', () => {
  it.each([
    ['CRUISE', 'BOOST', { move: forward, boost: true }],
    ['CRUISE', 'BRAKE', { brake: true }],
    ['CRUISE', 'EVADE', { evadePressed: true }],
    ['BOOST', 'CRUISE', { move: forward }],
    ['BOOST', 'CRUISE', { boost: true }],
    ['BOOST', 'BRAKE', { move: forward, boost: true, brake: true }],
    ['BOOST', 'EVADE', { move: forward, boost: true, evadePressed: true }],
    ['BRAKE', 'CRUISE', {}],
    ['BRAKE', 'BOOST', { move: forward, boost: true }],
    ['BRAKE', 'EVADE', { brake: true, evadePressed: true }],
  ] as const)('%s -> %s', (from, to, patch) => {
    const s = sim();
    run(s, 1, ENTER[from]);
    expect(state(s)).toBe(from);
    run(s, 1, patch);
    expect(state(s)).toBe(to);
  });

  it('same-step priority: EVADE > BRAKE > BOOST > CRUISE', () => {
    const all = { move: forward, boost: true, brake: true, evadePressed: true };
    const s = sim();
    run(s, 1, all);
    expect(state(s)).toBe('EVADE');
    const b = sim();
    run(b, 1, { ...all, evadePressed: false });
    expect(state(b)).toBe('BRAKE');
    const c = sim();
    run(c, 1, { move: forward, boost: true });
    expect(state(c)).toBe('BOOST');
  });

  it('EVADE lasts 0.45 s, keeps 60 % speed, then cools down', () => {
    const s = sim();
    const changes: FlightState[] = [];
    s.bus.on('flight:stateChanged', (e) => changes.push(e.to));
    const start = { ...s.world.player.position };
    run(s, 1, { evadePressed: true });
    const v = speed(s);
    expect(v).toBeCloseTo(s.world.player.derived.maxSpeedMps * 1.6, 6);
    // Without movement input the evade goes to the body's left.
    expect(s.world.player.velocity.x).toBeLessThan(0);
    run(s, 25, { brake: true, evadePressed: true });
    expect(state(s)).toBe('EVADE');
    expect(speed(s)).toBeCloseTo(v, 6);
    run(s, 1);
    expect(state(s)).toBe('CRUISE');
    expect(speed(s)).toBeCloseTo(v * 0.6, 6);
    expect(travelled(s, start)).toBeGreaterThan(41);
    expect(travelled(s, start)).toBeLessThan(44);
    run(s, 1, { evadePressed: true });
    expect(state(s)).toBe('CRUISE');
    run(s, 55);
    run(s, 1, { evadePressed: true });
    expect(state(s)).toBe('EVADE');
    expect(changes.slice(0, 2)).toEqual(['EVADE', 'CRUISE']);
  });

  it('refused MP blocks boost and evade', () => {
    const s = sim('TC-A', { ...allowAllMagicPort, canSpend: () => false, has: () => false });
    run(s, 1, { move: forward, boost: true, evadePressed: true });
    expect(state(s)).toBe('CRUISE');
    const empty = sim('TC-A', { ...allowAllMagicPort, spendContinuous: () => 0 });
    run(empty, 1, { move: forward, boost: true });
    expect(state(empty)).toBe('CRUISE');
  });

  it('running out of MP during BOOST falls back to CRUISE', () => {
    let fraction = 1;
    const s = sim('TC-A', { ...allowAllMagicPort, spendContinuous: () => fraction });
    run(s, 30, { move: forward, boost: true });
    expect(state(s)).toBe('BOOST');
    fraction = 0;
    run(s, 1, { move: forward, boost: true });
    expect(state(s)).toBe('CRUISE');
  });
});

describe('handling figures (02 §2.3, TC-A)', () => {
  it('accelerates to 529 km/h in about 3.25 s and boosts to about 767 km/h', () => {
    const s = sim();
    const vmax = s.world.player.derived.maxSpeedMps;
    expect(until(s, { move: forward }, () => speed(s) >= vmax - 1e-6) / 60).toBeCloseTo(3.25, 1);
    expect(Math.round(speed(s) * 9)).toBe(529);
    run(s, 300, { move: forward, boost: true });
    expect(Math.round(speed(s) * 9)).toBe(767);
  });

  it('brakes in about 1.48 s over 43 m, coasts for about 9.3 s over 273 m', () => {
    for (const [patch, seconds, metres] of [
      [{ brake: true }, 1.48, 43],
      [{}, 9.29, 273],
    ] as const) {
      const s = sim();
      run(s, 300, { move: forward });
      const from = { ...s.world.player.position };
      const steps = until(s, patch, () => speed(s) < 1e-6);
      expect(steps / 60).toBeCloseTo(seconds, 1);
      expect(Math.abs(travelled(s, from) - metres)).toBeLessThan(1.5);
    }
  });

  it('TC-I accelerates, cruises and turns visibly worse', () => {
    const a = sim('TC-A').world.player.derived;
    const i = sim('TC-I').world.player.derived;
    expect(i.accelMps2).toBeLessThan(a.accelMps2 * 0.6);
    expect(i.maxSpeedMps).toBeLessThan(a.maxSpeedMps * 0.8);
    expect(i.turnRateDegPerSec).toBeLessThan(a.turnRateDegPerSec * 0.65);
  });
});

describe('view and arena', () => {
  it('loops vertically three times without snapping upright', () => {
    const look = { orientation: { x: 0, y: 0, z: 0, w: 1 }, idleSec: 0 };
    let previous = rotate(look.orientation, UP);
    let invertedSteps = 0;
    for (let i = 0; i < 540; i++) {
      updateLook(look, { x: 0, y: 2 }, 1 / 60);
      const up = rotate(look.orientation, UP);
      // Each step turns exactly 2 degrees: no lock, flip or jitter.
      expect(up.x * previous.x + up.y * previous.y + up.z * previous.z).toBeCloseTo(Math.cos((2 * Math.PI) / 180), 6);
      if (up.y < 0) invertedSteps++;
      previous = up;
    }
    expect(rotate(look.orientation, FORWARD).z).toBeCloseTo(-1, 6);
    expect(invertedSteps).toBeGreaterThan(200);
  });

  it('levels the roll after 0.5 s without look input', () => {
    const s = sim();
    const half = Math.SQRT1_2;
    s.world.look.orientation = { x: 0, y: 0, z: half, w: half };
    run(s, 29);
    expect(rotate(s.world.look.orientation, UP).y).toBeCloseTo(0, 6);
    run(s, 150);
    expect(rotate(s.world.look.orientation, UP).y).toBeCloseTo(1, 6);
  });

  it('stays inside the arena and altitude limits', () => {
    // Unlimited MP: a 3 minute boost would otherwise exhaust the witch.
    const s = sim('TC-A', allowAllMagicPort);
    run(s, 60 * 90, { move: forward, boost: true });
    const p = s.world.player.position;
    expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(3000 + 1e-6);
    expect(Math.hypot(p.x, p.z)).toBeGreaterThan(2700);
    run(s, 60 * 90, { move: v3(0, -1, 0), boost: true });
    expect(s.world.player.position.y).toBeGreaterThanOrEqual(5);
    expect(s.world.player.position.y).toBeLessThan(20);
  });
});
