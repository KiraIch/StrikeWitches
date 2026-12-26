/** An original low-poly pilot: own flight suit, head gear and back rig. Stands on +Y facing -Z. */
import * as THREE from 'three';
import type { CharacterLook } from '../../core/types';
import { ball, box, gem, glow, hoop, joint, piece, solid, tube } from './geometry';

const SKIN = '#E8C1A0';
const DARK = '#222A33';
const LENS = '#BFEFFF';

type Pieces = THREE.BufferGeometry[];

function headgear(kind: string, { main, sub, accent }: CharacterLook): Pieces {
  const cap = (color: string, height = 0.6) =>
    piece(new THREE.SphereGeometry(0.155, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2), color, { scale: [1, height, 1] });
  switch (kind) {
    case 'round_cap':
      return [cap(main, 0.95), piece(box(0.18, 0.02, 0.09), sub, { at: [0, 0.01, -0.16] })];
    case 'crest_helm':
      return [cap(main), piece(box(0.04, 0.07, 0.3), accent, { at: [0, 0.1, 0] })];
    case 'soft_hood':
      return [piece(tube(0.02, 0.17, 0.24, 7), main, { at: [0, 0.07, 0.04], turn: [0.6, 0, 0] })];
    case 'visor_band':
      return [cap(sub, 0.5), piece(box(0.32, 0.045, 0.06), accent, { at: [0, -0.02, -0.12] })];
    case 'slit_helm':
      return [piece(box(0.3, 0.16, 0.3), main, { at: [0, 0.03, 0] }), piece(box(0.24, 0.03, 0.01), accent, { at: [0, 0, -0.155] })];
    case 'goggles_up':
      return [cap(sub, 0.55), ...[-0.06, 0.06].map((x) => piece(hoop(0.045, 0.014, Math.PI * 2, 8), accent, { at: [x, 0.07, -0.11] }))];
    case 'aero_helm':
      return [cap(main, 0.8), piece(tube(0, 0.11, 0.26, 7), main, { at: [0, 0.03, 0.16], turn: [Math.PI / 2, 0, 0] })];
    case 'short_fin':
      return [cap(main, 0.55), piece(box(0.025, 0.14, 0.12), accent, { at: [0.13, 0.08, 0.02], turn: [0.4, 0, -0.3] })];
    case 'flat_cap':
      return [piece(tube(0.14, 0.16, 0.07, 8), main, { at: [0, 0.07, 0], turn: [0.25, 0, 0] })];
    case 'muff_band':
      return [
        piece(hoop(0.16, 0.018, Math.PI, 8), sub),
        ...[-0.165, 0.165].map((x) => piece(tube(0.07, 0.07, 0.06, 8), accent, { at: [x, -0.02, 0], turn: [0, 0, Math.PI / 2] })),
      ];
    case 'half_hood':
      return [cap(main, 0.9), piece(tube(0.01, 0.1, 0.2, 5), sub, { at: [-0.1, 0.06, 0.06], turn: [0.5, 0, 0.6] })];
    default:
      return [cap(main)];
  }
}

/** Back rig; +Z is the pilot's back. */
function pack(kind: string, { sub, accent }: CharacterLook): Pieces {
  const base = piece(box(0.2, 0.22, 0.08), sub);
  const lamp = piece(box(0.06, 0.04, 0.02), accent, { at: [0, 0.04, 0.05] });
  const extra = (): Pieces => {
    switch (kind) {
      case 'twin_canister':
        return [-0.09, 0.09].map((x) => piece(tube(0.065, 0.065, 0.34, 7), accent, { at: [x, 0, 0.08] }));
      case 'optic_mast':
        return [piece(tube(0.015, 0.02, 0.36, 5), DARK, { at: [0.08, 0.22, 0.04] }), piece(gem(0.06), accent, { at: [0.08, 0.42, 0.04] })];
      case 'long_case':
        return [piece(box(0.13, 0.6, 0.1), DARK, { at: [0.04, 0.02, 0.09], turn: [0, 0, 0.12] })];
      case 'antenna_ring':
        return [piece(hoop(0.22, 0.014, Math.PI, 12), accent, { at: [0, 0.08, 0.06] })];
      case 'load_frame':
        return [
          piece(box(0.56, 0.06, 0.07), DARK, { at: [0, 0.1, 0.04] }),
          ...[-0.25, 0.25].map((x) => piece(box(0.1, 0.24, 0.12), accent, { at: [x, -0.01, 0.07] })),
        ];
      case 'vane_cluster':
        return [0, 1, 2, 3].map((i) => {
          const a = Math.PI / 4 + (i * Math.PI) / 2;
          return piece(box(0.07, 0.24, 0.015), accent, { at: [Math.cos(a) * 0.14, Math.sin(a) * 0.14, 0.08], turn: [0, 0, a - Math.PI / 2] });
        });
      case 'twin_booster':
        return [-1, 1].map((s) => piece(tube(0.035, 0.075, 0.44, 7), accent, { at: [s * 0.12, -0.04, 0.09], turn: [0, 0, s * 0.35] }));
      case 'prism':
        return [piece(gem(0.12), accent, { at: [0, 0.03, 0.12], scale: [0.8, 1.3, 0.6] })];
      case 'coil':
        return [0.06, 0.1, 0.14].map((r, i) => piece(hoop(r, 0.012), accent, { at: [0, 0, 0.06 + i * 0.03] }));
      case 'rack':
        return [-0.09, 0, 0.09].flatMap((x) => [-0.06, 0.06].map((y) => piece(box(0.075, 0.1, 0.09), accent, { at: [x, y, 0.08] })));
      case 'dial':
        return [
          piece(tube(0.15, 0.15, 0.05, 12), accent, { at: [0.05, 0.02, 0.07], turn: [Math.PI / 2, 0, 0] }),
          piece(box(0.02, 0.1, 0.02), DARK, { at: [0.05, 0.05, 0.11] }),
        ];
      default:
        return [];
    }
  };
  return [base, lamp, ...extra()];
}

