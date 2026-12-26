/** Flight state machine and motion integration (02 §2.3). */
import type { EventBus } from '../core/eventBus';
import {
  add,
  clamp,
  clampLength,
  length,
  normalize,
  rotate,
  rotateTowards,
  scale,
  sub,
  v3,
  type Quat,
  type Vec3,
} from '../core/math';
import type { DamagePort, MagicPort } from '../core/ports';
import { nextRandom, type RngState } from '../core/rng';
import type { FlightState, InputSnapshot, JetEngineData, Tuning, WitchState } from '../core/types';

export interface FlightContext {
  /** Speed-up of a running magic; 1 when absent. */
  speedMul?(): number;
  accelMul?(): number;
  jetEngine?: JetEngineData;
  rng?: RngState;
  tuning: Tuning;
  magic: MagicPort;
  damage: DamagePort;
  bus: EventBus;
  /** K.boostMpPerSec × U×(boostMpPerSec) */
  boostMpPerSec: number;
  arenaRadiusM: number;
}

/** Width of the altitude damping band (02 §2.3, "最後 50 m"). */
const ALTITUDE_BAND_M = 50;

function setState(w: WitchState, to: FlightState, bus: EventBus): void {
  if (w.flightState === to) return;
  bus.emit('flight:stateChanged', { actorId: w.actorId, from: w.flightState, to });
  w.flightState = to;
}

/** Target velocity for CRUISE (02 §2.3). `local` is the normalised camera-local direction. */
export function cruiseTarget(local: Vec3, w: WitchState, look: Quat, aiming: boolean, t: Tuning): Vec3 {
  if (length(local) === 0) return v3();
  const f = t.flight;
  const right = local.x;
  const up = local.y;
  const forward = -local.z;
  const climb = up >= 0 ? w.derived.climbFactor : 1;
  const back = forward >= 0 ? 1 : f.backMul;
  const axisScale = 1 / Math.sqrt((right / f.strafeMul) ** 2 + (up / climb) ** 2 + (forward / back) ** 2);
  const ads = aiming ? t.combat.adsSpeedMul : 1;
  return scale(rotate(look, local), w.derived.maxSpeedMps * axisScale * ads);
}

export function turnRateNow(w: WitchState, aiming: boolean, t: Tuning): number {
  const f = t.flight;
  const ratio = length(w.velocity) / w.derived.maxSpeedMps;
  const speedFactor =
    1 - f.highSpeedTurnLoss * clamp((ratio - f.cornerSpeedRatio) / (1 - f.cornerSpeedRatio), 0, 1);
  const stateFactor: Record<FlightState, number> = {
    CRUISE: aiming ? t.combat.adsTurnMul : 1,
    BOOST: f.boostTurnMul,
    BRAKE: 1,
    EVADE: 0,
    STALL: f.stallTurnMul,
    DEFEATED: 0,
  };
  return w.derived.turnRateDegPerSec * speedFactor * stateFactor[w.flightState];
}

function inputDirection(input: InputSnapshot): Vec3 {
  return length(input.move) > 1e-9 ? normalize(input.move) : v3();
}

/** Priority within one step: DEFEATED > STALL > EVADE > BRAKE > BOOST > CRUISE (02 §2.3). */
function nextState(w: WitchState, input: InputSnapshot, ctx: FlightContext): FlightState {
  const f = ctx.tuning.flight;
  if (input.brake) return 'BRAKE';
  const canBoost = w.flightState === 'BOOST' || ctx.magic.has(w.actorId, f.boostMinMp);
  // Asking for the shield ends the boost, so it can deploy on the next step.
  const shielding =
    w.shieldState !== 'DOWN' ||
    (input.shield && w.shieldLock <= 0 && ctx.magic.has(w.actorId, ctx.tuning.magic.shieldMinMp));
  if (input.boost && length(inputDirection(input)) > 0 && !shielding && canBoost && w.jetFaultSec <= 0) return 'BOOST';
  return 'CRUISE';
}

/**
 * The evade is decided and paid before abilities and the shield (02 §2.5 deduction order).
 * `stepFlight` then carries the EVADE state through the step.
 */
