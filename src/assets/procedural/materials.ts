/**
 * Materials and textures shared by every procedural model. They are marked so disposeObject leaves
 * them alone; releaseShared frees them when the sortie is left, and they are rebuilt on demand.
 */
import * as THREE from 'three';
import { createRng, nextRandom } from '../../core/rng';

/**
 * A soft sky fill and a rim on every lit model: the sun stands ahead of the player, so without it the
 * side that faces the camera is black. Same program for every material that uses the same patch.
 */
export function addRim(material: THREE.MeshLambertMaterial): THREE.MeshLambertMaterial {
  material.onBeforeCompile = patchRim;
  return material;
}

function patchRim(shader: { fragmentShader: string }): void {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <emissivemap_fragment>',
    `#include <emissivemap_fragment>
    float rimLight = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0);
    totalEmissiveRadiance += diffuseColor.rgb * 0.22 + vec3(0.62, 0.78, 0.9) * rimLight * 0.22;`,
  );
}

let solid: THREE.MeshLambertMaterial | null = null;
let glow: THREE.MeshBasicMaterial | null = null;
let facets: THREE.DataTexture | null = null;

export function solidMaterial(): THREE.MeshLambertMaterial {
  if (!solid) {
    solid = addRim(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    solid.userData.shared = true;
  }
  return solid;
}

/** `forceSinglePass`: three.js otherwise draws see-through two-sided meshes twice and re-checks their program each time. */
export function glowMaterial(): THREE.MeshBasicMaterial {
  if (!glow) {
    glow = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.6,
      side: THREE.DoubleSide, forceSinglePass: true,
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

/** Mipmapped, so the thin seams of a distant hull fade instead of sparkling. */
function maskTexture(pixels: Uint8Array<ArrayBuffer>): THREE.DataTexture {
  const texture = new THREE.DataTexture(pixels, FACET_SIZE, FACET_SIZE);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  texture.userData.shared = true;
  return texture;
}

export const facetTexture = (): THREE.DataTexture => (facets ??= maskTexture(facetPixels()));

let cracks: THREE.DataTexture | null = null;
export const crackTexture = (): THREE.DataTexture => (cracks ??= maskTexture(crackPixels()));

/** Jagged glowing splits between uneven cells, tileable, with the same solid corner block. */
export function crackPixels(seed = 67): Uint8Array<ArrayBuffer> {
  const size = FACET_SIZE;
  const data = new Uint8Array(size * size * 4);
  const rng = createRng(seed);
  const centres = Array.from({ length: 13 }, () => [nextRandom(rng) * size, nextRandom(rng) * size] as const);
  const wrapped = (d: number) => Math.min(Math.abs(d), size - Math.abs(d));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let first = Infinity;
      let second = Infinity;
      for (const [cx, cy] of centres) {
        const d = Math.hypot(wrapped(x - cx), wrapped(y - cy)) + ((x * 7 + y * 13) % 5) * 0.35;
        if (d < first) {
          second = first;
          first = d;
        } else if (d < second) second = d;
      }
      const gap = second - first;
      const value = x < 4 && y < 4 ? 255 : gap < 2.2 ? 255 : gap < 6 ? 110 - gap * 14 : 0;
      data.set([value, value, value, 255], (y * size + x) * 4);
    }
  }
  return data;
}

const pool = new Map<string, THREE.BufferGeometry | THREE.Material>();

/** One copy per key for the whole sortie; `build` runs on the first request only. */
export function shared<T extends THREE.BufferGeometry | THREE.Material>(key: string, build: () => T): T {
  let item = pool.get(key) as T | undefined;
  if (!item) {
    item = build();
    item.userData.shared = true;
    pool.set(key, item);
  }
  return item;
}

/** Hexagon seams with a few glowing cells, tileable, with the same solid corner block as the facets. */
export function hexPixels(seed = 41): Uint8Array<ArrayBuffer> {
  const size = FACET_SIZE;
  const data = new Uint8Array(size * size * 4);
  const rng = createRng(seed);
  const cells = 4;
  const w = size / cells;
  const lit = Array.from({ length: cells * cells }, () => nextRandom(rng) < 0.15);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Distance to the two nearest centres of a staggered grid; equal distances make the seam.
      let first = Infinity;
      let second = Infinity;
      let cell = 0;
      for (let row = -1; row <= cells; row++) {
        for (let col = -1; col <= cells; col++) {
          const cx = (col + (((row % 2) + 2) % 2 ? 1 : 0.5)) * w;
          const cy = (row + 0.5) * w;
          const d = Math.hypot(x - cx, y - cy);
          if (d < first) {
            second = first;
            first = d;
            cell = ((row + cells) % cells) * cells + ((col + cells) % cells);
          } else if (d < second) second = d;
        }
      }
      const seam = second - first < 2;
      const value = x < 4 && y < 4 ? 255 : seam ? 90 : lit[cell] ? 200 - first * 6 : 0;
      data.set([value, value, value, 255], (y * size + x) * 4);
    }
  }
  return data;
}

let hexes: THREE.DataTexture | null = null;

export const hexTexture = (): THREE.DataTexture => (hexes ??= maskTexture(hexPixels()));

const templates = new Map<string, THREE.Object3D>();

/** The model is built once per sortie; every further copy shares its geometry and materials. */
export function template(key: string, build: () => THREE.Object3D): THREE.Object3D {
  let source = templates.get(key);
  if (!source) {
    source = build();
    source.traverse((node) => {
      const { geometry } = node as Partial<THREE.Mesh>;
      if (geometry) geometry.userData.shared = true;
    });
    templates.set(key, source);
  }
  return source.clone();
}

export function releaseShared(): void {
  for (const item of pool.values()) item.dispose();
  pool.clear();
  for (const source of templates.values()) source.traverse((node) => (node as Partial<THREE.Mesh>).geometry?.dispose());
  templates.clear();
  hexes?.dispose();
  cracks?.dispose();
  hexes = cracks = null;
  solid?.dispose();
  glow?.dispose();
  facets?.dispose();
  solid = glow = null;
  facets = null;
}
