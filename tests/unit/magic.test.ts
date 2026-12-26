/** 05 §5.5: MP, shield, exhaustion, STALL and DEFEATED. */
import { describe, expect, it } from 'vitest';
import { FORWARD, rotate, scale, v3 } from '../../src/core/math';
import type { InputSnapshot } from '../../src/core/types';
import { createDamagePort } from '../../src/combat/damage';
import { createMagic } from '../../src/magic/magic';
import { forward, input, sim, testRegistry } from './helpers';
import { registry } from './helpers';

type Sim = ReturnType<typeof sim>;
const run = (s: Sim, steps: number, patch: Partial<InputSnapshot> = {}) => {
  for (let i = 0; i < steps; i++) s.step(input(patch));
};
const player = (s: Sim) => s.world.player;
const events = (s: Sim) => {
  const log: { type: string; time: number }[] = [];
  for (const type of ['magic:shieldRaised', 'magic:shieldLowered', 'magic:shieldBroken', 'magic:exhausted', 'magic:recovered', 'flight:seaImpact', 'combat:actorDefeated'] as const) {
    s.bus.on(type, (e) => log.push({ type, time: e.simTime }));
  }
  return { log, count: (type: string) => log.filter((e) => e.type === type).length };
};

/** A damage source straight ahead of (or behind) the body, applied through the same port enemies use. */
function hurt(name = 'TC-A') {
  const s = sim(name);
  const w = player(s);
  const character = testRegistry.character(w.defId);
  const magic = createMagic(w, character, testRegistry.tuning, s.bus);
  const damage = createDamagePort(w, magic, testRegistry.tuning, s.bus);
  const hit = (amount: number, side = 1) =>
    damage.applyToActor(w.actorId, amount, { sourceId: 'e', toSource: scale(rotate(w.orientation, FORWARD), side) });
  return { ...s, magic, hit, character };
}

describe('shield (02 §2.7)', () => {
  it('breaks after 8.86 s under a frontal 45 HP/s beam, sending each event once', () => {
    const s = hurt();
    const r = events(s);
    const w = player(s);
    w.shieldState = 'UP';
    const dt = 1 / 60;
    let time = 0;
    while (r.count('magic:shieldBroken') === 0 && time < 20) {
      s.magic.update(input({ shield: true }), dt);
      s.hit(45 * dt);
      time += dt;
      s.bus.flush();
    }
    expect(Math.abs(time - 8.86)).toBeLessThanOrEqual(0.05);
    expect(r.count('magic:shieldBroken')).toBe(1);
    expect(r.count('magic:exhausted')).toBe(1);
    expect(w.mp).toBe(0);
    expect(w.shieldState).toBe('DOWN');
    expect(w.shieldLock).toBe(testRegistry.tuning.magic.shieldRedeployLockSec);
    expect(w.hp).toBeGreaterThan(w.hpMax - 1);
  });

  it('blocks from the front only', () => {
    const s = hurt();
    const w = player(s);
    w.shieldState = 'UP';
    s.hit(20);
    expect(w.hp).toBe(100);
    expect(w.mp).toBeCloseTo(160 - 20 * w.derived.blockMpPerDamage, 9);
    s.hit(20, -1);
    expect(w.hp).toBe(80);
  });

  it('passes the unblocked share through when MP runs short', () => {
    const s = hurt();
    const w = player(s);
    w.shieldState = 'UP';
    w.mp = 5;
    s.hit(30);
    expect(w.hp).toBeCloseTo(100 - (30 - 5 / w.derived.blockMpPerDamage), 9);
    expect([w.mp, w.exhausted]).toEqual([0, true]);
  });

  it('deploys after shieldDeploySec, charges upkeep from the press and stops regeneration', () => {
    const s = sim();
    const r = events(s);
    run(s, 1, { shield: true });
    expect(player(s).shieldState).toBe('DEPLOYING');
    expect(player(s).mp).toBeLessThan(160);
    run(s, 7, { shield: true });
    expect(player(s).shieldState).toBe('UP');
    expect(r.count('magic:shieldRaised')).toBe(1);
    run(s, 172, { shield: true });
    expect(player(s).mp).toBeCloseTo(160 - 4 * 3, 1);
    run(s, 1);
    expect(player(s).shieldState).toBe('DOWN');
    run(s, 60 * 3);
    expect(player(s).mp).toBeCloseTo(160, 6);
  });

  it('cannot be raised below shieldMinMp, while locked, or while evading', () => {
    const s = sim();
    player(s).mp = 9;
    player(s).regenDelay = 1;
    run(s, 1, { shield: true });
    expect(player(s).shieldState).toBe('DOWN');
    player(s).mp = 100;
    player(s).shieldLock = 1;
    run(s, 1, { shield: true });
    expect(player(s).shieldState).toBe('DOWN');
    run(s, 70);
    run(s, 10, { shield: true });
    expect(player(s).shieldState).toBe('UP');
    run(s, 1, { shield: true, evadePressed: true });
    run(s, 1, { shield: true });
    expect([player(s).flightState, player(s).shieldState]).toEqual(['EVADE', 'DOWN']);
  });

  it('asking for the shield ends a boost, then deploys', () => {
    const s = sim();
    run(s, 2, { move: forward, boost: true });
    run(s, 1, { move: forward, boost: true, shield: true });
    expect(player(s).flightState).toBe('CRUISE');
    run(s, 1, { move: forward, boost: true, shield: true });
    expect([player(s).flightState, player(s).shieldState]).toEqual(['CRUISE', 'DEPLOYING']);
  });

  it('evade invulnerability costs neither HP nor MP', () => {
    const s = hurt();
    run(s, 1, { evadePressed: true });
    const mp = player(s).mp;
    s.hit(50);
    // Dodging it is a perfect evade, which pays MP back (09 A2).
    expect([player(s).hp, player(s).mp]).toEqual([100, Math.min(registry.character(player(s).defId).mpMax, mp + registry.tuning.reward.perfectEvadeMp)]);
    run(s, 23);
    s.hit(50);
    expect(player(s).hp).toBe(50);
  });
});

