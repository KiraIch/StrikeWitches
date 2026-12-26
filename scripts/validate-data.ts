/** 05 §5.2: validates data/, schemas/ and the V-14 / V-15 source rules. */
import { formatIssue } from '../src/data/schemaCheck';
import { loadFiles } from './lib/files';
import { REQUIRED_ASSETS } from './lib/requiredAssets';
import { runValidation } from './lib/runValidation';
import { readSources } from './lib/sourceRules';

const root = new URL('..', import.meta.url).pathname;
const { errors, warnings } = runValidation(loadFiles(root), readSources(root), REQUIRED_ASSETS);

warnings.forEach((w) => console.warn(`warning: ${formatIssue(w)}`));
errors.forEach((e) => console.error(formatIssue(e)));
console.log(`validate-data: ${errors.length} error(s), ${warnings.length} warning(s)`);
process.exit(errors.length > 0 ? 1 : 0);
