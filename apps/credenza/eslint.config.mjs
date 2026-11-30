// Lint rules for the app. UI Kit only accepts components from @forge/react, so React DOM elements
// and the deprecated @forge/ui package are banned here as well as in review (REVIEW.md, check 11).
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['node_modules/', '.forge/', 'dist/', 'coverage/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: '@forge/ui', message: '@forge/ui is deprecated. Use @forge/react (UI Kit).' },
            { name: 'react-dom', message: 'UI Kit renders through @forge/react, not the DOM.' },
          ],
        },
      ],
    },
  },
  {
    files: ['src/frontend/**/*.tsx'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      // Kept from the forge create template's ESLint config.
      'react-hooks/rules-of-hooks': 'error',
      // Lower-case JSX tags are HTML elements, which UI Kit cannot render.
      'no-restricted-syntax': [
        'error',
        {
          selector: 'JSXOpeningElement[name.type="JSXIdentifier"][name.name=/^[a-z]/]',
          message: 'UI Kit only renders @forge/react components, not HTML elements.',
        },
      ],
    },
  },
);
