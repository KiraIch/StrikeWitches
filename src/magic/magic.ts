/** MP ledger, hexagonal shield and exhaustion (02 §2.5–2.7). The only writer of MP. */
import type { EventBus } from '../core/eventBus';
import { angleBetweenDeg, FORWARD, rotate } from '../core/math';
import { identityModifiers, type MagicPort, type ModifierPort } from '../core/ports';
import type { CharacterData, InputSnapshot, Tuning, WitchState } from '../core/types';

const EPS = 1e-9;

export interface Magic extends MagicPort {
  /** Shield switching, upkeep and regeneration for one step. */
  update(input: InputSnapshot, dt: number): void;
}

export function createMagic(
  w: WitchState,
  character: CharacterData,
  tuning: Tuning,
  bus: EventBus,
  modifiers: ModifierPort = identityModifiers,
): Magic {
  const m = tuning.magic;
  const shieldMul = character.shieldMpMul ?? 1;
  const recoverAt = () => character.mpMax * m.exhaustRecoverRatio;

  function lowerShield(reason: 'released' | 'broken' | 'state'): void {
    if (w.shieldState === 'DOWN') return;
    w.shieldState = 'DOWN';
    w.shieldTimer = 0;
    bus.emit('magic:shieldLowered', { actorId: w.actorId, reason });
  }

  function exhaust(): void {
    if (w.exhausted) return;
    w.exhausted = true;
    lowerShield('state');
    bus.emit('magic:exhausted', { actorId: w.actorId });
  }

  /** Removes an already validated amount; reaching zero means exhaustion. */
  function drain(amount: number): void {
    if (amount <= 0) return;
    w.mp -= amount;
    w.regenDelay = m.regenDelaySec;
    if (w.mp <= EPS) {
      w.mp = 0;
      exhaust();
    }
  }

  function spendContinuous(actorId: string, basePerSec: number, dt: number): number {
    if (actorId !== w.actorId || w.exhausted) return 0;
    const cost = basePerSec * w.derived.mpCostMul * dt;
    if (cost <= 0) return 1;
    const paid = Math.min(cost, w.mp);
    drain(paid);
    return paid / cost;
  }

  function recover(actorId: string): void {
    if (actorId !== w.actorId || !w.exhausted) return;
    w.mp = Math.max(w.mp, recoverAt());
    w.exhausted = false;
    bus.emit('magic:recovered', { actorId });
  }

  const canSpend = (actorId: string, baseCost: number) =>
    actorId === w.actorId && !w.exhausted && w.mp >= baseCost * w.derived.mpCostMul - EPS;

  return {
    spendContinuous,
    recover,
    canSpend,
    grant(actorId, amount) {
      if (actorId === w.actorId && amount > 0) w.mp = Math.min(character.mpMax, w.mp + amount);
    },
    has: (actorId, threshold) => actorId === w.actorId && !w.exhausted && w.mp >= threshold - EPS,
    trySpend(actorId, baseCost) {
      if (!canSpend(actorId, baseCost)) return false;
      drain(baseCost * w.derived.mpCostMul);
      return true;
    },

    absorb(actorId, damage, toSource) {
      if (actorId !== w.actorId || w.shieldState !== 'UP' || damage <= 0) return damage;
      if (angleBetweenDeg(rotate(w.orientation, FORWARD), toSource) > character.shieldHalfAngleDeg) return damage;
      const perDamage = (w.derived.blockMpPerDamage * shieldMul) / modifiers.shieldStrengthMul();
      const cost = damage * perDamage;
      const position = { ...w.position };
      if (w.mp > cost) {
        drain(cost);
        bus.emit('magic:shieldBlocked', { actorId, position, damage, mpCost: cost });
        return 0;
      }
      const paid = w.mp;
      const blocked = paid / Math.max(perDamage, EPS);
      bus.emit('magic:shieldBlocked', { actorId, position, damage: blocked, mpCost: paid });
      bus.emit('magic:shieldBroken', { actorId, position });
      lowerShield('broken');
      w.shieldLock = m.shieldRedeployLockSec;
      drain(paid);
      exhaust();
      return Math.max(0, damage - blocked);
    },

    update(input, dt) {
      w.shieldLock = w.shieldLock > dt + EPS ? w.shieldLock - dt : 0;
      if (w.flightState === 'DEFEATED') {
        lowerShield('state');
        return;
      }
      if (w.exhausted) {
        // No regen delay and no R_mp while exhausted (02 §2.7).
        w.mp = Math.min(character.mpMax, w.mp + character.mpMax * m.exhaustRegenRatioPerSec * w.derived.mpRegenMul * dt);
        if (w.mp >= recoverAt() - EPS) recover(w.actorId);
        return;
      }

      const allowed = w.flightState === 'CRUISE' || w.flightState === 'BRAKE';
      if (w.shieldState === 'DOWN') {
        if (input.shield && allowed && w.shieldLock <= 0 && w.mp >= m.shieldMinMp - EPS) {
          w.shieldState = 'DEPLOYING';
          w.shieldTimer = m.shieldDeploySec;
        }
      } else if (!input.shield) lowerShield('released');
      else if (!allowed) lowerShield('state');

      // lowerShield and exhaustion above may have changed the state.
      if ((w.shieldState as string) !== 'DOWN') {
        // Upkeep starts with the press, blocking only after the deploy time.
        spendContinuous(w.actorId, m.shieldUpkeepMpPerSec * shieldMul, dt);
        if (w.shieldState === 'DEPLOYING') {
          w.shieldTimer -= dt;
          if (w.shieldTimer <= EPS) {
            w.shieldTimer = 0;
            w.shieldState = 'UP';
            bus.emit('magic:shieldRaised', { actorId: w.actorId });
          }
        }
      }

      if (w.regenDelay > EPS) w.regenDelay = Math.max(0, w.regenDelay - dt);
      else if (w.shieldState === 'DOWN' && !w.exhausted) {
        w.mp = Math.min(character.mpMax, w.mp + w.derived.mpRegenPerSec * dt);
      }
    },
  };
}
