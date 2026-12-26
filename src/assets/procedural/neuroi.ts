/**
 * Enemy hull pieces: faceted prisms that fill their collision box (front, side and top projections
 * cover at least 85 %) and stick out of it by no more than 3 % or 0.4 m.
 */
import * as THREE from 'three';
import type { EnemyLook } from '../../core/types';
import { facetTexture } from './materials';

/** Metres covered by one repeat of the glow mask. */
const TILE_M = 10;
/** Middle of the solid corner block of the mask. */
const LIT_UV = 2 / 128;

export function plateGeometry(look: EnemyLook, [x, y, z]: readonly [number, number, number]): THREE.BufferGeometry {
  const position: number[] = [];
  const color: number[] = [];
  const uv: number[] = [];
  const hull = new THREE.Color(look.hull);
  const bevel = new THREE.Color(look.bevel);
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
  const rings = [ring(-0.5, look.noseX, look.noseY), ring(look.waist * 0.8, 1, 1), ring(0.5, look.tailX, look.tailY)];
  for (let s = 0; s < 2; s++) {
    const near = rings[s]!;
    const far = rings[s + 1]!;
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      const tint = i % 2 ? bevel : hull;
      tri(near[i]!, near[j]!, far[j]!, tint);
      tri(near[i]!, far[j]!, far[i]!, tint);
    }
  }
  const cap = (r: THREE.Vector3[], flip: boolean, tint: THREE.Color) => {
    for (let i = 1; i < 7; i++) tri(r[0]!, r[flip ? i + 1 : i]!, r[flip ? i : i + 1]!, tint);
  };
  cap(rings[0]!, true, bevel);
  cap(rings[2]!, false, bevel);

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

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  return geometry;
}

export interface HullMaterials {
  normal: THREE.MeshLambertMaterial;
  cracked: THREE.MeshLambertMaterial;
  regen: THREE.MeshLambertMaterial;
  /** See-through twin of `normal` for wrecks, so a kill never changes a shader. */
  fade: THREE.MeshLambertMaterial;
}

/** One set per enemy, so its glow can pulse on its own; the mask texture is shared. */
export function hullMaterials(look: EnemyLook): HullMaterials {
  const make = (emissive: string, opacity = 1, transparent = opacity < 1) =>
    new THREE.MeshLambertMaterial({
      vertexColors: true,
      emissive,
      emissiveMap: facetTexture(),
      flatShading: true,
      transparent,
      opacity,
    });
  return { normal: make(look.glow), cracked: make('#FF6A2A'), regen: make('#F2F4FF', 0.45), fade: make(look.glow, 1, true) };
}
