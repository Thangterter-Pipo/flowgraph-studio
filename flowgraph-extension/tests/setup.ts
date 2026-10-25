// Global test setup.
//
// jest-dom matchers (toBeInTheDocument, toHaveTextContent, ...) are additive and
// harmless under the node environment, so importing them globally is safe for
// both logic and UI suites. React Testing Library cleanup is registered only
// when a DOM is present (UI tests running under happy-dom).
import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';

afterEach(async () => {
  // Only attempt DOM cleanup when a document exists (happy-dom suites). Logic
  // suites run under `node` where `document` is undefined.
  if (typeof document !== 'undefined') {
    const { cleanup } = await import('@testing-library/react');
    cleanup();
  }
});
