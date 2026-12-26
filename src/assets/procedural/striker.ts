/**
 * This game's flight units: slim thruster sleds strapped outboard of the calf, leaving the leg
 * showing, with an intake, stub vanes and a segmented thrust ring. Built along +Y (nose).
 */
import * as THREE from 'three';
import type { StrikerLook } from '../../core/types';
import { box, glow, hoop, joint, piece, solid, tube } from './geometry';

const DARK = '#2A3038';

export function buildStriker(look: StrikerLook): THREE.Group {
  const { hull, trim, tier } = look;
  const r = 0.075 * look.girth;
  const length = 0.42 * look.lengthScale * (tier === 2 ? 1.06 : tier === 3 ? 1.1 : 1);
  const front = length / 2;
  const nose = look.nose === 'sharp' ? 0.22 : look.nose === 'long' ? 0.27 : look.nose === 'blunt' ? 0.1 : 0.15;
  const tip = look.nose === 'sharp' ? 0.005 : look.nose === 'blunt' ? r * 0.7 : r * 0.35;
  const sides = look.nose === 'round' ? 8 : 6;
  const pieces: THREE.BufferGeometry[] = [
    piece(tube(r, r * 0.86, length, sides), hull),
    piece(tube(tip, r, nose, sides), hull, { at: [0, front + nose / 2, 0] }),
    piece(tube(r * 0.86, r * 0.52, 0.16, sides), DARK, { at: [0, -front - 0.08, 0] }),
    piece(box(r * 1.5, 0.11, r * 0.9), DARK, { at: [0, front - 0.06, -r] }),
    piece(tube(r * 1.06, r * 1.06, 0.03, sides), trim, { at: [0, front * 0.35, 0] }),
  ];
  if (look.nose === 'ring') pieces.push(piece(hoop(r * 0.9, r * 0.22), trim, { at: [0, front + 0.05, 0], turn: [Math.PI / 2, 0, 0] }));
  if (tier >= 3) pieces.push(piece(tube(r * 1.06, r * 1.06, 0.03, sides), trim, { at: [0, -front * 0.45, 0] }));
  if (tier === 2) pieces.push(...[-1, 1].map((s) => piece(box(0.012, 0.2, 0.05), DARK, { at: [s * r * 0.6, -0.04, r * 1.05] })));
  // Angled vanes on the outer and upper faces, clear of the leg.
  const wingY = look.pushVanes ? -front : -0.02;
  for (const side of [-1, 1]) {
    pieces.push(piece(box(0.17 * look.finScale, 0.13, 0.016), trim, { at: [side * (r + 0.06), wingY, 0], turn: [0, side * 0.25, side * -0.3] }));
  }
  if (look.pushVanes) pieces.push(piece(box(0.2, 0.05, 0.012), trim, { at: [0, front, r] }));
  for (const x of tier >= 3 ? [-0.05, 0.05] : [0]) {
    pieces.push(piece(box(0.014, 0.16, 0.11 * look.finScale), hull, { at: [x, -front + 0.02, r + 0.04], turn: [-0.35, 0, 0] }));
  }
  if (look.extra === 'belly') pieces.push(piece(box(r * 1.2, length * 0.9, r * 0.8), DARK, { at: [0, 0, -r * 1.3] }));
  if (look.extra === 'sidepods') pieces.push(...[-1, 1].map((s) => piece(box(r * 0.8, length * 0.55, r), DARK, { at: [s * r * 1.25, 0.03, 0] })));

  const ringAt = look.pushVanes ? front : -front - 0.14;
  const vanes = glow('vanes', [0, 1, 2].map((i) =>
    piece(hoop(r * 1.45, 0.009, 1.3, 6), '#8FE9FF', { turn: [Math.PI / 2, 0, (i * Math.PI * 2) / 3] }),
  ));
  vanes.position.y = ringAt;
  const flame = glow('exhaust', [piece(tube(r * 0.55, 0.004, 1, 6, true), '#5FC8FF', { at: [0, -0.5, 0] })]);
  flame.position.y = -front - 0.16;
  flame.scale.y = 0.5;
  return joint('flightUnit', [0, 0, 0], solid('hull', pieces), vanes, flame);
}
