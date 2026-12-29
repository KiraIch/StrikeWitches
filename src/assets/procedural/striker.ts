/**
 * Wing plan by nation, silhouette parts by category and paint by variant class all come from the look
 * record; the outline of a family (bent wings, booms, scoops) comes from `silhouette`. This game's flight units: slim thruster sleds strapped outboard of the calf, leaving the leg
 * showing, with an intake, stub vanes and a segmented thrust ring (or swept delta wings & afterburner
 * for prototype jet strikers). Built along +Y (nose).
 */
import * as THREE from 'three';
import type { Nationality, StrikerLook } from '../../core/types';
import { box, glow, hoop, joint, piece, solid, tube } from './geometry';
import { silhouette, type ShapedLook, type Silhouette } from './silhouette';

const DARK = '#2A3038';
const METAL = '#8B949C';
const PALE = '#E9ECEA';
const RADOME = '#D8D2BE';

/** Half a wing, root at x = 0: [span share, chord share], nose side first. Original outlines [設計假設]. */
const WING_PLAN: Record<Nationality, readonly (readonly [number, number])[]> = {
  fuso: [[0, 0.5], [0.6, 0.42], [0.88, 0.2], [1, -0.08], [0.9, -0.34], [0.6, -0.5], [0, -0.5]],
  karlsland: [[0, 0.5], [0.96, 0.24], [1, 0.16], [1, -0.32], [0, -0.5]],
  britannia: [[0, 0.5], [0.4, 0.48], [0.72, 0.3], [0.93, 0.02], [1, -0.16], [0.9, -0.32], [0.6, -0.46], [0, -0.5]],
  liberion: [[0, 0.62], [0.22, 0.42], [1, 0.1], [1, -0.34], [0, -0.5]],
  romagna: [[0, 0.5], [0.55, 0.4], [1, 0.04], [1, -0.12], [0.55, -0.44], [0, -0.5]],
  gallia: [[0, 0.36], [1.15, 0.2], [1.15, -0.12], [0, -0.5]],
  orussia: [[0, 0.56], [0.7, 0.36], [0.92, 0.02], [0.74, -0.42], [0, -0.5]],
  suomus: [[0, 0.4], [1, 0.4], [1.04, 0], [1, -0.4], [0, -0.4]],
};

type Pieces = THREE.BufferGeometry[];
type Outline = readonly (readonly [number, number])[];
type Triple = [number, number, number];

/** A round plate and a deep swept one, for the types whose wing is their whole shape. */
const DISC: Outline = [[0, 0.62], [0.45, 0.55], [0.8, 0.34], [1, 0], [0.8, -0.34], [0.45, -0.5], [0, -0.56]];
const SWEPT: Outline = [[0, 0.5], [1, -0.42], [1, -0.86], [0, -0.42]];
const FLYING: Outline = [[0, 0.85], [0.3, 0.42], [1, -0.55], [1, -0.85], [0.3, -0.5], [0, -0.75]];
const FIN: Outline = [[0, 0.5], [0.6, 0.22], [1, -0.14], [0.94, -0.5], [0, -0.5]];

/** Where the plan's leading and trailing edges are at a distance from the root. */
function chordAt(plan: Outline, x: number): [number, number] {
  const far = Math.max(...plan.map((p) => p[0]));
  const first = plan.findIndex((p) => p[0] === far);
  const last = plan.length - 1 - [...plan].reverse().findIndex((p) => p[0] === far);
  const along = (edge: Outline) => {
    for (let i = 1; i < edge.length; i++) {
      const [x0, y0] = edge[i - 1]!;
      const [x1, y1] = edge[i]!;
      if (x <= x1 || i === edge.length - 1) return x1 === x0 ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
    return edge[0]![1];
  };
  return [along(plan.slice(0, first + 1)), along(plan.slice(last).reverse())];
}

/** Half a wing along +X with a pointed section that thins toward the tip; `lift` bends it up or down. */
function wing(plan: Outline, span: number, chord: number, thick: number, lift: (x: number) => number, from = 0, bends: readonly number[] = []): THREE.BufferGeometry {
  const far = Math.max(...plan.map((p) => p[0]));
  const stations = [...new Set([from, ...plan.map((p) => p[0]), ...bends, far])].filter((x) => x >= from).sort((a, b) => a - b);
  const points: number[] = [];
  const index: number[] = [];
  stations.forEach((x, i) => {
    const [front, rear] = chordAt(plan, x).map((y) => y * chord) as [number, number];
    const z = lift(x);
    const half = (thick * (1 - 0.6 * (x / far))) / 2;
    const crest = front - (front - rear) * 0.3;
    points.push(x * span, front, z, x * span, crest, z + half, x * span, rear, z, x * span, crest, z - half);
    if (i === 0) return;
    for (let k = 0; k < 4; k++) {
      const [a, b] = [(i - 1) * 4 + k, (i - 1) * 4 + ((k + 1) % 4)];
      index.push(a, b, b + 4, a, b + 4, a + 4);
    }
  });
  const end = (stations.length - 1) * 4;
  index.push(end, end + 1, end + 2, end, end + 2, end + 3);
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3)).setIndex(index);
}

