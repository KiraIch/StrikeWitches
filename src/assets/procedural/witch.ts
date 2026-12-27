/**
 * High-detail procedural Strike Witches / Brave Witches character builder (< 8000 tris, <= 11 draws):
 * smooth 16x12 head, sculpted anime eyes with pupils/highlights/lashes, multi-strand hair,
 * distinct familiar ears/tails, hourglass military uniforms, bare thighs and knee socks/boots.
 * Stands on +Y facing -Z.
 */
import * as THREE from 'three';
import type { CharacterLook } from '../../core/types';
import { box, gem, glow, hoop, joint, piece, solid, tube } from './geometry';

const SKIN = '#F3CAA9';
const SKIN_SHADE = '#E3B08D';
const BLUSH = '#EA948A';
const DARK = '#232830';
const PUPIL = '#181B22';
const WHITE = '#F7F8FA';
const INNER_EAR = '#E8B2BA';
const LENS = '#BFEFFF';
const GOLD = '#DDB755';

type Pieces = THREE.BufferGeometry[];
const lighter = (color: string) => `#${new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.28).getHexString()}`;
const sphere = (r: number, w = 16, h = 12) => new THREE.SphereGeometry(r, w, h);

function ears(kind: string, familiar: string): Pieces {
  const pair = (fn: (s: number) => Pieces): Pieces => [...fn(-1), ...fn(1)];
  switch (kind) {
    case 'dog_upright':
      return pair((s) => [
        piece(tube(0.008, 0.056, 0.15, 8), familiar, { at: [s * 0.1, 0.175, -0.01], turn: [0.16, s * 0.1, s * -0.24], scale: [1, 1, 0.56] }),
        piece(tube(0.005, 0.036, 0.11, 6), INNER_EAR, { at: [s * 0.1, 0.165, -0.03], turn: [0.16, s * 0.1, s * -0.24], scale: [1, 1, 0.34] }),
      ]);
    case 'dog_floppy':
      return pair((s) => [
        piece(tube(0.042, 0.058, 0.14, 8), familiar, { at: [s * 0.155, 0.085, 0.0], turn: [0.1, 0, s * 0.4], scale: [0.7, 1, 0.85] }),
        piece(tube(0.025, 0.05, 0.12, 8), familiar, { at: [s * 0.18, -0.01, 0.01], turn: [0.16, 0, s * 0.18], scale: [0.65, 1, 0.8] }),
      ]);
    case 'wolf':
      return pair((s) => [
        piece(tube(0.006, 0.064, 0.175, 8), familiar, { at: [s * 0.11, 0.185, 0.0], turn: [0.12, s * 0.1, s * -0.22], scale: [1, 1, 0.56] }),
        piece(tube(0.004, 0.038, 0.12, 6), INNER_EAR, { at: [s * 0.11, 0.175, -0.026], turn: [0.12, s * 0.1, s * -0.22], scale: [1, 1, 0.3] }),
        piece(tube(0.005, 0.024, 0.06, 5), WHITE, { at: [s * 0.11, 0.145, -0.036], turn: [0.12, 0, s * -0.35], scale: [0.8, 1, 0.3] }),
      ]);
    case 'cat_upright':
      return pair((s) => [
        piece(tube(0.006, 0.054, 0.13, 6), familiar, { at: [s * 0.1, 0.165, -0.01], turn: [0.18, s * 0.22, s * -0.28], scale: [1, 1, 0.54] }),
        piece(tube(0.004, 0.034, 0.09, 6), INNER_EAR, { at: [s * 0.1, 0.16, -0.028], turn: [0.18, s * 0.22, s * -0.28], scale: [1, 1, 0.34] }),
      ]);
    case 'cat_fold':
      return pair((s) => [
        piece(sphere(0.052, 8, 6), familiar, { at: [s * 0.12, 0.135, -0.01], turn: [0.35, 0, s * 0.42], scale: [1.15, 0.68, 0.85] }),
        piece(box(0.055, 0.028, 0.02), INNER_EAR, { at: [s * 0.125, 0.118, -0.042], turn: [0.35, 0, s * 0.42] }),
      ]);
    case 'fox':
      return pair((s) => [
        piece(tube(0.006, 0.06, 0.21, 8), familiar, { at: [s * 0.1, 0.205, 0.0], turn: [0.1, 0, s * -0.17], scale: [0.95, 1, 0.54] }),
        piece(tube(0.004, 0.036, 0.14, 6), WHITE, { at: [s * 0.1, 0.185, -0.026], turn: [0.1, 0, s * -0.17], scale: [0.85, 1, 0.3] }),
      ]);
    case 'rabbit':
      return pair((s) => [
        piece(tube(0.032, 0.044, 0.2, 8), familiar, { at: [s * 0.085, 0.215, 0.015], turn: [-0.24, 0, s * -0.12], scale: [0.85, 1, 0.5] }),
        piece(tube(0.018, 0.032, 0.16, 8), familiar, { at: [s * 0.098, 0.35, 0.055], turn: [-0.46, 0, s * -0.18], scale: [0.82, 1, 0.48] }),
        piece(tube(0.014, 0.026, 0.26, 6), INNER_EAR, { at: [s * 0.088, 0.26, 0.008], turn: [-0.3, 0, s * -0.14], scale: [0.8, 1, 0.28] }),
      ]);
    case 'squirrel':
      return pair((s) => [
        piece(sphere(0.052, 8, 6), familiar, { at: [s * 0.105, 0.165, -0.01], turn: [0.1, 0, s * -0.22], scale: [0.78, 1.22, 0.52] }),
        piece(tube(0.01, 0.028, 0.085, 6), INNER_EAR, { at: [s * 0.105, 0.158, -0.026], turn: [0.1, 0, s * -0.22], scale: [0.85, 1, 0.3] }),
      ]);
    case 'weasel':
      return pair((s) => [
        piece(sphere(0.048, 8, 6), familiar, { at: [s * 0.125, 0.148, -0.01], scale: [0.95, 1.0, 0.55] }),
        piece(sphere(0.03, 6, 5), INNER_EAR, { at: [s * 0.125, 0.146, -0.028], scale: [0.85, 0.9, 0.3] }),
      ]);
    case 'bear':
      return pair((s) => [
        piece(tube(0.054, 0.054, 0.042, 10), familiar, { at: [s * 0.12, 0.15, 0.0], turn: [Math.PI / 2, 0, 0] }),
        piece(tube(0.032, 0.032, 0.024, 8), INNER_EAR, { at: [s * 0.12, 0.15, -0.022], turn: [Math.PI / 2, 0, 0] }),
      ]);
    case 'crane':
      return [
        ...pair((s) => [
          piece(box(0.14, 0.048, 0.028), familiar, { at: [s * 0.15, 0.125, 0.01], turn: [0.15, s * -0.3, s * 0.22] }),
          piece(box(0.13, 0.036, 0.024), familiar, { at: [s * 0.21, 0.155, 0.035], turn: [0.15, s * -0.35, s * 0.38] }),
          piece(box(0.1, 0.026, 0.02), DARK, { at: [s * 0.26, 0.175, 0.055], turn: [0.15, s * -0.35, s * 0.48] }),
        ]),
        piece(sphere(0.036, 8, 6), '#C83E3E', { at: [0, 0.16, -0.02], scale: [1.1, 0.55, 1.0] }),
      ];
    default:
      return [];
  }
}

