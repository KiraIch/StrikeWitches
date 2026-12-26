/** Collects every data and source error in one pass, even when some files are broken. */
import { validateData } from '../../src/data/registry';
import type { RequiredAssets } from '../../src/data/crossCheck';
import { DATA_NAMES, type Issue } from '../../src/data/schemaCheck';
import type { loadFiles } from './files';
import { checkHardcodedIds, checkImports, type Sources } from './sourceRules';

export function runValidation(
  files: ReturnType<typeof loadFiles>,
  sources: Sources,
  required: RequiredAssets,
): { errors: Issue[]; warnings: Issue[] } {
  const { raw, parseErrors } = files;
  const schemas = { ...files.schemas };
  const unparsed = new Set<string>();
  for (const name of DATA_NAMES) {
    if (parseErrors.some((e) => e.file === `data/${name}.json`)) unparsed.add(`${name}.json`);
    if (parseErrors.some((e) => e.file === `schemas/${name}.schema.json`)) {
      // Rejects everything, so cross checks are skipped; its own errors are filtered below.
      schemas[name] = { not: {} };
      unparsed.add(`${name}.json`);
    }
  }
  const data = validateData(raw, schemas, required);
  return {
    errors: [
      ...parseErrors,
      ...data.errors.filter((e) => !(e.rule === 'V-01' && unparsed.has(e.file))),
      ...checkImports(sources),
      ...checkHardcodedIds(sources, raw),
    ],
    warnings: data.warnings,
  };
}
