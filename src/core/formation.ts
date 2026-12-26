import { add, v3, type Vec3 } from './math';
import type { Formation } from './types';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/** Positions of a wave formation; −Z is the front, toward the player (04 §4.5). */
export function formationPoints(formation: Formation, count: number, center: Vec3, spacing: number): Vec3[] {
  return Array.from({ length: count }, (_, i) => {
    if (formation === 'line') return add(center, v3((i - (count - 1) / 2) * spacing, 0, 0));
    if (formation === 'vee') {
      const rank = Math.ceil(i / 2);
      const side = i % 2 === 0 ? 1 : -1;
      // The leader is nearest the player, who sits toward +Z of a wave spawned ahead [設計假設].
      return add(center, v3(side * rank * spacing, 0, -rank * spacing));
    }
    if (formation === 'sphere') {
      const y = count <= 1 ? 0 : 1 - (2 * i) / (count - 1);
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const a = i * GOLDEN_ANGLE;
      return add(center, v3(Math.cos(a) * r * spacing, y * spacing, Math.sin(a) * r * spacing));
    }
    return { ...center };
  });
}
