/**
 * Inherent magic (02 §2.8), dispatched by `ability.type` only. Cast conditions, timers and the
 * multipliers other modules read. Never branches on who the caster is.
 */
import type { EventBus } from '../core/eventBus';
import type { DamagePort, EnemyPort, MagicPort, ModifierPort } from '../core/ports';
import type { CharacterData, InputSnapshot, WeaponData, WitchState } from '../core/types';

const EPS = 1e-9;

export interface AbilityContext {
  character: CharacterData;
  mainWeapon: WeaponData;
  magic: MagicPort;
  damage: DamagePort;
  enemies: EnemyPort;
  bus: EventBus;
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

/** Reserved types have a schema but no effect yet: casting them is refused. */
const UNIMPLEMENTED: Handler = { ready: () => false };

const HANDLERS: Record<string, Handler> = {
  heal_aura: {
    // Allies and convoy ships arrive with missions; the radius then applies to them.
    tick: (w, ctx, p, dt) => ctx.damage.heal(w.actorId, num(p, 'healHpPerSec') * dt),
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
    }),
  },
  strength_burst: UNIMPLEMENTED,
  night_radar: UNIMPLEMENTED,
  storm_aoe: UNIMPLEMENTED,
};

export interface Abilities {
  modifiers: ModifierPort;
  /** Step 4 of 01 §1.5. `dt` is never time-scaled. */
  update(w: WitchState, input: InputSnapshot, dt: number): void;
  /** Ends the effect at once when the caster ran out of MP or fell during the step. */
  sync(w: WitchState): void;
}

export function createAbilities(ctx: AbilityContext): Abilities {
  const { ability } = ctx.character;
  const handler = HANDLERS[ability.type] ?? UNIMPLEMENTED;
  let active: Multipliers = {};
  const read = (key: keyof ModifierPort) => () => active[key] ?? 1;

  const down = (w: WitchState) => w.exhausted || w.hp <= 0;

  function end(w: WitchState): void {
    w.abilityActiveTimer = 0;
    // The cooldown counts from the end of the effect.
    w.abilityCooldown = ability.cooldownSec;
    active = {};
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
    },

    update(w, input, dt) {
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
      ctx.bus.emit('ability:activated', { actorId: w.actorId, abilityType: ability.type, durationSec: ability.durationSec });
      // Spending the last MP exhausts the caster, which ends the effect right away.
      if (down(w)) end(w);
    },

    sync(w) {
      if (w.abilityActiveTimer > 0 && down(w)) end(w);
    },
  };
}
