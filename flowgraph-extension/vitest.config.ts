import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Use the React 17+ automatic JSX runtime so component tests don't need an
  // explicit `import React`. Matches tsconfig `"jsx": "react-jsx"`.
  esbuild: {
    jsx: 'automatic',
  },
  test: {
    // Both .ts (logic) and .tsx (UI component) suites. Logic tests default to
    // the fast `node` environment; UI tests opt into happy-dom per file via a
    // `// @vitest-environment happy-dom` docblock comment.
    include: ['tests/unit/**/*.test.ts', 'tests/unit/**/*.test.tsx', 'tests/unit/**/*.spec.ts', 'src/qa/**/*.spec.ts', 'src/engine/__tests__/**/*.spec.ts', 'src/engine/__tests__/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
    testTimeout: 15_000,
  },
});
