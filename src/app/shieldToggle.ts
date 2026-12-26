/** A toggled shield must not stay armed after a refusal, or it would deploy by itself later. */
import type { InputSnapshot, Tuning, WitchState } from '../core/types';

/**
 * Call after a step. True when the shield was asked for, is down and cannot deploy on the next
 * step either. A boost that just ended for the shield is not a refusal.
 */
export function shieldRefused(w: WitchState, input: InputSnapshot, tuning: Tuning): boolean {
  if (!input.shield || w.shieldState !== 'DOWN') return false;
  const nextStepAllows =
    (w.flightState === 'CRUISE' || w.flightState === 'BRAKE') &&
    !w.exhausted &&
    w.shieldLock <= 0 &&
    w.mp >= tuning.magic.shieldMinMp;
  return !nextStepAllows;
}