function hair(style: string, color: string): Pieces {
  // A cap on top and a shell round the back and sides: nothing reaches down over the eyes.
  const crown = piece(new THREE.SphereGeometry(0.156, 16, 5, 0, Math.PI * 2, 0, Math.PI * 0.35), color, {
    at: [0, 0.016, 0.01],
    scale: [1.03, 1.04, 1.05],
  });
  const shell = piece(new THREE.SphereGeometry(0.157, 14, 6, -Math.PI * 0.1, Math.PI * 1.2, Math.PI * 0.33, Math.PI * 0.36), color, {
    at: [0, 0.016, 0.01],
    scale: [1.03, 1.04, 1.05],
  });
  // A lighter band where the light falls, the way drawn hair is shaded.
  const sheen = piece(new THREE.SphereGeometry(0.1595, 16, 1, 0, Math.PI * 2, Math.PI * 0.2, Math.PI * 0.045), lighter(color), {
    at: [0, 0.016, 0.01],
    scale: [1.03, 1.04, 1.05],
  });
  // Feathered bangs, parted over the nose and longer toward the temples.
  const bangs: Pieces = [-0.108, -0.072, -0.036, 0, 0.036, 0.072, 0.108].map((x, i) =>
    piece(tube(0.022, 0.003, 0.078 + Math.abs(x) * 0.35 + (i % 2) * 0.012, 5), color, {
      at: [x, 0.083 - Math.abs(x) * 0.12, -0.138 + Math.abs(x) * 0.42],
      turn: [-0.12, 0, x * -1.1],
      scale: [1.15, 1.0, 0.5],
    }),
  );
  // Sculpted cheek locks framing the face.
  const locks: Pieces = [-1, 1].flatMap((s) => [
    piece(tube(0.024, 0.044, 0.22, 6), color, { at: [s * 0.128, -0.02, -0.06], turn: [0.08, 0, s * -0.12], scale: [0.85, 1, 0.8] }),
    piece(tube(0.014, 0.034, 0.19, 6), color, { at: [s * 0.135, -0.04, 0.02], turn: [0.05, 0, s * -0.06] }),
  ]);
  const backCap = piece(sphere(0.145, 12, 8), color, { at: [0, 0.0, 0.045], scale: [1.04, 1.02, 0.9] });
  const base = [crown, shell, sheen, ...bangs, ...locks, backCap];

  switch (style) {
    case 'short_bob':
      return [
        ...base,
        // Open at the front, so the chin and mouth stay clear.
        piece(new THREE.CylinderGeometry(0.15, 0.168, 0.18, 12, 1, false, -Math.PI * 0.62, Math.PI * 1.24), color, { at: [0, -0.075, 0.03], scale: [1.02, 1, 0.92] }),
      ];
    case 'long_straight':
      return [
        ...base,
        piece(tube(0.145, 0.165, 0.44, 12), color, { at: [0, -0.22, 0.08], turn: [0.1, 0, 0], scale: [1.02, 1, 0.58] }),
        ...[-0.11, 0.11].map((x) => piece(tube(0.022, 0.042, 0.36, 6), color, { at: [x, -0.18, 0.055], scale: [0.85, 1, 0.8] })),
      ];
    case 'ponytail':
      return [
        ...base,
        piece(tube(0.052, 0.072, 0.14, 8), color, { at: [0, 0.04, 0.175], turn: [0.7, 0, 0] }),
        piece(tube(0.07, 0.052, 0.24, 8), color, { at: [0, -0.09, 0.23], turn: [0.35, 0, 0] }),
        piece(tube(0.015, 0.052, 0.16, 8), color, { at: [0, -0.26, 0.27], turn: [0.18, 0, 0] }),
      ];
    case 'side_braid':
      return [
        ...base,
        piece(tube(0.14, 0.155, 0.26, 10), color, { at: [0, -0.12, 0.08], scale: [1, 1, 0.55] }),
        ...[0, 1, 2, 3].map((i) =>
          piece(sphere(0.036 - i * 0.004, 7, 5), color, { at: [0.135, -0.05 - i * 0.085, -0.01 - i * 0.008], scale: [1, 1.25, 0.9] }),
        ),
      ];
    case 'twintails':
      return [
        ...base,
        ...[-1, 1].flatMap((s) => [
          piece(tube(0.048, 0.068, 0.16, 8), color, { at: [s * 0.18, 0.01, 0.05], turn: [0.15, 0, s * -0.45] }),
          piece(tube(0.062, 0.038, 0.28, 8), color, { at: [s * 0.225, -0.18, 0.08], turn: [0.12, 0, s * -0.18] }),
        ]),
      ];
    case 'spiky_short':
      return [
        ...base,
        ...[-0.1, -0.04, 0.04, 0.1].map((x, i) =>
          piece(tube(0.008, 0.042, 0.13 + (i % 2) * 0.03, 6), color, { at: [x, -0.06, 0.145], turn: [-0.55, 0, x * 2.2] }),
        ),
      ];
    case 'wavy_long':
      return [
        ...base,
        piece(tube(0.148, 0.175, 0.42, 12), color, { at: [0, -0.2, 0.085], turn: [0.15, 0, 0], scale: [1.05, 1, 0.6] }),
        ...[-1, 1].flatMap((s) => [
          piece(tube(0.05, 0.072, 0.22, 8), color, { at: [s * 0.14, -0.1, 0.08], turn: [0.14, 0, s * -0.18] }),
          piece(tube(0.038, 0.056, 0.22, 8), color, { at: [s * 0.16, -0.28, 0.11], turn: [0.22, 0, s * 0.1] }),
        ]),
      ];
    default:
      return base;
  }
}

