/**
 * What stands on the horizon of a theater: hills, islands, broken towns, a volcano or the funnel cloud
 * of a nest. Everything is outside the arena, so nothing here needs a collision. One draw each.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { EnvironmentLook, Landmark, TheaterLook } from '../core/types';
import { createRng, nextRandom } from '../core/rng';
import { NOISE_GLSL } from './shaderNoise';

/** Clear space between the arena edge and the nearest landmark. */
const MARGIN_M = 900;
const DEPTH_M = 3600;

type Tone = number | readonly [number, number, number];

/** Rise from the shore (0) to the middle (1) of each kind of hill. */
const SLOPE = {
  peaks: (k: number) => k ** 1.5,
  islands: (k: number) => (k < 0.25 ? k * 0.4 : 0.06 + 0.94 * Math.sin(((k - 0.15) / 0.85) * (Math.PI / 2)) ** 0.85),
  // The rim stands around a crater.
  volcano: (k: number) => (k > 0.85 ? 0.72 : k ** 1.9 * 1.36),
};

/** Rock with spurs and gullies running down from the top, of unit height and radius. */
function hill(kind: keyof typeof SLOPE, seed: number): THREE.BufferGeometry {
  const sides = 10;
  const rings = 5;
  const rng = createRng(seed);
  const coast = Array.from({ length: sides }, () => 0.78 + nextRandom(rng) * 0.4);
  // Neighbouring spurs alternate, so light falls on one side of each.
  const spur = Array.from({ length: sides }, (_, i) => (i % 2 ? 0.8 : 1.08) + nextRandom(rng) * 0.16);
  const point = (ring: number, side: number): THREE.Vector3 => {
    const k = 1 - ring / rings;
    const angle = ((side % sides) + (ring % 2) * 0.35) * ((Math.PI * 2) / sides);
    const out = (1 - k) * coast[side % sides]!;
    // Strongest half way up, gone at the shore and at the top.
    const shape = 1 + (spur[side % sides]! - 1) * Math.sin(k * Math.PI) * (kind === 'volcano' && k > 0.7 ? 0.35 : 1);
    return new THREE.Vector3(Math.cos(angle) * out, SLOPE[kind](k) * shape, Math.sin(angle) * out);
  };
  const points: number[] = [];
  const add = (...list: THREE.Vector3[]) => list.forEach((p) => points.push(p.x, p.y, p.z));
  for (let i = 0; i < sides; i++) {
    add(point(0, i), point(1, i + 1), point(1, i));
    for (let ring = 1; ring < rings; ring++) {
      const [a, b, c, d] = [point(ring, i), point(ring, i + 1), point(ring + 1, i + 1), point(ring + 1, i)];
      add(a, b, c, a, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return shade(geometry, (y, x, z) => {
    if (kind === 'islands') return y < 0.06 ? [1.7, 1.55, 1.2] : 0.8 + y * 0.35;
    if (kind === 'volcano') return Math.hypot(x, z) < 0.16 ? [5, 1, 0.4] : 0.8 + y * 0.3;
    return y > 0.6 ? 1.75 : 0.78 + y * 0.35;
  });
}

function shade(geometry: THREE.BufferGeometry, tone: (y: number, x: number, z: number) => Tone): THREE.BufferGeometry {
  geometry.deleteAttribute('uv');
  const position = geometry.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i += 3) {
    const mean = (k: number) => (position.getComponent(i, k) + position.getComponent(i + 1, k) + position.getComponent(i + 2, k)) / 3;
    const t = tone(mean(1), mean(0), mean(2));
    const rgb = typeof t === 'number' ? [t, t, t] : t;
    for (let k = 0; k < 3; k++) colors.set(rgb, (i + k) * 3);
  }
  geometry.computeVertexNormals();
  return geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

/** A block of shelled houses: walls of uneven height around a street. */
function ruin(): THREE.BufferGeometry {
  const rng = createRng(19);
  const parts = Array.from({ length: 14 }, (_, i) => {
    const height = 0.25 + nextRandom(rng) * (i % 5 === 0 ? 0.75 : 0.35);
    const part = new THREE.BoxGeometry(0.16 + nextRandom(rng) * 0.2, height, 0.14 + nextRandom(rng) * 0.2).toNonIndexed();
    // Broken roof lines.
    const position = part.getAttribute('position');
    for (let k = 0; k < position.count; k++) if (position.getY(k) > 0 && position.getX(k) > 0) position.setY(k, position.getY(k) * (0.3 + (i % 3) * 0.3));
    part.rotateY(nextRandom(rng) * 0.6).translate((nextRandom(rng) - 0.5) * 1.8, height / 2, (nextRandom(rng) - 0.5) * 1.8);
    return part;
  });
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return shade(merged, (y) => 0.75 + y * 0.6);
}

/** [count, radius m, height m]: each instance varies from 60 % to 140 % of these. */
const SHAPE: Record<Exclude<Landmark, 'none'>, readonly [number, number, number]> = {
  peaks: [46, 720, 560],
  islands: [26, 460, 190],
  ruins: [60, 260, 150],
  volcano: [22, 640, 300],
};

export function landmarks(look: TheaterLook, arenaRadiusM: number, share: number): THREE.InstancedMesh | null {
  if (look.landmark === 'none') return null;
  const [full, radius, height] = SHAPE[look.landmark];
  const count = Math.ceil(full * share);
  const geometry = look.landmark === 'ruins' ? ruin() : hill(look.landmark, 5);
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), count);
  const rng = createRng(101);
  const dummy = new THREE.Object3D();
  const base = new THREE.Color(look.landmarkColor);
  const tint = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const giant = look.landmark === 'volcano' && i === 0;
    const angle = giant ? -Math.PI / 2 - 0.3 : ((i + nextRandom(rng) * 0.8) / count) * Math.PI * 2;
    const at = arenaRadiusM + MARGIN_M + radius * 1.4 + (giant ? 900 : nextRandom(rng) * DEPTH_M);
    const size = giant ? 3 : 0.6 + nextRandom(rng) * 0.8;
    dummy.position.set(Math.cos(angle) * at, -4, Math.sin(angle) * at);
    dummy.rotation.y = nextRandom(rng) * Math.PI * 2;
    dummy.scale.set(radius * size, height * (giant ? 5 : 0.6 + nextRandom(rng) * 0.8), radius * size * (0.7 + nextRandom(rng) * 0.6));
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, tint.copy(base).multiplyScalar(0.8 + nextRandom(rng) * 0.4));
  }
  mesh.frustumCulled = false;
  return mesh;
}

