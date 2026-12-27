/**
 * Thin parts that give the later enemy types their outline (11 §1): original shapes in black with red
 * hexagonal detail. They carry no collision, so they stay slender. One merged piece per type.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { EnemyLook, OrnamentKind } from '../../core/types';

const TILE_M = 10;
/** The solid corner block of the glow mask. */
const LIT_UV = 2 / 128;

type Place = { at?: readonly [number, number, number]; turn?: readonly [number, number, number]; scale?: readonly [number, number, number] };

function part(source: THREE.BufferGeometry, color: string, lit: boolean, { at = [0, 0, 0], turn = [0, 0, 0], scale = [1, 1, 1] }: Place = {}): THREE.BufferGeometry {
  const geometry = source.index ? source.toNonIndexed() : source.clone();
  source.dispose();
  geometry.applyMatrix4(
    new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...scale)),
  );
  const position = geometry.getAttribute('position');
  const tint = new THREE.Color(color);
  const colors = new Float32Array(position.count * 3);
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    colors.set([tint.r, tint.g, tint.b], i * 3);
    uv.set(lit ? [LIT_UV, LIT_UV] : [position.getX(i) / TILE_M, (position.getZ(i) + position.getY(i)) / TILE_M], i * 2);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  return geometry;
}

const around = (n: number, make: (angle: number, i: number) => THREE.BufferGeometry[]): THREE.BufferGeometry[] =>
  Array.from({ length: n }, (_, i) => make((i * 2 * Math.PI) / n, i)).flat();

const HALF = Math.PI / 2;
const UP = new THREE.Vector3(0, 1, 0);
type Point = readonly [number, number, number];
/** Wings of the `seraph`, lowest layer last: elbow and tip in body radii, and how far back the tip lies. */
const WINGS: readonly { root: number; elbow: readonly [number, number]; tip: readonly [number, number]; back: number }[] = [
  { root: 0.8, elbow: [1.05, 0.95], tip: [1.95, 1.5], back: 0.75 },
  { root: 0.1, elbow: [1.25, 0.32], tip: [2.45, 0.12], back: 0.95 },
  { root: -0.7, elbow: [1, -0.5], tip: [1.7, -1.3], back: 0.6 },
];
/** Hanging crystals of the `seraph`: place in half boxes, length in body radii. */
const CRYSTALS: readonly Point[] = [[0, 0.5, 1.35], [-0.55, 0.05, 0.85], [0.55, 0.05, 0.85], [-0.95, 0.65, 0.62], [0.95, 0.65, 0.62], [-0.45, -0.6, 0.5], [0.45, -0.6, 0.5]];

