import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    // Build output, deps, bundled artifacts and the archived cleanup dump are
    // not our source and must not be linted.
    ignores: [
      'dist/**',
      'node_modules/**',
      'public/background/**',
      'public/content/**',
      // Bundled browser audit harnesses are generated artifacts, not editable source.
      'tests/ui-audit/*_harness.js',
      'scripts/**',
      'mcp-server/**',
      '**/*.config.js',
      '**/*.config.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}', 'tests/**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        chrome: 'readonly',
        window: 'readonly',
        document: 'readonly',
        console: 'readonly',
        localStorage: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        setInterval: 'readonly',
        clearInterval: 'readonly',
        fetch: 'readonly',
        crypto: 'readonly',
        Blob: 'readonly',
        URL: 'readonly',
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // Pragmatic ruleset for an existing codebase: surface real problems,
      // warn (not error) on the large existing `any` debt so lint stays green
      // and can gate CI while the debt is paid down incrementally.
      '@typescript-eslint/no-explicit-any': 'warn',
      // Unused vars are warnings, not errors: the existing codebase carries a
      // large backlog of dead imports/locals. Surfacing them as warnings keeps
      // CI green while still flagging them in editors for incremental cleanup.
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
      ],
      '@typescript-eslint/no-unsafe-function-type': 'warn',
      'no-empty': ['error', { allowEmptyCatch: true }],
      'prefer-const': 'error',
      'react-refresh/only-export-components': 'off',
      // The react-hooks v6 "recommended" set ships brand-new, very strict rules
      // (setState-in-effect, refs-during-render, etc.). They flag legitimate
      // legacy patterns in this codebase. Keep them visible as warnings rather
      // than hard errors so they guide refactors without blocking CI.
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
      'react-hooks/purity': 'warn',
    },
  },
  {
    // Test files embed verbatim Google Flow protocol fixtures (JSON-in-string
    // with escaped quotes). The escapes are intentional copies of real wire
    // payloads, so no-useless-escape is noise here. Relax it for tests only.
    files: ['tests/**/*.{ts,tsx}'],
    rules: {
      'no-useless-escape': 'off',
    },
  },
  prettier,
);
