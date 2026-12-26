/** Combat feedback state (09 A1, A2): plain data and timers, no drawing. */
import type { Vec3 } from '../../core/math';

export const MARKER_SEC = 0.12;
export const KILL_SEC = 0.35;
export const KILL_TEXT_SEC = 0.8;
export const NUMBER_MERGE_SEC = 0.25;
export const NUMBER_SEC = 0.7;
export const NUMBER_RISE_PX = 28;
export const NUMBER_MAX = 12;
export const NUMBER_MAX_TOUCH = 6;
export const DIRECTION_SEC = 1;
export const DIRECTION_MAX = 4;
export const DIRECTION_MERGE_DEG = 30;
export const INCOMING_GAP_SEC = 0.4;
export const HITSTOP_GAP_SEC = 0.35;

export type HitKind = 'normal' | 'pierce' | 'glance' | 'core';

export interface DamageNumber {
  key: string;
  kind: HitKind;
  amount: number;
  position: Vec3;
  born: number;
  updated: number;
}

export class Feedback {
  marker: { kind: HitKind; until: number } | null = null;
  kill: { name: string; born: number } | null = null;
  numbers: DamageNumber[] = [];
  /** Screen angles in radians toward damage sources, 0 to the right. */
  directions: { angle: number; born: number }[] = [];
  maxNumbers = NUMBER_MAX;

  hit(actorId: string, part: string, kind: HitKind, amount: number, position: Vec3, now: number): void {
    this.marker = { kind, until: now + MARKER_SEC };
    const key = `${actorId}/${part}`;
    const open = this.numbers.find((n) => n.key === key && now - n.updated <= NUMBER_MERGE_SEC);
    if (open) {
      Object.assign(open, { amount: open.amount + amount, kind, position: { ...position }, updated: now });
      return;
    }
    this.numbers.push({ key, kind, amount, position: { ...position }, born: now, updated: now });
    while (this.numbers.length > this.maxNumbers) this.numbers.shift();
  }

  killed(name: string, now: number): void {
    this.kill = { name, born: now };
  }

  damagedFrom(angle: number, now: number): void {
    const near = (DIRECTION_MERGE_DEG * Math.PI) / 180;
    const open = this.directions.find((d) => Math.abs(Math.atan2(Math.sin(d.angle - angle), Math.cos(d.angle - angle))) <= near);
    if (open) Object.assign(open, { angle, born: now });
    else this.directions.push({ angle, born: now });
    while (this.directions.length > DIRECTION_MAX) this.directions.shift();
  }

  prune(now: number): void {
    if (this.marker && now >= this.marker.until) this.marker = null;
    if (this.kill && now - this.kill.born >= KILL_TEXT_SEC) this.kill = null;
    this.numbers = this.numbers.filter((n) => now - n.updated < NUMBER_SEC);
    this.directions = this.directions.filter((d) => now - d.born < DIRECTION_SEC);
  }
}

/** One warning tone per attack instance, never closer than the global gap. */
export class IncomingGate {
  private readonly seen = new Set<number>();
  private last = -Infinity;

  allow(attackInstanceId: number, now: number): boolean {
    if (this.seen.has(attackInstanceId) || now - this.last < INCOMING_GAP_SEC) return false;
    this.seen.add(attackInstanceId);
    this.last = now;
    return true;
  }
}

export const HITSTOP = {
  plate: { scale: 0.35, sec: 0.04 },
  kill: { scale: 0.2, sec: 0.07 },
  boss: { scale: 0.15, sec: 0.12 },
} as const;

/** Slows the time handed to the clock; the fixed step itself is untouched. Times are real seconds. */
export class HitStop {
  private until = 0;
  private scale = 1;
  private started = -Infinity;

  constructor(private readonly enabled: boolean) {}

  trigger(kind: keyof typeof HITSTOP, now: number): void {
    if (!this.enabled) return;
    const { scale, sec } = HITSTOP[kind];
    // No stacking: a longer stop may replace a running one, a new one waits out the gap.
    if (now < this.until) {
      if (now + sec > this.until) Object.assign(this, { until: now + sec, scale });
      return;
    }
    if (now - this.started < HITSTOP_GAP_SEC) return;
    Object.assign(this, { until: now + sec, scale, started: now });
  }

  mul(now: number): number {
    return now < this.until ? this.scale : 1;
  }
}
