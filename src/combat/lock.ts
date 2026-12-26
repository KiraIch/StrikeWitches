/** Target lock and the intercept point (02 §2.3). The lock never aims for the player. */
import { add, angleBetweenDeg, dot, FORWARD, length, rotate, scale, sub, type Quat, type Vec3 } from '../core/math';
import type { EnemyPort, EnemySummary } from '../core/ports';
import type { InputSnapshot, Tuning, WitchState } from '../core/types';

/** Keeps a valid lock, or moves it on a press: nearest to the crosshair, then the next one, then none. */
export function stepLock(w: WitchState, look: Quat, input: InputSnapshot, enemies: EnemyPort, tuning: Tuning, rangeMul = 1): void {
  const targets = enemies.targets();
  if (w.lockTargetId && !targets.some((t) => t.actorId === w.lockTargetId)) w.lockTargetId = null;
  if (!input.lockPressed) return;
  const view = rotate(look, FORWARD);
  const angle = (t: EnemySummary) => angleBetweenDeg(view, sub(t.position, w.position));
  const list = targets
    .filter((t) => length(sub(t.position, w.position)) <= tuning.camera.lockRangeM * rangeMul && angle(t) <= tuning.camera.lockConeDeg)
    .sort((a, b) => angle(a) - angle(b));
  const at = list.findIndex((t) => t.actorId === w.lockTargetId);
  const next = list[(at + 1) % Math.max(list.length, 1)]?.actorId ?? null;
  w.lockTargetId = next === w.lockTargetId ? null : next;
}

/**
 * Where to shoot so a round at `speed` meets a target moving at constant velocity, or null when no
 * positive real solution exists. Rounds do not inherit the shooter's velocity.
 */
export function leadPoint(from: Vec3, position: Vec3, velocity: Vec3, speed: number): Vec3 | null {
  const r = sub(position, from);
  const a = dot(velocity, velocity) - speed * speed;
  const b = 2 * dot(r, velocity);
  const c = dot(r, r);
  let time: number;
  if (Math.abs(a) < 1e-9) {
    if (Math.abs(b) < 1e-9) return null;
    time = -c / b;
  } else {
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const roots = [(-b - Math.sqrt(disc)) / (2 * a), (-b + Math.sqrt(disc)) / (2 * a)].filter((t) => t > 0);
    if (roots.length === 0) return null;
    time = Math.min(...roots);
  }
  return time > 0 ? add(position, scale(velocity, time)) : null;
}
