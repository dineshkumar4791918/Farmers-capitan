// ESLint flat config. Type-aware rules are left out on purpose: they roughly
// triple lint time and the typecheck job already runs tsc over the same files.
import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import prettier from 'eslint-config-prettier'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default defineConfig([
  globalIgnores([
    'dist',
    'dev-dist',
    'android',
    'node_modules',
    '**/*.tsbuildinfo',
    'playwright-report',
    'test-results',
    '.claude',
    '.vercel',
  ]),

  js.configs.recommended,
  tseslint.configs.recommended,

  // Application code: browser globals, React hooks, accessibility, Vite fast refresh.
  {
    files: ['src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended, jsxA11y.flatConfigs.recommended, reactRefresh.configs.vite],
    languageOptions: {
      globals: { ...globals.browser, __APP_VERSION__: 'readonly' },
    },
    rules: {
      // Phone forms: opening the keyboard on the first field is the point of the sheet.
      'jsx-a11y/no-autofocus': 'off',
      // Files that export a component next to its helpers only lose hot reload for that file.
      'react-refresh/only-export-components': 'warn',
    },
  },

  // Unit tests, browser tests and Node scripts.
  {
    files: ['src/**/*.test.ts', 'e2e/**/*.ts', 'scripts/**/*.{js,mjs}', '*.config.{js,mjs,ts}'],
    languageOptions: { globals: { ...globals.node } },
  },

  // Shared rule tweaks.
  {
    rules: {
      // `catch { /* ignore */ }` and `_unused` parameters are the codebase's convention.
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
    },
  },

  // Must stay last: turns off every rule that Prettier handles.
  prettier,
])
