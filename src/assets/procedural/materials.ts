/**
 * Materials and textures shared by every procedural model. They are marked so disposeObject leaves
 * them alone; releaseShared frees them when the sortie is left, and they are rebuilt on demand.
 */
import * as THREE from 'three';
import { createRng, nextRandom } from '../../core/rng';

let solid: THREE.MeshLambertMaterial | null = null;
let glow: THREE.MeshBasicMaterial | null = null;
let facets: THREE.DataTexture | null = null;

export function solidMaterial(): THREE.MeshLambertMaterial {
  if (!solid) {
    solid = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    solid.userData.shared = true;
  }
  return solid;
}

export function glowMaterial(): THREE.MeshBasicMaterial {
  if (!glow) {
    glow = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.6,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    glow.userData.shared = true;
  }
  return glow;
}

export const FACET_SIZE = 128;

/**
 * A tileable glow mask: dim triangular seams, a few bright segments and a solid corner block that
 * detail faces sample. It is this game's own pattern.
 */
export function facetPixels(seed = 23): Uint8Array<ArrayBuffer> {
  const size = FACET_SIZE;
  const data = new Uint8Array(size * size * 4);
  const rng = createRng(seed);
  const lit = Array.from({ length: 64 }, () => nextRandom(rng) < 0.12);
  const cell = size / 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x % cell;
      const v = y % cell;
      const seam = u < 1 || v < 1 || Math.abs(u - v) < 1;
      const bright = seam && lit[(Math.floor(y / cell) * 4 + Math.floor(x / cell)) * 4 + (u < 1 ? 0 : v < 1 ? 1 : 2)];
      const value = x < 4 && y < 4 ? 255 : bright ? 230 : seam ? 55 : 0;
      data.set([value, value, value, 255], (y * size + x) * 4);
    }
  }
  return data;
}

export function facetTexture(): THREE.DataTexture {
  if (!facets) {
    facets = new THREE.DataTexture(facetPixels(), FACET_SIZE, FACET_SIZE);
    facets.wrapS = facets.wrapT = THREE.RepeatWrapping;
    facets.magFilter = facets.minFilter = THREE.LinearFilter;
    facets.needsUpdate = true;
    facets.userData.shared = true;
  }
  return facets;
}

export function releaseShared(): void {
  solid?.dispose();
  glow?.dispose();
  facets?.dispose();
  solid = glow = null;
  facets = null;
}