function headDetail(kind: string, { main, accent }: CharacterLook): Pieces {
  switch (kind) {
    case 'eyepatch':
      return [
        piece(sphere(0.036, 8, 6), DARK, { at: [0.052, 0.012, -0.134], scale: [1.15, 0.9, 0.4] }),
        piece(hoop(0.148, 0.008, Math.PI * 1.1, 12), DARK, { at: [0, 0.03, 0], turn: [0, 0.25, -0.26] }),
      ];
    case 'glasses':
      return [
        ...[-0.052, 0.052].map((x) => piece(hoop(0.038, 0.006, Math.PI * 2, 12), GOLD, { at: [x, 0.012, -0.142] })),
        piece(box(0.032, 0.007, 0.007), GOLD, { at: [0, 0.012, -0.142] }),
        ...[-1, 1].map((s) => piece(box(0.006, 0.006, 0.12), GOLD, { at: [s * 0.09, 0.015, -0.085] })),
      ];
    case 'officer_cap':
      return [
        piece(tube(0.168, 0.148, 0.068, 12), main, { at: [0, 0.148, -0.01], turn: [-0.14, 0, 0] }),
        piece(tube(0.15, 0.15, 0.018, 12), DARK, { at: [0, 0.118, -0.006], turn: [-0.14, 0, 0] }),
        piece(box(0.21, 0.016, 0.105), DARK, { at: [0, 0.108, -0.148], turn: [0.22, 0, 0] }),
        piece(sphere(0.022, 6, 5), accent, { at: [0, 0.148, -0.152], scale: [1.3, 1.0, 0.5] }),
      ];
    case 'radar_band':
      return [
        piece(hoop(0.156, 0.013, Math.PI, 12), DARK, { at: [0, 0.03, 0] }),
        ...[-0.16, 0.16].map((x) => piece(tube(0.048, 0.048, 0.042, 10), accent, { at: [x, 0.01, -0.01], turn: [0, 0, Math.PI / 2] })),
        piece(tube(0.004, 0.007, 0.25, 6), accent, { at: [0.16, 0.15, 0.0], turn: [0.24, 0, -0.18] }),
        piece(sphere(0.014, 6, 5), accent, { at: [0.182, 0.27, 0.03] }),
      ];
    case 'hair_ribbon':
      return [
        piece(sphere(0.024, 7, 5), accent, { at: [0, 0.125, 0.135] }),
        ...[-1, 1].map((s) => piece(box(0.075, 0.038, 0.022), accent, { at: [s * 0.048, 0.13, 0.132], turn: [0, 0, s * 0.22] })),
        ...[-1, 1].map((s) => piece(box(0.038, 0.12, 0.016), accent, { at: [s * 0.04, 0.055, 0.152], turn: [0.25, 0, s * -0.22] })),
      ];
    case 'hair_clips':
      return [
        piece(box(0.068, 0.016, 0.018), accent, { at: [-0.088, 0.082, -0.125], turn: [0, 0, 0.25] }),
        piece(box(0.068, 0.016, 0.018), accent, { at: [0.088, 0.082, -0.125], turn: [0, 0, -0.25] }),
      ];
    case 'head_goggles':
      return [
        piece(hoop(0.156, 0.014, Math.PI * 2, 12), DARK, { at: [0, 0.095, 0.0], turn: [Math.PI / 2 + 0.15, 0, 0] }),
        ...[-0.055, 0.055].flatMap((x) => [
          piece(tube(0.044, 0.044, 0.042, 10), DARK, { at: [x, 0.105, -0.138], turn: [Math.PI / 2, 0, 0] }),
          piece(tube(0.036, 0.036, 0.048, 10), LENS, { at: [x, 0.105, -0.14], turn: [Math.PI / 2, 0, 0] }),
        ]),
      ];
    default:
      return [];
  }
}

