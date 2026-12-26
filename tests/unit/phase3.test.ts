/** Phase 3 checkpoints (05 §5.6), driven through the simulation step wherever possible. */
import { describe, expect, it, vi } from 'vitest';
import { characterQuery, nextSecondaryQuery, selectionFromQuery, sortieErrors } from '../../src/app/loadout';
import { createSimulation, type Simulation, type Spawn } from '../../src/app/simulation';
import { leadPoint } from '../../src/combat/lock';
import { EventBus, type EventType, type GameEvent } from '../../src/core/eventBus';
import { add, length, normalize, quatLookAt, rotate, scale, sub, v3, type Vec3 } from '../../src/core/math';
import type { InputSnapshot, Loadout } from '../../src/core/types';
import { rawData } from '../../src/data/bundled';
import { createRegistry, type Registry } from '../../src/data/registry';
import type { RawData } from '../../src/data/schemaCheck';
import { coreVisible } from '../../src/enemy/hitbox';
import { InputDevices } from '../../src/input/devices';
import { buildSnapshot, PAD } from '../../src/input/mapping';
import { NO_INSETS, TouchControls, touchLayout } from '../../src/input/touch';
import { enemyLineY, pauseLayout, touchHud, type Rect } from '../../src/ui/hud/layout';
import { input, registry } from './helpers';

const DT = 1 / 60;
const HEALER = 'miyafuji_yoshika';
const SWORD = 'sakamoto_mio';
const SNIPER = 'lynette_bishop';

interface Setup {
  character: string;
  loadout?: Partial<Loadout>;
  spawns?: Spawn[];
  from?: Registry;
}

function make({ character, loadout = {}, spawns = [], from = registry }: Setup) {
  const bus = new EventBus();
  const selection = { characterId: character, loadout: { ...from.character(character).defaultLoadout, ...loadout } };
  const simulation = createSimulation(from, selection, bus, { spawns });
  const seen: { type: EventType; e: Record<string, unknown> }[] = [];
  const types: EventType[] = [
    'ability:activated',
    'ability:ended',
    'ability:rejected',
    'weapon:ammoFallback',
    'weapon:fired',
    'melee:swung',
    'melee:boltsCleared',
    'enemy:plateHit',
    'enemy:coreHit',
    'magic:exhausted',
    'combat:actorHealed',
  ];
  for (const type of types) bus.on(type, (e: GameEvent<typeof type>) => seen.push({ type, e: e as never }));
  const of = (type: EventType) => seen.filter((s) => s.type === type).map((s) => s.e);
  return { ...simulation, bus, of };
}

type Sim = ReturnType<typeof make>;
const run = (s: Simulation, steps: number, patch: Partial<InputSnapshot> = {}) => {
  for (let i = 0; i < steps; i++) s.step(input(patch));
};
const press = (s: Simulation) => s.step(input({ abilityPressed: true }));

const byBehavior = (behavior: string) => registry.enemies.find((e) => e.behavior === behavior)!.id;
const FIGHTER = byBehavior('strafe_pass');
const FORTRESS = byBehavior('fortress');
const at = (enemyId: string, position: Vec3): Spawn => ({ enemyId, position });

/** Places the player facing a point. */
function aim(s: Sim, from: Vec3, to: Vec3): void {
  const p = s.world.player;
  p.position = from;
  p.velocity = v3();
  p.orientation = s.world.look.orientation = quatLookAt(sub(to, from));
}

/** Freezes the first enemy and puts the player in front of one of its plates. */
function faceFortressPlate(s: Sim) {
  const enemy = s.world.enemies[0]!;
  const data = registry.enemy(enemy.defId);
  const outer = data.plates.find((p) => p.armorValue === 36)!;
  const local = v3(...outer.offsetM);
  const centre = add(enemy.position, rotate(enemy.orientation, local));
  // Stand 6 m off the face that points away from the middle of the enemy.
  const axis = outer.offsetM.map(Math.abs).indexOf(Math.max(...outer.offsetM.map(Math.abs)));
  const normal = [0, 0, 0];
  normal[axis] = Math.sign(outer.offsetM[axis]!);
  const out = rotate(enemy.orientation, v3(...(normal as [number, number, number])));
  aim(s, add(centre, scale(out, outer.sizeM[axis]! / 2 + 6)), centre);
  return { enemy, data, outer };
}

