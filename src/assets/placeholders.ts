/** Abstract placeholder geometry generated from data/assets.json (01 §1.7). */
import * as THREE from 'three';
import type { AssetData } from '../core/types';

function geometry(primitive: string, [x, y, z]: [number, number, number]): THREE.BufferGeometry {
  switch (primitive) {
    case 'capsule':
      return new THREE.CapsuleGeometry(x / 2, Math.max(y - x, 0.01), 4, 12);
    case 'cone':
      return new THREE.ConeGeometry(x / 2, y, 10);
    case 'sphere':
      return new THREE.SphereGeometry(x / 2, 12, 8);
    case 'icosahedron':
      return new THREE.IcosahedronGeometry(x / 2);
    case 'plane':
      return new THREE.PlaneGeometry(x, y);
    default:
      return new THREE.BoxGeometry(x, y, z);
  }
}

export function createPlaceholder(asset: AssetData | undefined): THREE.Mesh {
  const placeholder = asset?.placeholder;
  return new THREE.Mesh(
    geometry(placeholder?.primitive ?? 'box', placeholder?.sizeM ?? [1, 1, 1]),
    new THREE.MeshLambertMaterial({ color: placeholder?.color ?? '#ff00ff' }),
  );
}