interface WingSet {
  plan: Outline;
  y: number;
  z?: number;
  span: number;
  chord: number;
  /** Distance of the root from the middle. */
  root: number;
  sweep?: number;
  lift?: (x: number) => number;
  bends?: readonly number[];
}

/** Both wings with painted tips. */
function wings(look: StrikerLook, { plan, y, z = 0, span, chord, root, sweep = 0.16, lift = (x) => x * 0.012, bends }: WingSet): Pieces {
  return [-1, 1].flatMap((s) => {
    // The left wing is the right one turned over, so its bend is turned over with it.
    const place = { at: [s * root, y, z] as Triple, turn: [0, s < 0 ? Math.PI : 0, -sweep] as Triple };
    const bent = (x: number) => s * lift(x);
    return [
      piece(wing(plan, span, chord, 0.026, bent, 0, bends), look.hull, place),
      piece(wing(plan, span * 1.01, chord * 1.02, 0.034, (x) => bent(x * 1.01), 0.74, bends), look.trim, place),
    ];
  });
}

/**
 * How far the bend of a gull wing sits below the root, where along the span, and how steeply the outer
 * panel climbs. Steeper than any real airframe, so that the W still reads from above and behind [設計假設].
 */
const GULL_DROP = 0.115;
const GULL_BEND = 0.36;
const GULL_RISE = 0.2;
const gullSpan = (span: number) => span * 1.12;
const gullLift = (x: number) => (x < GULL_BEND ? (-GULL_DROP * x) / GULL_BEND : -GULL_DROP + (x - GULL_BEND) * GULL_RISE);

/** The wing arrangement of the family, at a reach given by the category. */
function wingPlan(look: StrikerLook, form: Silhouette, r: number, y: number, span: number): Pieces {
  const base: WingSet = { plan: WING_PLAN[look.nation], y, span, chord: 0.15, root: r * 0.75 };
  const strut = (x: number, low: number, high: number) => piece(box(0.008, 0.026, high - low), DARK, { at: [x, y, (low + high) / 2] });
  switch (form.wing) {
    case 'gull':
      return wings(look, { ...base, span: gullSpan(span), lift: gullLift, bends: [GULL_BEND], sweep: 0.06 });
    case 'biplane': {
      const top = r * 1.55;
      const out = r * 0.75 + span * 0.62;
      return [
        ...wings(look, { ...base, y: y + 0.02, z: top, root: 0, span: span * 1.05 + r * 0.75, sweep: 0.04 }),
        ...wings(look, { ...base, y: y - 0.02, z: -r * 0.55, span: span * 0.88, chord: 0.12, sweep: 0.04 }),
        ...[-1, 1].flatMap((s) => [strut(s * out, -r * 0.5, top), strut(s * r * 0.4, r * 0.6, top)]),
      ];
    }
    case 'parasol': {
      const top = r * 1.6;
      return [
        ...wings(look, { ...base, z: top, root: 0, span: span * 1.05 + r * 0.75, sweep: 0.02 }),
        ...[-1, 1].map((s) => piece(box(0.008, 0.02, span * 0.95), DARK, { at: [s * (r + span * 0.2), y, r * 0.75], turn: [0, s * 0.85, 0] })),
      ];
    }
    case 'disc':
      return wings(look, { ...base, plan: DISC, chord: 0.36, root: r * 0.4, sweep: 0 });
    case 'swept':
      return wings(look, { ...base, plan: SWEPT, chord: 0.16, sweep: 0 });
    case 'flying':
      return wings(look, { ...base, plan: FLYING, span: span * 1.5, chord: 0.2, root: r * 0.5, sweep: 0 });
    default:
      return wings(look, base);
  }
}

