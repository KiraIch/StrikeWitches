/**
 * Inherent magic (02 §2.8), dispatched by `ability.type` only. Cast conditions, timers and the
 * multipliers other modules read. Never branches on who the caster is.
 */
import type { EventBus } from '../core/eventBus';
import type { DamagePort, EnemyPort, MagicPort, ModifierPort } from '../core/ports';
import type { CharacterData, ConvoyShip, DashData, InputSnapshot, Tuning, WeaponData, WitchState } from '../core/types';
import { startDash } from '../stats/dash';
import { areaDamage } from '../stats/areaDamage';
import { clampLength, length, rotate, scale, sub, type Quat } from '../core/math';

const EPS = 1e-9;
/** Area magic lands in pulses so hit events stay countable. */
const PULSE_SEC = 0.25;
const FORWARD = { x: 0, y: 0, z: -1 };

export interface AbilityContext {
  character: CharacterData;
  mainWeapon: WeaponData;
  magic: MagicPort;
  damage: DamagePort;
  enemies: EnemyPort;
  bus: EventBus;
  tuning: Tuning;
  /** Escorted ships, healed by the healing magics. */
  convoy?: readonly ConvoyShip[];
}

type Params = Record<string, unknown>;
type Multipliers = Partial<Record<keyof ModifierPort, number>>;

interface Handler {
  /** Extra condition reported as 'state'. */
  ready?(w: WitchState, ctx: AbilityContext, p: Params): boolean;
  /** Extra condition reported as 'weapon'. */
  weaponOk?(ctx: AbilityContext, p: Params): boolean;
  start?(w: WitchState, ctx: AbilityContext, p: Params, durationSec: number): void;
  tick?(w: WitchState, ctx: AbilityContext, p: Params, dt: number): void;
  end?(w: WitchState, ctx: AbilityContext): void;
  modifiers?(p: Params): Multipliers;
}

const num = (p: Params, key: string): number => p[key] as number;

/** A detection magic never senses less than the unit's own passive radar. */
function setSense(w: WitchState, rangeM: number, count: number, leadSec = 0): void {
  w.sense = { rangeM: Math.max(rangeM, w.baseSense?.rangeM ?? 0), count: Math.max(count, w.baseSense?.count ?? 0), leadSec, searching: true };
}

/** A type without a handler is refused. */
const UNIMPLEMENTED: Handler = { ready: () => false };

function strike(w: WitchState, ctx: AbilityContext, radiusM: number, damage: number, ap: number): void {
  areaDamage(ctx.enemies, ctx.tuning, w.position, rotate(w.orientation, FORWARD), radiusM, 360, { damage, ap, coreMul: 1 });
}

function clearBolts(w: WitchState, ctx: AbilityContext, p: Params, radiusM: number): void {
  if (p['clearsBolts'] === true) ctx.enemies.clearBolts(w.position, radiusM);
}

function healAround(w: WitchState, ctx: AbilityContext, p: Params, dt: number): void {
  const amount = num(p, 'healHpPerSec') * dt;
  ctx.damage.heal(w.actorId, amount);
  for (const ship of ctx.convoy ?? []) {
    if (ship.alive && length(sub(ship.position, w.position)) <= num(p, 'radiusM')) ctx.damage.heal(ship.actorId, amount);
  }
}

/** Damage per second in a sphere around the caster. `timer` is the time left before this step. */
function aura(w: WitchState, ctx: AbilityContext, p: Params, dt: number): void {
  const left = w.abilityActiveTimer;
  clearBolts(w, ctx, p, num(p, 'radiusM'));
  if (Math.ceil(left / PULSE_SEC - EPS) === Math.ceil((left - dt) / PULSE_SEC - EPS)) return;
  strike(w, ctx, num(p, 'radiusM'), num(p, 'damagePerSec') * PULSE_SEC, num(p, 'ap'));
}