/** Smooth multi-segment familiar tail in the `ribbon` joint for automatic flight sway/flutter. */
function tail(kind: string, familiar: string): Pieces {
  switch (kind) {
    case 'dog_curled':
      return [
        piece(tube(0.038, 0.046, 0.14, 8), familiar, { at: [0, -0.04, 0.055], turn: [0.9, 0, 0] }),
        piece(tube(0.03, 0.038, 0.13, 8), familiar, { at: [0, -0.02, 0.145], turn: [1.85, 0, 0] }),
        piece(sphere(0.028, 7, 5), familiar, { at: [0, 0.03, 0.16] }),
      ];
    case 'dog_short':
      return [
        piece(tube(0.026, 0.038, 0.15, 8), familiar, { at: [0, -0.05, 0.06], turn: [0.95, 0, 0] }),
        piece(sphere(0.025, 7, 5), familiar, { at: [0, -0.08, 0.12] }),
      ];
    case 'dog_long':
      return [
        piece(tube(0.032, 0.04, 0.19, 8), familiar, { at: [0, -0.07, 0.07], turn: [0.7, 0, 0] }),
        piece(tube(0.018, 0.032, 0.2, 8), familiar, { at: [0, -0.2, 0.18], turn: [0.45, 0, 0] }),
      ];
    case 'wolf_bushy':
      return [
        piece(tube(0.062, 0.078, 0.24, 10), familiar, { at: [0, -0.1, 0.08], turn: [0.6, 0, 0] }),
        piece(tube(0.048, 0.062, 0.22, 10), familiar, { at: [0, -0.27, 0.2], turn: [0.5, 0, 0] }),
        piece(tube(0.016, 0.048, 0.14, 10), WHITE, { at: [0, -0.41, 0.28], turn: [0.45, 0, 0] }),
      ];
    case 'cat_long':
      return [
        piece(tube(0.024, 0.029, 0.2, 8), familiar, { at: [0, -0.07, 0.075], turn: [0.8, 0, 0] }),
        piece(tube(0.021, 0.024, 0.2, 8), familiar, { at: [0, -0.21, 0.18], turn: [0.35, 0, 0] }),
        piece(sphere(0.021, 7, 5), familiar, { at: [0, -0.29, 0.22] }),
      ];
    case 'fox_fluffy':
      return [
        piece(tube(0.072, 0.088, 0.25, 10), familiar, { at: [0, -0.1, 0.09], turn: [0.55, 0, 0] }),
        piece(tube(0.056, 0.072, 0.24, 10), familiar, { at: [0, -0.29, 0.21], turn: [0.45, 0, 0] }),
        piece(tube(0.018, 0.056, 0.16, 10), WHITE, { at: [0, -0.44, 0.29], turn: [0.4, 0, 0] }),
      ];
    case 'rabbit_puff':
      return [piece(sphere(0.088, 12, 8), familiar, { at: [0, -0.03, 0.065], scale: [1, 0.96, 1] })];
    case 'squirrel_big':
      return [
        piece(sphere(0.11, 10, 8), familiar, { at: [0, 0.02, 0.12], scale: [0.9, 1.3, 1.1] }),
        piece(sphere(0.098, 10, 8), familiar, { at: [0, 0.18, 0.2], scale: [0.88, 1.25, 1.05] }),
      ];
    case 'weasel_long':
      return [
        piece(tube(0.038, 0.048, 0.24, 8), familiar, { at: [0, -0.1, 0.09], turn: [0.55, 0, 0] }),
        piece(tube(0.022, 0.038, 0.24, 8), familiar, { at: [0, -0.29, 0.2], turn: [0.42, 0, 0] }),
      ];
    case 'bear_puff':
      return [piece(sphere(0.072, 10, 8), familiar, { at: [0, -0.03, 0.055] })];
    case 'crane_plume':
      return [
        piece(box(0.2, 0.18, 0.05), familiar, { at: [0, -0.06, 0.075], turn: [0.6, 0, 0] }),
        piece(box(0.17, 0.16, 0.045), familiar, { at: [0, -0.14, 0.135], turn: [0.75, 0, 0] }),
        piece(box(0.14, 0.15, 0.035), DARK, { at: [0, -0.22, 0.19], turn: [0.88, 0, 0] }),
      ];
    default:
      return [];
  }
}

