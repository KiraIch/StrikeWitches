/** Turns in the middle of a sortie and the enemy leader (11 §1, §2), through the real step. */
import { describe, expect, it } from 'vitest';
import { createSimulation } from '../../src/app/simulation';
import { EventBus } from '../../src/core/eventBus';
import { quatLookAt, v3, type Vec3 } from '../../src/core/math';
import type { EnemyState, MissionData, MissionEvent } from '../../src/core/types';
import { rawData } from '../../src/data/bundled';
import { crossCheck } from '../../src/data/crossCheck';
import { SUPPORT_ID } from '../../src/mission/events';
import { input, registry } from './helpers';

const campaign = registry.missions.filter((m) => m.objective.type !== 'endless');
type Kind = MissionEvent['kind'];
const eventOf = <K extends Kind>(kind: K) =>
  campaign.flatMap((m) => m.events ?? []).find((e) => e.kind === kind) as Extract<MissionEvent, { kind: K }>;
const leader = registry.enemies.find((e) => e.tactics?.command)!;
const small = registry.enemies.find((e) => e.sizeClass === 'small' && e.attacks.length > 0)!;
const large = registry.enemies.find((e) => e.sizeClass === 'large')!;

/** An empty sky in which only the given event happens. */
function sortie(event?: MissionEvent) {
  const mission: MissionData = {
    ...campaign[0]!,
    enemyHpMul: 1,
    waves: [{ id: 'quiet', trigger: 'mission_start', delaySec: 0, spawns: [] }],
    objective: { type: 'survive', targetEnemyId: null, surviveSec: 600 },
    events: event ? [{ ...event, afterWave: 0 }] : [],
  };
  const character = registry.characters[0]!;
  const bus = new EventBus();
  const s = createSimulation(registry, { characterId: character.id, loadout: character.defaultLoadout }, bus, { mission });
  const log: string[] = [];
  bus.on('mission:event', (e) => log.push(e.state));
  const step = (sec: number) => {
    for (let i = 0; i < Math.round(sec * 60); i++) {
      s.world.player.hp = s.world.player.hpMax;
      s.step(input());
    }
  };
  const spawn = (id: string, x: number, z = -900) => {
    s.enemies.spawn(id, v3(x, 900, z), v3(0, 0, 1));
    return s.world.enemies.at(-1)!;
  };
  const kill = (e: EnemyState, sourceId?: string) => {
    for (const p of e.plates) s.enemies.applyPlateDamage(e.actorId, p.plateId, 1e9, 1, v3(), sourceId);
    if (e.core) s.enemies.applyCoreDamage(e.actorId, 1e9, v3(), sourceId);
  };
  return { ...s, bus, log, step, spawn, kill };
}

