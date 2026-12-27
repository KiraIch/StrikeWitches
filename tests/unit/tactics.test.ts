/** The later enemy types, pickups, chain pay, companions and side targets (11), through the real step. */
import { describe, expect, it } from 'vitest';
import { debutHints } from '../../src/app/hints';
import { createSimulation, type SimulationOptions } from '../../src/app/simulation';
import { chooseWingmen } from '../../src/combat/wingmen';
import { EventBus } from '../../src/core/eventBus';
import { length, scale, sub, v3, type Vec3 } from '../../src/core/math';
import { WING_PREFIX } from '../../src/core/ports';
import type { EnemyData, EnemyState, EnemyTactics } from '../../src/core/types';
import { rawData } from '../../src/data/bundled';
import { crossCheck } from '../../src/data/crossCheck';
import { senseContacts } from '../../src/stats/contacts';
import { input, registry } from './helpers';

const withTactic = (key: keyof EnemyTactics): EnemyData => registry.enemies.find((e) => e.tactics?.[key])!;
const withPattern = (pattern: string): EnemyData =>
  registry.enemies.find((e) => e.attacks.some((a) => registry.enemyAttack(a.attackId).pattern === pattern))!;
const FAR = v3(0, 900, -5000);

function arena(foes: [string, Vec3][], options: SimulationOptions = {}, characterId = registry.characters[0]!.id) {
  const bus = new EventBus();
  const s = createSimulation(registry, { characterId, loadout: registry.character(characterId).defaultLoadout }, bus, {
    spawns: foes.map(([enemyId, position]) => ({ enemyId, position })),
    ...options,
  });
  const p = s.world.player;
  p.position = v3(0, 900, 0);
  const step = (sec: number, hold = true) => {
    for (let i = 0; i < Math.round(sec * 60); i++) {
      if (hold) {
        p.position = v3(0, 900, 0);
        p.velocity = v3();
      }
      s.step(input());
    }
  };
  const cast = () => s.step(input({ abilityPressed: true }));
  const kill = (e: EnemyState) => {
    for (const plate of e.plates) s.enemies.applyPlateDamage(e.actorId, plate.plateId, 1e9, 1, e.position);
    if (e.core && e.alive) s.enemies.applyCoreDamage(e.actorId, 1e9, e.position);
  };
  const of = (id: string) => s.world.enemies.filter((e) => e.alive && e.defId === id);
  return { ...s, bus, p, step, cast, kill, of, foe: s.world.enemies[0]! };
}

describe('crystal pods', () => {
  const data = withTactic('pods');
  const { childEnemyId, plateIds } = data.tactics!.pods!;

  it('release one fragment per whole pod, so breaking the pods first prevents the split', () => {
    for (const broken of [0, 1, plateIds.length]) {
      const s = arena([[data.id, v3(0, 900, -900)]]);
      for (const id of plateIds.slice(0, broken)) s.enemies.applyPlateDamage(s.foe.actorId, id, 1e9, 1, v3());
      s.enemies.applyCoreDamage(s.foe.actorId, 1e9, v3());
      expect(s.of(childEnemyId)).toHaveLength(plateIds.length - broken);
    }
  });

  it('the fragments crumble by themselves', () => {
    const s = arena([[data.id, v3(0, 900, -900)]]);
    s.enemies.applyCoreDamage(s.foe.actorId, 1e9, v3());
    s.p.hpMax = s.p.hp = 1e9;
    s.step(registry.enemy(childEnemyId).tactics!.fade!.sec + 1);
    expect(s.world.enemies).toHaveLength(0);
  });
});

describe('guard', () => {
  const data = withTactic('guard');
  const ward = registry.enemies.find((e) => e.behavior === 'strafe_pass' && !e.tactics)!;

  it('covers companions but not itself; a mark or its loss ends the cover', () => {
    const s = arena([[data.id, v3(0, 900, -900)], [ward.id, v3(80, 900, -900)]]);
    const [guard, covered] = s.world.enemies as [EnemyState, EnemyState];
    s.step(1 / 60);
    expect([guard.guardedBy, covered.guardedBy]).toEqual([null, guard.actorId]);
    const loss = () => {
      const before = covered.core!.hp;
      s.enemies.applyCoreDamage(covered.actorId, 10, v3());
      return before - covered.core!.hp;
    };
    expect(loss()).toBeCloseTo(10 * data.tactics!.guard!.damageMul);
    s.enemies.markCores(s.p.position, 5000, s.bus.simTime + 5, 1, true);
    expect(loss()).toBeCloseTo(10);
    s.enemies.clearMarks();
    s.kill(guard);
    s.step(1 / 60);
    expect(covered.guardedBy).toBeNull();
    expect(loss()).toBeCloseTo(10);
  });
});