export function beginEvade(
  w: WitchState,
  look: Quat,
  input: InputSnapshot,
  ctx: FlightContext,
  moveDt: number,
): void {
  const f = ctx.tuning.flight;
  if (!input.evadePressed || w.hp <= 0 || w.exhausted) return;
  if (w.flightState === 'EVADE' || w.flightState === 'DEFEATED' || w.evadeCooldown > moveDt + 1e-9) return;
  if (!ctx.magic.canSpend(w.actorId, f.evadeMpCost) || !ctx.magic.trySpend(w.actorId, f.evadeMpCost, 'evade')) return;
  const local = inputDirection(input);
  const direction = length(local) > 0 ? rotate(look, local) : rotate(w.orientation, v3(-1, 0, 0));
  w.velocity = scale(direction, w.derived.maxSpeedMps * f.evadeSpeedMul);
  w.flightTimer = f.evadeDurationSec;
  w.evadeCooldown = 0;
  w.evadeRewarded = false;
  w.lunge = null;
  setState(w, 'EVADE', ctx.bus);
}

/** `dt` drives turning and MP; `moveDt` drives movement and its timers (bullet time slows only those). */
export function stepFlight(
  w: WitchState,
  look: Quat,
  input: InputSnapshot,
  ctx: FlightContext,
  dt: number,
  moveDt = dt,
): void {
  const t = ctx.tuning;
  const f = t.flight;
  const local = inputDirection(input);
  const hasInput = length(local) > 0;
  // Frozen units deliver less thrust: acceleration and top speed drop together.
  const thrust = w.chillSec > 0 ? w.chillMul : 1;
  w.chillSec = Math.max(0, w.chillSec - moveDt);
  const rawSpeedMul = ctx.speedMul?.() ?? 1;
  let speed = thrust * rawSpeedMul;
  let accelScale = thrust * (ctx.accelMul?.() ?? 1);
  const jet = ctx.jetEngine;
  if (jet) {
    if (w.jetFaultSec > 0) {
      w.jetFaultSec = Math.max(0, w.jetFaultSec - moveDt);
      w.jetHeat = Math.max(0, w.jetHeat - jet.coolPerSec * moveDt);
      // Flameout overrides super-accel so a faulted jet drops strictly below propeller speed.
      speed = thrust * jet.faultSpeedMul;
      accelScale = thrust * jet.faultSpeedMul;
    } else {
      const superActive = rawSpeedMul > 1.2;
      if (superActive) {
        speed *= jet.superAccelBonusMul;
        accelScale *= jet.superAccelBonusMul;
        w.jetHeat = clamp(w.jetHeat + jet.superAccelHeatPerSec * moveDt, 0, 100);
      } else if (w.flightState === 'BOOST') {
        w.jetHeat = clamp(w.jetHeat + jet.heatPerSec * moveDt, 0, 100);
      } else {
        w.jetHeat = clamp(w.jetHeat - jet.coolPerSec * moveDt, 0, 100);
      }
      if (
        w.jetHeat >= jet.overheatThreshold &&
        (w.jetHeat >= 100 || (ctx.rng && nextRandom(ctx.rng) < jet.faultChancePerSec * moveDt))
      ) {
        w.jetFaultSec = jet.faultDurationSec;
        w.jetHeat = jet.overheatThreshold * 0.6;
        speed *= jet.faultSpeedMul;
        accelScale *= jet.faultSpeedMul;
      }
    }
  } else {
    w.jetHeat = 0;
    w.jetFaultSec = 0;
  }
  const derived =
    speed === 1 && accelScale === 1
      ? w.derived
      : {
          ...w.derived,
          accelMps2: w.derived.accelMps2 * accelScale,
          maxSpeedMps: w.derived.maxSpeedMps * speed,
          boostSpeedMps: w.derived.boostSpeedMps * speed,
        };

  const down = w.hp <= 0 ? 'DEFEATED' : w.exhausted ? 'STALL' : null;
  if (down) {
    setState(w, down, ctx.bus);
    // A cancelled dash does not keep its speed.
    if (w.lunge) w.velocity = clampLength(w.velocity, derived.maxSpeedMps);
    w.lunge = null;
    fall(w, look, ctx, dt, moveDt);
    return;
  }
  if (w.flightState === 'STALL') setState(w, 'CRUISE', ctx.bus);

  if (w.flightState !== 'EVADE') {
    w.evadeCooldown = w.evadeCooldown > moveDt + 1e-9 ? w.evadeCooldown - moveDt : 0;
    // A melee dash takes over steering (02 §2.10), so no boost is paid during it.
    let state = w.lunge ? 'CRUISE' : nextState(w, input, ctx);
    if (state === 'BOOST' && ctx.magic.spendContinuous(w.actorId, ctx.boostMpPerSec, dt, 'boost') <= 0) {
      state = 'CRUISE';
    }
    setState(w, state, ctx.bus);
  }

  const aiming = input.aim && w.flightState === 'CRUISE';

  if (w.lunge) {
    const gap = sub(w.lunge.point, w.position);
    const distance = length(gap);
    const lungeSpeed = Math.min(t.combat.meleeLungeSpeedMps, distance / moveDt);
    w.velocity = scale(normalize(gap), lungeSpeed);
    w.lunge.timeLeft -= moveDt;
  } else if (w.flightState !== 'EVADE') {
    let target = v3();
    let accel = derived.accelMps2;
    if (w.flightState === 'BRAKE') {
      accel *= f.brakeDecelMul;
    } else if (w.flightState === 'BOOST') {
      target = scale(rotate(look, local), derived.boostSpeedMps);
      accel *= f.boostAccelMul;
    } else {
      target = scale(cruiseTarget(local, w, look, aiming, t), speed);
      // Speed above v_max (after a boost or jet flameout) bleeds off without waiting for slow coast decel.
      if (w.jetFaultSec > 0 && length(w.velocity) > derived.maxSpeedMps) accel *= f.brakeDecelMul * 4;
      else if (!hasInput && length(w.velocity) <= derived.maxSpeedMps) accel *= f.coastDecelMul;
    }
    w.velocity = add(w.velocity, clampLength(sub(target, w.velocity), accel * moveDt));
  }

  w.orientation = rotateTowards(w.orientation, look, turnRateNow(w, aiming, t) * dt);
  integrate(w, ctx, moveDt);

  if (w.flightState === 'EVADE') {
    w.flightTimer -= moveDt;
    if (w.flightTimer <= 1e-9) {
      w.flightTimer = 0;
      w.velocity = scale(w.velocity, f.evadeExitSpeedRatio);
      w.evadeCooldown = f.evadeCooldownSec - (w.evadeRewarded ? ctx.tuning.reward.perfectEvadeCooldownCutSec : 0);
      setState(w, 'CRUISE', ctx.bus);
    }
  }
}

