/** Turns in the middle of a sortie (11 §2): friendly fire support, a supply drop, a relay worth shooting down [設計假設]. */
import type { EventBus } from '../core/eventBus';
import { FORWARD, sub, v3, type Vec3 } from '../core/math';
import { WING_PREFIX, type EnemyPort, type EnemySummary } from '../core/ports';
import type { MissionData, MissionEvent, MissionEventState, MissionState, Tuning } from '../core/types';
import { areaDamage } from '../stats/areaDamage';

/** Support counts as a companion: its kills are credited without lengthening the chain. */
export const SUPPORT_ID = `${WING_PREFIX}support`;

export interface MissionEventContext {
  mission: MissionData;
  state: MissionState;
  tuning: Tuning;
  bus: EventBus;
  enemies: EnemyPort;
  /** Drops this many pickups within the flyer's reach. */
  supply(count: number): void;
}

export interface MissionEvents {
  step(dt: number): void;
  /** Called for every enemy shot down. */
  destroyed(actorId: string): void;
}

/** What each event starts with; undefined for a sortie without any. */
export const createEventStates = (mission: MissionData): MissionEventState[] | undefined =>
  mission.events?.map((e) => ({
    state: 'waiting',
    timer: e.delaySec,
    shotsLeft: e.kind === 'support_strike' ? e.shots : 0,
    actorId: null,
  }));

export function createMissionEvents({ mission, state, tuning, bus, enemies, supply }: MissionEventContext): MissionEvents {
  const list = mission.events ?? [];
  const states = state.events ?? [];
  const announce = (event: MissionEvent, at: MissionEventState) =>
    bus.emit('mission:event', { missionId: mission.id, eventId: event.id, kind: event.kind, state: at.state });

  /** The largest hull in the air; targets the player may leave alone are not worth a shell. */
  function mainTarget(): EnemySummary | null {
    const optional = new Set([state.bounty?.actorId, ...states.map((s) => s.actorId)]);
    return enemies
      .targets()
      .filter((t) => !optional.has(t.actorId))
      .reduce<EnemySummary | null>((best, t) => (best && best.radiusM >= t.radiusM ? best : t), null);
  }

  function begin(event: MissionEvent, at: MissionEventState): void {
    at.state = 'active';
    announce(event, at);
    if (event.kind === 'supply_drop') {
      supply(event.count);
      at.state = 'done';
    } else if (event.kind === 'support_strike') at.timer = event.intervalSec;
    else {
      const [x, y, z] = event.centerM;
      const [sx, sy, sz] = mission.playerSpawnM;
      const point = v3(x, y, z);
      at.actorId = enemies.spawnOptional(event.enemyId, point, sub(v3(sx, sy, sz), point));
      at.timer = event.windowSec;
    }
  }

  function strike(event: Extract<MissionEvent, { kind: 'support_strike' }>, at: MissionEventState): void {
    const target = mainTarget();
    // Between waves, and while the hull is sealed, the guns hold their fire.
    if (!target || target.sealed) return;
    const position: Vec3 = { ...target.position };
    bus.emit('combat:blast', { position, radiusM: event.radiusM });
    areaDamage(enemies, tuning, position, FORWARD, event.radiusM, 360, { damage: event.damage, ap: event.ap, coreMul: 1 }, SUPPORT_ID);
    at.shotsLeft -= 1;
    at.timer = event.intervalSec;
    if (at.shotsLeft <= 0) at.state = 'done';
  }

  return {
    step(dt) {
      list.forEach((event, i) => {
        const at = states[i]!;
        if (at.state === 'waiting') {
          if (state.nextWave <= event.afterWave) return;
          at.timer = Math.max(0, at.timer - dt);
          if (at.timer === 0) begin(event, at);
        } else if (at.state === 'active') {
          at.timer = Math.max(0, at.timer - dt);
          if (at.timer > 0) return;
          if (event.kind === 'support_strike') return strike(event, at);
          enemies.withdraw(at.actorId!);
          at.state = 'missed';
          announce(event, at);
        }
      });
    },

    destroyed(actorId) {
      const i = states.findIndex((s) => s.state === 'active' && s.actorId === actorId);
      const event = list[i];
      if (event?.kind !== 'relay') return;
      states[i]!.state = 'won';
      enemies.jam(event.jamSec, event.shellCut);
      announce(event, states[i]!);
    },
  };
}
