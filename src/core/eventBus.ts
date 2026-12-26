import type { Vec3 } from './math';
import type {
  AmmoType,
  AttackPhase,
  Cost,
  CoreStateName,
  FlightState,
  GameMode,
  PlateStateName,
  RejectReason,
  SavedLoadout,
  TransactionKind,
  Slot,
} from './types';

/** Implemented subset of the event table in 01 §1.6. */
export interface EventMap {
  'game:modeChanged': { from: GameMode; to: GameMode };
  'input:deviceChanged': { device: 'kbm' | 'gamepad' | 'touch' };
  'flight:stateChanged': { actorId: string; from: FlightState; to: FlightState };
  'flight:seaImpact': { actorId: string; damage: number };
  'magic:shieldRaised': { actorId: string };
  'magic:shieldLowered': { actorId: string; reason: 'released' | 'broken' | 'state' };
  'magic:shieldBlocked': { actorId: string; position: Vec3; damage: number; mpCost: number };
  'magic:shieldBroken': { actorId: string; position: Vec3 };
  'magic:exhausted': { actorId: string };
  'magic:recovered': { actorId: string };
  'ability:activated': { actorId: string; abilityType: string; durationSec: number };
  'ability:ended': { actorId: string; abilityType: string };
  'ability:rejected': { actorId: string; reason: 'mp' | 'cooldown' | 'state' | 'weapon' };
  'weapon:ammoFallback': { actorId: string; slot: Slot; reason: 'mp' };
  'melee:swung': { actorId: string; weaponId: string; origin: Vec3; direction: Vec3 };
  'melee:boltsCleared': { actorId: string; center: Vec3; count: number };
  'combat:actorHealed': { targetId: string; amount: number };
  'combat:actorDefeated': { targetId: string; sourceId: string };
  'enemy:spawned': { actorId: string; enemyId: string };
  'enemy:attackPhaseChanged': { actorId: string; attackInstanceId: number; attackId: string; phase: AttackPhase | 'COOLDOWN' };
  'enemy:plateHit': { actorId: string; plateId: string; damage: number; efficiency: number; position: Vec3 };
  'enemy:plateStateChanged': { actorId: string; plateId: string; from: PlateStateName; to: PlateStateName };
  'enemy:coreHit': { actorId: string; damage: number; position: Vec3 };
  'enemy:coreStateChanged': { actorId: string; from: CoreStateName; to: CoreStateName };
  'enemy:destroyed': { actorId: string; enemyId: string; position: Vec3 };
  'weapon:fired': {
    actorId: string;
    slot: Slot;
    hand: 0 | 1;
    weaponId: string;
    ammoType: AmmoType;
    muzzle: Vec3;
    direction: Vec3;
  };
  'weapon:reloadStarted': { actorId: string; slot: Slot; durationSec: number };
  'weapon:reloadFinished': { actorId: string; slot: Slot };
  'weapon:overheated': { actorId: string; slot: Slot; hand: 0 | 1 };
  'weapon:cooledDown': { actorId: string; slot: Slot; hand: 0 | 1 };
  'combat:actorDamaged': { targetId: string; sourceId: string; amount: number; position: Vec3 };
  'hangar:loadoutChanged': { characterId: string; loadout: SavedLoadout; panel: object };
  'hangar:transactionCompleted': { kind: TransactionKind; targetId: string; cost: Cost };
  'hangar:transactionRejected': { kind: TransactionKind; targetId: string; reason: RejectReason };
  'save:written': { revision: number };
  'save:failed': { reason: string };
  'asset:fallbackUsed': { assetId: string; reason: string };
}

export type EventType = keyof EventMap;
export type GameEvent<K extends EventType> = EventMap[K] & { simTime: number; seq: number };

export const MAX_EVENTS_PER_FLUSH = 2048;

export class EventBus {
  private queue: { type: EventType; payload: unknown }[] = [];
  private readonly handlers = new Map<EventType, ((e: never) => void)[]>();
  private seq = 0;
  private flushing = false;
  simTime = 0;

  on<K extends EventType>(type: K, handler: (e: GameEvent<K>) => void): void {
    const list = this.handlers.get(type) ?? [];
    list.push(handler as (e: never) => void);
    this.handlers.set(type, list);
  }

  emit<K extends EventType>(type: K, payload: EventMap[K]): void {
    this.queue.push({ type, payload: { ...payload, simTime: this.simTime, seq: this.seq++ } });
  }

  /** Delivers queued events FIFO, including ones emitted while delivering. */
  flush(): void {
    if (this.flushing) return;
    this.flushing = true;
    try {
      for (let i = 0; i < this.queue.length; i++) {
        if (i >= MAX_EVENTS_PER_FLUSH) throw new Error('event queue overflow');
        const { type, payload } = this.queue[i]!;
        for (const handler of this.handlers.get(type) ?? []) {
          try {
            handler(payload as never);
          } catch (error) {
            console.error(`event handler failed: ${type}`, error);
          }
        }
      }
    } finally {
      this.queue = [];
      this.flushing = false;
    }
  }
}
