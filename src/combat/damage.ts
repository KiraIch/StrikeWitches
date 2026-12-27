/** The only writer of witch HP (01 §1.4). */
import type { EventBus } from '../core/eventBus';
import type { DamagePort, MagicPort, ScorePort } from '../core/ports';
import type { ConvoyShip, Tuning, WitchState } from '../core/types';

export function createDamagePort(
  w: WitchState,
  magic: MagicPort,
  tuning: Tuning,
  bus: EventBus,
  convoy: readonly ConvoyShip[] = [],
  /** A raised shield blocks for ships within this distance of its owner. */
  shieldCoverM = 0,
  score?: ScorePort,
): DamagePort {
  const f = tuning.flight;
  const hitShip = (ship: ConvoyShip, damage: number, sourceId: string) => {
    ship.hp = Math.max(0, ship.hp - damage);
    bus.emit('combat:actorDamaged', { targetId: ship.actorId, sourceId, amount: damage, position: { ...ship.position }, toSource: null });
    if (ship.hp > 0) return;
    ship.alive = false;
    bus.emit('combat:actorDefeated', { targetId: ship.actorId, sourceId });
  };
  return {
    applyToActor(targetId, damage, source) {
      const ship = convoy.find((s) => s.alive && s.actorId === targetId);
      if (ship && damage > 0) {
        const { x, y, z } = ship.position;
        const near = shieldCoverM > 0 && Math.hypot(x - w.position.x, y - w.position.y, z - w.position.z) <= shieldCoverM;
        // The shield takes what comes from the side it faces, at its usual cost.
        const through = near ? magic.absorb(w.actorId, damage, source.toSource) : damage;
        if (through > 0) hitShip(ship, through, source.sourceId);
        return;
      }
      if (targetId !== w.actorId || w.hp <= 0 || damage <= 0) return;
      // Invulnerable frames cost neither HP nor MP (04 §4.4).
      if (w.flightState === 'EVADE' && f.evadeDurationSec - w.flightTimer < f.evadeIframeSec - 1e-9) {
        if (source.ambient || w.evadeRewarded) return;
        w.evadeRewarded = true;
        magic.grant(targetId, tuning.reward.perfectEvadeMp);
        score?.perfectEvade();
        bus.emit('combat:perfectEvade', { actorId: targetId, sourceId: source.sourceId, position: { ...w.position } });
        return;
      }
      const through = magic.absorb(targetId, damage, source.toSource);
      if (through <= 0) return;
      if (!source.selfInflicted) score?.damaged(Math.min(through, w.hp));
      w.hp = Math.max(0, w.hp - through);
      bus.emit('combat:actorDamaged', { targetId, sourceId: source.sourceId, amount: through, position: { ...w.position }, toSource: source.ambient ? null : { ...source.toSource } });
      if (w.hp === 0) bus.emit('combat:actorDefeated', { targetId, sourceId: source.sourceId });
    },
    slow(targetId, thrustMul, sec) {
      if (targetId !== w.actorId || w.hp <= 0) return;
      // Evading through a breath leaves no frost behind.
      if (w.flightState === 'EVADE') return;
      w.chillMul = thrustMul;
      w.chillSec = sec;
    },
    heal(targetId, amount) {
      const ship = convoy.find((s) => s.alive && s.actorId === targetId);
      if (ship && amount > 0) {
        ship.hp = Math.min(ship.hpMax, ship.hp + amount);
        return;
      }
      if (targetId !== w.actorId || w.hp <= 0 || amount <= 0) return;
      const healed = Math.min(amount, w.hpMax - w.hp);
      if (healed <= 0) return;
      w.hp += healed;
      bus.emit('combat:actorHealed', { targetId, amount: healed });
    },
  };
}
