/** When pointer lock or a tap starts and stops a sortie. Gamepad Start and touch resume without any lock. */
import type { GameMode } from '../core/types';

export interface PointerHost {
  mode(): GameMode;
  /** The mission has its result: the banner is up and there is nothing left to pause or steer. */
  over(): boolean;
  locked(): boolean;
  requestLock(): void;
  pause(): void;
  resume(): void;
}

/** A click only asks for the lock; held keys and buttons are never touched. */
export function canvasClicked(host: PointerHost): void {
  if (!host.over() && !host.locked()) host.requestLock();
}

/** A sortie starts once the lock is really held; losing it always pauses, except when the result gave it up. */
export function pointerLockChanged(host: PointerHost): void {
  if (host.over()) return;
  if (!host.locked()) host.pause();
  else if (host.mode() !== 'SORTIE') host.resume();
}

/** Touch never uses pointer lock. Only a tap that both started and ended on the pause screen resumes. */
export class TapToStart {
  private armed: number | null = null;

  down(pointerId: number, mode: GameMode): void {
    if (mode === 'PAUSED') this.armed = pointerId;
  }

  up(pointerId: number, mode: GameMode, landscape: boolean): boolean {
    if (this.armed !== pointerId) return false;
    this.armed = null;
    return mode === 'PAUSED' && landscape;
  }

  cancel(pointerId: number): void {
    if (this.armed === pointerId) this.armed = null;
  }
}

/** Pause before a restart is accepted, so the retreat is seen [設計假設]. */
export const RESTART_DELAY_MS = 800;

/** After defeat, only a press that starts once the delay has passed, released by the same pointer, restarts. */
export class DefeatRestart {
  private since: number | null = null;
  private armed: number | null = null;

  update(defeated: boolean, nowMs: number): void {
    if (!defeated) this.since = this.armed = null;
    else this.since ??= nowMs;
  }

  /** Also the gate for a newly pressed gamepad Start. */
  ready(nowMs: number): boolean {
    return this.since !== null && nowMs - this.since >= RESTART_DELAY_MS;
  }

  down(pointerId: number, nowMs: number): void {
    if (this.ready(nowMs)) this.armed = pointerId;
  }

  up(pointerId: number): boolean {
    if (this.armed !== pointerId) return false;
    this.armed = null;
    return true;
  }

  cancel(pointerId: number): void {
    if (this.armed === pointerId) this.armed = null;
  }
}
