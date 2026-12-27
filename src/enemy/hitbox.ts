/** Part collision of 04 §4.2: OBB and sphere plates plus the core sphere, in enemy space. */
import { add, angleBetweenDeg, clamp, conjugate, dot, length, normalize, rotate, scale, sub, v3, type Vec3 } from '../core/math';
import type { EnemyHit, MeleeHit } from '../core/ports';
import type { CoreData, EnemyAttackData, EnemyData, EnemyState, PlateData, PlateState } from '../core/types';

/** Distances closer than this count as equal; the outer layer then comes first. */
const TIE_M = 0.001;
const CORE_LAYER = 99;
const CLOUD_LAYER = 98;
/** Plate id of the cloud shield around a core. */
export const CLOUD_ID = '@cloud';

/** The core in charge now: the true core once the first one has fallen (04 §4.0). */
export const coreDataOf = (data: EnemyData, state: EnemyState): CoreData | null =>
  state.coreStage === 1 ? data.traits.trueCore
    : state.coreSlot !== undefined && data.core ? { ...data.core, offsetM: data.plates[state.coreSlot]!.offsetM } : data.core;

/** The cloud reaches one core diameter from the core centre [設計假設]. */
export const cloudRadius = (core: CoreData): number => core.diameterM;

export const toVec = ([x, y, z]: readonly [number, number, number]): Vec3 => v3(x, y, z);

export function raySphereLocal(origin: Vec3, direction: Vec3, center: Vec3, radius: number): number | null {
  const toCenter = sub(center, origin);
  const along = dot(toCenter, direction);
  const miss2 = dot(toCenter, toCenter) - along * along;
  if (miss2 > radius * radius) return null;
  const half = Math.sqrt(radius * radius - miss2);
  if (along + half < 0) return null;
  return Math.max(0, along - half);
}

/** Slab test; 0 when the ray starts inside. */
export function rayBox(origin: Vec3, direction: Vec3, center: Vec3, size: readonly [number, number, number]): number | null {
  let near = 0;
  let far = Infinity;
  const axes = ['x', 'y', 'z'] as const;
  for (let i = 0; i < 3; i++) {
    const k = axes[i]!;
    const half = size[i]! / 2;
    const o = origin[k] - center[k];
    const d = direction[k];
    if (Math.abs(d) < 1e-12) {
      if (Math.abs(o) > half) return null;
      continue;
    }
    const a = (-half - o) / d;
    const b = (half - o) / d;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return null;
  }
  return near;
}

export function boundingRadius(data: EnemyData): number {
  const parts = data.plates.map((p) => length(toVec(p.offsetM)) + length(toVec(p.sizeM)) / 2);
  for (const core of [data.core, data.traits.trueCore]) {
    if (core) parts.push(length(toVec(core.offsetM)) + core.diameterM / 2);
  }
  return Math.max(...parts);
}

export const isOpen = (p: PlateState): boolean => p.state === 'BROKEN' || p.state === 'REGENERATING';

/** A sector is open when every plate on that path to the core is broken or regrowing. */
export function anySectorOpen(data: EnemyData, state: EnemyState): boolean {
  // A wandering core is covered by the section it sits in and by nothing else.
  if (state.coreSlot !== undefined) return isOpen(state.plates[state.coreSlot]!);
  const closed = new Set<string>();
  const sectors = new Set<string>();
  data.plates.forEach((plate, i) => {
    if (plate.offPath) return;
    sectors.add(plate.sector);
    if (!isOpen(state.plates[i]!)) closed.add(plate.sector);
  });
  return [...sectors].some((s) => !closed.has(s));
}

function rayPlate(origin: Vec3, direction: Vec3, plate: PlateData): number | null {
  return plate.shape === 'sphere'
    ? raySphereLocal(origin, direction, toVec(plate.offsetM), Math.min(...plate.sizeM) / 2)
    : rayBox(origin, direction, toVec(plate.offsetM), plate.sizeM);
}