/** The dark funnel over a nest, ahead of the player at the start, with slow red veins. */
export function nestCloud(look: EnvironmentLook, arenaRadiusM: number): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const profile = [[0.32, 0], [0.26, 0.25], [0.34, 0.5], [0.62, 0.74], [1, 0.9], [1.35, 1]].map(([r, y]) => new THREE.Vector2(r! * 1500, y! * 2900));
  const mesh = new THREE.Mesh(
    new THREE.LatheGeometry(profile, 28),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide, forceSinglePass: true,
      uniforms: { time: { value: 0 }, horizon: { value: new THREE.Color(look.horizon) } },
      vertexShader: `varying vec2 wrap; varying vec3 toEye; varying vec3 n;
        void main(){ wrap = uv; vec4 p = modelViewMatrix * vec4(position, 1.0); toEye = normalize(-p.xyz); n = normalize(normalMatrix * normal); gl_Position = projectionMatrix * p; }`,
      fragmentShader: `uniform float time; uniform vec3 horizon; varying vec2 wrap; varying vec3 toEye; varying vec3 n;
        ${NOISE_GLSL}
        // The pattern repeats around the funnel after twelve cells.
        float wrapped(vec2 p){ vec2 i = floor(p); vec4 at = vec4(i, i + 1.0); at.xz = mod(at.xz, 12.0); return blend(corners(at), p - i); }
        void main(){
          vec2 p = vec2(wrap.x * 12.0 + wrap.y * 5.0 + time * 0.05, wrap.y * 9.0 - time * 0.04);
          float body = wrapped(p) * 0.65 + wrapped(vec2(p.x, p.y * 2.7 + 4.0)) * 0.35;
          float vein = smoothstep(0.018, 0.0, abs(body - 0.52)) * smoothstep(0.95, 0.3, wrap.y);
          float rimFade = smoothstep(0.0, 0.55, abs(dot(n, toEye)));
          vec3 c = mix(vec3(0.03, 0.03, 0.045), vec3(0.16, 0.13, 0.17), body);
          c = mix(c, horizon, 0.1) + vec3(0.75, 0.06, 0.08) * vein * 0.45;
          float alpha = rimFade * smoothstep(1.0, 0.72, wrap.y) * (0.72 + body * 0.28);
          gl_FragColor = vec4(toScreen(c), alpha);
        }`,
    }),
  );
  mesh.position.set(0, 0, -(arenaRadiusM + 2600));
  return mesh;
}

/** Poisoned air: a mottled violet haze, thicker at its edge so the border can be steered around. */
export const miasmaMaterial = (): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide, forceSinglePass: true,
    vertexShader: `varying vec3 local; varying vec3 toEye; varying vec3 n;
      void main(){ local = normalize(position); vec4 p = modelViewMatrix * vec4(position, 1.0); toEye = normalize(-p.xyz); n = normalize(normalMatrix * normal); gl_Position = projectionMatrix * p; }`,
    fragmentShader: `varying vec3 local; varying vec3 toEye; varying vec3 n;
      ${NOISE_GLSL}
      // Layers of the flat noise, each shifted by a fixed step, make up the third dimension.
      float noise3(vec3 p){ float i = floor(p.z); float f = p.z - i; f = f * f * (3.0 - 2.0 * f);
        return mix(noise(p.xy + i * vec2(37.0, 17.0)), noise(p.xy + (i + 1.0) * vec2(37.0, 17.0)), f); }
      void main(){
        float cloud = noise3(local * 4.0) * 0.6 + noise3(local * 11.0) * 0.4;
        float rim = 1.0 - abs(dot(n, toEye));
        float alpha = (0.12 + 0.3 * smoothstep(0.35, 0.75, cloud)) * (0.55 + 0.45 * rim) * smoothstep(1.0, 0.88, rim);
        gl_FragColor = vec4(toScreen(mix(vec3(0.13, 0.05, 0.19), vec3(0.34, 0.16, 0.42), cloud)), alpha);
      }`,
  });