/** `r` is the radius of the body and `[hx, hy, hz]` half its box; −Z is its front. */
export function ornamentGeometry(kind: OrnamentKind, look: EnemyLook, r: number, [hx, hy, hz]: readonly [number, number, number] = [r, r, r]): THREE.BufferGeometry {
  const dark = (g: THREE.BufferGeometry, p?: Place) => part(g, look.bevel, false, p);
  const red = (g: THREE.BufferGeometry, p?: Place) => part(g, look.seam, true, p);
  const rod = (radius: number, length: number, sides = 6) => new THREE.CylinderGeometry(radius, radius, length, sides);
  const spike = (radius: number, length: number, sides = 4) => new THREE.ConeGeometry(radius, length, sides);
  /** A tapering limb between two points; `flat` thins it along the axis nearest to Z. */
  const limb = (paint: typeof dark, from: Point, to: Point, start: number, end: number, flat = 1, sides = 4) => {
    const a = new THREE.Vector3(...from);
    const along = new THREE.Vector3(...to).sub(a);
    const length = along.length();
    const { x, y, z } = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, along.normalize()));
    a.addScaledVector(along, length / 2);
    return paint(new THREE.CylinderGeometry(end, start, length, sides), { at: [a.x, a.y, a.z], turn: [x, y, z], scale: [1, 1, flat] });
  };
  const pieces: Record<OrnamentKind, () => THREE.BufferGeometry[]> = {
    // A crown of crystals swept to the rear.
    spikes: () =>
      around(6, (a, i) => [
        (i % 2 ? red : dark)(spike(r * 0.09, r * (i % 2 ? 0.7 : 1.05)), { at: [Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42, r * 0.55], turn: [HALF, 0, 0] }),
      ]),
    // A six-sided frame before the bow with a red emitter on every corner.
    hexring: () => [
      dark(new THREE.TorusGeometry(r * 1.05, r * 0.06, 4, 6), { at: [0, 0, -r * 0.45] }),
      ...around(6, (a) => [red(rod(r * 0.16, r * 0.08), { at: [Math.cos(a) * r * 1.05, Math.sin(a) * r * 1.05, -r * 0.5], turn: [HALF, 0, 0] })]),
    ],
    // Two racks of hexagonal canisters.
    racks: () =>
      [-1, 1].flatMap((s) => [
        dark(rod(r * 0.06, r * 1.5), { at: [s * r * 0.62, -r * 0.3, r * 0.2], turn: [HALF, 0, 0] }),
        ...[-0.35, 0.1, 0.55].map((z) => red(rod(r * 0.15, r * 0.2), { at: [s * r * 0.62, -r * 0.42, z * r], turn: [0, 0, HALF] })),
      ]),
    // A long red beak and fins laid back like a falling arrow.
    lance: () => [
      red(spike(r * 0.16, r * 0.9, 6), { at: [0, 0, -r * 1.15], turn: [-HALF, 0, 0] }),
      ...[-1, 1].flatMap((s) => [
        dark(spike(r * 0.32, r * 1.5), { at: [s * r * 0.62, r * 0.1, r * 0.55], turn: [HALF, 0, s * 0.35], scale: [1, 1, 0.12] }),
        red(spike(r * 0.1, r * 0.7), { at: [s * r * 0.85, r * 0.1, r * 1.05], turn: [HALF, 0, 0] }),
      ]),
    ],
    // The wheel the spokes come from.
    halo: () => [
      dark(new THREE.TorusGeometry(r * 0.98, r * 0.05, 4, 24), { turn: [HALF, 0, 0] }),
      ...around(8, (a) => [
        red(rod(r * 0.08, r * 0.16), { at: [Math.cos(a) * r * 0.98, 0, Math.sin(a) * r * 0.98] }),
        dark(rod(r * 0.025, r * 0.62, 4), { at: [Math.cos(a) * r * 0.66, 0, Math.sin(a) * r * 0.66], turn: [0, -a, HALF] }),
      ]),
    ],
    // Broad paper-thin wings.
    veil: () =>
      [-1, 1].flatMap((s) => [
        dark(spike(r * 0.6, r * 1.25, 3), { at: [s * r * 0.95, 0, r * 0.2], turn: [0, s * 0.3, -s * HALF], scale: [1, 1, 0.05] }),
        red(spike(r * 0.07, r * 1.1, 4), { at: [s * r * 0.95, 0, -r * 0.12], turn: [0, s * 0.3, -s * HALF] }),
      ]),
    // A honeycomb of launch tubes under the belly.
    tubes: () => [
      ...around(6, (a) => [
        dark(rod(r * 0.13, r * 0.42), { at: [Math.cos(a) * r * 0.26, -r * 0.42, Math.sin(a) * r * 0.26] }),
        red(rod(r * 0.09, r * 0.03), { at: [Math.cos(a) * r * 0.26, -r * 0.64, Math.sin(a) * r * 0.26] }),
      ]),
      dark(rod(r * 0.13, r * 0.42), { at: [0, -r * 0.42, 0] }),
      red(rod(r * 0.09, r * 0.03), { at: [0, -r * 0.64, 0] }),
    ],
    // A barrel longer than the body, with three red rings.
    barrel: () => [
      dark(rod(r * 0.12, r * 1.7), { at: [0, 0, -r * 1.4], turn: [HALF, 0, 0] }),
      ...[-0.9, -1.4, -2.1].map((z) => red(rod(r * 0.18, r * 0.09), { at: [0, 0, z * r], turn: [HALF, 0, 0] })),
      ...[-1, 1].map((s) => dark(spike(r * 0.22, r * 0.9), { at: [s * r * 0.75, -r * 0.1, r * 0.5], turn: [HALF, 0, 0], scale: [1, 1, 0.2] })),
    ],
    // Contact pins all around.
    studs: () =>
      ([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const).map(([x, y, z]) =>
        red(rod(r * 0.14, r * 0.5), { at: [x * r * 0.62, y * r * 0.62, z * r * 0.62], turn: [z ? HALF : 0, 0, x ? HALF : 0] }),
      ),
    // A gold comb and tail.
    banner: () => [
      red(spike(r * 0.3, r * 0.8, 3), { at: [0, r * 0.35, r * 0.35], turn: [0.7, 0, 0], scale: [0.12, 1, 1] }),
      ...[-1, 1].map((s) => red(spike(r * 0.12, r * 1.1), { at: [s * r * 0.4, 0, r * 0.8], turn: [HALF, 0, 0], scale: [1, 1, 0.3] })),
    ],
    // Hoops between the sections of a long body, legs below and a barbed tail.
    ribs: () => [
      ...[-0.6, -0.2, 0.2, 0.6].flatMap((k) => [
        dark(new THREE.TorusGeometry(hx * 1.3, r * 0.035, 4, 6), { at: [0, 0, k * hz] }),
        ...[-1, 1].flatMap((s) => [
          limb(dark, [s * hx * 1.25, 0, k * hz], [s * hx * 2.3, hy * 0.7, k * hz + r * 0.1], r * 0.04, r * 0.03, 0.5),
          limb(dark, [s * hx * 2.3, hy * 0.7, k * hz + r * 0.1], [s * hx * 2.9, -hy * 1.3, k * hz + r * 0.25], r * 0.03, 0, 0.5),
        ]),
        red(new THREE.OctahedronGeometry(r * 0.05), { at: [0, hx * 1.35, k * hz] }),
      ]),
      ...[-1, 1].map((s) => limb(red, [s * hx * 0.5, 0, -hz * 1.02], [s * hx * 1.1, hy * 0.4, -hz - r * 0.45], r * 0.04, 0)),
      limb(dark, [0, 0, hz], [0, hy * 0.6, hz + r * 0.55], r * 0.09, r * 0.04),
      limb(red, [0, hy * 0.6, hz + r * 0.55], [0, hy * 2.2, hz + r * 0.7], r * 0.05, 0),
    ],
    // Six blades folded around the bow like an open aperture.
    prism: () => [
      dark(new THREE.TorusGeometry(r * 1.02, r * 0.045, 4, 6), { at: [0, 0, r * 0.1] }),
      ...around(6, (a) => {
        const at = (angle: number, k: number, z: number): Point => [Math.cos(a + angle) * r * k, Math.sin(a + angle) * r * k, z * r];
        return [
          limb(dark, at(0, 1, 0.1), at(0.35, 1.5, 0.5), r * 0.16, 0, 0.12),
          limb(red, at(0, 1.04, 0.02), at(0.33, 1.42, 0.4), r * 0.03, 0),
          limb(dark, at(0, 1, 0.1), at(0, 0.62, 0.55), r * 0.03, r * 0.02),
        ];
      }),
    ],
    // A distaff: three hoops around an upright spindle, a needle at either end and threads trailing behind.
    loom: () => [
      ...[-0.75, 0, 0.75].map((k) => (k ? dark : red)(new THREE.TorusGeometry(r * (k ? 0.72 : 0.95), r * (k ? 0.04 : 0.025), 4, k ? 6 : 12), { at: [0, k * hy, 0], turn: [HALF, 0, 0] })),
      ...[-1, 1].flatMap((t) => [
        dark(spike(r * 0.14, r * 0.8, 6), { at: [0, t * (hy + r * 0.38), 0], turn: [t < 0 ? Math.PI : 0, 0, 0] }),
        red(new THREE.OctahedronGeometry(r * 0.08), { at: [0, t * (hy + r * 0.85), 0] }),
      ]),
      ...[-1, 0, 1].flatMap((s) => [
        limb(dark, [s * r * 0.62, hy * 0.75, r * 0.36], [s * r * 0.8, hy * 0.2, r * 1.5], r * 0.03, r * 0.015),
        limb(red, [s * r * 0.8, hy * 0.2, r * 1.5], [s * r * 0.55, -hy * 0.6, r * 2.1], r * 0.02, 0),
      ]),
    ],
    // Four pylons, each longer than the nest is deep, tied by thin beams: a fortress seen from any side.
    pylons: () =>
      [-1, 1].flatMap((s) =>
        [-1, 1].flatMap((t) => [
          dark(rod(r * 0.035, hz * 2.5), { at: [s * hx * 1.12, t * hy * 1.12, 0], turn: [HALF, 0, 0] }),
          red(spike(r * 0.05, r * 0.3, 6), { at: [s * hx * 1.12, t * hy * 1.12, -hz * 1.25 - r * 0.15], turn: [-HALF, 0, 0] }),
          dark(rod(r * 0.018, hx * 2.24, 4), { at: [0, t * hy * 1.12, s * hz * 0.9], turn: [0, 0, HALF] }),
          red(rod(r * 0.05, r * 0.05), { at: [s * hx * 1.12, t * hy * 1.12, hz * 0.5], turn: [HALF, 0, 0] }),
        ]),
      ),
    // Ribs along the flanks, a dorsal fin and broad flukes.
    flukes: () => [
      dark(spike(r * 0.22, r * 0.55, 3), { at: [0, hy * 1.02 + r * 0.12, hz * 0.4], turn: [0.6, 0, 0], scale: [0.14, 1, 1] }),
      ...[-1, 1].flatMap((s) => [
        dark(spike(r * 0.2, r * 0.75, 3), { at: [s * r * 0.3, 0, hz + r * 0.28], turn: [HALF, 0, s * 0.75], scale: [1, 1, 0.12] }),
        red(spike(r * 0.035, r * 0.7, 4), { at: [s * r * 0.3, 0, hz + r * 0.2], turn: [HALF, 0, s * 0.75] }),
        ...[-0.4, 0, 0.4].map((k) => red(rod(r * 0.018, hy * 0.7, 4), { at: [s * hx * 0.36, -hy * 0.35, k * hz * 1.6], turn: [0, 0, s * 0.5] })),
      ]),
    ],
    // Long blades swept behind the wing line, with red leading edges.
    blades: () =>
      [-1, 1].flatMap((s) => [
        ...[0.45, 0.72, 0.98].flatMap((k, i) => [
          dark(spike(r * (0.09 - i * 0.015), r * (0.85 - i * 0.16), 4), { at: [s * hx * k, 0, hz + r * (0.3 - i * 0.06)], turn: [HALF, 0, -s * 0.18], scale: [1, 1, 0.22] }),
          red(rod(r * 0.012, r * (0.6 - i * 0.12), 4), { at: [s * hx * k, r * 0.02, hz + r * 0.25], turn: [HALF, 0, -s * 0.18] }),
        ]),
        red(spike(r * 0.04, r * 0.34, 6), { at: [s * hx * 1.04, 0, -hz * 0.4], turn: [-HALF, 0, 0] }),
      ]),
    // A broadcast mast with cross arms above, roots below.
    mast: () => [
      dark(rod(r * 0.02, r * 0.55, 6), { at: [0, hy + r * 0.24, 0] }),
      ...[0.12, 0.26, 0.4].flatMap((k, i) => [
        dark(rod(r * 0.01, r * (0.34 - i * 0.09), 4), { at: [0, hy + r * k, 0], turn: [0, 0, HALF] }),
        ...[-1, 1].map((s) => red(rod(r * 0.018, r * 0.03), { at: [s * r * (0.17 - i * 0.045), hy + r * k, 0] })),
      ]),
      ...around(6, (a) => [dark(spike(r * 0.05, r * 0.5, 4), { at: [Math.cos(a) * hx * 0.55, -hy - r * 0.18, Math.sin(a) * hz * 0.55], turn: [Math.PI, 0, 0] })]),
      ...around(6, (a) => [red(spike(r * 0.018, r * 0.3, 4), { at: [Math.cos(a + 0.5) * hx * 0.5, -hy - r * 0.12, Math.sin(a + 0.5) * hz * 0.5], turn: [Math.PI, 0, 0] })]),
    ],
    // Lips of the launch bays and a spine of vents.
    bays: () => [
      ...[-1, 1].flatMap((s) => [
        dark(new THREE.TorusGeometry(hy * 0.42, r * 0.03, 4, 6), { at: [s * hx * 1.02, 0, -hz * 0.35], turn: [0, HALF, 0] }),
        red(new THREE.TorusGeometry(hy * 0.33, r * 0.014, 4, 6), { at: [s * hx * 1.03, 0, -hz * 0.35], turn: [0, HALF, 0] }),
        dark(spike(r * 0.12, r * 0.6), { at: [s * hx * 0.7, hy * 0.7, hz + r * 0.1], turn: [HALF, 0, 0], scale: [1, 1, 0.3] }),
      ]),
      ...[-0.6, -0.2, 0.2, 0.6].map((k) => red(rod(r * 0.05, r * 0.05), { at: [0, hy * 1.02, k * hz] })),
    ],
    // Engine pods under a long wing, like a heavy raider.
    pods: () =>
      [-0.7, -0.35, 0.35, 0.7].flatMap((k) => [
        dark(rod(r * 0.05, hz * 2.3), { at: [k * hx, -hy * 1.15, 0], turn: [HALF, 0, 0] }),
        red(spike(r * 0.045, r * 0.12, 6), { at: [k * hx, -hy * 1.15, -hz * 1.15 - r * 0.06], turn: [-HALF, 0, 0] }),
      ]),
    // Three pairs of ribbed wings, a crown of spires, claws around the bow and crystals hanging below.
    // All of it stands clear of the box, so nothing seems to stop a shot at the hull.
    seraph: () => [
      ...[-1, 1].flatMap((t) => [
        limb(dark, [0, t * hy * 1.12, -hz], [0, t * hy * 1.12, hz + r * 0.35], r * 0.03, r * 0.012),
        limb(red, [0, t * (hy * 1.08 + r * 0.028), -hz * 0.8], [0, t * (hy * 1.08 + r * 0.02), hz], r * 0.012, r * 0.008),
      ]),
      ...[-1, 1].flatMap((s) => [
        ...[-1, 1].flatMap((t): THREE.BufferGeometry[] => [
          limb(dark, [s * hx * 1.12, t * hy * 1.12, -hz * 0.3], [s * hx * 1.3, t * hy * 1.35, -hz * 1.1], r * 0.03, r * 0.045),
          limb(dark, [s * hx * 1.3, t * hy * 1.35, -hz * 1.1], [s * hx * 0.95, t * hy * 1.05, -hz - r * 0.6], r * 0.045, 0),
          limb(red, [s * hx * 1.34, t * hy * 1.42, -hz * 0.9], [s * hx * 1.12, t * hy * 1.24, -hz - r * 0.4], r * 0.014, r * 0.006),
        ]),
        ...WINGS.flatMap(({ root, elbow, tip, back }) => {
          const start: Point = [s * hx * 1.16, root * hy, hz * 0.6];
          const bend: Point = [s * r * elbow[0], r * elbow[1], hz * 0.75];
          const end: Point = [s * r * tip[0], r * tip[1], hz * 0.75 + r * back];
          const on = (k: number, lift = 0): Point => [bend[0] + (end[0] - bend[0]) * k, bend[1] + (end[1] - bend[1]) * k, bend[2] + (end[2] - bend[2]) * k + lift];
          return [
            limb(dark, start, bend, r * 0.05, r * 0.045),
            limb(dark, bend, end, r * 0.045, 0),
            limb(red, [start[0], start[1], start[2] - r * 0.05], [bend[0], bend[1], bend[2] - r * 0.05], r * 0.012, r * 0.016),
            limb(red, on(0, -r * 0.05), on(0.85, -r * 0.02), r * 0.016, r * 0.006),
            // Feathers hang from the outer half and grow shorter toward the tip.
            ...[0, 0.2, 0.4, 0.6, 0.78].flatMap((k, i) => {
              const from = on(k);
              const reach = r * (0.78 - i * 0.11);
              const to: Point = [from[0] + s * reach * (0.3 + i * 0.1), from[1] - reach * 0.85, from[2] + reach * 0.5];
              const half: Point = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2];
              return [limb(dark, from, to, r * 0.12, 0, 0.12), limb(red, half, [to[0] + s * r * 0.01, to[1] - r * 0.06, to[2] + r * 0.03], r * 0.02, 0, 0.8)];
            }),
          ];
        }),
      ]),
      ...[-2, -1, 0, 1, 2].flatMap((k) => {
        const height = r * (1.05 - Math.abs(k) * 0.24);
        const foot: Point = [k * hx * 0.42, hy * 1.06, hz * 0.55];
        const peak: Point = [k * r * 0.3, hy + height, hz * 0.55 + r * 0.25];
        return [limb(dark, foot, peak, r * 0.055, 0, 0.5), limb(red, [foot[0], foot[1], foot[2] - r * 0.035], [(foot[0] + peak[0]) / 2, (foot[1] + peak[1]) / 2, (foot[2] + peak[2]) / 2 - r * 0.02], r * 0.016, r * 0.006)];
      }),
      ...CRYSTALS.flatMap(([x, z, long]) => {
        const at = (k: number): Point => [x * hx, -hy * 1.08 - k * long * r, z * hz];
        const wide = r * (0.02 + long * 0.055);
        return [limb(dark, at(0.2), at(0), wide, wide * 0.25, 1, 6), limb(dark, at(0.2), at(0.68), wide, wide * 0.45, 1, 6), limb(red, at(0.68), at(1), wide * 0.45, 0, 1, 6)];
      }),
    ],
    // A broken ring wide enough to leave the whole body free, with an emitter in every gap.
    orbit: () =>
      around(3, (a) => {
        const at = (angle: number, k: number): Point => [Math.cos(a + angle) * r * k, Math.sin(a + angle) * r * k, r * 0.12];
        const arc = 1.7;
        return [
          dark(new THREE.TorusGeometry(r * 1.32, r * 0.04, 4, 14, arc), { at: [0, 0, r * 0.12], turn: [0, 0, a] }),
          red(new THREE.TorusGeometry(r * 1.265, r * 0.013, 3, 14, arc), { at: [0, 0, r * 0.12], turn: [0, 0, a] }),
          limb(dark, at(arc / 2, 1.34), at(arc / 2, 1.72), r * 0.07, 0, 0.4),
          limb(dark, at(0, 1.2), at(0.05, 1.5), r * 0.06, 0, 0.6),
          limb(dark, at(arc, 1.2), at(arc - 0.05, 1.5), r * 0.06, 0, 0.6),
          red(new THREE.OctahedronGeometry(r * 0.085), { at: at((arc + (Math.PI * 2) / 3) / 2, 1.32) }),
        ];
      }),
    // Rays around a wheel behind the stern.
    corona: () => [
      dark(new THREE.TorusGeometry(r * 0.66, r * 0.035, 4, 24), { at: [0, 0, hz + r * 0.42] }),
      red(new THREE.TorusGeometry(r * 0.6, r * 0.014, 3, 24), { at: [0, 0, hz + r * 0.4] }),
      ...around(12, (a, i) => {
        const at = (k: number): Point => [Math.cos(a) * r * k, Math.sin(a) * r * k, hz + r * 0.42];
        return i % 2 ? [limb(red, at(0.7), at(0.98), r * 0.028, 0)] : [limb(dark, at(0.66), at(1.28), r * 0.06, 0, 0.35)];
      }),
    ],
  };
  const list = pieces[kind]();
  const merged = mergeGeometries(list);
  list.forEach((g) => g.dispose());
  return merged;
}
