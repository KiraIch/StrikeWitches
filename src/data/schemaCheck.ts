/** 05 §5.2 V-01: per-file JSON Schema validation. */
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';

export interface Issue {
  file: string;
  path: string;
  rule: string;
  message: string;
}

export const formatIssue = (i: Issue): string => `${i.file}:${i.path || '/'}: ${i.rule}: ${i.message}`;

export const DATA_NAMES = [
  'version',
  'tuning',
  'characters',
  'strikers',
  'weapons',
  'ammo_types',
  'upgrades',
  'enemies',
  'enemy_attacks',
  'missions',
  'assets',
  'visuals',
] as const;
export type DataName = (typeof DATA_NAMES)[number];
export type RawData = Record<DataName, unknown>;
export type Schemas = Record<DataName, object>;

const compiled = new WeakMap<object, ValidateFunction>();

export function checkSchema(name: DataName, data: unknown, schema: object): Issue[] {
  let validate = compiled.get(schema);
  if (!validate) {
    validate = new Ajv2020({ allErrors: true, strict: false }).compile(schema);
    compiled.set(schema, validate);
  }
  if (validate(data)) return [];
  return (validate.errors ?? []).map((e) => {
    const extra = (e.params as { additionalProperty?: string }).additionalProperty;
    return {
      file: `${name}.json`,
      path: e.instancePath,
      rule: 'V-01',
      message: `${e.message ?? 'invalid'}${extra ? ` (${extra})` : ''}`,
    };
  });
}