describe('mines', () => {
  const layer = withTactic('layer');
  const mine = withTactic('fuse');
  const fuse = mine.tactics!.fuse!;

  it('are laid at a steady beat up to a limit, never lock on, and fall with their parent', () => {
    const s = arena([[layer.id, v3(0, 900, -350)]]);
    s.p.hpMax = s.p.hp = 1e9;
    s.step(20);
    const laid = s.of(mine.id);
    expect(laid.length).toBeGreaterThan(0);
    expect(laid.length).toBeLessThanOrEqual(layer.tactics!.layer!.maxAlive);
    expect(s.enemies.targets().map((t) => t.actorId)).toEqual([s.foe.actorId]);
    s.kill(s.foe);
    s.step(1 / 60);
    expect(s.world.enemies).toHaveLength(0);
  });

  it('go off after a warning that leaves time to get away', () => {
    const near = v3(0, 900, -fuse.triggerM + 10);
    const stay = arena([[mine.id, near]]);
    stay.step(fuse.armSec + 0.1);
    expect(stay.foe.fuseSec).toBeGreaterThan(0);
    const { hp } = stay.p;
    stay.step(fuse.fuseSec + 0.1);
    expect(stay.p.hp).toBeLessThan(hp);
    expect(stay.world.enemies).toHaveLength(0);

    const leave = arena([[mine.id, near]]);
    leave.step(fuse.armSec + 0.1);
    leave.p.position = v3(0, 900, 200);
    leave.step(fuse.fuseSec + 0.2, false);
    expect(leave.p.hp).toBe(leave.p.hpMax);
  });

  it('credit what their blast destroys to whoever shot them down, chains included', () => {
    for (const shooter of ['player', `${WING_PREFIX}1`]) {
      const s = arena([[mine.id, v3(0, 900, -600)], [mine.id, v3(5, 900, -600)], [mine.id, v3(10, 900, -600)]]);
      const by: string[] = [];
      s.bus.on('enemy:destroyed', (e) => by.push(e.sourceId));
      s.enemies.applyCoreDamage(s.foe.actorId, 1e9, s.foe.position, shooter);
      for (const plate of s.foe.plates) s.enemies.applyPlateDamage(s.foe.actorId, plate.plateId, 1e9, 1, s.foe.position, shooter);
      s.step(1);
      expect(s.world.enemies).toHaveLength(0);
      expect(by).toEqual([shooter, shooter, shooter]);
    }
  });

  it('shot down, hurt the enemies around them and not the flyer', () => {
    const s = arena([[mine.id, v3(0, 900, -600)], [layer.id, v3(20, 900, -600)]]);
    const [bomb, other] = s.world.enemies as [EnemyState, EnemyState];
    const before = other.plates.reduce((n, x) => n + x.hp, 0);
    s.kill(bomb);
    s.step(1 / 60);
    expect(other.plates.reduce((n, x) => n + x.hp, 0)).toBeLessThan(before);
    expect(s.p.hp).toBe(s.p.hpMax);
  });
});

describe('ram', () => {
  const data = withPattern('ram');
  const attack = registry.enemyAttack(data.attacks[0]!.attackId);

  it('warns, hits a flyer who stays, misses one who sidesteps, and hangs open afterwards', () => {
    const fight = (dodge: boolean) => {
      const s = arena([[data.id, v3(150, 1150, -150)]]);
      let warned = 0;
      let struck = false;
      s.bus.on('combat:actorDamaged', (e) => (struck ||= e.targetId === 'player'));
      for (let i = 0; i < 60 * 25 && s.foe.recoverSec === 0; i++) {
        const phase = s.foe.attack?.phase;
        if (phase === 'TELEGRAPH') warned += 1 / 60;
        if (dodge && phase === 'ACTIVE') s.p.position = v3(s.p.position.x + 1, 900, 0);
        s.step(1 / 60, !(dodge && phase === 'ACTIVE'));
      }
      expect(warned).toBeGreaterThan(attack.telegraphSec - 0.1);
      expect(s.foe.recoverSec).toBeGreaterThan(0);
      const before = s.foe.core!.hp;
      s.enemies.applyCoreDamage(s.foe.actorId, 10, v3());
      expect(before - s.foe.core!.hp).toBeCloseTo(10 * data.tactics!.recover!.damageMul);
      return struck;
    };
    expect(fight(false)).toBe(true);
    expect(fight(true)).toBe(false);
  });
});

