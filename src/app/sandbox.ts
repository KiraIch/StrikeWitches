/**
 * Phase 1 practice range. No data file or schema describes fixed targets, so the layout lives here.
 * Arena radius and spawn height follow the first mission of 04.
 */
import { v3 } from '../core/math';
import type { Target } from '../combat/projectiles';

export const ARENA_RADIUS_M = 3000;
export const SPAWN_POSITION = v3(0, 600, 0);
export const RANDOM_SEED = 1944;
/** Single-enemy test scene (05 §5.5). */
export const ENEMY_SPAWN = v3(0, 600, -700);
export const ENEMY_RESPAWN_SEC = 5;

const LAYOUT: readonly [number, number, number, number][] = [
  // x, y, z, radius
  [0, 600, -200, 6],
  [-80, 620, -350, 6],
  [90, 570, -450, 6],
  [0, 700, -600, 10],
  [-220, 560, -750, 10],
  [260, 660, -900, 10],
  [0, 600, -1400, 15],
  [700, 640, 0, 10],
  [-700, 640, 0, 10],
  [0, 640, 700, 10],
];

export const createTargets = (): Target[] =>
  LAYOUT.map(([x, y, z, radiusM], i) => ({
    targetId: `target_${i}`,
    position: v3(x, y, z),
    radiusM,
    hits: 0,
    lastHitTime: -1,
  }));
