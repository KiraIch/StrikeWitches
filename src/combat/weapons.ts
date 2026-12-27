/** Ranged weapons: fire timing, heat, reload, recoil and spread (02 §2.9). */
import type { EventBus } from '../core/eventBus';
import {
  add,
  angleBetweenDeg,
  cross,
  DEG,
  dot,
  FORWARD,
  normalize,
  quatFromAxisAngle,
  quatMul,
  RIGHT,
  rotate,
  scale,
  sub,
  UP,
  v3,
  type Quat,
  type Vec3,
} from '../core/math';
import { nextRandom, type RngState } from '../core/rng';
import { identityModifiers, type EnemyPort, type MagicPort, type ModifierPort } from '../core/ports';
import type {
  AmmoData,
  AmmoType,
  HandState,
  InputSnapshot,
  Slot,
  Tuning,
  WeaponData,
  WeaponState,
  WitchState,
} from '../core/types';
import { gripPenalty, recoilPerShotDeg, type UpgradeMods } from '../stats/formulas';
import { leadPoint } from './lock';
import { raySphere, spawnProjectile, type ProjectilePool, type Target } from './projectiles';

/** Semi-automatic input buffer, 02 §2.9 [設計假設]. */
const SEMI_BUFFER_SEC = 0.1;
/** Aim distance when the crosshair is on nothing (02 §2.3). */
const DEFAULT_AIM_M = 1000;
/** Muzzle offset in body space. No data field defines it. */
const MUZZLE_OFFSET: Vec3 = { x: 0.45, y: -0.1, z: -1 };
const EPS = 1e-9;

export interface Trigger {
  held: boolean;
  buffer: number;
  /** Both guns of a pair could fire in the previous step. */
  pairReady: boolean;
  /** Simulation time of the last 'out of magic' warning. */
  warnedAt: number;
}

export const createTrigger = (): Trigger => ({ held: false, buffer: 0, pairReady: false, warnedAt: -1 });

export interface WeaponSetup {
  data: WeaponData;
  mods: UpgradeMods;
}

export interface CombatContext {
  tuning: Tuning;
  bus: EventBus;
  rng: RngState;
  projectiles: ProjectilePool;
  targets: readonly Target[];
  enemies?: EnemyPort;
  magic: MagicPort;
  modifiers?: ModifierPort;
  ammo(id: AmmoType): AmmoData;
  setups: Record<Slot, WeaponSetup | null>;
  triggers: Record<Slot, Trigger>;
  /** C.gripLimitKg and C.strengthOffset of the shooter. */
  gripLimitKg: number;
  strengthOffset: number;
}

export const magCapacity = (setup: WeaponSetup): number =>
  Math.floor((setup.data.ranged?.magSize ?? 0) * setup.mods.mul('magSize') + EPS);

export function createWeaponState(setup: WeaponSetup, dual: boolean, ammo: AmmoType = 'ball'): WeaponState {
  const ranged = setup.data.ranged;
  return {
    weaponId: setup.data.id,
    ammoType: ammo,
    loaded: physical(ammo),
    hands: Array.from({ length: dual ? 2 : 1 }, () => ({
      rounds: magCapacity(setup),
      heat: 0,
      overheated: false,
      fireCooldown: 0,
      magCost: 0,
    })),
    reserveMags: ranged?.reserveMags ?? 0,
    reloadTimer: 0,
    swingTimer: 0,
    spentMagCost: 0,
  };
}

/**
 * Ammunition fee of 04 §4.6: every magazine that was fired at least once, the first load included,
 * each gun of a pair counted; a magazine with mixed rounds is charged at its dearest type.
 */
export function ammoCost(w: WitchState, setups: Record<Slot, WeaponSetup | null>, free = false): number {
  if (free) return 0;
  let total = 0;
  for (const slot of ['main', 'secondary'] as const) {
    const state = w.weapons[slot];
    const ranged = setups[slot]?.data.ranged;
    if (!state || !ranged) continue;
    const mags = state.hands.reduce((sum, gun) => sum + gun.magCost, state.spentMagCost);
    total += mags * ranged.supplyCostPerMag;
  }
  // max() also turns the -0 of an unused loadout into 0.
  return Math.max(0, Math.ceil(total - EPS));
}

/**
 * Resupply zone (04 §4.5): full magazines, full reserve, cold barrels. Topping up is free, so the
 * magazine in the gun stays the one already counted [設計假設].
 */
export function resupply(w: WitchState, setups: Record<Slot, WeaponSetup | null>): void {
  for (const slot of ['main', 'secondary'] as const) {
    const state = w.weapons[slot];
    const setup = setups[slot];
    if (!state || !setup?.data.ranged) continue;
    state.reserveMags = setup.data.ranged.reserveMags;
    state.reloadTimer = 0;
    for (const gun of state.hands) {
      gun.rounds = magCapacity(setup);
      gun.heat = 0;
      gun.overheated = false;
    }
  }
}

