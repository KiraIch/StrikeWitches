/** A plain cargo ship inside its 12 x 10 x 80 m box, bow toward -Z. */
import * as THREE from 'three';
import type { ShipLook } from '../../core/types';
import { box, joint, piece, solid, tube } from './geometry';

export function buildShip(look: ShipLook): THREE.Group {
  const { deck, hull, waterline } = look;
  const out: THREE.BufferGeometry[] = [
    piece(box(12, 4, 62), hull, { at: [0, -2, 6] }),
    piece(box(12.1, 1, 62), waterline, { at: [0, -4.4, 6] }),
    piece(tube(0, 6, 15, 4), hull, { at: [0, -2, -32.5], turn: [-Math.PI / 2, 0, 0], scale: [1, 1, 0.333] }),
    piece(box(10.4, 0.4, 61), deck, { at: [0, 0.2, 6] }),
    piece(box(8, 3, 10), '#D9D4C6', { at: [0, 1.9, 29] }),
    piece(box(9, 0.6, 4), hull, { at: [0, 3.7, 26] }),
    piece(tube(1, 1.3, 2.2, 7), waterline, { at: [0, 3.9, 32] }),
    piece(tube(0.2, 0.3, 5, 5), hull, { at: [0, 2.5, -24] }),
    ...[-14, 0, 14].map((z) => piece(box(7, 1, 10), '#7F7460', { at: [0, 0.9, z] })),
    ...[-7, 7].flatMap((z) => [
      piece(tube(0.3, 0.4, 4.4, 5), deck, { at: [0, 2.6, z] }),
      piece(box(0.3, 0.3, 8), deck, { at: [2, 4.5, z], turn: [0, 0.5, 0] }),
    ]),
  ];
  return joint('ship', [0, 0, 0], solid('hull', out));
}