/** STALL and DEFEATED: no control, drag and reduced gravity, down to the sea. */
function fall(w: WitchState, look: Quat, ctx: FlightContext, dt: number, moveDt: number): void {
  const t = ctx.tuning;
  const f = t.flight;
  w.flightTimer = 0;
  w.velocity = scale(w.velocity, Math.exp(-f.stallDragPerSec * moveDt));
  w.velocity.y -= f.gravityMps2 * f.stallGravityMul * moveDt;
  w.orientation = rotateTowards(w.orientation, look, turnRateNow(w, false, t) * dt);
  integrate(w, ctx, moveDt, false);
  if (w.position.y > 0) return;
  w.velocity = v3();
  if (w.flightState !== 'STALL') return;
  const damage = t.arena.seaImpactDamage;
  ctx.damage.applyToActor(w.actorId, damage, { sourceId: 'sea', toSource: v3(0, -1, 0), ambient: true });
  w.position.y = t.arena.seaRecoverAltitudeM;
  ctx.magic.recover(w.actorId);
  ctx.bus.emit('flight:seaImpact', { actorId: w.actorId, damage });
}

/** Moves the actor, damping only the outward component near the arena boundary. */
function integrate(w: WitchState, ctx: FlightContext, dt: number, floor = true): void {
  const a = ctx.tuning.arena;
  const radius = ctx.arenaRadiusM;
  const soft = radius * a.softBoundaryRatio;
  const p = w.position;
  const move = { ...w.velocity };

  const distance = Math.hypot(p.x, p.z);
  if (distance > soft) {
    const nx = p.x / distance;
    const nz = p.z / distance;
    const outward = move.x * nx + move.z * nz;
    if (outward > 0) {
      const cut = outward * (1 - clamp((radius - distance) / Math.max(radius - soft, 1e-6), 0, 1));
      move.x -= nx * cut;
      move.z -= nz * cut;
    }
  }
  if (move.y > 0) move.y *= clamp((a.maxAltitudeM - p.y) / ALTITUDE_BAND_M, 0, 1);
  else if (floor) move.y *= clamp((p.y - a.minAltitudeM) / ALTITUDE_BAND_M, 0, 1);

  const next = add(p, scale(move, dt));
  const nextDistance = Math.hypot(next.x, next.z);
  if (nextDistance > radius) {
    const k = radius / nextDistance;
    next.x *= k;
    next.z *= k;
  }
  next.y = clamp(next.y, floor ? a.minAltitudeM : 0, a.maxAltitudeM);
  w.position = next;
}