const hasSpare = (t: Tuning, state: WeaponState): boolean => !!t.combat.infiniteReserve || state.reserveMags > 0;

/** Magic ammunition is infused into ball rounds, so only API needs a different magazine. */
const physical = (ammo: AmmoType): 'ball' | 'api' => (ammo === 'api' ? 'api' : 'ball');

/** Keys 1-3 pick a type; the gamepad and touch cycle through the main weapon's list (02 §2.9). */
function selectAmmo(w: WitchState, input: InputSnapshot, ctx: CombatContext): void {
  // Without a spare magazine the rounds cannot be swapped.
  const possible = (state: WeaponState, ammo: AmmoType) =>
    physical(ammo) === state.loaded || hasSpare(ctx.tuning, state);
  let wanted = input.ammoSelect;
  const list = ctx.setups.main?.data.ranged?.ammoTypes;
  if (!wanted && input.ammoCycle !== 0 && list) {
    const main = w.weapons.main;
    const at = list.indexOf(main.ammoType);
    // Refused types are skipped, so cycling never sticks on one.
    for (let k = 1; k < list.length && !wanted; k++) {
      const next = list[(((at + input.ammoCycle * k) % list.length) + list.length) % list.length]!;
      if (possible(main, next)) wanted = next;
    }
  }
  if (!wanted) return;
  for (const slot of ['main', 'secondary'] as const) {
    const state = w.weapons[slot];
    if (!state || !ctx.setups[slot]?.data.ranged?.ammoTypes.includes(wanted)) continue;
    if (!possible(state, wanted)) continue;
    // A running reload was for other rounds: drop it (no magazine is spent) and start over if needed.
    if (physical(wanted) !== physical(state.ammoType)) state.reloadTimer = 0;
    state.ammoType = wanted;
  }
}

/**
 * Where the camera looks: first target on the crosshair ray, else 1000 m ahead. Only hits beyond
 * the muzzle count, so a target around the camera cannot turn shots backwards.
 */
export function aimPoint(
  w: WitchState,
  look: Quat,
  targets: readonly Target[],
  t: Tuning,
  muzzle: Vec3,
  enemies?: EnemyPort,
): Vec3 {
  const origin = add(w.position, rotate(look, v3(0, t.camera.heightM, t.camera.distanceM)));
  const direction = rotate(look, FORWARD);
  const muzzleDistance = dot(sub(muzzle, origin), direction);
  let best = DEFAULT_AIM_M;
  let hit = false;
  for (const target of targets) {
    const d = raySphere(origin, direction, target.position, target.radiusM);
    if (d !== null && d > muzzleDistance && (!hit || d < best)) {
      best = d;
      hit = true;
    }
  }
  const enemyHit = enemies
    ?.raycast(origin, direction, hit ? best : Number.MAX_SAFE_INTEGER)
    .find((h) => h.distance > muzzleDistance && !(h.part === 'core' && h.coreHidden));
  if (enemyHit) best = enemyHit.distance;
  return add(origin, scale(direction, best));
}

/** Uniform over the disc area of a cone with half angle `spreadDeg`. */
export function applySpread(direction: Vec3, spreadDeg: number, rng: RngState): Vec3 {
  const radius = Math.tan(spreadDeg * DEG * Math.sqrt(nextRandom(rng)));
  const angle = 2 * Math.PI * nextRandom(rng);
  const helper = Math.abs(direction.y) < 0.9 ? UP : RIGHT;
  const u = normalize(cross(direction, helper));
  const v = cross(direction, u);
  return normalize(add(direction, add(scale(u, radius * Math.cos(angle)), scale(v, radius * Math.sin(angle)))));
}