/** Fins and tailplanes. Booms run back from the engines and are joined by one long tailplane. */
function tailUnit(look: StrikerLook, form: Silhouette, r: number, rear: number): Pieces {
  const fin = (x: number, height: number, z: number) =>
    piece(wing(FIN, height, 0.13, 0.018, () => 0), look.hull, { at: [x, rear + 0.05, z], turn: [0, -Math.PI / 2, 0] });
  const cap = (x: number, height: number, z: number) =>
    piece(wing(FIN, height * 1.02, 0.132, 0.022, () => 0, 0.7), look.trim, { at: [x, rear + 0.05, z], turn: [0, -Math.PI / 2, 0] });
  const plane = (span: number, y = rear + 0.03): Pieces =>
    [-1, 1].map((s) => piece(wing(WING_PLAN.karlsland, span, 0.08, 0.014, () => 0), look.hull, { at: [0, y, r * 0.35], turn: [0, s < 0 ? Math.PI : 0, -0.12] }));
  const height = 0.105 * look.finScale;
  switch (form.tail) {
    case 'none':
      return [];
    case 'booms': {
      const x = r * 1.75;
      return [
        ...[-1, 1].flatMap((s) => [
          piece(tube(r * 0.4, r * 0.16, 0.3, 7), look.hull, { at: [s * x, rear + 0.04, 0] }),
          piece(wing(FIN, height, 0.11, 0.016, () => 0), look.trim, { at: [s * x, rear - 0.05, r * 0.1], turn: [0, -Math.PI / 2, 0] }),
        ]),
        piece(box(x * 2, 0.055, 0.012), look.hull, { at: [0, rear - 0.08, 0] }),
      ];
    }
    case 'twin':
      return [...plane(r + 0.06), ...[-1, 1].flatMap((s) => [fin(s * (r + 0.045), height * 0.85, r * 0.2), cap(s * (r + 0.045), height * 0.85, r * 0.2)])];
    default:
      return [...plane(r + 0.05), fin(0, height, r * 0.72), cap(0, height, r * 0.72)];
  }
}

/** Night eyes differ by maker: a pod on the wing, a blunt pale nose, antlers, or slanted guns behind a small aerial. */
function radar(look: StrikerLook, form: Silhouette, r: number, front: number, twin: boolean): Pieces {
  const rod = (radius: number, long: number, color: string, at: Triple, turn: Triple = [0, 0, 0]) => piece(tube(radius, radius, long, 5), color, { at, turn });
  const slanted = [-1, 1].flatMap((s) => [rod(0.008, 0.15, DARK, [s * 0.018, -0.02, r + 0.045], [0.6, 0, 0]), rod(0.013, 0.03, METAL, [s * 0.018, -0.055, r + 0.02], [0.6, 0, 0])]);
  const dome = (radius: number, at: Triple) => [
    piece(new THREE.SphereGeometry(radius, 9, 5), RADOME, { at, scale: [1, 1.35, 1] }),
    piece(tube(radius * 1.04, radius * 1.04, 0.012, 9), look.trim, { at: [at[0], at[1] - radius * 0.2, at[2]] }),
  ];
  if (look.nation === 'liberion' && !twin) {
    // One pod on the leading edge of the right wing.
    const x = r + 0.13 * look.finScale;
    const z = form.wing === 'gull' ? gullLift((x - r * 0.75) / gullSpan(0.18 * look.finScale)) : 0;
    return [...dome(0.03, [x, 0.08, z]), piece(tube(0.028, 0.008, 0.12, 8), look.hull, { at: [x, 0.01, z] })];
  }
  if (look.nation === 'liberion' || look.nation === 'britannia') return dome(r * 0.66, [0, front + 0.1, 0]);
  if (look.nation === 'fuso') {
    return [
      ...slanted,
      rod(0.005, 0.12, METAL, [0, front + 0.18, 0]),
      ...[0, 1, 2].map((k) => rod(0.004, 0.11 - k * 0.022, look.trim, [0, front + 0.16 + k * 0.03, 0], [0, 0, Math.PI / 2])),
    ];
  }
  // Four crossed dipoles on a bracket.
  return [
    ...(twin ? slanted : []),
    ...[-1, 1].flatMap((s) => [-1, 1].flatMap((t) => [
      piece(box(0.008, 0.15, 0.008), METAL, { at: [s * 0.045, front + 0.15, t * 0.045] }),
      ...[0.22, 0.18].map((y, i) => piece(box(0.006, 0.006, 0.085 - i * 0.025), look.trim, { at: [s * 0.045, front + y, t * 0.045] })),
    ])),
  ];
}

