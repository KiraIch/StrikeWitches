/** Functional outlines of each weapon class, centred, muzzle toward -Z. No markings. */
import * as THREE from 'three';
import type { WeaponLook } from '../../core/types';
import { box, glow, hoop, joint, piece, solid, tube } from './geometry';

export function buildWeapon(look: WeaponLook): THREE.Group {
  const { body, metal, grip, accent, lengthM: length } = look;
  const out: THREE.BufferGeometry[] = [];
  const block = (size: [number, number, number], color: string, y: number, z: number, tilt = 0) =>
    out.push(piece(box(...size), color, { at: [0, y, z], turn: [tilt, 0, 0] }));
  const barrel = (radius: number, from: number, to: number, color = metal, sides = 6) =>
    out.push(piece(tube(radius, radius, Math.abs(to - from), sides), color, { at: [0, 0.02, (from + to) / 2], turn: [Math.PI / 2, 0, 0] }));
  /** Receiver, pistol grip and stock shared by every long gun. */
  const frame = (width: number, stock = true) => {
    block([width, width * 1.4, length * 0.34], body, 0, length * 0.04);
    block([width * 0.6, width * 1.6, width * 0.9], grip, -width * 1.3, length * 0.14, -0.3);
    if (stock) block([width * 0.8, width * 1.1, length * 0.24], grip, -width * 0.2, length * 0.36, 0.08);
    block([0.012, width * 0.7, 0.02], metal, width, -length * 0.1);
  };
  let slot: THREE.Mesh | null = null;
  switch (look.shape) {
    case 'drum':
      frame(0.09);
      barrel(0.035, -length * 0.13, -length * 0.38, body, 8);
      barrel(0.018, -length * 0.38, -length * 0.5);
      out.push(piece(tube(0.11, 0.11, 0.07, 10), metal, { at: [0, 0.13, 0] }));
      break;
    case 'belt_slotted':
    case 'belt_short':
    case 'belt_box':
      frame(look.shape === 'belt_box' ? 0.11 : 0.085, look.shape !== 'belt_short');
      barrel(look.shape === 'belt_short' ? 0.045 : 0.035, -length * 0.13, -length * 0.42, body, look.shape === 'belt_box' ? 4 : 8);
      barrel(0.017, -length * 0.42, -length * 0.5);
      if (look.shape === 'belt_slotted') for (const z of [-0.2, -0.27, -0.34]) out.push(piece(hoop(0.037, 0.007), metal, { at: [0, 0.02, length * z] }));
      block([0.1, 0.12, 0.13], look.shape === 'belt_box' ? grip : metal, -0.09, -length * 0.02);
      break;
    case 'autocannon':
      frame(0.13, false);
      barrel(0.045, -length * 0.13, -length * 0.3, body);
      barrel(0.028, -length * 0.3, -length * 0.5);
      out.push(piece(box(0.14, 0.14, 0.24), metal, { at: [0.12, -0.02, 0.08] }));
      block([0.05, 0.16, 0.05], grip, -0.17, -length * 0.06);
      break;
    case 'at_top':
    case 'at_skid':
      frame(0.09);
      barrel(0.022, -length * 0.13, -length * 0.5);
      block([0.11, 0.05, 0.08], body, 0.02, -length * 0.48);
      if (look.shape === 'at_top') block([0.06, 0.2, 0.09], metal, 0.16, 0);
      else {
        for (const s of [-1, 1]) out.push(piece(box(0.02, 0.2, 0.03), metal, { at: [s * 0.08, -0.08, -length * 0.3], turn: [0, 0, s * 0.5] }));
        block([0.06, 0.14, 0.1], metal, 0.13, 0.04);
      }
      break;
    case 'smg_stick':
    case 'smg_drum':
      frame(0.075, look.shape === 'smg_drum');
      barrel(0.02, -length * 0.13, -length * 0.5);
      if (look.shape === 'smg_stick') {
        block([0.045, 0.24, 0.06], body, -0.17, -length * 0.06);
        block([0.02, 0.02, length * 0.26], metal, -0.04, length * 0.34);
      } else out.push(piece(tube(0.1, 0.1, 0.07, 10), metal, { at: [0, -0.12, -length * 0.04], turn: [0, 0, Math.PI / 2] }));
      break;
    case 'rifle_bottom':
    case 'rifle_arc':
      frame(0.085);
      barrel(0.022, -length * 0.13, -length * 0.5);
      if (look.shape === 'rifle_bottom') block([0.05, 0.18, 0.1], metal, -0.14, -length * 0.02);
      else {
        block([0.05, 0.14, 0.09], metal, 0.13, -0.02, 0.15);
        block([0.05, 0.1, 0.08], metal, 0.22, -0.06, 0.45);
      }
      break;
    case 'pistol':
      block([0.06, 0.08, length], body, 0.02, 0);
      block([0.05, 0.16, 0.08], grip, -0.09, length * 0.3, -0.25);
      break;
    case 'launcher':
      for (const x of [-0.1, 0, 0.1]) {
        for (const y of [-0.05, 0.07]) out.push(piece(box(0.085, 0.1, length * 0.8), metal, { at: [x, y, -length * 0.05] }));
      }
      block([0.34, 0.26, 0.08], body, 0.01, length * 0.1);
      block([0.34, 0.26, 0.06], accent, 0.01, -length * 0.3);
      block([0.08, 0.12, 0.22], grip, -0.2, length * 0.3);
      break;
    default: {
      // Blades: an angular tip, a hex guard and a wrapped grip.
      const thin = look.shape === 'thrust_blade';
      const blade = length * 0.72;
      const split = look.shape === 'channel_blade';
      const curve = look.shape === 'curved_blade' ? 0.05 : split ? 0.07 : 0;
      for (const s of split ? [-1, 1] : [0]) {
        out.push(piece(box(split ? 0.018 : thin ? 0.015 : 0.022, thin ? 0.028 : split ? 0.035 : 0.07, blade), '#D8E2EA', { at: [0, s * 0.028, -length * 0.14], turn: [curve, 0, 0] }));
      }
      out.push(piece(tube(0, 0.04, 0.14, 4), '#D8E2EA', { at: [0, blade * curve * 0.5, -length * 0.55], turn: [-Math.PI / 2 + curve, 0, 0], scale: [0.4, 1, 1] }));
      out.push(piece(tube(thin ? 0.09 : 0.065, thin ? 0.05 : 0.065, thin ? 0.07 : 0.025, 6), metal, { at: [0, 0, length * 0.23], turn: [Math.PI / 2, 0, 0] }));
      block([0.035, 0.045, length * 0.24], grip, 0, length * 0.37);
      block([0.05, 0.06, 0.04], accent, 0, length * 0.5);
      if (split) slot = glow('slot', [piece(box(0.006, 0.02, blade * 0.95), accent, { at: [0, 0, -length * 0.14], turn: [curve, 0, 0] })]);
    }
  }
  const root = joint('weapon', [0, 0, 0], solid('gun', out));
  if (slot) root.add(slot);
  return root;
}