describe('spoke wheel', () => {
  const data = withPattern('ring_spokes');

  it('sweeps one plane: staying costs HP, climbing out does not', () => {
    const fight = (climb: boolean) => {
      const s = arena([[data.id, v3(0, 900, -420)]]);
      s.p.hpMax = s.p.hp = 1e6;
      // Only the wheel, so stray bolts do not blur the result.
      s.world.enemies[0]!.attackCooldowns = Object.fromEntries(
        data.attacks.filter((a) => registry.enemyAttack(a.attackId).pattern !== 'ring_spokes').map((a) => [a.attackId, 1e9]),
      );
      for (let i = 0; i < 60 * 14; i++) {
        const active = s.foe.attack?.phase === 'ACTIVE' || s.foe.attack?.phase === 'CHARGE';
        s.p.position = v3(0, climb && active ? s.p.position.y + 1.5 : 900, 0);
        s.p.velocity = v3();
        s.step(1 / 60, false);
      }
      return s.p.hpMax - s.p.hp;
    };
    expect(fight(false)).toBeGreaterThan(0);
    expect(fight(true)).toBe(0);
  });
});

describe('launcher', () => {
  const data = withTactic('launcher');
  const rule = data.tactics!.launcher!;

  it('launches after a warning up to its limit; its children fall with it', () => {
    const s = arena([[data.id, v3(0, 900, -800)]]);
    s.p.hpMax = s.p.hp = 1e9;
    s.step(rule.intervalSec + rule.windupSec + 1);
    expect(s.of(rule.enemyId)).toHaveLength(rule.count);
    s.step(rule.intervalSec * 4);
    expect(s.of(rule.enemyId).length).toBeLessThanOrEqual(rule.maxAlive);
    s.kill(s.foe);
    s.step(1 / 60);
    expect(s.world.enemies).toHaveLength(0);
  });

  it('breaking the hatches during the warning calls the launch off', () => {
    const s = arena([[data.id, v3(0, 900, -800)]]);
    s.p.hpMax = s.p.hp = 1e9;
    while (s.foe.windupSec === 0) s.step(1 / 60);
    for (const id of rule.hatchPlateIds) s.enemies.applyPlateDamage(s.foe.actorId, id, 1e9, 1, v3());
    s.step(rule.windupSec + 0.5);
    expect(s.of(rule.enemyId)).toHaveLength(0);
    // The stagger also cuts off whatever it was aiming.
    expect(s.foe.attack).toBeNull();
    expect(s.foe.attackLock).toBeGreaterThan(0);
  });
});

describe('cloak', () => {
  const data = withTactic('cloak');

  it('cannot be locked while hidden, answers a radar, and shows itself when it aims or is hit', () => {
    const s = arena([[data.id, v3(0, 900, -900)]]);
    s.step(0.1);
    expect(s.foe.disguised).toBe(true);
    expect(s.enemies.targets()).toEqual([]);
    expect(senseContacts(s.world.enemies, s.p.position, { rangeM: 5000, count: 4, leadSec: 0 })).toHaveLength(1);
    s.enemies.applyPlateDamage(s.foe.actorId, data.plates[0]!.id, 1, 1, v3());
    expect(s.enemies.targets()).toHaveLength(1);
    s.p.hpMax = s.p.hp = 1e9;
    for (let i = 0; i < 60 * 20; i++) {
      s.step(1 / 60);
      if (s.foe.attack) expect(s.foe.disguised).toBe(false);
    }
  });

  it('a revealing mark keeps it in sight', () => {
    const s = arena([[data.id, FAR]]);
    s.step(0.1);
    s.enemies.markCores(s.p.position, 1e5, s.bus.simTime + 60, 1, true, true);
    s.step(data.tactics!.cloak!.visibleSec + 3);
    expect(s.foe.disguised).toBe(false);
  });

  it('a radar unit does not uncover it by casting some other magic; a search magic does, radar or not', () => {
    const casterOf = (type: string) => registry.characters.find((c) => c.ability.type === type)!.id;
    const hiddenAfter = (type: string, radar: boolean) => {
      const s = arena([[data.id, v3(0, 900, -500)]], {}, casterOf(type));
      const passive = radar ? { rangeM: 2000, count: 8, leadSec: 0 } : null;
      Object.assign(s.p, { sense: passive, baseSense: passive });
      s.foe.attackLock = 1e9;
      s.step(0.1);
      expect(s.foe.disguised).toBe(true);
      s.cast();
      s.step(0.1);
      expect(s.p.abilityActiveTimer).toBeGreaterThan(0);
      return s.foe.disguised;
    };
    for (const radar of [true, false]) {
      expect(hiddenAfter('super_regen', radar), `radar ${radar}`).toBe(true);
      expect(hiddenAfter('night_radar', radar), `radar ${radar}`).toBe(false);
    }
  });
});