/** Parts that tell the category at a glance. */
function fittings(look: StrikerLook, form: Silhouette, r: number, length: number): Pieces {
  const front = length / 2;
  const rod = (radius: number, long: number, color: string, at: Triple, turn: Triple = [0, 0, 0]) => piece(tube(radius, radius, long, 5), color, { at, turn });
  switch (look.role) {
    case 'carrier':
    case 'recon_carrier':
      // A striped arrester hook under the tail and dark fold lines on the wings.
      return [
        rod(0.007, 0.2, PALE, [0, -front - 0.04, -r * 0.5 - 0.035], [0.3, 0, 0]),
        piece(box(0.04, 0.014, 0.014), look.trim, { at: [0, -front - 0.135, -r * 0.5 - 0.065] }),
        ...[-1, 1].map((s) => piece(box(0.007, 0.13, 0.026), DARK, { at: [s * (r + 0.06), -0.02, form.wing === 'gull' ? -GULL_DROP : 0], turn: [0, 0, s * -0.16] })),
      ];
    case 'land_single':
      // Gun stubs ahead of the wings.
      return [-1, 1].flatMap((s) => [rod(0.008, 0.12, DARK, [s * (r + 0.045), 0.09, 0]), rod(0.013, 0.05, METAL, [s * (r + 0.045), 0.05, 0])]);
    case 'night':
      return radar(look, form, r, front, look.extra === 'sidepods');
    case 'recon_land':
      // A camera drum under the hull.
      return [
        piece(tube(r * 0.42, r * 0.5, 0.06, 8), METAL, { at: [0, -0.08, -r * 1.78], turn: [Math.PI / 2, 0, 0] }),
        piece(tube(r * 0.28, r * 0.28, 0.02, 8), '#8FD0E8', { at: [0, -0.08, -r * 2.2], turn: [Math.PI / 2, 0, 0] }),
      ];
    case 'liaison':
      // A high parasol strut and a whip aerial.
      return [
        rod(0.004, 0.24, DARK, [0, front * 0.2, r + 0.1], [Math.PI / 2 - 0.4, 0, 0]),
        ...[-1, 1].map((s) => rod(0.006, 0.15, METAL, [s * (r + 0.03), 0, -0.05], [0, 0, s * 0.9])),
      ];
    default:
      return [];
  }
}

/** A turned body from [share of the length, share of the radius], tail first. */
const spindle = (profile: Outline, r: number, length: number, sides: number) =>
  new THREE.LatheGeometry(profile.map(([y, k]) => new THREE.Vector2(k * r, y * length)), sides);

/** Second engines of the heavy types, each with its own cowl, band and nozzle. */
function nacelles(look: StrikerLook, r: number, length: number): Pieces {
  return [-1, 1].flatMap((s) => {
    const x = s * r * 1.75;
    return [
      piece(spindle([[-0.3, 0.3], [-0.1, 0.5], [0.2, 0.54], [0.36, 0.42], [0.44, 0.12]], r, length, 8), look.hull, { at: [x, 0.03, 0] }),
      piece(tube(r * 0.51, r * 0.55, 0.022, 8), look.trim, { at: [x, 0.03 + length * 0.25, 0] }),
      piece(tube(r * 0.34, r * 0.22, 0.07, 8), DARK, { at: [x, 0.02 - length * 0.33, 0] }),
      piece(box(r * 0.9, 0.11, 0.022), look.hull, { at: [s * r * 1.15, 0.02, 0] }),
    ];
  });
}

/** Boat-shaped pontoons on struts; the flying boats carry one deep keel and small wing floats. */
function floats(look: StrikerLook, r: number, length: number): Pieces {
  const pontoon = (x: number, z: number, radius: number, long: number): Pieces => [
    piece(tube(radius, radius * 0.7, long * 0.6, 7), look.hull, { at: [x, 0.02, z] }),
    piece(tube(0.004, radius, long * 0.34, 7), look.hull, { at: [x, 0.02 + long * 0.47, z + radius * 0.25], turn: [0.12, 0, 0] }),
    piece(tube(radius * 0.7, 0.004, long * 0.26, 7), DARK, { at: [x, 0.02 - long * 0.43, z] }),
    piece(tube(radius * 1.04, radius * 1.04, 0.018, 7), look.trim, { at: [x, 0.02 + long * 0.2, z] }),
  ];
  if (look.role === 'flying_boat') {
    return [
      ...pontoon(0, -r * 1.35, r * 0.72, length * 1.25),
      ...[-1, 1].flatMap((s) => pontoon(s * (r + 0.12), -r * 0.7, r * 0.24, length * 0.42)),
    ];
  }
  return [-1, 1].flatMap((s) => [
    ...pontoon(s * r * 1.25, -r * 2.1, r * 0.4, length),
    ...[-1, 1].map((k) => piece(box(0.01, 0.022, r * 1.5), DARK, { at: [s * r * 0.95, k * length * 0.2, -r * 1.35], turn: [0, s * -0.4, 0] })),
  ]);
}

