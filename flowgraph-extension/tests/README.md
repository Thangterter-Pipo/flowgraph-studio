# Tests (`tests/`)

> **Status (`2026-12-05`, commit `63071b85`):** Automated offline regression suites (`300` Vitest files + `3` Python post-production unit files) strictly separated from explicit live Chrome / CDP browser harnesses (`tests/browser/`, `tests/ui-audit/`).

---

## Vitest Configuration ([`vitest.config.ts`](../vitest.config.ts))

`npm test` (`vitest run`) executes **only** offline suites matching these exact `include` patterns (**300 test files total**):

| Pattern | Location | File Count | Environment |
|---|---|---:|---|
| `tests/unit/**/*.test.ts` | [`tests/unit/`](unit/) (incl. `unit/background/`) | 256 | `node` (default) |
| `tests/unit/**/*.test.tsx` | [`tests/unit/`](unit/) | 38 | `happy-dom` (via per-file docblock) |
| `tests/unit/**/*.spec.ts` | [`tests/unit/`](unit/) | 2 | `node` |
| `src/qa/**/*.spec.ts` | [`src/qa/`](../src/qa/AIQualityHarness.spec.ts) | 1 | `node` |
| `src/engine/__tests__/**/*.spec.ts` | [`src/engine/__tests__/`](../src/engine/__tests__/WorkflowPreflightEngine.spec.ts) | 2 | `node` |
| `src/engine/__tests__/**/*.test.ts` | [`src/engine/__tests__/`](../src/engine/__tests__/WorkflowReconciler.test.ts) | 1 | `node` |
| **Total (`npm test`)** | | **300** | `testTimeout: 15_000` ms |

Key Vitest settings:
- **`esbuild: { jsx: 'automatic' }`**: Matches `tsconfig` (`"jsx": "react-jsx"`).
- **`environment: 'node'`**: Fast default for pure logic suites; React/DOM component tests opt into `// @vitest-environment happy-dom` at the top of each `.tsx`/DOM test file.
- **`setupFiles: ['tests/setup.ts']`** ([`setup.ts`](setup.ts)): Loads `@testing-library/jest-dom/vitest` globally and runs `@testing-library/react` `cleanup()` in `afterEach` only when `document` exists.

---

## Test Commands (`package.json`)

Run from `flowgraph-extension/` (or with `npm --prefix flowgraph-extension ...` from the repo root):

```bash
# Safe offline suites (zero network, zero credits, zero browser side effects)
npm test                   # Run all 300 Vitest unit & component files once
npm run test:watch         # Interactive Vitest watch mode
npm run test:templates     # Focused template matrix, UI, combobox & storyboard suite
npm run lint               # ESLint across src/ and tests/
npm run typecheck          # TypeScript check (tsc -b --pretty false)

# Offline Python post-production unit tests (3 files in tests/python/)
python -m unittest discover -s tests/python -p "test_*.py"

# Explicit side-effectful / browser / AI-eval runners (require explicit task authorization)
npm run test:templates:chrome   # Live Chrome/CDP template UI & custom graph audits
npm run test:ai-eval            # AI Director evaluation CLI (ai-evaluation/runners/cli.mjs)
```

---

## Directory Structure & Categories

| Path | Count | Scope & Purpose |
|---|---:|---|
| `tests/unit/` (incl. `unit/background/`) | 296 test files | Offline unit & React component regression tests covering DAG planning/validation, 21 node executors, Offline Stitch hardening (timeouts, caps, `SOURCE_PROBE`, WebM recovery), AI Director OS (44 tools, SSE timeouts, self-review, 4-way media ingestion, QC/repair ledger, production memory), Flow UI automation contracts, Studio persistence/templates/modals, Sidepanel controller/lifecycle, and security boundaries. |
| `src/engine/__tests__/` & `src/qa/` | 4 test files | Colocated Vitest suites for `WorkflowPreflightEngine`, `WorkflowReconciler`, and `AIQualityHarness`. |
| [`tests/browser/`](browser/) | 15 `.ts` files | **Excluded from `npm test`.** Explicit live Chrome / CDP / visible Studio E2E harnesses (`live_all_nodes_matrix.e2e.ts`, `live_credit_nodes_matrix.e2e.ts`, `live_single_t2i.e2e.ts`, `live_single_i2v.e2e.ts`, `live_single_extend.e2e.ts`, `live_stitch_two_videos.e2e.ts`, `live_visible_t2v_complete.ts`, `cooking_stitch_existing.e2e.ts`, `native_stitch_download_existing.e2e.ts`, `visible_*_project_workflow.ts`, `watermark_*.ts`). |
| [`tests/python/`](python/) | 3 `.py` files | Offline Python unit tests (`test_film_editorial_qc.py`, `test_film_master.py`, `test_film_narration_plan.py`) verifying `scripts/film_*.py` delivery & QC helpers. |
| [`tests/ui-audit/`](ui-audit/) | 28 files | Playwright/CDP inspection Python scripts, visible-canvas JS harnesses, and isolated component gallery (`gallery.html`, `gallery.tsx`). |
| `tests/setup.ts`, `tests/helpers/`, `tests/mocks/`, `tests/fixtures/` | 4 support files | Vitest setup ([`setup.ts`](setup.ts)), modular CSS reader ([`helpers/readThemeCss.ts`](helpers/readThemeCss.ts)), mock runtime ([`mocks/mock-runtime.ts`](mocks/mock-runtime.ts)), and workflow regression fixture ([`fixtures/director-workflow-missing-ref-20261115.json`](fixtures/director-workflow-missing-ref-20261115.json)). |
| Root `tests/*.py` & `stitch-browser-entry.ts` | 7 utility files | Explicit Chrome/CDP inspection & Stitch browser verification helpers (`inspectExactEditor.py`, `inspectExactState.py`, `reloadBuiltExtension.py`, `stitch_browser_check.py`, `stitch_signal_check.py`, `verifyStudioPlayback.py`, `stitch-browser-entry.ts`). |
| `tests/integration/`, `tests/e2e/` | Reserved | Placeholder directories (`.gitkeep`); active browser E2E scripts live under `tests/browser/`. |

---

## Safe Testing Boundaries

1. **Offline-by-default**: `npm test`, `npm run test:templates`, and `tests/python/` must remain 100% deterministic and offline — no live Google Flow requests, no credit spend, no real Chrome profile access, and no `chrome.downloads` side effects.
2. **Explicit authorization for live / CDP / credit runs**: Scripts under `tests/browser/`, `tests/ui-audit/`, root `tests/*.py`, and `npm run test:templates:chrome` attach to Chrome/CDP, navigate Google Flow tabs, may trigger paid provider generations, or write downloads. Never run them without an explicit task scope and approved credit budget.
3. **Fail-closed provenance in assertions**: Never treat mocked responses or historical artifacts as live provider verification.
4. **Zero secret leakage**: Never commit personal email addresses, browser cookies, OAuth bearer tokens, reCAPTCHA payloads, API keys, or signed media URLs in fixtures, mocks, or test logs.