function openSector(s: Sim, sector: string): void {
  const enemy = s.world.enemies[0]!;
  registry.enemy(enemy.defId).plates.forEach((plate, i) => {
    if (plate.sector === sector) Object.assign(enemy.plates[i]!, { state: 'BROKEN', hp: 0, timer: 999 });
  });
}

describe('melee (02 §2.10)', () => {
  it('DM-10: a swing does 400 to AV 36 plating', () => {
    const s = make({ character: SWORD, loadout: { secondaryWeaponId: 'reppumaru' }, spawns: [at(FORTRESS, v3(0, 600, -700))] });
    faceFortressPlate(s);
    run(s, 1, { fireSecondary: true });
    expect(s.of('melee:swung')).toHaveLength(1);
    expect(s.of('enemy:plateHit').map((e) => e['damage'])).toEqual([400]);
  });

  /** Player right beside the exposed core, inside an opened sector. */
  function besideCore(s: Sim) {
    const enemy = s.world.enemies[0]!;
    const data = registry.enemy(enemy.defId);
    for (const sector of new Set(data.plates.map((p) => p.sector))) openSector(s, sector);
    const core = add(enemy.position, rotate(enemy.orientation, v3(...data.core!.offsetM)));
    aim(s, add(core, v3(0, 0, data.core!.diameterM / 2 + 3)), core);
    return enemy;
  }

  it('DM-10 / DM-11: 480 to an exposed core, times 1.2 when marked', () => {
    const s = make({ character: SWORD, loadout: { secondaryWeaponId: 'reppumaru' }, spawns: [at(FORTRESS, v3(0, 600, -700))] });
    besideCore(s);
    run(s, 1, { fireSecondary: true });
    expect(s.of('enemy:coreHit').at(-1)!['damage']).toBeCloseTo(480);
    press(s);
    run(s, 40);
    besideCore(s);
    run(s, 1, { fireSecondary: true });
    expect(s.of('enemy:coreHit').at(-1)!['damage']).toBeCloseTo(576);
  });

  it('DM-11: a marked core takes 422.4 from an anti-tank round', () => {
    const s = make({ character: SWORD, loadout: { mainWeaponId: 'type99_2_2_kai' }, spawns: [at(FIGHTER, v3(0, 600, -300))] });
    press(s);
    const enemy = s.world.enemies[0]!;
    expect(enemy.core!.markMul).toBe(1.2);
    for (const sector of new Set(registry.enemy(enemy.defId).plates.map((p) => p.sector))) openSector(s, sector);
    // The round goes through the same projectile path as the weapons.
    const boys = registry.weapon('boys_at_rifle').ranged!;
    const p = s.world.projectiles.acquire();
    const from = add(enemy.position, v3(0, 0, 50));
    Object.assign(p, {
      position: from,
      velocity: scale(normalize(sub(enemy.position, from)), boys.muzzleVelocityMps),
      traveledM: 0,
      damage: boys.damage,
      effectiveRangeM: boys.effectiveRangeM,
      maxRangeM: boys.maxRangeM,
      ap: boys.ap,
      armorMul: 1,
      coreMul: boys.coreMul,
      phi: 1,
      platesPassed: 0,
      seen: [],
    });
    run(s, 6);
    expect(s.of('enemy:coreHit').map((e) => e['damage'])[0]).toBeCloseTo(422.4);
  });

  it('ten swings empty the sword user and exhaust on the tenth', () => {
    const s = make({ character: SWORD, loadout: { secondaryWeaponId: 'reppumaru' } });
    for (let i = 0; i < 400 && s.of('magic:exhausted').length === 0; i++) run(s, 1, { fireSecondary: true });
    expect(s.of('melee:swung')).toHaveLength(10);
    expect(s.of('magic:exhausted')).toHaveLength(1);
    expect(s.world.player.mp).toBeLessThan(1);
    run(s, 60, { fireSecondary: true });
    expect(s.of('melee:swung')).toHaveLength(10);
  });

  function bolt(s: Sim, distance: number): void {
    const b = s.world.bolts.acquire();
    Object.assign(b, {
      ownerId: 'x',
      position: add(s.world.player.position, v3(distance, 0, 0)),
      velocity: v3(),
      traveledM: 0,
      rangeM: 1000,
      damage: 1,
      radiusM: 0.1,
      fadeSec: 0,
    });
  }

  it.each([
    ['reppumaru', 1],
    ['fuso_gunto', 2],
  ])('%s leaves %i of two bolts at 14 m and 17 m', (secondaryWeaponId, left) => {
    const s = make({ character: SWORD, loadout: { secondaryWeaponId } });
    bolt(s, 14);
    bolt(s, 17);
    run(s, 1, { fireSecondary: true });
    expect(s.world.bolts.activeCount).toBe(left);
  });

  it('cuts a beam at the player for beamCutSec', () => {
    const s = make({ character: SWORD, loadout: { secondaryWeaponId: 'reppumaru' }, spawns: [at(FIGHTER, v3(0, 600, -400))] });
    const enemy = s.world.enemies[0]!;
    const attack = registry.enemy(enemy.defId).attacks.find((a) => registry.enemyAttack(a.attackId).kind === 'beam')!;
    const origin = v3(0, 600, -100);
    // A beam that is already firing straight at the player.
    enemy.attack = {
      instanceId: 99,
      attackId: attack.attackId,
      phase: 'ACTIVE',
      timer: 2,
      axis: v3(0, 0, 1),
      emitterOffsetM: rotate({ ...enemy.orientation, x: -enemy.orientation.x, y: -enemy.orientation.y, z: -enemy.orientation.z }, sub(origin, enemy.position)),
      up: v3(0, 1, 0),
      angleDeg: 0,
      spinSign: 1,
      shotsFired: 0,
      cutSec: 0,
      cutBeams: [],
      beams: [],
    };
    run(s, 1);
    const hurt = s.world.player.hp;
    expect(hurt).toBeLessThan(s.world.player.hpMax);
    aim(s, s.world.player.position, add(s.world.player.position, v3(0, 0, -10)));
    run(s, 1, { fireSecondary: true });
    const afterCut = s.world.player.hp;
    run(s, 20);
    expect(s.world.player.hp).toBe(afterCut);
    run(s, 30);
    expect(s.world.player.hp).toBeLessThan(afterCut);
  });

  it('dashes to 80% of the reach before swinging at a locked target', () => {
    const s = make({ character: SWORD, loadout: { secondaryWeaponId: 'reppumaru' }, spawns: [at(FIGHTER, v3(0, 600, -45))] });
    run(s, 1, { lockPressed: true });
    expect(s.world.player.lockTargetId).toBe(s.world.enemies[0]!.actorId);
    const before = s.world.player.position;
    run(s, 1, { fireSecondary: true });
    expect(s.world.player.lunge).not.toBeNull();
    expect(s.of('melee:swung')).toHaveLength(0);
    run(s, 30);
    expect(s.of('melee:swung')).toHaveLength(1);
    expect(length(sub(s.world.player.position, before))).toBeGreaterThan(10);
    expect(s.of('enemy:plateHit').length).toBeGreaterThan(0);
  });
});