/** Identification paint: a unit's paired bands, an ace's spiral and tally, the pale lines of a paper project. */
function paint(look: StrikerLook, r: number, length: number, sides: number, skin: (y: number) => number): Pieces {
  const front = length / 2;
  const band = (y: number, height: number, color: string, k = 1.03) => piece(tube(skin(y) * k, skin(y) * k, height, sides, true), color, { at: [0, y, 0] });
  switch (look.mark) {
    case 'unit':
      return [band(-front * 0.35, 0.034, look.trim), band(-front * 0.62, 0.012, PALE), band(-front * 0.1, 0.012, PALE)];
    case 'ace':
      return [
        ...[0, 1, 2, 3].map((k) => piece(box(0.012, 0.04, 0.012), PALE, { at: [-0.03 + k * 0.02, front * 0.62, skin(front * 0.62) * 0.98] })),
        band(-front * 0.3, 0.022, '#191B20'),
        band(-front * 0.42, 0.022, look.trim, 1.04),
        band(-front * 0.54, 0.022, '#191B20'),
      ];
    case 'paper':
      return [
        ...[-0.55, -0.1, 0.7].map((k) => band(front * k, 0.006, PALE)),
        ...[0, 1, 2, 3].map((k) => piece(box(0.004, length * 0.45, 0.004), PALE, { at: [Math.cos((k * Math.PI) / 2 + 0.4) * r, 0.02, Math.sin((k * Math.PI) / 2 + 0.4) * r] })),
      ];
    default:
      return [];
  }
}

/** Hull outlines by engine: a pointed cowl over a long engine, the drum of a radial one, or a plain round nose. */
const HULL: Record<'inline' | 'radial' | 'round', Outline> = {
  inline: [[-0.5, 0.56], [-0.24, 0.86], [0.08, 1], [0.32, 0.94], [0.5, 0.8]],
  radial: [[-0.5, 0.52], [-0.24, 0.84], [0.1, 0.96], [0.26, 0.96], [0.3, 1.1], [0.5, 1.1]],
  round: [[-0.5, 0.54], [-0.24, 0.86], [0.08, 1], [0.34, 0.98], [0.5, 0.86]],
};

export interface StrikerDimensions {
  /** Radius of the main cylindrical fuselage housing (meters). */
  hullRadiusM: number;
  /** Length of the main fuselage housing (meters). */
  hullLengthM: number;
  /** Distance from unit center to the top collar/front edge along +Y (meters). */
  cuffTopOffsetM: number;
  /** Half-width of the striker including wings/nacelles/floats (meters). */
  totalSpanHalfM: number;
  /** True for jet-powered striker units. */
  isJet: boolean;
}

/** Baseline dimensions matching the default procedural striker (`girth = 1`, `lengthScale = 1`, tier 1). */
export const DEFAULT_STRIKER_DIMENSIONS: Readonly<StrikerDimensions> = {
  hullRadiusM: 0.075,
  hullLengthM: 0.42,
  cuffTopOffsetM: 0.21,
  totalSpanHalfM: 0.24,
  isJet: false,
};

/** Computes the real outer half-span of a striker's wing/pod layout from its look parameters. */
function computeSpanHalf(look: ShapedLook, form: Silhouette, r: number): number {
  const reach = look.role === 'liaison' ? 1.35 : look.role === 'land_twin' || look.role === 'flying_boat' ? 1.4 : look.role.startsWith('recon') ? 1.2 : 1;
  const wingSpan = (form.jets ? 0.19 : 0.18) * look.finScale * (form.jets ? 1 : reach);
  const root = form.wing === 'biplane' || form.wing === 'parasol' ? 0 : form.wing === 'disc' ? r * 0.4 : form.wing === 'flying' ? r * 0.5 : r * 0.75;
  const effectiveSpan =
    form.wing === 'gull'
      ? gullSpan(wingSpan)
      : form.wing === 'biplane' || form.wing === 'parasol'
        ? wingSpan * 1.05 + r * 0.75
        : form.wing === 'flying'
          ? wingSpan * 1.5
          : wingSpan;
  const wingHalf = root + effectiveSpan * (look.nation === 'gallia' ? 1.15 : 1.01);
  const podHalf = look.extra === 'sidepods' || form.tail === 'booms' ? r * 2.3 : form.jets === 'wing' ? r * 1.6 : 0;
  return Math.max(r * 1.25, wingHalf, podHalf);
}