describe('mission events', () => {
  it('friendly guns shell the largest hull, are credited as support and hurt nobody else', () => {
    const event = eventOf('support_strike');
    const s = sortie(event);
    const big = s.spawn(large.id, 0);
    const far = s.spawn(small.id, 1500);
    // Held fire: whatever the flyer takes here would come from the shells.
    big.attackLock = far.attackLock = 1e9;
    const sources = new Set<string>();
    s.bus.on('enemy:plateHit', (e) => sources.add(`${e.sourceId}>${e.actorId}`));
    s.bus.on('enemy:coreHit', (e) => sources.add(`${e.sourceId}>${e.actorId}`));
    const total = () => big.plates.reduce((sum, p) => sum + p.hp, 0) + big.core!.hp;
    const before = total();
    s.step(event.delaySec + event.intervalSec * (event.shots + 1));
    expect(total()).toBeLessThan(before);
    expect([...sources]).toEqual([`${SUPPORT_ID}>${big.actorId}`]);
    expect([far.alive, s.world.score!.damageTaken, s.log]).toEqual([true, 0, ['active']]);
    expect(s.world.mission!.events![0]).toMatchObject({ state: 'done', shotsLeft: 0 });
  });

  it('the guns wait while the sky is empty', () => {
    const event = eventOf('support_strike');
    const s = sortie(event);
    s.step(event.delaySec + event.intervalSec * (event.shots + 1));
    expect(s.world.mission!.events![0]).toMatchObject({ state: 'active', shotsLeft: event.shots });
  });

  it('the guns wait while the largest hull is sealed', () => {
    const event = eventOf('support_strike');
    const s = sortie(event);
    const big = s.spawn(large.id, 0);
    big.sealSec = 1e9;
    s.step(event.delaySec + event.intervalSec * (event.shots + 1));
    expect(s.world.mission!.events![0]).toMatchObject({ state: 'active', shotsLeft: event.shots });
    big.sealSec = 0;
    s.step(event.intervalSec);
    expect(s.world.mission!.events![0]!.shotsLeft).toBeLessThan(event.shots);
  });

  it('a supply drop puts its pickups ahead of the flyer', () => {
    const event = eventOf('supply_drop');
    const s = sortie(event);
    s.step(event.delaySec + 0.1);
    const items = s.world.pickups.items.filter((x) => x.active);
    expect(items).toHaveLength(event.count);
    for (const item of items) expect(item.position.z).toBeLessThan(s.world.player.position.z - 100);
  });

  it('supplies and drops land where the flyer can go', () => {
    const { arenaRadiusM } = campaign[0]!;
    const { minAltitudeM } = registry.tuning.arena;
    const land = (position: Vec3, toward: Vec3) => {
      const s = sortie({ ...eventOf('supply_drop'), delaySec: 0.05 });
      const items = () => s.world.pickups.items.filter((x) => x.active);
      for (let i = 0; i < 10 && items().length === 0; i++) {
        Object.assign(s.world.player, { position: { ...position }, velocity: v3(), orientation: quatLookAt(toward) });
        s.step(1 / 60);
      }
      expect(items().length).toBeGreaterThan(0);
      return items().map((x) => x.position);
    };
    const inside = (at: Vec3) => {
      expect(Math.hypot(at.x, at.z)).toBeLessThanOrEqual(arenaRadiusM + 1e-6);
      expect(at.y).toBeGreaterThanOrEqual(minAltitudeM);
    };
    // Along the edge, where straight ahead leaves the arena, and in a dive at the sea.
    land(v3(arenaRadiusM - 1, 300, 0), v3(0.2, 0, -0.98)).forEach(inside);
    land(v3(0, 100, 0), v3(0, -Math.SQRT1_2, -Math.SQRT1_2)).forEach(inside);

    const s = sortie();
    s.kill(s.spawn(large.id, arenaRadiusM + 600, 0));
    const left = s.world.pickups.items.filter((x) => x.active);
    expect(left.length).toBeGreaterThan(0);
    for (const item of left) inside(item.position);
  });

  it('a relay shot down in time silences the sky and cracks every shell; missed, it leaves without a penalty', () => {
    const event = eventOf('relay');
    for (const shoot of [true, false]) {
      const s = sortie(event);
      const foe = s.spawn(large.id, 0);
      s.step(event.delaySec + 0.1);
      const relay = s.world.enemies.find((e) => e.optional)!;
      expect([relay.defId, s.enemies.aliveCount()]).toEqual([event.enemyId, 1]);
      foe.attackLock = 0;
      if (shoot) s.kill(relay);
      else s.step(event.windowSec);
      s.step(0.1);
      expect(s.log).toEqual(['active', shoot ? 'won' : 'missed']);
      expect(s.world.enemies).toEqual([foe]);
      const whole = foe.plates.filter((p) => p.state === 'INTACT').length;
      if (shoot) {
        expect([foe.attack, whole]).toEqual([null, 0]);
        expect(foe.attackLock).toBeGreaterThan(event.jamSec - 0.5);
        // It only cracks them: opening the shell stays the player's work.
        expect(foe.plates.every((p) => p.hp > 0)).toBe(true);
      } else expect(whole).toBe(foe.plates.length);
    }
  });

  it('rejects an event without its wave, outside the arena, with an unknown enemy or a repeated id', () => {
    const broken = (edit: (m: MissionData) => void) => {
      const raw = structuredClone(rawData) as { missions: { items: MissionData[] } };
      edit(raw.missions.items.find((m) => m.events?.some((e) => e.kind === 'relay'))!);
      return crossCheck(raw as never).errors.length;
    };
    const relayOf = (m: MissionData) => m.events!.find((e) => e.kind === 'relay') as Extract<MissionEvent, { kind: 'relay' }>;
    expect(broken(() => {})).toBe(0);
    expect(broken((m) => (relayOf(m).afterWave = 11))).toBeGreaterThan(0);
    expect(broken((m) => (relayOf(m).centerM = [5000, 900, 5000]))).toBeGreaterThan(0);
    expect(broken((m) => (relayOf(m).enemyId = 'nobody'))).toBeGreaterThan(0);
    expect(broken((m) => m.events!.push(relayOf(m)))).toBeGreaterThan(0);
  });
});

describe('leader', () => {
  const { rangeM, stunSec } = leader.tactics!.command!;

  it('takes the small ones around it down and silences the rest, but not beyond its reach', () => {
    const s = sortie();
    const chief = s.spawn(leader.id, 0);
    const near = [s.spawn(small.id, 100), s.spawn(small.id, -100)];
    const heavy = s.spawn(large.id, 0, -1100);
    const away = s.spawn(small.id, rangeM + 200);
    s.kill(chief);
    expect([...near, away, heavy].map((e) => e.alive)).toEqual([false, false, true, true]);
    expect([s.world.score!.kills, heavy.attack, heavy.attackLock]).toEqual([3, null, stunSec]);
  });

  it('appears with small ones to lead', () => {
    const waves = campaign.flatMap((m) => m.waves).filter((w) => w.spawns.some((x) => x.enemyId === leader.id));
    const led = waves.filter((w) => w.spawns.some((x) => registry.enemy(x.enemyId).sizeClass === 'small'));
    expect(led.length).toBeGreaterThanOrEqual(5);
  });
});

describe('variety of the campaign', () => {
  it('has a turn in every sortie of the later chapters, never the same set twice in a row, and none at the start', () => {
    const kinds = campaign.map((m) => (m.events ?? []).map((e) => `${e.kind}@${e.afterWave}`).join());
    expect(kinds.slice(0, 8).every((k) => k === '')).toBe(true);
    kinds.slice(10).forEach((k, i) => {
      expect(k, campaign[i + 10]!.id).not.toBe('');
      expect(k, campaign[i + 10]!.id).not.toBe(kinds[i + 9]);
    });
  });
});