function fire(
  w: WitchState,
  look: Quat,
  slot: Slot,
  hand: 0 | 1,
  setup: WeaponSetup,
  aiming: boolean,
  ctx: CombatContext,
): void {
  const t = ctx.tuning;
  const ranged = setup.data.ranged!;
  const state = w.weapons[slot]!;
  const gun = state.hands[hand]!;
  const modifiers = ctx.modifiers ?? identityModifiers;
  // Magic rounds cost MP per shot; without it the round leaves as ball (02 §2.9).
  let used: AmmoType = state.ammoType === 'magic' ? 'magic' : state.loaded;
  if (ctx.ammo(used).usesMagicMp && !ctx.magic.trySpend(w.actorId, ranged.magicMpPerShot, 'ammo')) {
    used = state.loaded;
    const trigger = ctx.triggers[slot];
    if (trigger.warnedAt < 0 || ctx.bus.simTime - trigger.warnedAt >= 1 - EPS) {
      trigger.warnedAt = ctx.bus.simTime;
      ctx.bus.emit('weapon:ammoFallback', { actorId: w.actorId, slot, reason: 'mp' });
    }
  }
  const ammo = ctx.ammo(used);
  const dual = state.hands.length === 2;

  const side = dual ? (hand === 0 ? 1 : -1) : slot === 'main' ? 1 : -1;
  const muzzle = add(w.position, rotate(w.orientation, v3(MUZZLE_OFFSET.x * side, MUZZLE_OFFSET.y, MUZZLE_OFFSET.z)));
  const bodyForward = rotate(w.orientation, FORWARD);
  let direction = bodyForward;
  if (angleBetweenDeg(bodyForward, rotate(look, FORWARD)) <= t.flight.aimConvergeDeg) {
    direction = normalize(sub(aimPoint(w, look, ctx.targets, t, muzzle, ctx.enemies), muzzle));
  }
  // Soft magnetic lead aim-assist toward the locked or nearest-to-crosshair enemy.
  w.aimAssistActive = false;
  if (ctx.enemies) {
    const view = rotate(look, FORWARD);
    const assistMul = modifiers.aimAssistMul();
    const coneDeg = (w.sniperMode ? 5.5 : aiming ? 3.5 : 2.2) * assistMul;
    const targets = ctx.enemies.targets();
    const locked = w.lockTargetId ? targets.find((e) => e.actorId === w.lockTargetId) : undefined;
    const picked =
      locked && angleBetweenDeg(view, sub(locked.position, muzzle)) <= coneDeg
        ? locked
        : targets
            .filter((e) => angleBetweenDeg(view, sub(e.position, muzzle)) <= coneDeg)
            .sort((a, b) => angleBetweenDeg(view, sub(a.position, muzzle)) - angleBetweenDeg(view, sub(b.position, muzzle)))[0];
    if (picked) {
      const intercept = leadPoint(muzzle, picked.position, picked.velocity, ranged.muzzleVelocityMps) ?? picked.position;
      const toIntercept = normalize(sub(intercept, muzzle));
      const pull = w.sniperMode && assistMul > 1 ? 0.96 : w.sniperMode ? 0.82 : aiming ? 0.65 : 0.45;
      direction = normalize(add(scale(direction, 1 - pull), scale(toIntercept, pull)));
      w.aimAssistActive = true;
    }
  }
  const recoil = quatMul(
    quatFromAxisAngle(rotate(w.orientation, UP), w.recoilYawDeg),
    quatFromAxisAngle(rotate(w.orientation, RIGHT), w.recoilPitchDeg),
  );
  direction = rotate(recoil, direction);

  // Spread: derived δ for the main gun; the secondary uses the same formula with n = 1.
  const grip =
    slot === 'main'
      ? w.derived.gripPenalty
      : gripPenalty(t, setup.data.massKg * setup.mods.mul('massKg'), ctx.gripLimitKg);
  const base = slot === 'main' ? w.derived.spreadDeg : ranged.dispersionDeg * grip;
  const spread =
    base *
    (1 + (t.combat.heatSpreadGain * gun.heat) / t.combat.heatMax) *
    (aiming ? t.combat.adsSpreadMul : 1) *
    modifiers.spreadMul();
  direction = applySpread(direction, spread, ctx.rng);

  spawnProjectile(ctx.projectiles, muzzle, direction, ranged, ammo, modifiers.apMul());
  gun.rounds -= 1;
  gun.magCost = Math.max(gun.magCost, ammo.costMul);
  gun.heat += ranged.heatPerShot * setup.mods.mul('heatPerShot') * ammo.heatMul;
  ctx.bus.emit('weapon:fired', {
    actorId: w.actorId,
    slot,
    hand,
    weaponId: setup.data.id,
    ammoType: used,
    muzzle,
    direction,
  });
  if (gun.heat >= t.combat.heatMax - EPS) {
    gun.heat = t.combat.heatMax;
    gun.overheated = true;
    ctx.bus.emit('weapon:overheated', { actorId: w.actorId, slot, hand });
  }
}