const HANDLERS: Record<string, Handler> = {
  heal_aura: {
    tick: healAround,
    modifiers: (p) => ({ shieldStrengthMul: num(p, 'shieldStrengthMul') }),
  },
  core_mark: {
    ready: (w, ctx, p) => ctx.enemies.countMarkable(w.position, num(p, 'rangeM')) > 0,
    start(w, ctx, p, durationSec) {
      ctx.enemies.markCores(
        w.position,
        num(p, 'rangeM'),
        ctx.bus.simTime + durationSec,
        num(p, 'coreDamageMul'),
        p['revealHiddenCore'] === true,
      );
    },
    end: (_w, ctx) => ctx.enemies.clearMarks(),
  },
  bullet_time: {
    weaponOk: (ctx, p) => ctx.mainWeapon.tags.includes(p['requiredWeaponTag'] as string),
    modifiers: (p) => ({
      worldTimeScale: num(p, 'worldTimeScale'),
      weaponTimeScale: num(p, 'weaponTimeScale'),
      spreadMul: num(p, 'spreadMul'),
      apMul: num(p, 'apMul'),
      aimAssistMul: (p['aimAssistMul'] as number | undefined) ?? 1,
    }),
  },
  strength_burst: {
    modifiers: (p) => ({ strengthBonus: num(p, 'strengthOffsetBonus'), fireRateMul: num(p, 'fireRateMul') }),
  },
  night_radar: {
    start: (w, _ctx, p) => {
      setSense(w, num(p, 'rangeM'), num(p, 'lockCount'));
    },
  },
  spatial_grasp: {
    start(w, ctx, p, durationSec) {
      setSense(w, num(p, 'rangeM'), ctx.tuning.magic.senseMaxContacts);
      if (p['revealHiddenCore'] === true) {
        ctx.enemies.markCores(w.position, num(p, 'rangeM'), ctx.bus.simTime + durationSec, 1, true, true);
      }
    },
    end: (_w, ctx) => ctx.enemies.clearMarks(),
    modifiers: (p) => ({ spreadMul: num(p, 'spreadMul') }),
  },
  foresight: {
    start: (w, ctx, p) => {
      setSense(w, num(p, 'rangeM'), ctx.tuning.magic.senseMaxContacts, num(p, 'leadSec'));
    },
    modifiers: (p) => ({ damageTakenMul: num(p, 'damageTakenMul') }),
  },
  storm_aoe: {
    tick: aura,
    modifiers: (p) => ({ speedMul: num(p, 'speedMul'), accelMul: num(p, 'speedMul') }),
  },
  photon_strike: {
    tick: aura,
    modifiers: (p) => ({ speedMul: num(p, 'speedMul'), accelMul: num(p, 'speedMul'), shieldStrengthMul: num(p, 'shieldStrengthMul') }),
  },
  super_accel: {
    modifiers: (p) => ({ speedMul: num(p, 'speedMul'), accelMul: num(p, 'accelMul') }),
  },
  thunder: {
    start(w, ctx, p) {
      clearBolts(w, ctx, p, num(p, 'radiusM'));
      strike(w, ctx, num(p, 'radiusM'), num(p, 'damage'), num(p, 'ap'));
    },
  },
  absolute_eye: {
    ready: (w, ctx, p) => ctx.enemies.countMarkable(w.position, num(p, 'rangeM')) > 0,
    start(w, ctx, p, durationSec) {
      ctx.enemies.markCores(
        w.position,
        num(p, 'rangeM'),
        ctx.bus.simTime + durationSec,
        num(p, 'coreDamageMul'),
        p['revealHiddenCore'] === true,
      );
    },
    tick(w, ctx, p, dt) {
      ctx.magic.spendContinuous(w.actorId, num(p, 'mpDrainPerSec'), dt, 'ability');
      const drain = Math.min(num(p, 'selfHpDrainPerSec') * dt, Math.max(0, w.hp - 1));
      if (drain > 0) {
        ctx.damage.applyToActor(w.actorId, drain, {
          sourceId: 'magic_backlash',
          toSource: scale(rotate(w.orientation, FORWARD), -1),
          ambient: true,
          selfInflicted: true,
        });
      }
    },
    end: (_w, ctx) => ctx.enemies.clearMarks(),
    modifiers: (p) => ({
      worldTimeScale: num(p, 'worldTimeScale'),
      weaponTimeScale: num(p, 'weaponTimeScale'),
      spreadMul: num(p, 'spreadMul'),
      apMul: num(p, 'apMul'),
      shieldStrengthMul: num(p, 'shieldStrengthMul'),
    }),
  },
  compressed_shield: {
    tick: (w, ctx, p) => clearBolts(w, ctx, p, num(p, 'clearRadiusM')),
    modifiers: (p) => ({
      speedMul: num(p, 'speedMul'),
      accelMul: num(p, 'speedMul'),
      shieldStrengthMul: num(p, 'shieldStrengthMul'),
    }),
  },
  super_regen: {
    tick(w, ctx, p, dt) {
      ctx.damage.heal(w.actorId, num(p, 'healHpPerSec') * dt);
      ctx.magic.spendContinuous(w.actorId, num(p, 'mpDrainPerSec'), dt, 'ability');
    },
    modifiers: (p) => ({ speedMul: num(p, 'speedMul') }),
  },
  magic_boost: {
    tick(w, ctx, p, dt) {
      ctx.magic.spendContinuous(w.actorId, num(p, 'mpDrainPerSec'), dt, 'ability');
    },
    modifiers: (p) => ({
      speedMul: num(p, 'speedMul'),
      accelMul: num(p, 'accelMul'),
      shieldStrengthMul: num(p, 'shieldStrengthMul'),
    }),
  },
  eidetic_sync: {
    start: (w, ctx, p) => {
      setSense(w, num(p, 'rangeM'), ctx.tuning.magic.senseMaxContacts);
    },
    modifiers: (p) => ({
      spreadMul: num(p, 'spreadMul'),
      fireRateMul: num(p, 'fireRateMul'),
    }),
  },
  warmth_heal: {
    tick: healAround,
    modifiers: (p) => ({
      shieldStrengthMul: num(p, 'shieldStrengthMul'),
      speedMul: num(p, 'speedMul'),
      accelMul: num(p, 'speedMul'),
    }),
  },
  far_night_sight: {
    start(w, ctx, p, durationSec) {
      setSense(w, num(p, 'rangeM'), num(p, 'lockCount'));
      if (p['revealHiddenCore'] === true) {
        ctx.enemies.markCores(w.position, num(p, 'rangeM'), ctx.bus.simTime + durationSec, 1.15, true, true);
      }
    },
    end: (_w, ctx) => ctx.enemies.clearMarks(),
    modifiers: (p) => ({
      spreadMul: num(p, 'spreadMul'),
      apMul: num(p, 'apMul'),
    }),
  },
  boom_zoom: {
    modifiers: (p) => ({
      speedMul: num(p, 'speedMul'),
      accelMul: num(p, 'accelMul'),
      spreadMul: num(p, 'spreadMul'),
      apMul: num(p, 'apMul'),
    }),
  },
  deflection_shot: {
    start: (w, ctx, p) => {
      setSense(w, num(p, 'rangeM'), ctx.tuning.magic.senseMaxContacts, num(p, 'leadSec'));
    },
    modifiers: (p) => ({
      spreadMul: num(p, 'spreadMul'),
      apMul: num(p, 'apMul'),
      fireRateMul: num(p, 'fireRateMul'),
      accelMul: num(p, 'accelMul'),
      shieldStrengthMul: num(p, 'shieldStrengthMul'),
    }),
  },
};