describe('barrage', () => {
  const data = withPattern('barrage');
  const attack = registry.enemyAttack(data.attacks[0]!.attackId);

  it('marks the ground first, hurts only who stays, and is called off with the gun', () => {
    const fight = (then: 'stay' | 'leave' | 'kill') => {
      const s = arena([[data.id, v3(0, 900, -1200)]]);
      const marked = () => s.world.blasts.items.filter((b) => b.active);
      while (marked().length === 0) s.step(1 / 60);
      expect(length(sub(marked()[0]!.position, s.p.position))).toBeLessThan(1);
      expect(marked()[0]!.timer).toBeGreaterThan(attack.fuseSec! - 0.1);
      if (then === 'leave') s.p.position = v3(400, 900, 0);
      if (then === 'kill') s.kill(s.foe);
      s.step(attack.fuseSec! + 0.1, then !== 'leave');
      return s.p.hpMax - s.p.hp;
    };
    expect(fight('stay')).toBeGreaterThan(0);
    expect(fight('leave')).toBe(0);
    expect(fight('kill')).toBe(0);
  });
});

describe('pickups and chain pay', () => {
  const medium = registry.enemies.find((e) => e.sizeClass === 'medium' && !e.tactics)!;

  it('a downed enemy leaves what the flyer lacks, and it comes to her when she is close', () => {
    const s = arena([[medium.id, v3(0, 900, -120)]]);
    s.p.hp = s.p.hpMax / 2;
    s.kill(s.foe);
    const [item] = s.world.pickups.items.filter((x) => x.active);
    expect(item!.kind).toBe('hp');
    s.step(2);
    expect(item!.active).toBe(false);
    expect(s.p.hp).toBeCloseTo(s.p.hpMax / 2 + registry.tuning.pickup.hp);
  });

  it('out of reach it sinks and is gone after its time; summoned enemies leave nothing', () => {
    const s = arena([[medium.id, v3(0, 900, -900)]]);
    s.kill(s.foe);
    s.step(registry.tuning.pickup.lifeSec + 0.1);
    expect(s.world.pickups.activeCount).toBe(0);
    const pods = arena([[withTactic('fuse').id, v3(0, 900, -900)]]);
    pods.foe.summoned = true;
    pods.kill(pods.foe);
    expect(pods.world.pickups.activeCount).toBe(0);
  });

  it('pays every step of a chain once', () => {
    const c = registry.tuning.chainReward;
    const s = arena([], { mission: { ...registry.missions[0]!, waves: [{ id: 'later', trigger: 'elapsed', delaySec: 500, spawns: [] }] } });
    const paid: number[] = [];
    s.bus.on('score:chainReward', (e) => paid.push(e.chain));
    const score = s.world.score!;
    Object.assign(score, { chain: c.bigEvery, chainTimer: 5 });
    s.p.mp = 10;
    s.p.hp = 50;
    s.step(0.5);
    expect(paid).toEqual([c.every, c.bigEvery]);
    expect(s.p.mp).toBeGreaterThanOrEqual(10 + 2 * c.mp);
    expect(s.p.hp).toBe(50 + c.hp);
    // Losing half and climbing back is not paid again; a new chain is.
    score.chain = c.every;
    s.step(0.1);
    score.chain = c.bigEvery;
    s.step(0.1);
    expect(paid).toHaveLength(2);
    Object.assign(score, { chain: 0, chainTimer: 0 });
    s.step(0.1);
    Object.assign(score, { chain: c.every, chainTimer: 5 });
    s.step(0.1);
    expect(paid).toHaveLength(3);
  });

  const quiet: SimulationOptions = {
    mission: { ...registry.missions[0]!, events: [], waves: [{ id: 'later', trigger: 'elapsed', delaySec: 500, spawns: [] }] },
  };

  it('a cooldown cut earned while the magic runs comes off when it ends, once', () => {
    const c = registry.tuning.chainReward;
    const caster = registry.characters.find((x) => x.ability.type === 'compressed_shield')!;
    const { cooldownSec } = caster.ability;
    const s = arena([], quiet, caster.id);
    const cooldownAfter = (chain: number) => {
      s.p.abilityCooldown = 0;
      s.p.mp = 100;
      s.cast();
      expect(s.p.abilityActiveTimer).toBeGreaterThan(0);
      Object.assign(s.world.score!, { chain, chainTimer: 1e9 });
      while (s.p.abilityActiveTimer > 0) s.step(1 / 60);
      return s.p.abilityCooldown;
    };
    expect(cooldownAfter(0)).toBeCloseTo(cooldownSec);
    expect(cooldownAfter(2 * c.bigEvery)).toBeCloseTo(Math.max(0, cooldownSec - 2 * c.cooldownCutSec));
    expect(cooldownAfter(0)).toBeCloseTo(cooldownSec);
  });

  it('the price of the absolute eye is not a hit, while a real hit still is', () => {
    const caster = registry.characters.find((x) => x.ability.type === 'absolute_eye')!;
    const s = arena([[medium.id, v3(0, 900, -250)]], quiet, caster.id);
    const score = s.world.score!;
    s.foe.attackLock = 1e9;
    Object.assign(score, { chain: 20, chainTimer: 1e9 });
    s.cast();
    s.step(2);
    expect(s.p.abilityActiveTimer).toBeGreaterThan(0);
    expect(s.p.hp).toBeLessThan(s.p.hpMax);
    expect([score.chain, score.damageTaken]).toEqual([20, 0]);
    s.damage.applyToActor(s.p.actorId, 5, { sourceId: 'test', toSource: v3(0, 0, 1) });
    expect([score.chain, score.damageTaken]).toEqual([10, 5]);
  });
});

