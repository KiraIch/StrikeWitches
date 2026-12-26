/** Phase 1 modes of 01 §1.5: BOOT -> PAUSED <-> SORTIE. */
import type { EventBus } from '../core/eventBus';
import type { GameMode } from '../core/types';

export class GameModes {
  current: GameMode = 'BOOT';

  constructor(private readonly bus: EventBus) {}

  go(to: GameMode): void {
    if (to === this.current) return;
    this.bus.simTime = 0;
    this.bus.emit('game:modeChanged', { from: this.current, to });
    this.current = to;
    queueMicrotask(() => this.bus.flush());
  }
}