export function buildWitch(look: CharacterLook): THREE.Group {
  const { main, sub, accent, shoulderM } = look;
  const half = shoulderM / 2;
  const torso = joint('torso', [0, 0, 0], solid('torso', [
    piece(tube(half * 0.95, half * 0.68, 0.3, 6), main, { at: [0, 0.28, 0], scale: [1, 1, 0.66] }),
    piece(tube(half * 0.68, half * 0.76, 0.2, 6), sub, { at: [0, 0.03, 0], scale: [1, 1, 0.68] }),
    piece(box(shoulderM * 0.9, 0.05, 0.16), sub, { at: [0, 0.42, 0] }),
    piece(box(shoulderM * 0.74, 0.035, 0.19), accent, { at: [0, 0.14, 0] }),
  ]));
  const head = joint('head', [0, 0.6, 0], solid('head', [
    piece(ball(0.135), SKIN),
    piece(box(0.17, 0.09, 0.03), DARK, { at: [0, -0.04, -0.12] }),
    piece(box(0.19, 0.045, 0.035), LENS, { at: [0, 0.025, -0.12] }),
    piece(tube(0.05, 0.06, 0.1, 6), sub, { at: [0, -0.14, 0] }),
  ]));
  head.add(joint('headgear', [0, 0.04, 0], solid('headgear', headgear(look.headgear, look))));

  const arm = (name: string, side: number) =>
    joint(name, [side * (half + 0.03), 0.39, 0], solid(name, [
      piece(tube(0.06, 0.048, 0.26, 6), main, { at: [0, -0.13, 0] }),
      piece(tube(0.048, 0.042, 0.24, 6), main, { at: [0, -0.37, 0] }),
      piece(tube(0.058, 0.058, 0.07, 6), accent, { at: [0, -0.45, 0] }),
      piece(box(0.07, 0.09, 0.06), DARK, { at: [0, -0.54, 0] }),
    ]));
  const leg = (name: string, side: number) =>
    joint(name, [side * 0.1, -0.07, 0], solid(name, [
      piece(tube(0.085, 0.065, 0.34, 6), DARK, { at: [0, -0.17, 0] }),
      piece(box(0.11, 0.09, 0.12), accent, { at: [0, -0.34, -0.01] }),
      piece(tube(0.06, 0.045, 0.3, 6), sub, { at: [0, -0.52, 0] }),
      piece(box(0.09, 0.11, 0.13), DARK, { at: [0, -0.71, -0.02] }),
    ]));

  const straps = solid('ribbon', [-0.07, 0.07].flatMap((x) =>
    Array.from({ length: 4 }, (_, i) => piece(box(0.035, 0.11, 0.012), accent, { at: [x * (1 + i * 0.25), -0.06 - i * 0.115, i * 0.012] })),
  ));
  const aura = glow('aura', [-1, 1].map((s) => piece(gem(0.1), accent, { at: [s * 0.27, 0, 0], scale: [1.3, 0.5, 0.12] })));
  aura.position.y = 0.66;
  aura.scale.setScalar(0);

  const root = joint('witch', [0, 0, 0],
    torso, head, arm('armL', -1), arm('armR', 1), leg('legL', -1), leg('legR', 1),
    joint('pack', [0, 0.24, half * 0.66], solid('pack', pack(look.pack, look))),
    joint('ribbon', [0, -0.02, half * 0.62], straps),
    aura,
  );
  root.scale.setScalar(look.heightScale);
  return root;
}
