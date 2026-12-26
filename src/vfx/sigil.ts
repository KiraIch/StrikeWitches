/**
 * The cast circle, an original line drawing: an outer ring with short ticks, an inner ring and two
 * offset hexagons.
 */
import * as THREE from 'three';

export function sigilGeometry(radius: number): THREE.BufferGeometry {
  const points: THREE.Vector3[] = [];
  const at = (angle: number, r: number) => new THREE.Vector3(Math.cos(angle) * r, 0, Math.sin(angle) * r);
  const ring = (r: number, sides: number, turn = 0) => {
    for (let i = 0; i < sides; i++) points.push(at(turn + (i * 2 * Math.PI) / sides, r), at(turn + ((i + 1) * 2 * Math.PI) / sides, r));
  };
  ring(radius, 48);
  ring(radius * 0.72, 48);
  ring(radius * 0.72, 6);
  ring(radius * 0.45, 6, Math.PI / 6);
  for (let i = 0; i < 18; i++) {
    const a = (i * Math.PI) / 9;
    points.push(at(a, radius * 0.86), at(a, radius));
  }
  return new THREE.BufferGeometry().setFromPoints(points);
}
