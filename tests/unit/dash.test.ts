/** Assault dash of the close-range magics, and the ability descriptions. */
import { describe, expect, it } from 'vitest';
import { createSimulation } from '../../src/app/simulation';
import { dashGuardMul, startDash, stepDash } from '../../src/stats/dash';
import { EventBus } from '../../src/core/eventBus';
import { add, length, quatLookAt, rotate, scale, sub, v3, type Quat, type Vec3 } from '../../src/core/math';
import type { DashData, InputSnapshot } from '../../src/core/types';
import { boundingRadius } from '../../src/enemy/hitbox';
import { buildSnapshot, PAD } from '../../src/input/mapping';
import { abilityGuide } from '../../src/ui/abilityGuide';
import { input, registry } from './helpers';

const dashOf = (id: string) => registry.character(id).ability.params['dash'] as DashData;
const DASHERS = ['kanno_naoe', 'francesca_lucchini', 'erica_hartmann', 'karibuchi_hikari'];
const KANNO = registry.character('kanno_naoe');

const withCore = registry.enemies.filter((e) => e.core);
const largest = [...withCore].sort((a, b) => boundingRadius(b) - boundingRadius(a))[0]!;
const smallest = [...withCore].sort((a, b) => boundingRadius(a) - boundingRadius(b))[0]!;

function run(enemy: string | null, atM = 200, offsetX = 0) {
  const bus = new EventBus();
  const events: string[] = [];
  bus.on('enemy:plateHit', () => events.push('plate'));
  bus.on('enemy:coreHit', () => events.push('core'));
  bus.on('ability:rejected', (e) => events.push(e.reason));
  const s = createSimulation(registry, { characterId: KANNO.id, loadout: KANNO.defaultLoadout }, bus);
  const p = s.world.player;
  const at = v3(p.position.x + offsetX, p.position.y, p.position.z - atM);
  const enemyId = enemy ? s.enemies.spawn(enemy, at, v3(0, 0, 1)) : null;
  const step = (n: number, patch: Partial<InputSnapshot> = {}) => {
    for (let i = 0; i < n; i++) s.step(input(patch));
  };
  const cast = () => step(1, { abilityPressed: true });
  return { ...s, bus, p, events, enemyId, step, cast, start: { ...p.position } };
}

describe('assault dash', () => {
  it('is used by the close-range magics and not by the others', () => {
    expect(registry.characters.filter((c) => c.ability.params['dash']).map((c) => c.id).sort()).toEqual([...DASHERS].sort());
  });

  it('flies into the enemy, hits it once and bounces off outside its hull', () => {
    const s = run(smallest.id, 200);
    s.cast();
    expect(s.p.dash).toBeTruthy();
    s.step(90);
    expect(s.p.dash).toBeNull();
    expect(s.events.filter((e) => e !== 'core')).toEqual(['plate']);
    expect(s.p.position.z).toBeLessThan(s.start.z - 100);
    expect(s.enemies.surfaceDistance(s.enemyId!, s.p.position)!).toBeGreaterThan(1);
  });

  it('pays MP and cools down from the end of the effect', () => {
    const s = run(null);
    const mp = s.p.mp;
    s.cast();
    expect(mp - s.p.mp).toBeCloseTo(KANNO.ability.mpCost * s.p.derived.mpCostMul, 0);
    s.step(Math.ceil(KANNO.ability.durationSec * registry.tuning.sim.fixedHz) + 1);
    expect(s.p.abilityCooldown).toBeGreaterThan(KANNO.ability.cooldownSec - 0.1);
    s.cast();
    expect(s.events).toContain('cooldown');
  });

  it('goes straight along the crosshair when there is nothing to hit', () => {
    const s = run(null);
    s.cast();
    s.step(Math.ceil((dashOf(KANNO.id).maxDistanceM / dashOf(KANNO.id).speedMps) * registry.tuning.sim.fixedHz) + 2);
    expect(s.p.dash).toBeNull();
    expect(s.start.z - s.p.position.z).toBeGreaterThan(dashOf(KANNO.id).maxDistanceM * 0.9);
    expect(Math.abs(s.p.position.x - s.start.x)).toBeLessThan(1);
  });

  it('homes on a locked target off the crosshair', () => {
    const s = run(smallest.id, 200, 120);
    s.p.lockTargetId = s.enemyId;
    s.cast();
    s.step(90);
    expect(s.events).toContain('plate');
    expect(s.p.position.x).toBeGreaterThan(s.start.x + 50);
  });

  it('stops at the parts of a very large enemy, not at its centre', () => {
    const s = run(largest.id, 500);
    s.cast();
    s.step(150);
    expect(s.p.dash).toBeNull();
    expect(s.events.length).toBeGreaterThan(0);
    const enemy = s.world.enemies.find((e) => e.actorId === s.enemyId)!;
    expect(s.enemies.surfaceDistance(s.enemyId!, s.p.position)!).toBeGreaterThan(1);
    expect(length(sub(s.p.position, enemy.position))).toBeGreaterThan(dashOf(KANNO.id).hitRadiusM);
  });

  it('punches into a core that is open', () => {
    const s = run(smallest.id, 150);
    for (const plate of smallest.plates) s.enemies.applyPlateDamage(s.enemyId!, plate.id, 1e9, 1, v3());
    s.cast();
    s.step(90);
    expect(s.events).toContain('core');
  });

  it('guards the front only while dashing', () => {
    const s = run(null);
    const front = v3(0, 0, -1);
    expect(dashGuardMul(s.p, front)).toBe(1);
    s.cast();
    expect(dashGuardMul(s.p, front)).toBe(dashOf(KANNO.id).guardDamageMul);
    expect(dashGuardMul(s.p, v3(0, 0, 1))).toBe(1);
  });
});

