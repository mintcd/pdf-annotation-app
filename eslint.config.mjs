import { defineConfig, globalIgnores } from 'eslint/config';
import next from '@next/eslint-plugin-next';
import importPlugin from 'eslint-plugin-import';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig([
  globalIgnores([
    '.codex-patches/**',
    '.next/**',
    '.tmp/**',
    '.vinext/**',
    '.wrangler/**',
    'build/**',
    'coverage/**',
    'dist/**',
    'node_modules/**',
    'out/**',
    'public/pdfjs/**',
    'public/sw.sync.js',
    'components/design-system/**',
    'components/text-editor/**',
    'worker-configuration.d.ts',
    '*.tsbuildinfo',
    'next-env.d.ts',
    'test-results/**',
    'sync-test-results/**',
  ]),
  {
    name: 'pdf-annotation/react-and-vinext',
    files: ['**/*.{js,jsx,mjs,ts,tsx,mts,cts}'],
    plugins: {
      react,
      'react-hooks': reactHooks,
      import: importPlugin,
      'jsx-a11y': jsxA11y,
      '@next/next': next,
    },
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        sourceType: 'module',
        ecmaFeatures: { jsx: true },
      },
      globals: { ...globals.browser, ...globals.node },
    },
    settings: {
      react: { version: 'detect' },
      'import/parsers': {
        '@typescript-eslint/parser': ['.ts', '.mts', '.cts', '.tsx', '.d.ts'],
      },
      'import/resolver': {
        node: { extensions: ['.js', '.jsx', '.ts', '.tsx'] },
        typescript: { alwaysTryTypes: true },
      },
    },
    rules: {
      ...react.configs.recommended.rules,
      ...reactHooks.configs.recommended.rules,
      ...next.configs['core-web-vitals'].rules,
      'import/no-anonymous-default-export': 'warn',
      'react/no-unknown-property': 'off',
      'react/react-in-jsx-scope': 'off',
      'react/prop-types': 'off',
      'jsx-a11y/alt-text': ['warn', { elements: ['img'], img: ['Image'] }],
      'jsx-a11y/aria-props': 'warn',
      'jsx-a11y/aria-proptypes': 'warn',
      'jsx-a11y/aria-unsupported-elements': 'warn',
      'jsx-a11y/role-has-required-aria-props': 'warn',
      'jsx-a11y/role-supports-aria-props': 'warn',
      'react/jsx-no-target-blank': 'off',
    },
  },
  ...tseslint.configs.recommended,
  {
    name: 'pdf-annotation/fcis-pure-core',
    files: ['core/**/*.{ts,tsx,mts,cts}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['react', 'react-*', 'next', 'next/*', 'cloudflare:*', 'pdfjs-dist', 'pdfjs-dist/*'],
              message: 'core/ is the pure Functional Core and must not import framework, viewer runtime, or platform modules.',
            },
            {
              group: ['@/shell/*', '**/shell/*', '@/components/*', '**/components/*', '@/lib/sync', '**/lib/sync*'],
              message: 'core/ must not depend on imperative shell, sync hooks, or UI layers.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'window', message: 'core/ must not access browser globals; pass values from shell/.' },
        { name: 'document', message: 'core/ must not access DOM globals; move DOM work to shell/.' },
        { name: 'navigator', message: 'core/ must not access navigator; pass values from shell/.' },
        { name: 'localStorage', message: 'core/ must not access localStorage; inject storage in shell/.' },
        { name: 'sessionStorage', message: 'core/ must not access sessionStorage; inject storage in shell/.' },
        { name: 'indexedDB', message: 'core/ must not access indexedDB directly.' },
        { name: 'caches', message: 'core/ must not access Cache Storage directly.' },
        { name: 'fetch', message: 'core/ must not perform network I/O; move fetches to shell/.' },
        { name: 'setTimeout', message: 'core/ must not schedule timers; return commands to shell/.' },
        { name: 'setInterval', message: 'core/ must not schedule timers; return commands to shell/.' },
        { name: 'confirm', message: 'core/ must not invoke browser dialogs.' },
        { name: 'alert', message: 'core/ must not invoke browser dialogs.' },
        { name: 'prompt', message: 'core/ must not invoke browser dialogs.' },
      ],
    },
  },
  {
    name: 'pdf-annotation/typescript-overrides',
    rules: {
      '@typescript-eslint/no-unused-vars': 'off',
      '@typescript-eslint/no-unused-expressions': 'warn',
      '@typescript-eslint/ban-ts-comment': 'off',
    },
  },
]);