export interface Abilities {
  modifiers: ModifierPort;
  /** Step 4 of 01 §1.5. `dt` is never time-scaled. */
  update(w: WitchState, input: InputSnapshot, dt: number, look?: Quat): void;
  /** Ends the effect at once when the caster ran out of MP or fell during the step. */
  sync(w: WitchState): void;
}

export function createAbilities(ctx: AbilityContext): Abilities {
  const { ability } = ctx.character;
  const handler = HANDLERS[ability.type] ?? UNIMPLEMENTED;
  let active: Multipliers = {};
  const read =
    (key: keyof ModifierPort, idle = 1) =>
    () =>
      active[key] ?? idle;

  const down = (w: WitchState) => w.exhausted || w.hp <= 0;

  function end(w: WitchState): void {
    w.abilityActiveTimer = 0;
    if (down(w) && w.dash) {
      // A cancelled dash does not keep its speed.
      w.velocity = clampLength(w.velocity, w.derived.maxSpeedMps);
      w.dash = null;
    }
    // The cooldown counts from the end of the effect.
    w.abilityCooldown = Math.max(0, ability.cooldownSec - w.abilityCooldownCutSec);
    w.abilityCooldownCutSec = 0;
    active = {};
    w.sense = w.baseSense ?? null;
    handler.end?.(w, ctx);
    ctx.bus.emit('ability:ended', { actorId: w.actorId, abilityType: ability.type });
  }

  function refusal(w: WitchState): 'state' | 'cooldown' | 'weapon' | 'mp' | null {
    const flying = w.flightState === 'CRUISE' || w.flightState === 'BOOST' || w.flightState === 'BRAKE';
    if (!flying || down(w)) return 'state';
    if (handler === UNIMPLEMENTED || (handler.ready && !handler.ready(w, ctx, ability.params))) return 'state';
    if (w.abilityCooldown > 0 || w.abilityActiveTimer > 0) return 'cooldown';
    if (handler.weaponOk && !handler.weaponOk(ctx, ability.params)) return 'weapon';
    if (!ctx.magic.canSpend(w.actorId, ability.mpCost)) return 'mp';
    return null;
  }

  return {
    modifiers: {
      shieldStrengthMul: read('shieldStrengthMul'),
      spreadMul: read('spreadMul'),
      apMul: read('apMul'),
      worldTimeScale: read('worldTimeScale'),
      weaponTimeScale: read('weaponTimeScale'),
      fireRateMul: read('fireRateMul'),
      strengthBonus: read('strengthBonus', 0),
      speedMul: read('speedMul'),
      accelMul: read('accelMul'),
      damageTakenMul: read('damageTakenMul'),
      aimAssistMul: read('aimAssistMul'),
    },

    update(w, input, dt, look) {
      if (w.abilityActiveTimer > 0) {
        if (down(w)) end(w);
        else {
          handler.tick?.(w, ctx, ability.params, dt);
          w.abilityActiveTimer -= dt;
          if (w.abilityActiveTimer <= EPS) end(w);
        }
      } else {
        w.abilityCooldown = w.abilityCooldown > dt + EPS ? w.abilityCooldown - dt : 0;
      }
      if (!input.abilityPressed) return;
      const reason = refusal(w);
      if (reason) {
        ctx.bus.emit('ability:rejected', { actorId: w.actorId, reason });
        return;
      }
      if (!ctx.magic.trySpend(w.actorId, ability.mpCost, 'ability')) return;
      w.abilityActiveTimer = ability.durationSec;
      active = handler.modifiers?.(ability.params) ?? {};
      handler.start?.(w, ctx, ability.params, ability.durationSec);
      // Any magic with a dash block is a close-range assault.
      const dash = ability.params['dash'] as DashData | undefined;
      if (dash) startDash(w, look ?? w.orientation, dash, ctx.enemies);
      ctx.bus.emit('ability:activated', { actorId: w.actorId, abilityType: ability.type, durationSec: ability.durationSec });
      // Spending the last MP exhausts the caster, which ends the effect right away.
      if (down(w)) end(w);
    },

    sync(w) {
      if (w.abilityActiveTimer > 0 && down(w)) end(w);
    },
  };
}
