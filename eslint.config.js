import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(js.configs.recommended, ...tseslint.configs.recommended, {
  files: ['src/**/*.ts'],
  rules: {
    // 01 §1.2: the simulation only uses the seeded PRNG.
    'no-restricted-properties': ['error', { object: 'Math', property: 'random' }],
  },
});