describe('inherent magic (02 §2.8)', () => {
  it.each([
    ['state', HEALER, (s: Sim) => (s.world.player.exhausted = true), {}],
    ['cooldown', HEALER, (s: Sim) => (s.world.player.abilityCooldown = 5), {}],
    ['mp', HEALER, (s: Sim) => (s.world.player.mp = 10), {}],
    ['weapon', SNIPER, () => undefined, { mainWeaponId: 'type99_2_2_kai' }],
    ['state', SWORD, () => undefined, {}],
  ])('refuses with "%s" (%s) without spending MP', (reason, character, block, loadout) => {
    const s = make({ character, loadout });
    block(s);
    const mp = s.world.player.mp;
    press(s);
    expect(s.of('ability:rejected').map((e) => e['reason'])).toEqual([reason]);
    expect(s.of('ability:activated')).toHaveLength(0);
    expect(s.world.player.mp).toBeGreaterThanOrEqual(mp);
  });

  it('heals and strengthens the shield, then cools down from the end of the effect', () => {
    const s = make({ character: HEALER });
    s.world.player.hp = 20;
    press(s);
    expect(s.world.player.mp).toBeCloseTo(160 - 45);
    run(s, 241);
    expect(s.world.player.hp).toBeCloseTo(20 + 48, 1);
    expect(s.of('ability:ended')).toHaveLength(1);
    expect(s.world.player.abilityCooldown).toBeGreaterThan(19.9);
  });

  it('shield block cost is divided by M_shield only while the effect runs', () => {
    const cost = (cast: boolean) => {
      const s = make({ character: HEALER, spawns: [] });
      let paid = 0;
      s.bus.on('magic:shieldBlocked', (e) => (paid += e.mpCost));
      if (cast) press(s);
      run(s, 20, { shield: true });
      const b = s.world.bolts.acquire();
      const p = s.world.player;
      Object.assign(b, { ownerId: 'x', position: add(p.position, v3(0, 0, -2)), velocity: v3(0, 0, 100), traveledM: 0, rangeM: 100, damage: 20, radiusM: 0.5, fadeSec: 0 });
      run(s, 2, { shield: true });
      return paid;
    };
    expect(cost(false)).toBeGreaterThan(0);
    expect(cost(true)).toBeCloseTo(cost(false) / 1.25);
  });

  it('bullet time: 4 real seconds, 1.4 s of enemy time, 2.8 s of weapon time', () => {
    const s = make({ character: SNIPER, spawns: [at(FIGHTER, v3(0, 600, -900))] });
    run(s, 1, { firePrimary: true });
    run(s, 1, { reloadPressed: true });
    press(s);
    const enemy = s.world.enemies[0]!;
    const age = enemy.age;
    const reload = s.world.player.weapons.main.reloadTimer;
    run(s, 239);
    expect(s.of('ability:ended')).toHaveLength(0);
    expect(s.world.timeScale).toBeCloseTo(0.35);
    run(s, 1);
    expect(s.of('ability:ended')).toHaveLength(1);
    expect(enemy.age - age).toBeCloseTo(1.4, 6);
    expect(reload - s.world.player.weapons.main.reloadTimer).toBeCloseTo(2.8, 6);
    run(s, 1);
    expect(s.world.timeScale).toBe(1);
  });

  it('bullet time does not slow the view', () => {
    const yaw = (cast: boolean) => {
      const s = make({ character: SNIPER });
      if (cast) press(s);
      run(s, 30, { lookDelta: { x: 1, y: 0 } });
      return s.world.look.orientation;
    };
    expect(yaw(true)).toEqual(yaw(false));
  });

  it('exhaustion and defeat end the effect and restore the time scale', () => {
    for (const fail of ['mp', 'hp'] as const) {
      const s = make({ character: SNIPER });
      press(s);
      run(s, 5);
      if (fail === 'mp') s.world.player.exhausted = true;
      else s.world.player.hp = 0;
      run(s, 2);
      expect(s.of('ability:ended')).toHaveLength(1);
      expect(s.world.timeScale).toBe(1);
      expect(s.world.player.abilityActiveTimer).toBe(0);
    }
  });

  it('core_mark reveals a hidden core until it ends', () => {
    const s = make({ character: SWORD, spawns: [at(FIGHTER, v3(0, 600, -600))] });
    const enemy = s.world.enemies[0]!;
    const data = registry.enemy(enemy.defId);
    expect(coreVisible(data, enemy, s.world.simTime)).toBe(false);
    press(s);
    expect(coreVisible(data, enemy, s.world.simTime)).toBe(true);
    run(s, 15 * 60 + 2);
    expect(coreVisible(data, enemy, s.world.simTime)).toBe(false);
  });

  it('a sense-only core stays unseen when exposed, until marked', () => {
    const data = registry.enemy(FIGHTER);
    const sense = { ...data, core: { ...data.core!, detection: 'sense' as const } };
    const s = make({ character: SWORD, spawns: [at(FIGHTER, v3(0, 600, -600))] });
    const enemy = s.world.enemies[0]!;
    enemy.core!.state = 'EXPOSED';
    expect(coreVisible(sense, enemy, 0)).toBe(false);
    press(s);
    expect(coreVisible(sense, enemy, s.world.simTime)).toBe(true);
  });

  it('gives the same result for characters that differ only by id', () => {
    const items = (rawData.characters as { items: { id: string }[] }).items;
    const renamed = createRegistry({
      ...structuredClone(rawData),
      characters: { schemaVersion: 1, items: items.map((c, i) => ({ ...c, id: `twin_${i}_abc` })) },
    } as RawData);
    items.forEach((original, i) => {
      const play = (from: Registry, character: string) => {
        const s = make({ character, from, spawns: [at(FIGHTER, v3(0, 600, -500))] });
        press(s);
        run(s, 120, { firePrimary: true, fireSecondary: true });
        return JSON.stringify(s.world).replaceAll(character, 'ID');
      };
      expect(play(renamed, `twin_${i}_abc`)).toBe(play(registry, original.id));
    });
  });
});

