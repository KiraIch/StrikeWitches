/** Free 360-degree view (02 §2.3). The view orientation is part of the simulation state. */
import {
  clamp,
  cross,
  DEG,
  dot,
  FORWARD,
  length,
  normalize,
  quatFromAxisAngle,
  quatMul,
  quatNormalize,
  RIGHT,
  rotate,
  UP,
  type Quat,
} from '../core/math';

/** [設計假設] values stated in 02 §2.3 that have no tuning key. */
const LEVEL_MAX_PITCH_DEG = 75;
const LEVEL_IDLE_SEC = 0.5;
const LEVEL_RATE_DEG_PER_SEC = 45;

export interface LookState {
  orientation: Quat;
  idleSec: number;
}

export function updateLook(look: LookState, delta: { x: number; y: number }, dt: number): void {
  let q = look.orientation;
  if (delta.x !== 0 || delta.y !== 0) {
    look.idleSec = 0;
    // Local axes, so going over the top never snaps the view upright.
    q = quatMul(q, quatFromAxisAngle(UP, -delta.x));
    q = quatMul(q, quatFromAxisAngle(RIGHT, delta.y));
  } else {
    look.idleSec += dt;
  }

  const forward = rotate(q, FORWARD);
  const pitch = Math.asin(clamp(forward.y, -1, 1)) / DEG;
  if (look.idleSec >= LEVEL_IDLE_SEC - 1e-9 && Math.abs(pitch) < LEVEL_MAX_PITCH_DEG) {
    const right = rotate(q, RIGHT);
    const level = cross(forward, UP);
    if (length(level) > 1e-6) {
      const target = normalize(level);
      const roll = Math.atan2(dot(cross(right, target), forward), dot(right, target)) / DEG;
      const step = clamp(roll, -LEVEL_RATE_DEG_PER_SEC * dt, LEVEL_RATE_DEG_PER_SEC * dt);
      q = quatMul(quatFromAxisAngle(forward, step), q);
    }
  }
  look.orientation = quatNormalize(q);
}