describe('exhaustion and STALL', () => {
  it.each([
    ['TC-A', 2.5],
    ['TC-C', 3.61],
  ])('%s recovers after %s s and returns to CRUISE', (name, seconds) => {
    const s = sim(name);
    const r = events(s);
    run(s, 2, { move: forward, boost: true });
    const w = player(s);
    w.mp = 0.001;
    run(s, 1, { move: forward, boost: true });
    expect(w.exhausted).toBe(true);
    const at = s.world.simTime;
    run(s, 1, { move: forward, firePrimary: true, shield: true });
    expect([w.flightState, w.shieldState]).toEqual(['STALL', 'DOWN']);
    expect(w.derived.maxSpeedMps).toBeGreaterThan(0);
    const rounds = w.weapons.main.hands[0]!.rounds;
    const y = w.position.y;
    run(s, 30, { move: forward, firePrimary: true });
    expect(w.weapons.main.hands[0]!.rounds).toBe(rounds);
    expect(w.position.y).toBeLessThan(y);
    run(s, 60 * 8);
    const recovered = r.log.find((e) => e.type === 'magic:recovered')!.time;
    expect(Math.abs(recovered - at - seconds)).toBeLessThanOrEqual(1 / 60 + 0.005);
    expect(w.flightState).toBe('CRUISE');
  });

  it('hits the sea: damage, reset altitude, recovered MP', () => {
    const s = sim();
    const r = events(s);
    const w = player(s);
    w.position = v3(0, 6, 0);
    w.velocity = v3(0, -40, 0);
    w.mp = 0;
    w.exhausted = true;
    run(s, 30);
    expect(r.count('flight:seaImpact')).toBe(1);
    expect(w.hp).toBe(100 - testRegistry.tuning.arena.seaImpactDamage);
    expect(w.position.y).toBeGreaterThan(20);
    expect([w.exhausted, w.flightState]).toEqual([false, 'CRUISE']);
    expect(w.mp).toBeGreaterThanOrEqual(160 * 0.25);
  });

  it.each(['CRUISE', 'BOOST', 'EVADE', 'STALL'])('HP 0 wins over %s and is final', (from) => {
    const s = hurt();
    const r = events(s);
    const w = player(s);
    if (from === 'BOOST') run(s, 1, { move: forward, boost: true });
    if (from === 'EVADE') run(s, 1, { evadePressed: true });
    if (from === 'STALL') {
      w.mp = 0;
      w.exhausted = true;
      run(s, 1);
    }
    expect(w.flightState).toBe(from);
    w.hp = 0.5;
    w.flightTimer = 0;
    s.hit(10);
    run(s, 1, { move: forward, boost: true, evadePressed: true, firePrimary: true, shield: true });
    expect([w.flightState, w.hp, w.shieldState]).toEqual(['DEFEATED', 0, 'DOWN']);
    run(s, 120, { move: forward });
    expect(w.flightState).toBe('DEFEATED');
    expect(r.count('combat:actorDefeated')).toBe(1);
  });
});

describe('MP ledger properties', () => {
  it('P-07: zero maximum and regeneration stay finite', () => {
    const s = sim();
    const w = player(s);
    const magic = createMagic(w, { ...testRegistry.character(w.defId), mpMax: 0, mpRegenPerSec: 0 }, testRegistry.tuning, s.bus);
    w.mp = 0;
    w.derived = { ...w.derived, mpRegenPerSec: 0, mpRegenMul: 0, blockMpPerDamage: 0 };
    w.shieldState = 'UP';
    for (let i = 0; i < 10; i++) {
      magic.update(input({ shield: true }), 1 / 60);
      expect(Number.isFinite(magic.absorb(w.actorId, 1, v3(0, 0, -1)))).toBe(true);
      expect(Number.isFinite(w.mp)).toBe(true);
    }
  });

  it('P-09: MP and HP stay inside their ranges under random-like use', () => {
    const s = hurt('TC-C');
    const w = player(s);
    for (let i = 0; i < 3600; i++) {
      s.step(input({ move: forward, boost: i % 400 < 200, shield: i % 300 > 250, evadePressed: i % 90 === 0 }));
      if (i % 7 === 0) s.hit(3, i % 14 === 0 ? 1 : -1);
      expect(w.mp).toBeGreaterThanOrEqual(0);
      expect(w.mp).toBeLessThanOrEqual(s.character.mpMax);
      expect(w.hp).toBeGreaterThanOrEqual(0);
      expect(w.hp).toBeLessThanOrEqual(w.hpMax);
    }
  });
});