describe('ammunition switching (02 §2.9)', () => {
  it('magic rounds cost MP, need no reload and fall back to ball when MP is short', () => {
    const s = make({ character: SNIPER });
    run(s, 1, { ammoSelect: 'magic' });
    expect(s.world.player.weapons.main.reloadTimer).toBe(0);
    run(s, 1, { firePrimary: true });
    expect(s.of('weapon:fired')[0]!['ammoType']).toBe('magic');
    expect(s.world.player.mp).toBeCloseTo(110 - 6);
    s.world.player.mp = 1;
    run(s, 130);
    s.world.player.mp = 1;
    const rounds = s.world.player.weapons.main.hands[0]!.rounds;
    run(s, 1, { firePrimary: true });
    expect(s.of('weapon:fired')[1]!['ammoType']).toBe('ball');
    expect(s.of('weapon:ammoFallback')).toHaveLength(1);
    expect(s.world.player.weapons.main.hands[0]!.rounds).toBe(rounds - 1);
    const ball = registry.weapon('boys_at_rifle').ranged!;
    const last = s.world.projectiles.items.filter((p) => p.active).at(-1)!;
    expect([last.ap, last.coreMul]).toEqual([ball.ap, ball.coreMul]);
  });

  it('API swaps the magazine, and the cycle input walks the list', () => {
    const s = make({ character: HEALER });
    const w = s.world.player.weapons.main;
    run(s, 1, { ammoCycle: 1 });
    expect([w.ammoType, w.loaded]).toEqual(['api', 'ball']);
    expect(w.reloadTimer).toBeGreaterThan(0);
    run(s, 1, { firePrimary: true });
    expect(s.of('weapon:fired')).toHaveLength(0);
    run(s, 180);
    expect([w.loaded, w.reserveMags]).toEqual(['api', 8]);
    run(s, 1, { ammoCycle: 1 });
    expect(w.ammoType).toBe('magic');
    expect(w.reloadTimer).toBeGreaterThan(0);
    run(s, 180);
    expect(w.loaded).toBe('ball');
    w.reserveMags = 0;
    run(s, 1, { ammoSelect: 'api' });
    expect(w.ammoType).toBe('magic');
  });
});

