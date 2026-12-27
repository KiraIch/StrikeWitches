import { describe, expect, it } from 'vitest';
import { v3 } from '../../src/core/math';
import { input, registry, sim } from './helpers';

const boss = (id: string) => {
  const s = sim();
  s.enemies.spawn(id, v3(0, 900, -2000), v3(0, 0, 1));
  const enemy = s.world.enemies[0]!;
  const entered: string[] = [];
  s.bus.on('enemy:phaseChanged', (e) => entered.push(e.phaseId));
  const max = () => (enemy.coreStage === 0 ? registry.enemy(id).core! : registry.enemy(id).traits.trueCore!).hp;
  const smash = () => s.enemies.applyCoreDamage(enemy.actorId, 1e9, v3());
  return { s, enemy, entered, max, smash, step: () => s.step(input()) };
};

describe('boss stages (09 A6)', () => {
  it('one hit, even repeated in the same step, stops at the next threshold', () => {
    const { enemy, entered, max, smash, step, s } = boss('neuroi_fortress_xl');
    smash();
    smash();
    expect(enemy.core!.hp).toBeCloseTo(0.66 * max());
    step();
    expect([entered, s.world.enemies.length]).toEqual([['shell_rebuild'], 3]);
    step();
    expect(entered).toHaveLength(1);
    smash();
    expect(enemy.core!.hp).toBeCloseTo(0.33 * max());
    step();
    smash();
    step();
    expect([enemy.alive, entered]).toEqual([false, ['shell_rebuild', 'core_overheat']]);
  });

  it('the wide strike of the limited ultimate cannot skip a stage either', () => {
    const { enemy, max, s } = boss('neuroi_fortress_xl');
    s.step(input());
    // Open one side so the core is exposed, then sweep with far more than lethal damage.
    for (const p of registry.enemy(enemy.defId).plates.filter((x) => x.sector === registry.enemy(enemy.defId).plates[0]!.sector)) {
      s.enemies.applyPlateDamage(enemy.actorId, p.id, 1e9, 1, v3());
    }
    s.step(input());
    expect(enemy.core!.state).toBe('EXPOSED');
    s.enemies.sweep(v3(0, 900, -1900), v3(0, 0, -1), 500, 90, { damage: 1e9, ap: 999, coreMul: 5 });
    expect([enemy.alive, enemy.core!.hp]).toEqual([true, 0.66 * max()]);
  });

  it('the carrier passes through all three stages; summons pay nothing and hold no wave', () => {
    const { s, enemy, entered, smash, step } = boss('neuroi_carrier_xl');
    for (let i = 0; i < 6 && enemy.alive; i++) {
      smash();
      step();
    }
    expect([enemy.alive, entered]).toEqual([false, ['escort_deploy', 'true_core_wake', 'last_stand']]);
    expect(s.world.enemies.every((e) => e.summoned)).toBe(true);
    expect(s.enemies.countAlive([enemy.actorId])).toBe(0);
  });

  it('a stage can seal the hull for a while: damage barely gets through and the friendly guns wait', () => {
    const data = registry.enemies.find((e) => e.phases?.[0]?.sealSec)!;
    const { s, enemy, smash, step } = boss(data.id);
    expect(s.enemies.targets()[0]!.sealed).toBeUndefined();
    smash();
    step();
    const sealSec = data.phases![0]!.sealSec!;
    expect(enemy.sealSec).toBe(sealSec);
    expect(s.enemies.targets()[0]!.sealed).toBe(true);
    const plate = enemy.plates[0]!;
    const hurt = () => {
      const before = plate.hp;
      s.enemies.applyPlateDamage(enemy.actorId, plate.plateId, 100, 1, v3());
      return before - plate.hp;
    };
    expect(hurt()).toBeCloseTo(10);
    for (let i = 0; i <= sealSec * 60; i++) step();
    expect(enemy.sealSec).toBe(0);
    expect(hurt()).toBeCloseTo(100);
  });

  it('a lethal hit after the last stage summons nothing', () => {
    const { enemy, smash, step, s } = boss('neuroi_fortress_xl');
    enemy.phaseIndex = 99;
    smash();
    step();
    expect(s.world.enemies).toHaveLength(0);
  });

  // The eight enemies of 09 A3 that have a core.
  it.each(registry.enemies.slice(4).filter((e) => e.core).map((e) => [e.id] as const))('%s: opening one side exposes the core to that side', (id) => {
    const { s, enemy } = boss(id);
    enemy.disguised = false;
    enemy.cloud = null;
    // A core that wanders is looked for in the section it is in.
    if (enemy.coreSlot !== undefined) enemy.coreSlot = 0;
    const data = registry.enemy(id);
    const sector = data.plates[0]!.sector;
    for (const p of data.plates.filter((x) => x.sector === sector)) s.enemies.applyPlateDamage(enemy.actorId, p.id, 1e9, 1, v3());
    const side = data.plates[0]!.offsetM;
    const from = v3(side[0] * 100, side[1] * 100, side[2] * 100);
    const origin = v3(enemy.position.x - from.x, enemy.position.y + from.y, enemy.position.z - from.z);
    const hits = [1, -1].map((sign) => {
      const o = v3(enemy.position.x + sign * (origin.x - enemy.position.x), enemy.position.y + sign * (origin.y - enemy.position.y), enemy.position.z + sign * (origin.z - enemy.position.z));
      const d = v3((enemy.position.x - o.x), (enemy.position.y - o.y), (enemy.position.z - o.z));
      const len = Math.hypot(d.x, d.y, d.z);
      return s.enemies.raycast(o, v3(d.x / len, d.y / len, d.z / len), len + 100)[0]?.part;
    });
    expect(hits).toContain('core');
  });
});

describe('splitting and regrown plates', () => {
  it('a single huge hit stops at the split threshold, then the split happens', () => {
    const { s, enemy, max, smash, step } = boss('neuroi_splitter_l');
    smash();
    smash();
    expect([enemy.alive, enemy.core!.hp]).toEqual([true, 0.5 * max()]);
    step();
    expect([enemy.split, s.world.enemies.length]).toEqual([true, 4]);
    smash();
    expect(enemy.alive).toBe(false);
  });
});