/** Reads measured dimensions stored on a procedural striker (or measures its `hull` mesh bounds). */
export function measureStrikerDimensions(node: THREE.Object3D | null | undefined): StrikerDimensions {
  if (!node) return { ...DEFAULT_STRIKER_DIMENSIONS };
  let tagged: StrikerDimensions | undefined;
  node.traverse((child) => {
    if (!tagged && child.userData.strikerDims) tagged = child.userData.strikerDims as StrikerDimensions;
  });
  if (tagged) return { ...tagged };
  const hull = node.getObjectByName('hull') ?? node;
  const box = new THREE.Box3().setFromObject(hull);
  if (box.isEmpty()) return { ...DEFAULT_STRIKER_DIMENSIONS };
  const size = box.getSize(new THREE.Vector3());
  // Use the tighter of X/Z as the fuselage cross-section estimate when wings dominate X.
  const radius = Math.max(0.04, Math.min(size.x, size.z) * 0.5);
  return {
    hullRadiusM: radius,
    hullLengthM: Math.max(0.2, size.y),
    cuffTopOffsetM: Math.max(0.1, box.max.y),
    totalSpanHalfM: Math.max(radius, size.x * 0.5),
    isJet: false,
  };
}

export function buildStriker(source: ShapedLook): THREE.Group {
  // Night machines wear a darker coat of the same paint.
  const look = source.role === 'night' ? { ...source, hull: `#${new THREE.Color(source.hull).multiplyScalar(0.3).getHexString()}` } : source;
  const { hull, trim, tier } = look;
  const form = silhouette(look);
  const r = 0.075 * look.girth;
  const length = 0.42 * look.lengthScale * (tier === 2 ? 1.06 : tier === 3 ? 1.1 : tier >= 4 ? 1.18 : 1);
  if (form.jets) return buildJet(look, form, r, length);

  const front = length / 2;
  const nose = look.nose === 'sharp' ? 0.2 : look.nose === 'long' ? 0.25 : look.nose === 'blunt' ? 0.07 : 0.14;
  const kind = look.nose === 'blunt' ? 'radial' : look.nose === 'sharp' || look.nose === 'long' ? 'inline' : 'round';
  const outline = HULL[kind];
  const sides = 10;
  const skin = (y: number): number => {
    const i = Math.max(1, outline.findIndex(([at]) => at * length >= y));
    const [[y0, k0], [y1, k1]] = [outline[i - 1]!, outline[i]!];
    return r * (k0 + (k1 - k0) * Math.max(0, Math.min(1, (y / length - y0) / (y1 - y0))));
  };
  const band = (y: number) => piece(tube(skin(y) * 1.05, skin(y) * 1.05, 0.026, sides), trim, { at: [0, y, 0] });
  const end = outline.at(-1)![1] * r;
  const pieces: Pieces = [
    piece(spindle(outline, r, length, sides), hull),
    piece(tube(r * 0.56, r * 0.42, 0.15, sides), DARK, { at: [0, -front - 0.07, 0] }),
    // The cuff that straps it to the calf.
    piece(box(r * 1.4, 0.11, r * 0.8), DARK, { at: [0, front * 0.6, -r * 0.85] }),
    band(front * 0.2),
  ];
  if (kind === 'radial') {
    // An open cowl with the engine in its shadow, a lip and a small spinner.
    pieces.push(
      piece(tube(r * 0.8, end, nose * 0.7, sides), hull, { at: [0, front + nose * 0.35, 0] }),
      piece(tube(r * 0.74, r * 0.74, 0.012, sides), DARK, { at: [0, front + nose * 0.72, 0] }),
      piece(hoop(r * 0.84, r * 0.1, Math.PI * 2, sides), trim, { at: [0, front + nose * 0.66, 0], turn: [Math.PI / 2, 0, 0] }),
      piece(tube(r * 0.06, r * 0.28, 0.07, 6), METAL, { at: [0, front + nose * 0.75 + 0.035, 0] }),
    );
  } else {
    pieces.push(piece(tube(kind === 'inline' ? r * 0.42 : r * 0.5, end, nose * 0.6, sides), hull, { at: [0, front + nose * 0.3, 0] }));
    pieces.push(piece(tube(kind === 'inline' ? 0.004 : r * 0.16, kind === 'inline' ? r * 0.42 : r * 0.5, nose * 0.4, sides), trim, { at: [0, front + nose * 0.8, 0] }));
    // Exhaust stubs along the cowl of a long engine.
    if (kind === 'inline') pieces.push(...[-1, 1].flatMap((s) => [0, 1, 2].map((k) => piece(box(0.014, 0.024, 0.014), DARK, { at: [s * r * 0.86, front * (0.52 + k * 0.16), r * 0.32], turn: [0, 0, s * -0.4] }))));
  }
  if (look.nose === 'ring') pieces.push(piece(hoop(r * 0.86, r * 0.2, Math.PI * 2, 10), trim, { at: [0, front + 0.03, 0], turn: [Math.PI / 2, 0, 0] }));
  if (tier >= 3) pieces.push(band(-front * 0.55));
  if (tier === 2) pieces.push(...[-1, 1].map((s) => piece(box(0.012, 0.17, 0.04), DARK, { at: [s * r * 0.55, -0.03, r * 0.82] })));

  const wingY = form.canard ? -front * 0.7 : 0.01;
  const reach = look.role === 'liaison' ? 1.35 : look.role === 'land_twin' || look.role === 'flying_boat' ? 1.4 : look.role.startsWith('recon') ? 1.2 : 1;
  pieces.push(
    ...wingPlan(look, form, r, wingY, 0.18 * look.finScale * reach),
    ...tailUnit(look, form, r, -front),
    ...fittings(look, form, r, length),
    ...paint(look, r, length, sides, skin),
  );
  if (form.canard) pieces.push(...wings(look, { plan: WING_PLAN.liberion, y: front * 0.9, span: 0.085, chord: 0.06, root: r * 0.8, sweep: 0.05 }));
  if (form.scoop !== 'none') {
    // A tunnel with a dark mouth: aft under the belly, or right under the chin.
    const belly = form.scoop === 'belly';
    const y = belly ? -front * 0.3 : front * 0.72;
    const long = belly ? 0.2 : 0.14;
    pieces.push(
      piece(tube(r * 0.52, r * 0.22, long, 6), hull, { at: [0, y, -r * 0.9] }),
      piece(tube(r * 0.42, r * 0.42, 0.01, 6), DARK, { at: [0, y + long / 2 + 0.003, -r * 0.9] }),
    );
  }
  if (look.extra === 'belly') pieces.push(piece(spindle([[-0.36, 0.1], [-0.18, 0.42], [0.16, 0.46], [0.34, 0.08]], r, length, 7), DARK, { at: [0, 0, -r * 1.2] }));
  if (look.extra === 'sidepods') pieces.push(...nacelles(look, r, length));
  if (look.extra === 'floats') pieces.push(...floats(look, r, length));

  const ringAt = look.pushVanes ? front : -front - 0.14;
  const ring = (y: number, size: number) => [0, 1, 2].map((i) => piece(hoop(r * size, 0.009, 1.3, 8), '#8FE9FF', { at: [0, y, 0], turn: [Math.PI / 2, 0, (i * Math.PI * 2) / 3] }));
  const vanes = glow('vanes', [...ring(0, 1.45), ...(form.pushPull ? ring(front + nose * 0.6 - ringAt, 1.25) : [])]);
  vanes.position.y = ringAt;
  const flame = glow('exhaust', [piece(tube(r * 0.55, 0.004, 1, 8, true), '#5FC8FF', { at: [0, -0.5, 0] })]);
  flame.position.y = -front - 0.16;
  flame.scale.y = 0.5;
  const unit = joint('flightUnit', [0, 0, 0], solid('hull', pieces), vanes, flame);
  unit.userData.strikerDims = {
    hullRadiusM: r,
    hullLengthM: length,
    cuffTopOffsetM: front,
    totalSpanHalfM: computeSpanHalf(look, form, r),
    isJet: false,
  } satisfies StrikerDimensions;
  return unit;
}