describe('lock and lead (02 §2.3)', () => {
  it('cycles through targets in the cone and releases a single one', () => {
    const s = make({ character: HEALER, spawns: [at(FIGHTER, v3(0, 600, -600)), at(FIGHTER, v3(80, 600, -600))] });
    const p = s.world.player;
    run(s, 1, { lockPressed: true });
    const first = p.lockTargetId;
    run(s, 1, { lockPressed: true });
    expect(p.lockTargetId).not.toBe(first);
    s.world.enemies.splice(1);
    p.lockTargetId = null;
    run(s, 1, { lockPressed: true });
    run(s, 1, { lockPressed: true });
    expect(p.lockTargetId).toBeNull();
  });

  it('solves the intercept, or nothing when the target outruns the round', () => {
    const point = leadPoint(v3(), v3(0, 0, -100), v3(50, 0, 0), 100)!;
    expect(length(point) / 100).toBeCloseTo((point.x - 0) / 50);
    expect(leadPoint(v3(), v3(0, 0, -100), v3(0, 0, -200), 100)).toBeNull();
  });
});

describe('new actions on all three devices', () => {
  const snap = (raw: Partial<Parameters<typeof buildSnapshot>[0]>) =>
    buildSnapshot(
      { keys: new Set(), pressed: new Set(), mouseDx: 0, mouseDy: 0, pad: null, prevPadButtons: [], ...raw },
      registry.tuning,
      1,
      DT,
    );
  const padWith = (button: number) => ({ axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, (_, i) => i === button) });

  it('keyboard: V, T, 1-3 and Q', () => {
    const s = snap({ pressed: new Set(['KeyV', 'KeyT', 'Digit3', 'KeyQ']) });
    expect([s.abilityPressed, s.lockPressed, s.ammoSelect, s.fireSecondary]).toEqual([true, true, 'magic', true]);
  });

  it('gamepad: d-pad up, R3, d-pad left/right and Y', () => {
    expect(snap({ pad: padWith(PAD.UP) }).abilityPressed).toBe(true);
    expect(snap({ pad: padWith(PAD.R3) }).lockPressed).toBe(true);
    expect(snap({ pad: padWith(PAD.LEFT) }).ammoCycle).toBe(-1);
    expect(snap({ pad: padWith(PAD.RIGHT) }).ammoCycle).toBe(1);
    expect(snap({ pad: padWith(PAD.Y) }).fireSecondary).toBe(true);
  });

  it('touch: ability, ammo and lock buttons', () => {
    const R = registry.tuning.touch.stickRadiusPx;
    const layout = touchLayout(667, 375, NO_INSETS, R);
    const touch = new TouchControls();
    (['ability', 'ammo', 'lock'] as const).forEach((name, i) => touch.down(i, layout.buttons[name].x, layout.buttons[name].y, layout));
    const s = snap({ touch: touch.sample(R) });
    expect([s.abilityPressed, s.ammoCycle, s.lockPressed]).toEqual([true, 1, true]);
  });
});