function uniform(style: string, { main, sub, accent, shoulderM }: CharacterLook): Pieces {
  const half = shoulderM / 2;
  const body = [
    // Hourglass upper torso / chest
    piece(tube(half * 0.8, half * 0.56, 0.26, 12), main, { at: [0, 0.29, 0], scale: [1, 1, 0.72] }),
    // Rounded shoulders and a pleated hem
    piece(sphere(half * 0.8, 12, 6), main, { at: [0, 0.405, 0], scale: [1, 0.3, 0.72] }),
    ...Array.from({ length: 10 }, (_, i) => piece(box(0.012, 0.1, 0.016), sub, { at: [Math.sin((i * Math.PI) / 5) * half * 0.775, 0.02, Math.cos((i * Math.PI) / 5) * half * 0.558], turn: [0, (i * Math.PI) / 5, 0] })),
    // Waist taper
    piece(tube(half * 0.56, half * 0.68, 0.14, 12), main, { at: [0, 0.11, 0], scale: [1, 1, 0.69] }),
    // Pleated skirt/tunic hem
    piece(tube(half * 0.68, half * 0.88, 0.11, 12), main, { at: [0, 0.02, 0], scale: [1, 1, 0.72] }),
    // Classic Strike Witches dark zubon (shorts)
    piece(tube(half * 0.74, half * 0.78, 0.15, 12), DARK, { at: [0, -0.06, 0], scale: [1, 1, 0.74] }),
    // Belt & buckle
    piece(tube(half * 0.68, half * 0.69, 0.032, 12), DARK, { at: [0, 0.13, 0], scale: [1.02, 1, 0.73] }),
    piece(box(0.052, 0.038, 0.024), accent, { at: [0, 0.13, -half * 0.51] }),
    // Brass buttons down front
    ...[0.2, 0.27, 0.34].map((y) => piece(sphere(0.011, 6, 4), GOLD, { at: [0, y, -half * 0.58] })),
  ];

  switch (style) {
    case 'fuso_sailor':
      return [
        ...body,
        piece(box(shoulderM * 0.96, 0.045, 0.21), sub, { at: [0, 0.415, 0.015] }),
        piece(box(shoulderM * 0.84, 0.13, 0.028), sub, { at: [0, 0.355, 0.128] }),
        piece(box(0.085, 0.095, 0.042), accent, { at: [0, 0.34, -0.122] }),
      ];
    case 'fuso_officer':
      return [
        ...body,
        piece(box(shoulderM * 0.9, 0.058, 0.2), sub, { at: [0, 0.41, 0] }),
        piece(box(0.145, 0.055, 0.225), accent, { at: [0, 0.425, 0] }),
        piece(box(0.04, 0.25, 0.022), accent, { at: [0, 0.27, -0.122] }),
        ...[-1, 1].map((s) => piece(box(0.075, 0.022, 0.06), GOLD, { at: [s * (half - 0.01), 0.43, 0] })),
      ];
    case 'karlsland_corset':
      return [
        ...body,
        piece(tube(half * 0.66, half * 0.72, 0.16, 12), DARK, { at: [0, 0.17, 0], scale: [1.03, 1, 0.73] }),
        piece(box(shoulderM * 0.86, 0.048, 0.185), sub, { at: [0, 0.41, 0] }),
        piece(box(0.05, 0.14, 0.032), accent, { at: [0, 0.34, -0.122] }),
      ];
    case 'britannia_tunic':
    case 'liberion_jacket':
    case 'gallia_tunic':
      return [
        ...body,
        piece(box(shoulderM * 0.86, 0.052, 0.185), sub, { at: [0, 0.41, 0] }),
        piece(box(0.062, 0.19, 0.035), sub, { at: [0, 0.31, -0.12] }),
        piece(box(0.036, 0.15, 0.04), accent, { at: [0, 0.31, -0.126] }),
        ...[-1, 1].map((s) => piece(box(0.07, 0.02, 0.055), GOLD, { at: [s * (half - 0.01), 0.428, 0] })),
      ];
    case 'orussia_coat':
      return [
        ...body,
        piece(tube(half * 0.74, half * 0.94, 0.2, 12), main, { at: [0, -0.02, 0.01], scale: [1, 1, 0.78] }),
        piece(box(shoulderM * 0.9, 0.058, 0.205), sub, { at: [0, 0.41, 0] }),
        piece(box(0.06, 0.23, 0.025), accent, { at: [0, 0.28, -0.128] }),
      ];
    case 'suomus_sweater':
      return [
        ...body,
        piece(tube(half * 0.95, half * 0.72, 0.14, 12), sub, { at: [0, 0.38, 0], scale: [1, 1, 0.71] }),
        piece(tube(half * 0.74, half * 0.76, 0.042, 12), accent, { at: [0, 0.24, 0], scale: [1.02, 1, 0.72] }),
      ];
    case 'romagna_tunic':
    default:
      return [
        ...body,
        piece(box(shoulderM * 0.86, 0.048, 0.185), accent, { at: [0, 0.41, 0] }),
        piece(box(0.115, 0.05, 0.03), sub, { at: [0, 0.36, -0.118] }),
      ];
  }
}

