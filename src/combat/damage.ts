/** The only writer of witch HP (01 §1.4). */
import type { EventBus } from '../core/eventBus';
import type { DamagePort, MagicPort } from '../core/ports';
import type { Tuning, WitchState } from '../core/types';

export function createDamagePort(w: WitchState, magic: MagicPort, tuning: Tuning, bus: EventBus): DamagePort {
  const f = tuning.flight;
  return {
    applyToActor(targetId, damage, source) {
      if (targetId !== w.actorId || w.hp <= 0 || damage <= 0) return;
      // Invulnerable frames cost neither HP nor MP (04 §4.4).
      if (w.flightState === 'EVADE' && f.evadeDurationSec - w.flightTimer < f.evadeIframeSec - 1e-9) return;
      const through = magic.absorb(targetId, damage, source.toSource);
      if (through <= 0) return;
      w.hp = Math.max(0, w.hp - through);
      bus.emit('combat:actorDamaged', { targetId, sourceId: source.sourceId, amount: through, position: { ...w.position } });
      if (w.hp === 0) bus.emit('combat:actorDefeated', { targetId, sourceId: source.sourceId });
    },
    heal(targetId, amount) {
      if (targetId !== w.actorId || w.hp <= 0 || amount <= 0) return;
      const healed = Math.min(amount, w.hpMax - w.hp);
      if (healed <= 0) return;
      w.hp += healed;
      bus.emit('combat:actorHealed', { targetId, amount: healed });
    },
  };
}