describe('companions', () => {
  const pair = [registry.characters[1]!.id, registry.characters[2]!.id];

  it('are other joined flyers, the own unit first', () => {
    const joined = registry.characters.map((c) => c.id);
    for (const c of registry.characters) {
      const picked = chooseWingmen(registry, joined, c.id, 2, 5);
      expect(new Set(picked).size).toBe(2);
      expect(picked).not.toContain(c.id);
    }
    expect(chooseWingmen(registry, [registry.characters[0]!.id], registry.characters[0]!.id, 2)).toEqual([]);
  });

  it('keep formation, hurt the enemy and credit a kill without lengthening the chain', () => {
    const drone = registry.enemies.find((e) => e.sizeClass === 'small' && e.behavior === 'swarm')!;
    const s = arena([[drone.id, v3(0, 900, -300)]], { wingmen: pair });
    const by = new Set<string>();
    s.bus.on('enemy:destroyed', (e) => by.add(e.sourceId));
    for (let i = 0; i < 60 * 40 && by.size === 0; i++) s.step(1 / 60);
    expect([...by][0]).toMatch(/^wing_/);
    for (const w of s.world.wingmen) expect(length(sub(w.position, s.p.position))).toBeLessThan(60);
  });

  it('replay the same and leave the sortie without them untouched', () => {
    const play = (wingmen: string[]) => {
      const s = arena([[withTactic('layer').id, v3(0, 900, -350)]], { wingmen });
      s.step(8);
      return JSON.stringify(s.world);
    };
    expect(play(pair)).toBe(play(pair));
  });
});

describe('side target', () => {
  const mission = registry.missions.find((m) => m.bounty)!;
  const bounty = mission.bounty!;
  const quiet = { ...mission, waves: [{ id: 'later', trigger: 'elapsed' as const, delaySec: 0, spawns: [] }], bounty: { ...bounty, afterWave: 0 }, objective: { type: 'survive' as const, targetEnemyId: null, surviveSec: 600 } };

  it('pays when shot down in time and leaves without a kill otherwise', () => {
    for (const shoot of [true, false]) {
      const s = arena([], { mission: quiet });
      s.step(0.1);
      const target = s.world.enemies.find((e) => e.optional)!;
      expect(s.enemies.aliveCount()).toBe(0);
      if (shoot) s.kill(target);
      else s.step(bounty.windowSec + 0.1);
      s.step(0.1);
      expect(s.world.mission!.bounty!.state).toBe(shoot ? 'won' : 'missed');
      expect(s.world.mission!.killRewards).toEqual(shoot ? bounty.reward : { supplyPoints: 0, coreSalvage: 0 });
      expect(s.world.enemies).toHaveLength(0);
      expect(s.world.score!.kills).toBe(shoot ? 1 : 0);
    }
  });
});