export function buildWitch(look: CharacterLook): THREE.Group {
  const { main, sub, accent, shoulderM, hairColor, eyeColor, familiarColor } = look;
  const half = shoulderM / 2;

  const torso = joint('torso', [0, 0, 0], solid('torso', uniform(look.uniformStyle, look)));

  // High-detail anime head: smooth 16x12 sphere, sclera, colored iris, dark pupil, twin highlights, lashes, brows, blush.
  const head = joint('head', [0, 0.6, 0], solid('head', [
    piece(sphere(0.136, 16, 12), SKIN),
    ...[-0.052, 0.052].flatMap((x) => [
      // Large drawn eyes, turned to follow the curve of the face.
      piece(sphere(0.03, 10, 8), WHITE, { at: [x, 0.004, -0.118], turn: [0, x * -7, 0], scale: [0.95, 1.12, 0.42] }),
      piece(sphere(0.022, 10, 8), eyeColor, { at: [x * 0.98, 0.002, -0.126], turn: [0, x * -7, 0], scale: [0.95, 1.32, 0.36] }),
      piece(sphere(0.011, 8, 6), PUPIL, { at: [x * 0.98, 0.002, -0.132], scale: [0.95, 1.5, 0.32] }),
      piece(sphere(0.007, 5, 4), WHITE, { at: [x * 0.98 - 0.008, 0.016, -0.135], scale: [1, 1.2, 0.5] }),
      piece(sphere(0.004, 4, 4), WHITE, { at: [x * 0.98 + 0.007, -0.012, -0.135] }),
      piece(box(0.058, 0.01, 0.018), DARK, { at: [x, 0.036, -0.124], turn: [0, x * -4, x < 0 ? 0.1 : -0.1] }),
      piece(box(0.044, 0.006, 0.014), hairColor, { at: [x, 0.054, -0.13], turn: [0, x * -4, x < 0 ? -0.06 : 0.06] }),
      piece(sphere(0.016, 6, 4), BLUSH, { at: [x * 1.18, -0.028, -0.121], scale: [1.3, 0.55, 0.3] }),
    ]),
    piece(box(0.01, 0.014, 0.012), SKIN_SHADE, { at: [0, -0.034, -0.133] }),
    piece(box(0.024, 0.005, 0.008), '#B4605A', { at: [0, -0.068, -0.119] }),
    piece(tube(0.046, 0.054, 0.095, 10), SKIN, { at: [0, -0.135, 0] }),
  ]));
  head.add(solid('hair', [...hair(look.hairStyle, hairColor), ...headDetail(look.headDetail, look), ...ears(look.earType, familiarColor)]));

  // A head a little too large for the body reads better from behind the shoulder.
  head.scale.setScalar(1.14);

  const arm = (name: string, side: number) =>
    joint(name, [side * (half - 0.005), 0.385, 0], solid(name, [
      piece(sphere(0.058, 10, 7), main, { at: [0, -0.005, 0], scale: [1, 1.1, 1] }),
      piece(tube(0.05, 0.039, 0.25, 10), main, { at: [0, -0.125, 0] }),
      piece(sphere(0.039, 8, 6), main, { at: [0, -0.25, 0] }),
      piece(tube(0.039, 0.035, 0.21, 10), main, { at: [0, -0.35, 0] }),
      piece(tube(0.045, 0.045, 0.05, 10), accent, { at: [0, -0.43, 0] }),
      piece(sphere(0.036, 8, 6), SKIN, { at: [0, -0.51, 0], scale: [0.88, 1.15, 0.78] }),
    ]));

  // Smooth bare thigh into garter cuff, knee sock, and lace-up boot where Striker Units attach.
  const leg = (name: string, side: number) =>
    joint(name, [side * 0.095, -0.07, 0], solid(name, [
      piece(sphere(0.082, 10, 7), SKIN, { at: [0, -0.01, 0] }),
      piece(tube(0.082, 0.065, 0.33, 12), SKIN, { at: [0, -0.17, 0] }),
      piece(tube(0.068, 0.066, 0.042, 12), accent, { at: [0, -0.335, 0] }),
      piece(sphere(0.062, 10, 6), sub, { at: [0, -0.36, 0] }),
      piece(tube(0.06, 0.046, 0.3, 12), sub, { at: [0, -0.51, 0] }),
      // A shaft wide enough to take the sock, and the foot below it.
      piece(tube(0.057, 0.053, 0.1, 10), DARK, { at: [0, -0.65, 0] }),
      piece(box(0.084, 0.05, 0.13), DARK, { at: [0, -0.715, -0.025] }),
      piece(sphere(0.045, 8, 6), DARK, { at: [0, -0.71, -0.082], scale: [1, 0.72, 1.1] }),
    ]));

  const familiarTail = solid('tail', tail(look.tailType, familiarColor));
  const aura = glow('aura', [-1, 1].map((s) => piece(gem(0.1), accent, { at: [s * 0.27, 0, 0], scale: [1.3, 0.5, 0.12] })));
  aura.position.y = 0.66;
  aura.scale.setScalar(0);

  const root = joint('witch', [0, 0, 0],
    torso, head, arm('armL', -1), arm('armR', 1), leg('legL', -1), leg('legR', 1),
    joint('ribbon', [0, -0.03, half * 0.6], familiarTail),
    aura,
  );
  root.scale.setScalar(look.heightScale);
  return root;
}