/** Jet units: a smooth hull with the engines in the nose, under the wings or on the back, and no thrust ring. */
function buildJet(look: StrikerLook, form: Silhouette, r: number, length: number): THREE.Group {
  const { hull, trim } = look;
  const front = length / 2;
  const sides = 10;
  const intake = form.jets === 'nose';
  const outline: Outline = intake
    ? [[-0.54, 0.62], [-0.2, 0.92], [0.2, 1], [0.5, 0.86], [0.6, 0.8]]
    : [[-0.54, 0.4], [-0.2, 0.86], [0.15, 1], [0.45, 0.78], [0.66, 0.36], [0.74, 0.04]];
  const skin = (y: number) => r * (Math.abs(y) > length * 0.3 ? 0.92 : 1);
  const engine = (x: number, y: number, z: number, k: number): Pieces => [
    piece(spindle([[-0.4, 0.4], [-0.12, 0.62], [0.2, 0.66], [0.42, 0.56]], r * k, length, 8), hull, { at: [x, y, z] }),
    piece(tube(r * 0.5 * k, r * 0.5 * k, 0.012, 8), DARK, { at: [x, y + length * 0.42, z] }),
    piece(tube(r * 0.1 * k, r * 0.26 * k, 0.05, 6), METAL, { at: [x, y + length * 0.42 + 0.02, z] }),
    piece(tube(r * 0.4 * k, r * 0.3 * k, 0.06, 8), DARK, { at: [x, y - length * 0.4 - 0.02, z] }),
  ];
  const pieces: Pieces = [
    piece(spindle(outline, r, length, sides), hull),
    piece(tube(r * 0.94, r * 0.94, 0.04, sides), trim, { at: [0, front * 0.7, 0] }),
    piece(tube(r * 0.72, r * 0.6, 0.2, sides), DARK, { at: [0, -front - 0.1, 0] }),
    ...wingPlan(look, form, r, 0, 0.19 * look.finScale),
    ...tailUnit(look, form, r, -front),
    ...fittings(look, form, r, length),
    ...paint(look, r, length, sides, skin),
  ];
  if (intake) {
    pieces.push(
      piece(hoop(r * 0.72, r * 0.16, Math.PI * 2, 12), trim, { at: [0, front + 0.045, 0], turn: [Math.PI / 2, 0, 0] }),
      piece(tube(r * 0.66, r * 0.66, 0.02, sides), DARK, { at: [0, front + 0.045, 0] }),
      piece(tube(0.004, r * 0.3, 0.08, 7), METAL, { at: [0, front + 0.085, 0] }),
      ...[-1, 1].flatMap((s) => [
        piece(box(r * 0.4, length * 0.5, r * 0.7), hull, { at: [s * r * 0.95, 0.03, 0] }),
        piece(box(r * 0.3, 0.012, r * 0.56), DARK, { at: [s * r * 0.95, 0.03 + length * 0.25 + 0.004, 0] }),
      ]),
    );
  } else if (form.jets === 'wing') pieces.push(...[-1, 1].flatMap((s) => engine(s * (r + 0.075), 0.02, -0.022, 0.78)));
  else pieces.push(...engine(0, 0.03, r * 1.25, 0.95));
  if (form.canard) pieces.push(...wings(look, { plan: WING_PLAN.liberion, y: front * 0.85, span: 0.085, chord: 0.06, root: r * 0.8, sweep: 0.05 }));
  if (look.extra === 'belly') pieces.push(piece(spindle([[-0.36, 0.1], [-0.18, 0.42], [0.16, 0.46], [0.34, 0.08]], r, length, 7), DARK, { at: [0, 0, -r * 1.2] }));

  const vanes = glow('vanes', [piece(hoop(r * 0.58, 0.014, Math.PI * 2, 10), '#FF9B4A', { turn: [Math.PI / 2, 0, 0] })]);
  vanes.position.y = -front - 0.2;
  const flame = glow('exhaust', [
    piece(tube(r * 0.54, 0.008, 1.35, 8, true), '#FF8A3D', { at: [0, -0.68, 0] }),
    piece(tube(r * 0.34, 0.004, 0.9, 8, true), '#9CE7FF', { at: [0, -0.45, 0] }),
  ]);
  flame.position.y = -front - 0.22;
  flame.scale.y = 0.65;
  const unit = joint('flightUnit', [0, 0, 0], solid('hull', pieces), vanes, flame);
  unit.userData.strikerDims = {
    hullRadiusM: r,
    hullLengthM: length,
    cuffTopOffsetM: front,
    totalSpanHalfM: computeSpanHalf(look, form, r),
    isJet: true,
  } satisfies StrikerDimensions;
  return unit;
}