/** One simulation step of both weapon slots, including recoil decay. */
export function stepWeapons(
  w: WitchState,
  look: Quat,
  input: InputSnapshot,
  ctx: CombatContext,
  dt: number,
): void {
  const t = ctx.tuning;
  const decay = Math.exp(-dt / t.combat.recoilTauSec);
  w.recoilPitchDeg *= decay;
  w.recoilYawDeg *= decay;

  const evading = w.flightState === 'EVADE';
  const mayShoot = w.flightState === 'CRUISE' || w.flightState === 'BRAKE' || w.flightState === 'BOOST';
  const aiming = input.aim && (w.flightState === 'CRUISE' || w.flightState === 'BRAKE');
  let kickDeg = 0;
  const shotKicks: number[] = [];
  selectAmmo(w, input, ctx);

  for (const slot of ['main', 'secondary'] as const) {
    const setup = ctx.setups[slot];
    const state = w.weapons[slot];
    const ranged = setup?.data.ranged;
    if (!setup || !state || !ranged) continue; // melee has its own module
    const trigger = ctx.triggers[slot];
    const down = slot === 'main' ? input.firePrimary : input.fireSecondary;
    const newPress = down && !trigger.held;
    trigger.held = down;
    trigger.buffer = newPress ? SEMI_BUFFER_SEC : Math.max(0, trigger.buffer - dt);

    state.hands.forEach((gun, i) => {
      gun.heat = Math.max(0, gun.heat - ranged.coolPerSec * setup.mods.mul('coolPerSec') * dt);
      if (gun.overheated && gun.heat <= t.combat.heatResumeLevel + EPS) {
        gun.overheated = false;
        ctx.bus.emit('weapon:cooledDown', { actorId: w.actorId, slot, hand: i as 0 | 1 });
      }
    });

    // Reload: evading cancels it without consuming a magazine.
    if (evading) state.reloadTimer = 0;
    else if (state.reloadTimer > 0) {
      state.reloadTimer -= dt;
      if (state.reloadTimer <= EPS) {
        state.reloadTimer = 0;
        if (!t.combat.infiniteReserve) state.reserveMags -= 1;
        for (const gun of state.hands) {
          state.spentMagCost += gun.magCost;
          gun.magCost = 0;
          gun.rounds = magCapacity(setup);
        }
        state.loaded = physical(state.ammoType);
        ctx.bus.emit('weapon:reloadFinished', { actorId: w.actorId, slot });
      }
    }
    const capacity = magCapacity(setup);
    const empty = state.hands.every((gun) => gun.rounds === 0);
    const manual = input.reloadPressed && state.hands.some((gun) => gun.rounds < capacity);
    if (!evading && state.reloadTimer === 0 && hasSpare(t, state) && (empty || manual || state.loaded !== physical(state.ammoType))) {
      state.reloadTimer = ranged.reloadSec * setup.mods.mul('reloadSec');
      ctx.bus.emit('weapon:reloadStarted', { actorId: w.actorId, slot, durationSec: state.reloadTimer });
    }

    const interval = 60 / (ranged.fireRateRpm * (ctx.modifiers?.fireRateMul() ?? 1));
    const semi = ranged.fireMode === 'semi';
    const wants = semi ? trigger.buffer > EPS : down;
    const canFire = (gun: HandState) =>
      mayShoot &&
      wants &&
      state.reloadTimer === 0 &&
      state.loaded === physical(state.ammoType) &&
      gun.rounds > 0 &&
      !gun.overheated;
    // Whenever a pair becomes able to fire together (new press, reload, cool-down, evade),
    // the second gun starts half an interval late.
    const pairReady = state.hands.length === 2 && state.hands.every(canFire);
    if (pairReady && !trigger.pairReady) {
      const [first, second] = state.hands as [HandState, HandState];
      second.fireCooldown = Math.max(second.fireCooldown, Math.max(0, first.fireCooldown) + interval / 2);
    }
    trigger.pairReady = pairReady;
    state.hands.forEach((gun, i) => {
      const ready = canFire(gun);
      if (ready && gun.fireCooldown <= EPS && (!semi || trigger.buffer > EPS)) {
        fire(w, look, slot, i as 0 | 1, setup, aiming, ctx);
        gun.fireCooldown = semi ? interval : gun.fireCooldown + interval;
        trigger.buffer = semi ? 0 : trigger.buffer;
        const mass = setup.data.massKg * setup.mods.mul('massKg');
        shotKicks.push(
          slot === 'main'
            ? w.derived.recoilPerShotDeg
            : recoilPerShotDeg(
                t,
                ranged.recoilDeg,
                w.derived.totalMassKg,
                false,
                ctx.strengthOffset,
                gripPenalty(t, mass, ctx.gripLimitKg),
              ),
        );
      }
      // Counted down after firing, so idle guns never bank time.
      gun.fireCooldown -= dt;
      if (!ready) gun.fireCooldown = Math.max(0, gun.fireCooldown);
    });
  }

  for (const kick of shotKicks) {
    const pitch = kick * t.combat.recoilPitchShare;
    w.recoilPitchDeg += pitch;
    w.recoilYawDeg += (kick - pitch) * (nextRandom(ctx.rng) < 0.5 ? -1 : 1);
    kickDeg += kick;
  }
  if (kickDeg > 0) {
    const total = w.recoilPitchDeg + Math.abs(w.recoilYawDeg);
    if (total > t.combat.recoilMaxDeg) {
      const k = t.combat.recoilMaxDeg / total;
      w.recoilPitchDeg *= k;
      w.recoilYawDeg *= k;
    }
  }
}