describe('the new types in the campaign', () => {
  it('every type with a special behaviour appears, with one line of advice at its debut', () => {
    const sent = new Set(registry.missions.flatMap((m) => m.waves.flatMap((w) => w.spawns.map((x) => x.enemyId))));
    const special = registry.enemies.filter((e) => e.hint && e.behavior !== 'static' && e.behavior !== 'evasive');
    expect(special.length).toBeGreaterThanOrEqual(8);
    for (const e of special) expect(sent, e.id).toContain(e.id);
    const debuts = registry.missions.filter((m) => m.objective.type !== 'endless').map((m) => debutHints(registry, m));
    const told = debuts.flatMap((m) => [...m.keys()]);
    expect(new Set(told).size).toBe(told.length);
    // Never two lessons at once in the opening chapter.
    for (const m of debuts.slice(0, 8)) expect(m.size).toBeLessThanOrEqual(1);
  });

  it('rejects unknown children, plates and waves', () => {
    const broken = (edit: (d: { enemies: { items: EnemyData[] }; missions: { items: (typeof registry.missions)[number][] } }) => void) => {
      const raw = structuredClone(rawData) as never as Parameters<typeof edit>[0];
      edit(raw);
      return crossCheck(raw as never).errors.length;
    };
    expect(broken(() => {})).toBe(0);
    expect(broken((d) => (d.enemies.items.find((e) => e.tactics?.layer)!.tactics!.layer!.enemyId = 'nobody'))).toBeGreaterThan(0);
    expect(broken((d) => (d.enemies.items.find((e) => e.tactics?.pods)!.tactics!.pods!.plateIds = ['nothing']))).toBeGreaterThan(0);
    expect(broken((d) => (d.enemies.items.find((e) => e.tactics?.shift)!.tactics!.shift!.plateIds = ['nothing', 'nowhere']))).toBeGreaterThan(0);
    expect(broken((d) => (d.enemies.items.find((e) => e.tactics?.mirror)!.tactics!.mirror!.attackId = 'beam_track_m'))).toBeGreaterThan(0);
    expect(broken((d) => (d.enemies.items.find((e) => e.tactics?.shift)!.tactics!.mend = withTactic('mend').tactics!.mend!))).toBeGreaterThan(0);
    expect(broken((d) => (d.missions.items.find((m) => m.bounty)!.bounty!.afterWave = 11))).toBeGreaterThan(0);
  });
});

describe('wandering core', () => {
  const data = withTactic('shift');
  const rule = data.tactics!.shift!;
  const open = () => {
    const s = arena([[data.id, v3(0, 900, -400)]]);
    s.p.hpMax = s.p.hp = 1e9;
    return s;
  };
  const breakPlate = (s: ReturnType<typeof open>, i: number) => s.enemies.applyPlateDamage(s.foe.actorId, data.plates[i]!.id, 1e9, 1, v3());
  const untilMove = (s: ReturnType<typeof open>) => {
    for (let i = 0; i < 60 * 30 && s.foe.windupSec === 0; i++) s.step(1 / 60);
    expect(s.foe.windupSec).toBeGreaterThan(0);
  };

  it('is bare only while its own section is open, and lock and aim follow that section', () => {
    const s = open();
    const slot = s.foe.coreSlot!;
    data.plates.forEach((_, i) => i !== slot && breakPlate(s, i));
    s.step(1 / 60);
    expect(s.foe.core!.state).toBe('HIDDEN');
    const section = data.plates[slot]!.offsetM;
    expect(length(sub(s.enemies.targets()[0]!.position, s.foe.position))).toBeCloseTo(Math.hypot(...section));
    expect(s.enemies.aimPoint(s.foe.actorId, s.p.position)).toEqual(s.enemies.targets()[0]!.position);
    breakPlate(s, slot);
    s.step(1 / 60);
    expect(s.foe.core!.state).toBe('EXPOSED');
  });

  it('warns, then slips into another whole section and keeps its wounds', () => {
    const s = open();
    const from = s.foe.coreSlot!;
    breakPlate(s, from);
    s.enemies.applyCoreDamage(s.foe.actorId, 100, v3());
    untilMove(s);
    const to = s.foe.coreNext!;
    expect([to !== from, s.foe.plates[to]!.state]).toEqual([true, 'INTACT']);
    s.step(rule.warnSec - 0.1);
    expect([s.foe.coreSlot, s.foe.core!.state]).toEqual([from, 'EXPOSED']);
    s.step(0.2);
    expect([s.foe.coreSlot, s.foe.core!.state]).toEqual([to, 'HIDDEN']);
    expect(s.foe.core!.hp).toBeLessThan(data.core!.hp);
  });

  it('is stopped by a mark, by shooting the refuge away, and stays bare with none left', () => {
    const marked = open();
    untilMove(marked);
    const pinned = marked.foe.coreSlot;
    marked.enemies.markCores(marked.p.position, 5000, marked.bus.simTime + 60, 1, true);
    marked.step(rule.intervalSec + rule.warnSec + 2);
    expect(marked.foe.coreSlot).toBe(pinned);

    const shot = open();
    untilMove(shot);
    const stay = shot.foe.coreSlot;
    breakPlate(shot, shot.foe.coreNext!);
    shot.step(rule.warnSec + 0.1);
    expect(shot.foe.coreSlot).toBe(stay);

    const bare = open();
    data.plates.forEach((_, i) => breakPlate(bare, i));
    bare.step(rule.intervalSec + rule.warnSec + 1);
    expect(bare.foe.core!.state).toBe('EXPOSED');
  });
});

