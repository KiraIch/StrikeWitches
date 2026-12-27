/**
 * Enemy hull pieces: faceted prisms that fill their collision box (front, side and top projections
 * cover at least 85 %) and stick out of it by no more than 3 % or 0.4 m.
 */
import * as THREE from 'three';
import type { EnemyLook } from '../../core/types';
import { addRim, crackTexture, facetTexture, hexTexture, shared } from './materials';

/** Metres covered by one repeat of the glow mask. */
const TILE_M = 10;
/** Middle of the solid corner block of the mask. */
const LIT_UV = 2 / 128;

/** Lightness of the sections of a large body, so its parts read apart: trunk, outer sections, caps. */
export const SECTION_TONES = [1, 1.7, 0.6] as const;

export function plateGeometry(look: EnemyLook, [x, y, z]: readonly [number, number, number], tone = 1): THREE.BufferGeometry {
  const position: number[] = [];
  const color: number[] = [];
  const uv: number[] = [];
  const hull = new THREE.Color(look.hull).multiplyScalar(tone);
  const bevel = new THREE.Color(look.bevel).multiplyScalar(tone);
  const lit = new THREE.Color(look.seam);
  const c = look.chamfer;
  const ring = (at: number, sx: number, sy: number): THREE.Vector3[] => {
    const outline: [number, number][] = [
      [-0.5 + c, -0.5], [0.5 - c, -0.5], [0.5, -0.5 + c], [0.5, 0.5 - c],
      [0.5 - c, 0.5], [-0.5 + c, 0.5], [-0.5, 0.5 - c], [-0.5, -0.5 + c],
    ];
    return outline.map(([px, py]) => new THREE.Vector3(px * x * sx, py * y * sy, at * z));
  };
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const tri = (a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3, tint: THREE.Color, glowing = false) => {
    const n = ab.subVectors(b, a).cross(ac.subVectors(d, a));
    const ax = Math.abs(n.x);
    const ay = Math.abs(n.y);
    const az = Math.abs(n.z);
    for (const p of [a, b, d]) {
      position.push(p.x, p.y, p.z);
      color.push(tint.r, tint.g, tint.b);
      // Box projection, so the pattern never stretches with the plate size.
      if (glowing) uv.push(LIT_UV, LIT_UV);
      else if (ax >= ay && ax >= az) uv.push(p.z / TILE_M, p.y / TILE_M);
      else if (ay >= az) uv.push(p.x / TILE_M, p.z / TILE_M);
      else uv.push(p.x / TILE_M, p.y / TILE_M);
    }
  };
  // Cut like a crystal: the faces of a section differ a little in lightness, and those without raised
  // detail are hollowed toward their middle. The rims stay where they were, so the outline does too.
  const cut = new THREE.Color();
  const facet = (a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3, tint: THREE.Color, k: number) =>
    tri(a, b, d, cut.copy(tint).multiplyScalar(0.84 + ((k * 5) % 7) * 0.055));
  const depth = Math.min(x, y, z) * 0.13;
  const hollow = (corners: THREE.Vector3[], tint: THREE.Color, k: number) => {
    const middle = corners.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(corners.length);
    const normal = new THREE.Vector3().subVectors(corners[1]!, corners[0]!).cross(ac.subVectors(corners[2]!, corners[0]!)).normalize();
    middle.addScaledVector(normal, -depth);
    corners.forEach((p, i) => facet(p, corners[(i + 1) % corners.length]!, middle, tint, k + i));
  };
  const rings = [ring(-0.5, look.noseX, look.noseY), ring(look.waist * 0.8, 1, 1), ring(0.5, look.tailX, look.tailY)];
  for (let s = 0; s < 2; s++) {
    const near = rings[s]!;
    const far = rings[s + 1]!;
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      const tint = i % 2 ? bevel : hull;
      // Emitters and ridges sit on the broad faces of the types that have them.
      if (i % 2 || (!look.redPanels && i !== 4)) hollow([near[i]!, near[j]!, far[j]!, far[i]!], tint, s * 8 + i);
      else {
        facet(near[i]!, near[j]!, far[j]!, tint, i);
        facet(near[i]!, far[j]!, far[i]!, tint, i + 1);
      }
    }
  }
  const cap = (r: THREE.Vector3[], flip: boolean, tint: THREE.Color) => {
    for (let i = 1; i < 7; i++) tri(r[0]!, r[flip ? i + 1 : i]!, r[flip ? i : i + 1]!, tint);
  };
  if (look.redPanels) cap(rings[0]!, true, bevel);
  else hollow([...rings[0]!].reverse(), bevel, 3);
  hollow(rings[2]!, bevel, 5);

  // Raised detail stays inside the allowed overhang.
  const lift = Math.min(0.03 * y, 0.4);
  const top = y / 2;
  const strip = (cx: number, cz: number, w: number, d: number) => {
    const p = (dx: number, dz: number, up: number) => new THREE.Vector3(cx + dx * w, top + up, cz + dz * d);
    const peak = [p(0, -0.5, lift), p(0, 0.5, lift)];
    tri(p(-0.5, -0.5, 0), p(-0.5, 0.5, 0), peak[1]!, lit, true);
    tri(p(-0.5, -0.5, 0), peak[1]!, peak[0]!, lit, true);
    tri(peak[0]!, peak[1]!, p(0.5, 0.5, 0), bevel);
    tri(peak[0]!, p(0.5, 0.5, 0), p(0.5, -0.5, 0), bevel);
  };
  const mid = look.waist * 0.8 * z;
  if (look.detail === 'ridge') strip(0, mid * 0.5, x * 0.07, z * 0.6);
  if (look.detail === 'slit') for (const s of [-1, 1]) strip(s * x * 0.22, mid * 0.5, x * 0.05, z * 0.35);
  if (look.detail === 'steps') for (const k of [-0.2, 0, 0.2]) strip(0, mid * 0.3 + k * z, x * 0.6, z * 0.05);
  if (look.detail === 'notch') strip(0, mid, x * 0.18, z * 0.2);
  if (look.detail === 'ports') for (const s of [-0.25, 0, 0.25]) strip(s * x, mid, x * 0.1, z * 0.12);

  if (look.redPanels) {
    // Emitter cells lie on the real faces: a dark-rimmed hexagon inside a ring.
    const cell = (at: THREE.Vector3, normal: THREE.Vector3, radius: number) => {
      const n = normal.clone().normalize();
      const u = new THREE.Vector3(Math.abs(n.x) > 0.7 ? 0 : 1, Math.abs(n.x) > 0.7 ? 1 : 0, 0).cross(n).normalize();
      const w = n.clone().cross(u);
      const raise = Math.min(0.02 * Math.min(x, y, z), 0.12);
      const p = (k: number, r: number) =>
        at.clone().addScaledVector(n, raise).addScaledVector(u, Math.cos((k * Math.PI) / 3) * r).addScaledVector(w, Math.sin((k * Math.PI) / 3) * r);
      for (let k = 0; k < 6; k++) {
        tri(p(0, 0), p(k, radius * 0.62), p(k + 1, radius * 0.62), lit, true);
        tri(p(k, radius * 0.8), p(k, radius), p(k + 1, radius), lit, true);
        tri(p(k, radius * 0.8), p(k + 1, radius), p(k + 1, radius * 0.8), lit, true);
      }
    };
    const front = (mid - z / 2) / 2;
    const rear = (mid + z / 2) / 2;
    const side = Math.min(x, y, z) * 0.14 + Math.min(y, z) * 0.06;
    const run = Math.max(0.01, mid + z / 2);
    const runBack = Math.max(0.01, z / 2 - mid);
    cell(new THREE.Vector3(0, (y * (1 + look.noseY)) / 4, front), new THREE.Vector3(0, run, (-y * (1 - look.noseY)) / 2), side);
    cell(new THREE.Vector3(0, (-y * (1 + look.tailY)) / 4, rear), new THREE.Vector3(0, -runBack, (y * (1 - look.tailY)) / 2), side);
    cell(new THREE.Vector3((x * (1 + look.tailX)) / 4, 0, rear), new THREE.Vector3(runBack, 0, (x * (1 - look.tailX)) / 2), side);
    cell(new THREE.Vector3((-x * (1 + look.noseX)) / 4, 0, front), new THREE.Vector3(-run, 0, (-x * (1 - look.noseX)) / 2), side);
    // The face it turns to its prey carries the largest one.
    const bow = Math.min(x * look.noseX, y * look.noseY) * 0.24;
    cell(new THREE.Vector3(0, 0, -z / 2), new THREE.Vector3(0, 0, -1), bow);
    const wide = x * look.noseX > y * look.noseY;
    if (Math.max(x, y) > 1.6 * Math.min(x, y)) {
      for (const s of [-1, 1]) cell(new THREE.Vector3(wide ? s * x * 0.27 : 0, wide ? 0 : s * y * 0.27, -z / 2), new THREE.Vector3(0, 0, -1), bow * 0.6);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  return geometry;
}

export interface HullMaterials {
  normal: THREE.MeshLambertMaterial;
  /** Brighter twins of `normal` for the phases of an attack; `charge` is pulsed by the view. */
  warn: THREE.MeshLambertMaterial;
  charge: THREE.MeshLambertMaterial;
  active: THREE.MeshLambertMaterial;
  /** Still whole, but well shot at. */
  worn: THREE.MeshLambertMaterial;
  cracked: THREE.MeshLambertMaterial;
  regen: THREE.MeshLambertMaterial;
  /** What can be seen of a cloaked body. */
  shimmer: THREE.MeshLambertMaterial;
}

function hull(look: EnemyLook, emissive: string, glow: number, opacity = 1, transparent = opacity < 1, split = false): THREE.MeshLambertMaterial {
  return addRim(new THREE.MeshLambertMaterial({
    vertexColors: true,
    emissive,
    emissiveIntensity: glow,
    emissiveMap: split ? crackTexture() : look.pattern === 'hex' ? hexTexture() : facetTexture(),
    flatShading: true,
    transparent,
    opacity,
  }));
}

/** One set per type, shared by every enemy of that type until the sortie ends. */
export function hullMaterials(look: EnemyLook): HullMaterials {
  const make = (name: keyof HullMaterials, emissive: string, glow: number, opacity?: number, split = false) =>
    shared(`hull|${look.assetId}|${name}`, () => hull(look, emissive, glow, opacity, undefined, split));
  return {
    normal: make('normal', look.glow, 0.45),
    warn: make('warn', look.glow, 0.7),
    charge: make('charge', look.glow, 1.3),
    active: make('active', look.glow, 1.6),
    worn: make('worn', '#FF7A3A', 0.6, undefined, true),
    cracked: make('cracked', '#FF6A2A', 1.9, undefined, true),
    regen: make('regen', '#F2F4FF', 1, 0.45),
    shimmer: make('shimmer', '#9FB4C8', 0.5, 0.1),
  };
}

/** See-through twin of `normal` for one wreck; the caller frees it. */
export const wreckMaterial = (look: EnemyLook): THREE.MeshLambertMaterial => hull(look, look.glow, 0.45, 1, true);
