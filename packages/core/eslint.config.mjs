// Lint rules for @credenza/core. The engine is pure: the same seed and inputs always give the same
// book and the same figures (CLAUDE.md, "Decisions already made"; REVIEW.md, check 9). So src/ reads
// no clock, uses no randomness except the seeded Rng, and imports nothing from Forge or Node.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['node_modules/', 'out/', 'coverage/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']", message: 'The engine never reads the clock.' },
        { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: 'The engine never reads the clock.' },
        { selector: "CallExpression[callee.object.name='Math'][callee.property.name='random']", message: 'Use the seeded Rng (src/rng.ts); the engine has no other randomness.' },
        { selector: "CallExpression[callee.name='randomUUID']", message: 'The engine makes no IDs; the app does.' },
        { selector: "CallExpression[callee.property.name='randomUUID']", message: 'The engine makes no IDs; the app does.' },
      ],
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['@forge/*', 'node:*', 'mysql2', 'mysql2/*'], message: '@credenza/core is pure: no Forge, Node or database imports.' }] },
      ],
    },
  },
);
