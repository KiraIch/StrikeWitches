/**
 * This game's flight units: slim thruster sleds strapped outboard of the calf, leaving the leg
 * showing, with an intake, stub vanes and a segmented thrust ring (or swept delta wings & afterburner
 * for prototype jet strikers). Built along +Y (nose).
 */
import * as THREE from 'three';
import type { StrikerLook } from '../../core/types';
import { box, glow, hoop, joint, piece, solid, tube } from './geometry';

const DARK = '#2A3038';

export function buildStriker(look: StrikerLook): THREE.Group {
  const { hull, trim, tier } = look;
  const r = 0.075 * look.girth;
  const length = 0.42 * look.lengthScale * (tier === 2 ? 1.06 : tier === 3 ? 1.1 : tier >= 4 ? 1.18 : 1);
  const front = length / 2;
  const isJet = !!look.isJet || look.nose === 'intake';

  if (isJet) {
    const pieces: THREE.BufferGeometry[] = [
      // Smooth streamlined jet fuselage
      piece(tube(r * 0.88, r * 0.78, length * 1.08, 10), hull),
      // Hollow intake nose cowl + dark intake throat
      piece(hoop(r * 0.78, r * 0.22, Math.PI * 2, 12), hull, { at: [0, front + 0.06, 0], turn: [Math.PI / 2, 0, 0] }),
      piece(tube(r * 0.56, r * 0.56, 0.06, 10), DARK, { at: [0, front + 0.04, 0] }),
      // Nose racing stripe
      piece(tube(r * 0.94, r * 0.94, 0.045, 10), trim, { at: [0, front * 0.42, 0] }),
      // Twin side air intake ducts
      ...[-1, 1].map((s) =>
        piece(box(r * 0.55, length * 0.62, r * 0.82), hull, { at: [s * r * 1.08, 0.04, 0] }),
      ),
      ...[-1, 1].map((s) =>
        piece(box(r * 0.42, 0.06, r * 0.66), DARK, { at: [s * r * 1.08, front * 0.68, 0] }),
      ),
      // Swept delta wings
      ...[-1, 1].map((s) =>
        piece(box(0.24 * look.finScale, 0.26, 0.02), trim, {
          at: [s * (r + 0.1), -0.05, 0],
          turn: [0, s * 0.12, s * -0.22],
        }),
      ),
      // Twin angled tail fins
      ...[-1, 1].map((s) =>
        piece(box(0.016, 0.2, 0.13 * look.finScale), hull, {
          at: [s * 0.065, -front + 0.04, r + 0.05],
          turn: [-0.42, 0, s * 0.18],
        }),
      ),
      // Heavy jet tail nozzle
      piece(tube(r * 0.8, r * 0.66, 0.22, 10), DARK, { at: [0, -front - 0.11, 0] }),
    ];
    // Glowing orange-blue afterburner cone (no spinning prop vanes)
    const vanes = glow('vanes', [
      piece(hoop(r * 0.58, 0.014, Math.PI * 2, 10), '#FF9B4A', { turn: [Math.PI / 2, 0, 0] }),
    ]);
    vanes.position.y = -front - 0.2;
    const flame = glow('exhaust', [
      piece(tube(r * 0.54, 0.008, 1.35, 8, true), '#FF8A3D', { at: [0, -0.68, 0] }),
      piece(tube(r * 0.34, 0.004, 0.9, 8, true), '#9CE7FF', { at: [0, -0.45, 0] }),
    ]);
    flame.position.y = -front - 0.22;
    flame.scale.y = 0.65;
    return joint('flightUnit', [0, 0, 0], solid('hull', pieces), vanes, flame);
  }

  const nose = look.nose === 'sharp' ? 0.22 : look.nose === 'long' ? 0.27 : look.nose === 'blunt' ? 0.1 : 0.15;
  const tip = look.nose === 'sharp' ? 0.005 : look.nose === 'blunt' ? r * 0.7 : r * 0.35;
  const sides = look.nose === 'round' ? 10 : 8;
  const pieces: THREE.BufferGeometry[] = [
    piece(tube(r, r * 0.86, length, sides), hull),
    piece(tube(tip, r, nose, sides), hull, { at: [0, front + nose / 2, 0] }),
    piece(tube(r * 0.86, r * 0.52, 0.16, sides), DARK, { at: [0, -front - 0.08, 0] }),
    piece(box(r * 1.5, 0.11, r * 0.9), DARK, { at: [0, front - 0.06, -r] }),
    piece(tube(r * 1.06, r * 1.06, 0.03, sides), trim, { at: [0, front * 0.35, 0] }),
  ];
  if (look.nose === 'ring') pieces.push(piece(hoop(r * 0.9, r * 0.22, Math.PI * 2, 10), trim, { at: [0, front + 0.05, 0], turn: [Math.PI / 2, 0, 0] }));
  if (tier >= 3) pieces.push(piece(tube(r * 1.06, r * 1.06, 0.03, sides), trim, { at: [0, -front * 0.45, 0] }));
  if (tier === 2) pieces.push(...[-1, 1].map((s) => piece(box(0.012, 0.2, 0.05), DARK, { at: [s * r * 0.6, -0.04, r * 1.05] })));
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

  if (look.extra === 'floats') {
    for (const s of [-1, 1]) {
      const x = s * r * 1.9;
      pieces.push(piece(tube(r * 0.3, r * 0.22, length * 0.8, 6), hull, { at: [x, 0.02, -r * 1.7] }));
      pieces.push(piece(box(0.012, 0.04, r * 1.4), DARK, { at: [x * 0.75, 0, -r * 1.1] }));
    }
  }

  const ringAt = look.pushVanes ? front : -front - 0.14;
  const vanes = glow('vanes', [0, 1, 2].map((i) =>
    piece(hoop(r * 1.45, 0.009, 1.3, 8), '#8FE9FF', { turn: [Math.PI / 2, 0, (i * Math.PI * 2) / 3] }),
  ));
  vanes.position.y = ringAt;
  const flame = glow('exhaust', [piece(tube(r * 0.55, 0.004, 1, 8, true), '#5FC8FF', { at: [0, -0.5, 0] })]);
  flame.position.y = -front - 0.16;
  flame.scale.y = 0.5;
  return joint('flightUnit', [0, 0, 0], solid('hull', pieces), vanes, flame);
}