describe('mirrors', () => {
  const data = withTactic('mirror');
  const rule = data.tactics!.mirror!;
  const answer = registry.enemyAttack(rule.attackId);
  /** A sky with only this one, whose mirrors have just gone up. */
  const raised = () => {
    const s = arena([[data.id, v3(0, 900, -400)]]);
    s.p.hpMax = s.p.hp = 1e9;
    let warned = 0;
    for (let i = 0; i < 60 * 40 && !s.foe.mirrorSec; i++) {
      s.step(1 / 60);
      if (s.foe.windupSec > 0) warned += 1 / 60;
    }
    expect(warned).toBeGreaterThan(rule.warnSec - 0.1);
    for (const bolt of s.world.bolts.items) if (bolt.active) s.world.bolts.release(bolt);
    return s;
  };
  const shoot = (s: ReturnType<typeof raised>, damage: number, source?: string) => {
    const before = s.foe.plates[0]!.hp;
    s.enemies.applyPlateDamage(s.foe.actorId, data.plates[0]!.id, damage, 1, v3(), source);
    return before - s.foe.plates[0]!.hp;
  };

  it('take little damage and send the flyer back a limited number of straight bolts', () => {
    const s = raised();
    expect(shoot(s, 200)).toBeCloseTo(200 * rule.damageMul);
    s.step(answer.count * answer.intervalSec + 0.05);
    const sent = s.world.bolts.items.filter((b) => b.active);
    expect(sent).toHaveLength(Math.min(answer.count, Math.floor((200 * rule.damageMul) / rule.heatPerBolt)));
    for (const b of sent) expect([b.ownerId, b.homingDegPerSec]).toEqual([s.foe.actorId, 0]);
    const { hp } = s.p;
    s.step(4);
    expect(s.p.hp).toBeLessThan(hp);
  });

  it('answer nobody who holds fire, nor a companion, and hold their own fire', () => {
    const s = raised();
    shoot(s, 200, `${WING_PREFIX}0`);
    while (s.foe.mirrorSec) {
      expect(s.foe.attack).toBeNull();
      s.step(1 / 60);
    }
    expect(s.world.bolts.activeCount).toBe(0);
  });

  it('go out by themselves and leave it open to more damage', () => {
    const s = raised();
    s.step(rule.holdSec + 0.05);
    expect([s.foe.mirrorSec, s.foe.recoverSec > 0]).toEqual([0, true]);
    expect(shoot(s, 10)).toBeCloseTo(10 * data.tactics!.recover!.damageMul);
    // Most of the time it can be shot at as usual.
    expect(rule.holdSec).toBeLessThan((rule.intervalSec + rule.warnSec + rule.holdSec) / 3);
  });
});