export function raycastEnemy(
  data: EnemyData,
  state: EnemyState,
  origin: Vec3,
  direction: Vec3,
  maxDistance: number,
): EnemyHit[] {
  const reach = raySphereLocal(origin, direction, state.position, boundingRadius(data));
  if (reach === null || reach > maxDistance) return [];
  const inverse = conjugate(state.orientation);
  const o = rotate(inverse, sub(origin, state.position));
  const d = rotate(inverse, direction);
  const hits: EnemyHit[] = [];
  data.plates.forEach((plate, i) => {
    const live = state.plates[i]!;
    if (live.state === 'BROKEN') return;
    const distance = rayPlate(o, d, plate);
    if (distance === null || distance > maxDistance) return;
    hits.push({
      actorId: state.actorId,
      part: 'plate',
      plateId: plate.id,
      distance,
      layer: plate.layer,
      armorValue: plate.armorValue,
      regenerating: live.state === 'REGENERATING',
      coreHidden: false,
      markMul: 1,
    });
  });
  const core = coreDataOf(data, state);
  if (core && state.core) {
    const cloud = data.traits.cloudShield;
    if (cloud && state.cloud && state.cloud.hp > 0) {
      const at = raySphereLocal(o, d, toVec(core.offsetM), cloudRadius(core));
      if (at !== null && at <= maxDistance) {
        hits.push({
          actorId: state.actorId,
          part: 'plate',
          plateId: CLOUD_ID,
          distance: at,
          layer: CLOUD_LAYER,
          armorValue: cloud.armorValue,
          regenerating: false,
          coreHidden: false,
          markMul: 1,
        });
      }
    }
    const distance = raySphereLocal(o, d, toVec(core.offsetM), core.diameterM / 2);
    if (distance !== null && distance <= maxDistance) {
      hits.push({
        actorId: state.actorId,
        part: 'core',
        plateId: '',
        distance,
        layer: CORE_LAYER,
        armorValue: 0,
        regenerating: false,
        coreHidden: !anySectorOpen(data, state),
        markMul: 1,
      });
    }
  }
  return hits.sort(compareHits);
}

export const compareHits = (a: EnemyHit, b: EnemyHit): number =>
  Math.abs(a.distance - b.distance) < TIE_M ? a.layer - b.layer : a.distance - b.distance;

export const worldPoint = (state: EnemyState, offset: Vec3): Vec3 =>
  add(state.position, rotate(state.orientation, offset));

/** Where to aim: the middle of the body, or the glowing section that hides a wandering core. */
export const focusPoint = (data: EnemyData, state: EnemyState): Vec3 =>
  state.coreSlot === undefined ? state.position : worldPoint(state, toVec(data.plates[state.coreSlot]!.offsetM));

export const isMarked = (state: EnemyState, simTime: number): boolean =>
  state.core !== null && state.core.markedUntil > simTime;

/** Whether the core is shown: opened shells ('sense' cores stay unseen) or a revealing mark. */
export function coreVisible(data: EnemyData, state: EnemyState, simTime: number): boolean {
  const core = coreDataOf(data, state);
  if (!core || !state.core || state.core.state === 'DESTROYED' || state.disguised) return false;
  if (isMarked(state, simTime) && state.core.markReveals) return true;
  return core.detection !== 'sense' && state.core.state === 'EXPOSED';
}

/** Closest point of a plate to `p`, in enemy space. */
function closestOnPlate(p: Vec3, plate: PlateData): Vec3 {
  const c = toVec(plate.offsetM);
  if (plate.shape === 'sphere') return closestOnSphere(p, c, Math.min(...plate.sizeM) / 2);
  const [x, y, z] = plate.sizeM;
  return v3(
    clamp(p.x, c.x - x / 2, c.x + x / 2),
    clamp(p.y, c.y - y / 2, c.y + y / 2),
    clamp(p.z, c.z - z / 2, c.z + z / 2),
  );
}

function closestOnSphere(p: Vec3, center: Vec3, radius: number): Vec3 {
  const d = sub(p, center);
  const l = length(d);
  return l <= radius ? p : add(center, scale(d, radius / l));
}

