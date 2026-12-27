/** Advice on enemy types: each one is introduced in the first mission that sends it (11 §1). */
import type { MissionData } from '../core/types';
import type { Registry } from '../data/registry';

/** Enemy id to its line, for the types that make their debut in this mission; endless introduces everything. */
export function debutHints(registry: Pick<Registry, 'missions' | 'enemies'>, mission: MissionData): Map<string, string> {
  const uses = (m: MissionData) => new Set([...m.waves.flatMap((w) => w.spawns.map((s) => s.enemyId)), ...(m.bounty ? [m.bounty.enemyId] : []), ...(m.events ?? []).flatMap((e) => (e.kind === 'relay' ? [e.enemyId] : []))]);
  const earlier = new Set(
    mission.objective.type === 'endless' ? [] : registry.missions.filter((m) => m.objective.type !== 'endless' && m.order < mission.order).flatMap((m) => [...uses(m)]),
  );
  const here = uses(mission);
  return new Map(
    registry.enemies.flatMap((e) => (e.hint && here.has(e.id) && !earlier.has(e.id) ? [[e.id, `${e.displayName}：${e.hint}`] as const] : [])),
  );
}