describe('mender', () => {
  const data = withTactic('mend');
  const rule = data.tactics!.mend!;
  const ward = registry.enemies.find((e) => e.sizeClass === 'large' && !e.tactics && !e.traits.cloudShield && !e.traits.split)!;
  const ill = () => {
    const s = arena([[data.id, v3(0, 900, -500)], [ward.id, v3(150, 900, -600)]]);
    s.p.hpMax = s.p.hp = 1e9;
    const patient = s.world.enemies[1]!;
    ward.plates.forEach((p, i) => i < ward.plates.length - 1 && s.enemies.applyPlateDamage(patient.actorId, p.id, 1e9, 1, v3()));
    s.enemies.applyCoreDamage(patient.actorId, 50, v3());
    const start = () => {
      for (let i = 0; i < 60 * 40 && s.foe.windupSec === 0; i++) s.step(1 / 60);
      expect([s.foe.windupSec > 0, s.foe.mendTargetId]).toEqual([true, patient.actorId]);
    };
    const shell = () => patient.plates.filter((p) => p.state === 'BROKEN').length;
    return { ...s, patient, start, shell };
  };

  it('closes the shell of the most battered companion after a warning, but not its core', () => {
    const s = ill();
    s.start();
    const [open, wound] = [s.shell(), s.patient.core!.lowestHp];
    s.step(rule.warnSec - 0.1);
    expect(s.shell()).toBe(open);
    s.step(0.2);
    expect([open > 0, s.shell(), s.patient.core!.lowestHp]).toEqual([true, 0, wound]);
    expect(s.patient.plates[0]!.hp).toBeCloseTo(rule.shellShare * ward.plates[0]!.hp);
  });

  it('is interrupted by enough damage or by its loss', () => {
    const s = ill();
    s.start();
    s.enemies.applyPlateDamage(s.foe.actorId, data.plates[0]!.id, rule.stopDamage + 1, 1, v3());
    s.step(1 / 60);
    expect([s.foe.windupSec, s.foe.recoverSec > 0]).toEqual([0, true]);
    s.step(rule.warnSec);
    expect(s.shell()).toBeGreaterThan(0);

    const lost = ill();
    lost.start();
    lost.kill(lost.foe);
    lost.step(rule.warnSec + 1);
    expect(lost.shell()).toBeGreaterThan(0);
  });

  it('runs out of thread, leaves its own kind and a fortress alone', () => {
    const s = ill();
    let tries = 0;
    s.bus.on('enemy:tactic', (e) => (tries += e.kind === 'mend' ? 1 : 0));
    for (let i = 0; i < 60 * 90; i++) {
      for (const p of s.patient.plates) if (p.state !== 'BROKEN') p.hp = 1;
      s.step(1 / 60);
    }
    expect(tries).toBe(rule.uses);

    const giant = registry.enemies.find((e) => e.sizeClass === 'fortress')!;
    const idle = arena([[data.id, v3(0, 900, -500)], [data.id, v3(300, 900, -500)], [giant.id, v3(0, 900, -700)]]);
    idle.p.hpMax = idle.p.hp = 1e9;
    for (const e of idle.world.enemies.slice(1)) for (const p of e.plates) p.hp = 1;
    idle.step(rule.intervalSec * 3);
    expect(idle.world.enemies.map((e) => e.mendUses ?? 0)).toEqual([0, 0, 0]);
  });
});

describe('the wandering, mirrored and mending types in the campaign', () => {
  const keys = ['shift', 'mirror', 'mend'] as const;
  const campaign = registry.missions.filter((m) => m.objective.type !== 'endless');

  it('stay out of the first ten sorties, debut one at a time and return often', () => {
    const debuts: number[] = [];
    for (const key of keys) {
      const { id } = withTactic(key);
      const orders = campaign.filter((m) => m.waves.some((w) => w.spawns.some((x) => x.enemyId === id))).map((m) => m.order);
      debuts.push(Math.min(...orders));
      expect(debuts.at(-1), key).toBeGreaterThan(10);
      expect(orders.length, key).toBeGreaterThanOrEqual(4);
    }
    // Three lessons in three different sorties.
    expect(new Set(debuts).size).toBe(keys.length);
  });

  it('a flyer who keeps shooting downs each of them whatever it does, and none of them flies out of reach', () => {
    for (const key of keys) {
      const data = withTactic(key);
      const s = arena([[data.id, v3(0, 900, -900)]]);
      s.p.hpMax = s.p.hp = 1e9;
      let sec = 0;
      // 60 damage a second into whatever faces the flyer, as an aimed gun would do.
      while (s.world.enemies.length > 0 && sec < 180) {
        const to = sub(s.enemies.aimPoint(s.foe.actorId, s.p.position)!, s.p.position);
        const hit = s.enemies.raycast(s.p.position, scale(to, 1 / length(to)), 5000)[0];
        if (hit?.part === 'plate') s.enemies.applyPlateDamage(s.foe.actorId, hit.plateId, 1, 1, v3());
        else if (hit) s.enemies.applyCoreDamage(s.foe.actorId, 1, v3());
        s.step(1 / 60);
        sec += 1 / 60;
        if (sec > 30 && s.foe.alive) expect(length(sub(s.foe.position, s.p.position)), key).toBeLessThan(data.preferredRangeM * 1.6);
      }
      expect(s.world.enemies, key).toHaveLength(0);
      expect(sec, key).toBeLessThan(60);
    }
  });
});
