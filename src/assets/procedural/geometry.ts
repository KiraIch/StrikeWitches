/** Vertex-coloured, flat-shaded low-poly building blocks. Each joint merges into one draw. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { glowMaterial, solidMaterial } from './materials';

export interface Place {
  at?: [number, number, number];
  turn?: [number, number, number];
  scale?: [number, number, number];
}

/**
 * Turns any primitive into a placed piece of one colour. Corners stay shared between faces: the flat
 * shading works out its normals per pixel, so neither normals nor split corners are needed.
 */
export function piece(shape: THREE.BufferGeometry, color: string, place: Place = {}): THREE.BufferGeometry {
  const out = shape;
  out.deleteAttribute('uv');
  out.deleteAttribute('normal');
  // Shapes without shared corners get a plain index, so all pieces can be merged.
  if (!out.index) out.setIndex(Array.from({ length: out.getAttribute('position').count }, (_, i) => i));
  if (place.scale) out.scale(...place.scale);
  if (place.turn) out.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...place.turn)));
  if (place.at) out.translate(...place.at);
  const tint = new THREE.Color(color);
  const colors = new Float32Array(out.getAttribute('position').count * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set([tint.r, tint.g, tint.b], i);
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return out;
}

export const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
/** A tapered prism standing on +Y. */
export const tube = (top: number, bottom: number, height: number, sides = 6, open = false) =>
  new THREE.CylinderGeometry(top, bottom, height, sides, 1, open);
export const ball = (radius: number) => new THREE.IcosahedronGeometry(radius, 1);
export const gem = (radius: number) => new THREE.OctahedronGeometry(radius);
export const hoop = (radius: number, thick: number, arc = Math.PI * 2, segments = 10) =>
  new THREE.TorusGeometry(radius, thick, 3, segments, arc);

export function merge(pieces: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(pieces);
  pieces.forEach((p) => p.dispose());
  if (!merged) throw new Error('procedural pieces do not share attributes');
  return merged;
}

export function solid(name: string, pieces: THREE.BufferGeometry[]): THREE.Mesh {
  const mesh = new THREE.Mesh(merge(pieces), solidMaterial());
  mesh.name = name;
  return mesh;
}

export function glow(name: string, pieces: THREE.BufferGeometry[]): THREE.Mesh {
  const mesh = new THREE.Mesh(merge(pieces), glowMaterial());
  mesh.name = name;
  return mesh;
}

export function joint(name: string, at: [number, number, number], ...children: THREE.Object3D[]): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  group.position.set(...at);
  group.add(...children);
  return group;
}

export function triangles(root: THREE.Object3D): number {
  let total = 0;
  root.traverse((node) => {
    const geometry = (node as Partial<THREE.Mesh>).geometry;
    if (geometry) total += (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;
  });
  return total;
}
