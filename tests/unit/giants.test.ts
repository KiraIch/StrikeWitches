/** Giant Neuroi and the difficulty curve of the campaign [設計假設]. */
import { describe, expect, it } from 'vitest';
import { createSimulation } from '../../src/app/simulation';
import { EventBus } from '../../src/core/eventBus';
import { quatLookAt, v3 } from '../../src/core/math';
import type { MissionData } from '../../src/core/types';
import { anySectorOpen, boundingRadius, coreVisible, raycastEnemy } from '../../src/enemy/hitbox';
import { input, registry } from './helpers';

const GIANTS = ['neuroi_behemoth_l', 'neuroi_leviathan_xl', 'neuroi_spire_xl'];
const campaign = registry.missions.filter((m) => m.objective.type !== 'endless');

function sortie(characterId: string, mission?: MissionData) {
  const character = registry.character(characterId);
  const s = createSimulation(registry, { characterId, loadout: character.defaultLoadout }, new EventBus(), { mission });
  return { ...s, p: s.world.player };
}

describe('giant Neuroi', () => {
  it.each(GIANTS)('%s is tens of metres or more and hides its core behind every path', (id) => {
    const data = registry.enemy(id);
    expect(boundingRadius(data)).toBeGreaterThan(40);
    const s = sortie('karibuchi_hikari');
    s.enemies.spawn(id, v3(0, 900, -900), v3(0, 0, 1));
    const enemy = s.world.enemies[0]!;
    expect(anySectorOpen(data, enemy)).toBe(false);
    // Wings and fins are not a way in.
    for (const plate of data.plates.filter((p) => p.offPath)) s.enemies.applyPlateDamage(enemy.actorId, plate.id, 1e9, 1, v3());
    expect(anySectorOpen(data, enemy)).toBe(false);
    s.enemies.applyPlateDamage(enemy.actorId, 'hatch', 1e9, 1, v3());
    expect(anySectorOpen(data, enemy)).toBe(true);
    // Straight in through the hatch a round meets the core.
    const core = data.core!;
    const origin = v3(enemy.position.x, enemy.position.y, enemy.position.z + 200);
    const [first] = raycastEnemy(data, enemy, origin, v3(0, 0, -1), 400);
    expect(first).toMatchObject({ part: 'core', coreHidden: false });
    expect(core.diameterM).toBeGreaterThanOrEqual(8);
  });

  it.each(['karibuchi_hikari', 'kanno_naoe'].flatMap((c) => GIANTS.map((g) => [c, g] as const)))(
    '%s brings down %s with the dash alone, without entering the hull',
    (characterId, id) => {
      const data = registry.enemy(id);
      const hatch = data.plates.find((p) => p.id === 'hatch')!;
      const face = -hatch.offsetM[2] + hatch.sizeM[2] / 2;
      const s = sortie(characterId);
      s.enemies.spawn(id, v3(0, 900, -900), v3(0, 0, 1));
      const enemy = s.world.enemies[0]!;
      let casts = 0;
      while (enemy.alive && casts < 60) {
        for (const other of s.world.enemies.slice(1)) other.alive = false;
        enemy.attack = null;
        enemy.attackLock = 99;
        enemy.orientation = quatLookAt(v3(0, 0, 1));
        Object.assign(s.p, { position: v3(enemy.position.x, enemy.position.y, enemy.position.z + face + 60), velocity: v3(), orientation: quatLookAt(v3(0, 0, -1)), mp: 1000, abilityCooldown: 0, abilityActiveTimer: 0, exhausted: false, lockTargetId: null });
        s.step(input({ abilityPressed: true }));
        for (let i = 0; i < 90 && s.p.dash; i++) {
          s.p.hp = s.p.hpMax;
          s.step(input());
          if (s.p.dash && enemy.alive) expect(s.enemies.surfaceDistance(enemy.actorId, s.p.position)!).toBeGreaterThan(0);
        }
        casts++;
      }
      expect(enemy.alive, `${casts} casts, core ${enemy.core!.hp}`).toBe(false);
    },
  );

  it('shows its core to the magic eye', () => {
    const s = sortie('sakamoto_mio');
    s.enemies.spawn('neuroi_leviathan_xl', v3(0, 900, -900), v3(0, 0, 1));
    const enemy = s.world.enemies[0]!;
    const data = registry.enemy(enemy.defId);
    expect(coreVisible(data, enemy, s.world.simTime)).toBe(false);
    s.step(input({ abilityPressed: true }));
    expect(coreVisible(data, enemy, s.world.simTime)).toBe(true);
  });

  it('appears once early in its weak form and again later', () => {
    const at = (id: string) => campaign.filter((m) => m.waves.some((w) => w.spawns.some((x) => x.enemyId === id))).map((m) => m.order);
    expect(at('neuroi_behemoth_l')).toEqual([4]);
    expect(at('neuroi_leviathan_xl').length + at('neuroi_spire_xl').length).toBeGreaterThanOrEqual(3);
  });
});

describe('campaign difficulty', () => {
  const KEYS = ['enemyHpMul', 'enemyDamageMul', 'enemySpeedMul', 'enemyFireRateMul', 'enemyBoltSpeedMul'] as const;

  it.each(KEYS)('%s never falls from one sortie to the next', (key) => {
    campaign.forEach((m, i) => expect(m[key], m.id).toBeGreaterThanOrEqual(i ? campaign[i - 1]![key]! : 0));
    expect(campaign[0]![key]).toBeLessThan(campaign.at(-1)![key]!);
  });

  it('applies speed, rate of fire and bolt speed of the mission', () => {
    const first = campaign[0]!;
    const s = sortie('karibuchi_hikari', first);
    s.enemies.spawn('neuroi_runner_s', v3(0, 900, -2000), v3(0, 0, 1));
    for (let i = 0; i < 600; i++) s.step(input());
    const runner = s.world.enemies.find((e) => e.defId === 'neuroi_runner_s')!;
    expect(Math.hypot(runner.velocity.x, runner.velocity.y, runner.velocity.z)).toBeCloseTo(registry.enemy(runner.defId).speedMps * first.enemySpeedMul!, 1);
  });

  it.each(campaign.map((m) => [m.id, m] as const))('%s can still be lost and won', (_id, mission) => {
    const lost = sortie('karibuchi_hikari', mission);
    lost.damage.applyToActor(lost.p.actorId, 1e9, { sourceId: 'sea', toSource: v3(0, 0, -1), ambient: true });
    lost.step(input());
    expect(lost.world.mission!.result).toMatchObject({ success: false });

    const s = sortie('karibuchi_hikari', mission);
    const state = s.world.mission!;
    for (let i = 0; i < 4000 && !state.result; i++) {
      s.p.hp = s.p.hpMax;
      const point = mission.objective.reconPoints?.[state.reconIndex];
      if (point) s.p.position = v3(...point.centerM);
      for (const ship of s.world.convoy) ship.hp = ship.hpMax;
      for (const e of s.world.enemies.filter((x) => x.alive)) {
        for (const plate of e.plates) s.enemies.applyPlateDamage(e.actorId, plate.plateId, 1e9, 1, v3());
        if (e.core) s.enemies.applyCoreDamage(e.actorId, 1e9, v3());
      }
      // A quarter of a second per step would skip the fixed step, so run fifteen.
      for (let k = 0; k < 15 && !state.result; k++) s.step(input());
    }
    expect(state.result).toMatchObject({ success: true });
  }, 60000);
});
