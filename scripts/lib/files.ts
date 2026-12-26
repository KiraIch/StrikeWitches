import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_NAMES, type Issue, type RawData, type Schemas } from '../../src/data/schemaCheck';

export function loadFiles(root: string): { raw: RawData; schemas: Schemas; parseErrors: Issue[] } {
  const raw = {} as Record<string, unknown>;
  const schemas = {} as Record<string, unknown>;
  const parseErrors: Issue[] = [];
  const read = (file: string): unknown => {
    try {
      return JSON.parse(readFileSync(join(root, file), 'utf8'));
    } catch (error) {
      parseErrors.push({ file, path: '/', rule: 'V-01', message: `cannot parse: ${String(error)}` });
      return null;
    }
  };
  for (const name of DATA_NAMES) {
    raw[name] = read(`data/${name}.json`);
    schemas[name] = read(`schemas/${name}.schema.json`);
  }
  return { raw: raw as RawData, schemas: schemas as Schemas, parseErrors };
}