describe('small screen layout', () => {
  const sizes = [
    [812, 375],
    [667, 375],
  ] as const;
  const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  it.each(sizes)('%i x %i: the enemy lines clear the lock button and the readouts', (w, h) => {
    const y = enemyLineY(true, NO_INSETS);
    const lock = touchLayout(w, h, NO_INSETS, 56).buttons.lock;
    expect(y - 12).toBeGreaterThan(lock.y + lock.r);
    const lines: Rect = { x: w / 4, y: y - 12, w: w / 2, h: 34 };
    for (const c of Object.values(touchLayout(w, h, NO_INSETS, 56).buttons)) {
      expect(overlap(lines, { x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 })).toBe(false);
    }
    expect(touchHud(w, NO_INSETS, 5).left.w).toBeGreaterThan(0);
  });

  it.each([...sizes, [640, 400]] as const)('%i x %i: pause text and chips fit without overlap', (w, h) => {
    for (const lines of [3, 6]) {
      const layout = pauseLayout(w, h, lines, 3);
      const rects = [...layout.characters, layout.secondary];
      for (const r of rects) {
        expect(r.x >= 0 && r.y >= 0 && r.x + r.w <= w && r.y + r.h <= h).toBe(true);
        expect(r.y).toBeGreaterThan(layout.lineY.at(-1)!);
      }
      rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => expect(overlap(a, b)).toBe(false)));
    }
  });
});

