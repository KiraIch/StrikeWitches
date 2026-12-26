import { describe, expect, it } from 'vitest';
import { v3 } from '../../src/core/math';
import { Feedback, HitStop, IncomingGate, NUMBER_MAX } from '../../src/ui/hud/feedback';
import { input, sim } from './helpers';

describe('feedback state (09 A1, A2)', () => {
  it('merges numbers inside the window and drops the oldest past the cap', () => {
    const f = new Feedback();
    f.hit('a', 'p', 'normal', 10, v3(), 0);
    f.hit('a', 'p', 'pierce', 5, v3(), 0.25);
    f.hit('a', 'p', 'pierce', 5, v3(), 0.6);
    expect(f.numbers.map((n) => n.amount)).toEqual([15, 5]);
    for (let i = 0; i < 20; i++) f.hit(`e${i}`, 'p', 'normal', 1, v3(), 0.6);
    expect(f.numbers).toHaveLength(NUMBER_MAX);
  });

  it('hit stop keeps its gap, never stacks and is off with reduced flashes', () => {
    const stop = new HitStop(true);
    stop.trigger('plate', 1);
    expect(stop.mul(1.01)).toBe(0.35);
    stop.trigger('plate', 1.2);
    expect(stop.mul(1.21)).toBe(1);
    const off = new HitStop(false);
    off.trigger('boss', 1);
    expect(off.mul(1.01)).toBe(1);
  });

  it('warns once per attack with a global gap', () => {
    const gate = new IncomingGate();
    expect([gate.allow(1, 0), gate.allow(2, 0.2), gate.allow(2, 0.5), gate.allow(2, 5)]).toEqual([true, false, true, false]);
  });

  it('plate hits carry their source and kind through the real port', () => {
    const s = sim();
    const id = s.enemies.spawn('neuroi_fighter_m', v3(0, 500, -500), v3(0, 0, 1));
    const plate = s.world.enemies[0]!.plates[0]!.plateId;
    const kinds: string[] = [];
    s.bus.on('enemy:plateHit', (e) => kinds.push(`${e.sourceId}:${e.kind}`));
    for (const k of [1, 0.35, 0.36]) s.enemies.applyPlateDamage(id, plate, 1, k, v3());
    s.bus.flush();
    expect(kinds).toEqual(['player:pierce', 'player:glance', 'player:normal']);
  });
});

describe('perfect evade (09 A2)', () => {
  it('pays once per evade, not for the sea, and grant neither passes the cap nor ends exhaustion', () => {
    const s = sim();
    const w = s.world.player;
    w.mp = 100;
    s.step(input({ evadePressed: true }));
    const mp = w.mp;
    const hit = () => s.damage.applyToActor('player', 5, { sourceId: 'x', toSource: v3(0, 0, 1) });
    s.damage.applyToActor('player', 5, { sourceId: 'sea', toSource: v3(0, -1, 0), ambient: true });
    expect([w.mp, w.evadeRewarded]).toEqual([mp, false]);
    hit();
    hit();
    expect([w.mp, w.hp]).toEqual([mp + 12, w.hpMax]);
    for (let i = 0; i < 40; i++) s.step(input());
    expect(w.evadeCooldown).toBeLessThan(1);
  });
});
