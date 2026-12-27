/**
 * What sets a machine apart at a glance: bent wings, two booms, a second pair of wings, a scoop. The
 * record of a look may spell it out in `form`; what it leaves out follows from category, nation and layout.
 */
import type { StrikerLook } from '../../core/types';

export interface Silhouette {
  /** Planform and mounting of the wings. */
  wing: 'plain' | 'gull' | 'biplane' | 'parasol' | 'disc' | 'swept' | 'flying';
  tail: 'single' | 'twin' | 'booms' | 'none';
  /** Radiator or intake under the hull. */
  scoop: 'none' | 'belly' | 'chin';
  /** Small wings at the nose. */
  canard: boolean;
  /** Where the jet engines sit; `null` for engines of the piston kind. */
  jets: 'nose' | 'wing' | 'back' | null;
  /** A second thrust ring at the nose. */
  pushPull: boolean;
}

export type ShapedLook = StrikerLook;

export function silhouette(look: ShapedLook): Silhouette {
  const twin = look.extra === 'sidepods';
  // A thrust ring at the nose means the machine flies tail first.
  const reversed = look.pushVanes;
  return {
    wing: reversed ? 'swept' : look.role === 'liaison' || look.role === 'flying_boat' ? 'parasol' : 'plain',
    tail: reversed || (twin && look.nation === 'karlsland') ? 'twin' : 'single',
    scoop: 'none',
    canard: reversed,
    jets: look.isJet || look.nose === 'intake' ? 'nose' : null,
    pushPull: false,
    ...look.form,
  };
}