/**
 * The one part a swing hits (02 §2.10): the first part straight ahead [設計假設], otherwise the
 * closest part whose nearest point is inside the arc. A hidden core cannot be cut.
 */
export function meleeHit(
  data: EnemyData,
  state: EnemyState,
  origin: Vec3,
  forward: Vec3,
  rangeM: number,
  arcDeg: number,
): MeleeHit | null {
  const reachable = (h: EnemyHit) => !(h.part === 'core' && h.coreHidden);
  const ray = (aim: Vec3, maxDistance: number) => raycastEnemy(data, state, origin, aim, maxDistance).filter(reachable);
  // As for rounds (04 §4.2), a regrowing plate does not shield the core behind it.
  const unshielded = (hits: EnemyHit[]) => hits.find((h) => !h.regenerating);

  const along = ray(forward, rangeM);
  const behind = unshielded(along);
  const ahead = behind?.part === 'core' ? behind : along[0];
  if (ahead) return { ...ahead, position: add(origin, scale(forward, ahead.distance)) };

  const inverse = conjugate(state.orientation);
  const o = rotate(inverse, sub(origin, state.position));
  const points: { plateId: string; point: Vec3 }[] = [];
  data.plates.forEach((plate, i) => {
    if (state.plates[i]!.state !== 'BROKEN') points.push({ plateId: plate.id, point: closestOnPlate(o, plate) });
  });
  const coreData = coreDataOf(data, state);
  if (coreData) {
    points.push({ plateId: '', point: closestOnSphere(o, toVec(coreData.offsetM), coreData.diameterM / 2) });
    if (state.cloud && state.cloud.hp > 0) {
      points.push({ plateId: CLOUD_ID, point: closestOnSphere(o, toVec(coreData.offsetM), cloudRadius(coreData)) });
    }
  }

  let best: MeleeHit | null = null;
  let core: MeleeHit | null = null;
  for (const { plateId, point } of points) {
    const world = add(state.position, rotate(state.orientation, point));
    const to = sub(world, origin);
    const distance = length(to);
    if (distance > rangeM) continue;
    if (distance > 0.01 && angleBetweenDeg(forward, to) > arcDeg / 2) continue;
    // The core must be in line of sight; a plate is described by the hit record of the ray toward it.
    const hits = ray(distance > 0.01 ? normalize(to) : forward, rangeM + 0.1);
    const seen = unshielded(hits);
    const hit = plateId === '' ? (seen?.part === 'core' ? seen : undefined) : hits.find((h) => h.plateId === plateId);
    if (!hit) continue;
    const found = { ...hit, distance, position: world };
    if (hit.part === 'core') core = found;
    if (!best || distance < best.distance) best = found;
  }
  return best?.regenerating && core ? core : best;
}

export function segmentDistance(point: Vec3, origin: Vec3, direction: Vec3, max: number): { distance: number; along: number } {
  const along = Math.max(0, Math.min(max, dot(sub(point, origin), direction)));
  return { distance: length(sub(point, add(origin, scale(direction, along)))), along };
}

/** Marks the beams of running attacks that pass within reach and come from inside the arc. */
export function cutBeams(
  enemies: readonly EnemyState[],
  attackData: (id: string) => EnemyAttackData,
  center: Vec3,
  forward: Vec3,
  arcDeg: number,
  reachM: number,
  sec: number,
): void {
  for (const enemy of enemies) {
    const attack = enemy.attack;
    if (!enemy.alive || !attack || attack.phase !== 'ACTIVE') continue;
    const data = attackData(attack.attackId);
    // A breath cone is not a beam that a blade can part.
    if (data.kind !== 'beam' || data.pattern === 'freeze_cone') continue;
    const hit = attack.beams.flatMap((beam, index) => {
      const near = segmentDistance(center, beam.origin, beam.direction, beam.lengthM).distance <= reachM + data.widthM / 2;
      return near && angleBetweenDeg(forward, scale(beam.direction, -1)) <= arcDeg / 2 ? [index] : [];
    });
    if (hit.length === 0) continue;
    attack.cutSec = sec;
    attack.cutBeams = hit;
  }
}
