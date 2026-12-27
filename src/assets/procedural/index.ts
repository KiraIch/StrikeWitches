/** assetId -> procedural model, or null when data/visuals.json has no recipe for it. */
import * as THREE from 'three';
import type { VisualData } from '../../core/types';
import { template } from './materials';
import { buildShip } from './ship';
import { buildStriker } from './striker';
import { buildWeapon } from './weapon';
import { buildWitch } from './witch';

export type Recipes = (assetId: string) => THREE.Object3D | null;

export function createRecipes(visuals: VisualData): Recipes {
  const builders = new Map<string, () => THREE.Object3D>();
  for (const l of visuals.characters) builders.set(l.assetId, () => buildWitch(l));
  for (const l of visuals.strikers) builders.set(l.assetId, () => buildStriker(l));
  for (const l of visuals.weapons) builders.set(l.assetId, () => buildWeapon(l));
  for (const l of visuals.ships) builders.set(l.assetId, () => buildShip(l));
  return (assetId) => {
    const build = builders.get(assetId);
    return build ? template(assetId, build) : null;
  };
}