/** One dash resolved against a still enemy; `from` is relative to it. */
function strike(s: ReturnType<typeof run>, data: DashData, from: Vec3, look: Quat = { x: 0, y: 0, z: 0, w: 1 }) {
  const enemy = s.world.enemies.find((e) => e.actorId === s.enemyId)!;
  s.p.position = add(enemy.position, from);
  s.p.lockTargetId = null;
  s.bus.flush();
  s.events.length = 0;
  startDash(s.p, look, data, s.enemies);
  s.p.dash!.homing = false;
  while (s.p.dash) {
    stepDash(s.p, { enemies: s.enemies, tuning: registry.tuning }, 1 / registry.tuning.sim.fixedHz);
    if (s.p.dash) s.p.position = add(s.p.position, scale(s.p.dash.direction, s.p.dash.stepM));
  }
  s.bus.flush();
  return s.events;
}

describe('dash pierce', () => {
  // Inside the shortest dash of any dasher, outside every hull used here.
  const FRONT = v3(0, 0, 110);
  const data = dashOf(KANNO.id);

  it('does not pass a cloud shield that survives the hit, and does once it is emptied', () => {
    const s = run('neuroi_frost_l');
    for (const id of ['lower_0', 'upper_0']) s.enemies.applyPlateDamage(s.enemyId!, id, 1e9, 1, v3());
    expect(strike(s, { ...data, damage: 10 }, FRONT)).toEqual(['plate']);
    expect(strike(s, { ...data, damage: 1e6 }, FRONT)).toEqual(['plate', 'core']);
  });

  it('does not pass a front plate that survives, though another sector is open', () => {
    const s = run('neuroi_behemoth_l');
    s.enemies.applyPlateDamage(s.enemyId!, 'port_flank', 1e9, 1, v3());
    expect(strike(s, { ...data, damage: 10 }, FRONT)).toEqual(['plate']);
  });

  it('stops at a second whole plate behind the one it broke', () => {
    const s = run('neuroi_carrier_xl');
    for (const id of ['starboard_outer_0', 'starboard_inner_1']) s.enemies.applyPlateDamage(s.enemyId!, id, 1e9, 1, v3());
    // Facing the carrier from its port side.
    const enemy = s.world.enemies.find((e) => e.actorId === s.enemyId)!;
    const side = rotate(enemy.orientation, v3(-1, 0, 0));
    const look = quatLookAt(scale(side, -1));
    expect(strike(s, { ...data, damage: 1e4, ap: 500 }, scale(side, 110), look)).toEqual(['plate']);
  });

  it.each(['neuroi_behemoth_l', 'neuroi_leviathan_xl', 'neuroi_spire_xl'])(
    'reaches the core of %s through the front hatch with every dasher',
    (enemyId) => {
      for (const id of DASHERS) {
        const s = run(enemyId);
        let hit = false;
        for (let i = 0; i < 8 && !hit; i++) hit = strike(s, dashOf(id), v3(0, 0, 110)).includes('core');
        expect(hit, id).toBe(true);
      }
    },
  );
});

describe('cancelled dash', () => {
  it.each([
    ['running out of magic', (p: { mp: number; exhausted: boolean }) => Object.assign(p, { mp: 0, exhausted: true })],
    ['being shot down', (p: { hp: number }) => Object.assign(p, { hp: 0 })],
  ])('does not keep its speed after %s', (_, fall) => {
    const s = run(null);
    s.cast();
    s.step(10);
    expect(length(s.p.velocity)).toBeGreaterThan(s.p.derived.maxSpeedMps);
    fall(s.p);
    s.step(1);
    expect(s.p.dash).toBeNull();
    expect(length(s.p.velocity)).toBeLessThanOrEqual(s.p.derived.maxSpeedMps + 1);
  });
});

describe('ability descriptions', () => {
  it('exist for every character and quote the numbers from the data', () => {
    for (const c of registry.characters) {
      expect(c.ability.guide?.effect, c.id).toBeTruthy();
      expect(c.ability.guide?.timing, c.id).toBeTruthy();
      const text = abilityGuide(c.ability).join('\n');
      expect(text, c.id).toContain(`基礎耗魔 ${c.ability.mpCost}・持續 ${c.ability.durationSec} s・冷卻 ${c.ability.cooldownSec} s`);
    }
  });

  it('name the bindings that the input mapping really uses', () => {
    const raw = { keys: new Set<string>(), pressed: new Set<string>(), mouseDx: 0, mouseDy: 0, pad: null, prevPadButtons: [] };
    const buttons = Array.from({ length: 16 }, (_, i) => i === PAD.UP);
    expect(buildSnapshot({ ...raw, pressed: new Set(['KeyV']) }, registry.tuning, 1, 0.016).abilityPressed).toBe(true);
    expect(buildSnapshot({ ...raw, pad: { axes: [], buttons } }, registry.tuning, 1, 0.016).abilityPressed).toBe(true);
    const text = abilityGuide(KANNO.ability).join('\n');
    for (const word of ['鍵盤 V', '手把十字上', '觸控「魔法」鈕', '鍵盤 T', '手把 R3']) expect(text).toContain(word);
  });
});