describe('switching by URL parameters', () => {
  it('takes the new character with its default loadout and keeps the rest', () => {
    const query = characterQuery('?enemy=none&main=mg42&secondary=reppumaru&dual=1', SNIPER);
    expect(query).toBe(`?enemy=none&character=${SNIPER}`);
    expect(selectionFromQuery(registry, query).loadout).toEqual(registry.character(SNIPER).defaultLoadout);
  });

  it('cycles only secondary weapons that may sortie', () => {
    let query = `?character=${SWORD}`;
    const offered: (string | null)[] = [];
    for (let i = 0; i < 8; i++) {
      query = nextSecondaryQuery(registry, selectionFromQuery(registry, query), query);
      const selection = selectionFromQuery(registry, query);
      expect(sortieErrors(registry, selection)).toEqual([]);
      offered.push(selection.loadout.secondaryWeaponId);
    }
    expect(offered).toContain('reppumaru');
    const sniper = selectionFromQuery(registry, `?character=${SNIPER}`);
    expect(nextSecondaryQuery(registry, sniper, '')).not.toContain('reppumaru');
  });
});

describe('review fixes', () => {
  it('cycling skips an ammunition type that cannot be loaded', () => {
    const s = make({ character: HEALER });
    const w = s.world.player.weapons.main;
    w.reserveMags = 0;
    run(s, 1, { ammoCycle: 1 });
    expect(w.ammoType).toBe('magic');
    run(s, 1, { ammoCycle: 1 });
    expect(w.ammoType).toBe('ball');
  });

  it('a dash neither boosts nor pays for it', () => {
    const s = make({ character: SWORD, loadout: { secondaryWeaponId: 'reppumaru' }, spawns: [at(FIGHTER, v3(0, 600, -45))] });
    run(s, 1, { lockPressed: true });
    run(s, 1, { fireSecondary: true });
    const mp = s.world.player.mp;
    expect(s.world.player.lunge).not.toBeNull();
    run(s, 3, { boost: true, move: v3(0, 0, -1) });
    expect(s.world.player.lunge).not.toBeNull();
    expect(s.world.player.flightState).toBe('CRUISE');
    expect(s.world.player.mp).toBe(mp);
  });

  it.each(['mp', 'hp'])('a dash cancelled by losing %s is slowed to v_max', (fail) => {
    const s = make({ character: SWORD, loadout: { secondaryWeaponId: 'reppumaru' }, spawns: [at(FIGHTER, v3(0, 600, -45))] });
    run(s, 1, { lockPressed: true });
    run(s, 1, { fireSecondary: true });
    run(s, 2);
    const p = s.world.player;
    expect(length(p.velocity)).toBeGreaterThan(p.derived.maxSpeedMps);
    if (fail === 'mp') Object.assign(p, { exhausted: true, mp: 0 });
    else p.hp = 0;
    run(s, 1);
    expect(p.lunge).toBeNull();
    // Drag and gravity of the fall come on top of the clamped speed.
    expect(length(p.velocity)).toBeLessThanOrEqual(p.derived.maxSpeedMps + 0.2);
  });

  it('a regrowing plate in front does not stop a swing at the exposed core', () => {
    const s = make({ character: SWORD, loadout: { secondaryWeaponId: 'reppumaru' }, spawns: [at(FORTRESS, v3(0, 600, -700))] });
    const enemy = s.world.enemies[0]!;
    const data = registry.enemy(enemy.defId);
    data.plates.forEach((_, i) => Object.assign(enemy.plates[i]!, { state: 'REGENERATING', hp: 1 }));
    const core = add(enemy.position, rotate(enemy.orientation, v3(...data.core!.offsetM)));
    // Close enough for the reach, with the inner shell between the sword and the core.
    aim(s, add(core, v3(0, 0, data.core!.diameterM / 2 + 9)), core);
    run(s, 1, { fireSecondary: true });
    expect(s.of('enemy:coreHit').map((e) => e['damage'])).toEqual([480]);
    expect(s.of('enemy:plateHit')).toHaveLength(0);
  });

  it('switching ammunition during a reload restarts or cancels it', () => {
    const s = make({ character: HEALER });
    const w = s.world.player.weapons.main;
    const reloadSec = registry.weapon(w.weaponId).ranged!.reloadSec;
    run(s, 1, { ammoSelect: 'api' });
    run(s, 100);
    run(s, 1, { ammoSelect: 'ball' });
    expect([w.reloadTimer, w.reserveMags, w.loaded]).toEqual([0, 9, 'ball']);
    // A reload for ball that is nearly done does not turn into an instant API magazine.
    run(s, 1, { firePrimary: true });
    run(s, 1, { reloadPressed: true });
    run(s, Math.floor(reloadSec * 60) - 5);
    run(s, 1, { ammoSelect: 'api' });
    expect(w.reloadTimer).toBeCloseTo(reloadSec, 6);
    run(s, 10);
    expect([w.loaded, w.reserveMags]).toEqual(['ball', 9]);
  });

  it('a cast while stalled is refused without cost', () => {
    const s = make({ character: HEALER });
    s.world.player.exhausted = true;
    s.world.player.mp = 0;
    press(s);
    expect(s.of('ability:rejected').map((e) => e['reason'])).toEqual(['state']);
    expect(s.of('ability:activated')).toHaveLength(0);
  });

  it('an evade in the same step comes before the ability', () => {
    const s = make({ character: HEALER });
    s.step(input({ evadePressed: true, abilityPressed: true }));
    expect(s.world.player.flightState).toBe('EVADE');
    expect(s.of('ability:rejected').map((e) => e['reason'])).toEqual(['state']);
    expect(s.world.player.mp).toBeCloseTo(160 - registry.tuning.flight.evadeMpCost);
  });

  it('with the shield up and MP for just the evade, the evade is paid first', () => {
    const s = make({ character: HEALER });
    run(s, 20, { shield: true });
    const p = s.world.player;
    expect(p.shieldState).toBe('UP');
    p.mp = registry.tuning.flight.evadeMpCost + 0.05;
    run(s, 1, { shield: true, evadePressed: true });
    expect([p.flightState, p.shieldState, p.exhausted]).toEqual(['EVADE', 'DOWN', false]);
    expect(p.mp).toBeCloseTo(0.05);
  });
});

describe('gamepad after a reload (InputDevices)', () => {
  it('records held buttons on the first sample and only reports later presses', () => {
    const held = new Set<number>([PAD.RIGHT, PAD.UP]);
    const listener = { addEventListener: () => undefined };
    vi.stubGlobal('window', { ...listener, matchMedia: () => ({ matches: false }), innerWidth: 812, innerHeight: 375 });
    vi.stubGlobal('navigator', {
      getGamepads: () => [
        {
          connected: true,
          mapping: 'standard',
          axes: [0, 0, 0, 0],
          buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: held.has(i), value: held.has(i) ? 1 : 0 })),
        },
      ],
    });
    try {
      const devices = new InputDevices(registry.tuning, new EventBus(), listener as unknown as HTMLElement);
      const first = devices.sample(DT);
      expect([first.ammoCycle, first.abilityPressed]).toEqual([0, false]);
      expect(devices.sample(DT).ammoCycle).toBe(0);
      held.clear();
      devices.sample(DT);
      held.add(PAD.RIGHT);
      expect(devices.sample(DT).ammoCycle).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
