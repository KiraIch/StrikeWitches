/** Data and schemas bundled for the browser build. */
import type { RawData, Schemas } from './schemaCheck';
import versionData from '../../data/version.json';
import versionSchema from '../../schemas/version.schema.json';
import tuningData from '../../data/tuning.json';
import tuningSchema from '../../schemas/tuning.schema.json';
import charactersData from '../../data/characters.json';
import charactersSchema from '../../schemas/characters.schema.json';
import strikersData from '../../data/strikers.json';
import strikersSchema from '../../schemas/strikers.schema.json';
import weaponsData from '../../data/weapons.json';
import weaponsSchema from '../../schemas/weapons.schema.json';
import ammo_typesData from '../../data/ammo_types.json';
import ammo_typesSchema from '../../schemas/ammo_types.schema.json';
import upgradesData from '../../data/upgrades.json';
import upgradesSchema from '../../schemas/upgrades.schema.json';
import enemiesData from '../../data/enemies.json';
import enemiesSchema from '../../schemas/enemies.schema.json';
import enemy_attacksData from '../../data/enemy_attacks.json';
import enemy_attacksSchema from '../../schemas/enemy_attacks.schema.json';
import missionsData from '../../data/missions.json';
import missionsSchema from '../../schemas/missions.schema.json';
import assetsData from '../../data/assets.json';
import assetsSchema from '../../schemas/assets.schema.json';
import visualsData from '../../data/visuals.json';
import visualsSchema from '../../schemas/visuals.schema.json';
import saveSchema from '../../schemas/save.schema.json';

export { saveSchema };

export const rawData: RawData = {
  version: versionData,
  tuning: tuningData,
  characters: charactersData,
  strikers: strikersData,
  weapons: weaponsData,
  ammo_types: ammo_typesData,
  upgrades: upgradesData,
  enemies: enemiesData,
  enemy_attacks: enemy_attacksData,
  missions: missionsData,
  assets: assetsData,
  visuals: visualsData,
};

export const schemas: Schemas = {
  version: versionSchema,
  tuning: tuningSchema,
  characters: charactersSchema,
  strikers: strikersSchema,
  weapons: weaponsSchema,
  ammo_types: ammo_typesSchema,
  upgrades: upgradesSchema,
  enemies: enemiesSchema,
  enemy_attacks: enemy_attacksSchema,
  missions: missionsSchema,
  assets: assetsSchema,
  visuals: visualsSchema,
};
