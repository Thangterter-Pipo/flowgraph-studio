# Flow_veo Quality Gates

**Last aligned:** 2026-12-05 (`HEAD 63071b85`, `flowgraph-extension` `v0.1.4`)
This file defines evidence and verification expectations. It is not a replacement for CI, Vitest, TypeScript, browser verification, or Kanban approval.

## Canonical commands (`flowgraph-extension/`)

Run from `E:/Flow_veo/flowgraph-extension/` (or `npm --prefix flowgraph-extension ...` from repo root):

| Gate | Command | Scope & Pass Expectation | Mutates Disk? |
| --- | --- | --- | --- |
| Typecheck | `npm run typecheck` (`tsc -b --pretty false`) | TypeScript 5.7 project build check (`tsconfig.json` → `tsconfig.app.json`); must exit `0` with **0 errors**. | Updates `.tsbuildinfo` only |
| Lint | `npm run lint` (`eslint src tests`) | Flat config (`eslint.config.js`); ignores `dist/**`, `node_modules/**`, `public/background/**`, `public/content/**`, `scripts/**`, `tests/ui-audit/*_harness.js`, `*.config.*`. Must exit `0` with **0 errors** (`no-empty` and `prefer-const` are hard errors; `@typescript-eslint/no-explicit-any`, `no-unused-vars`, `no-unsafe-function-type`, and `react-hooks` v6 strict rules report warnings). | No |
| Format check | `npm run format:check` (`prettier --check "src/**/*.{ts,tsx}" "tests/**/*.{ts,tsx}"`) | Optional style check when touching formatted TS/TSX modules (`npm run format` / `npm run lint:fix` only in code-change scope). | No |
| Unit & contract tests | `npm test` (`vitest run`) | Runs Vitest (`vitest.config.ts`) in `node` default env with per-file `// @vitest-environment happy-dom`, `setupFiles: ['tests/setup.ts']`, `testTimeout: 15_000` ms; must exit `0` with **0 failed / 0 skipped** regressions. | No |
| Template regression slice | `npm run test:templates` | Targeted Vitest run covering `AllWorkflowTemplatesMatrix.test.ts`, `AllWorkflowTemplatesUi.test.tsx`, `NodeModelCombobox.test.ts`, and `StoryboardGridAndSceneGroup.test.ts`. | No |
| Build (dev manifest) | `npm run build` | `copy-watermark-assets.mjs && tsc -b && vite build && npm run build:bridge`; rewrites gitignored `public/background/service-worker.js` and `dist/`. **Requires explicit task authorization.** | **Yes** |
| Build (prod manifest) | `npm run build:prod` | Runs `npm run build` then `scripts/apply-prod-manifest.mjs`, applying `public/manifest.prod.json` → `dist/manifest.json` (removes `nativeMessaging`, dev gateway, and localhost dev permissions). **Requires explicit task authorization.** | **Yes** |
| Package ZIP | `npm run package` / `npm run package:prod` | Runs build/build:prod then `scripts/package-extension.mjs` to emit distributable ZIP in `flowgraph-extension/packages/`. **Requires explicit task authorization.** | **Yes** |

### Vitest file selection (`vitest.config.ts`)

`npm test` selects exactly these 6 patterns (300 matched test files at `HEAD 63071b85`):

- `tests/unit/**/*.test.ts`
- `tests/unit/**/*.test.tsx`
- `tests/unit/**/*.spec.ts`
- `src/qa/**/*.spec.ts`
- `src/engine/__tests__/**/*.spec.ts`
- `src/engine/__tests__/**/*.test.ts`

Browser, UI-audit, AI-eval, and live Flow scripts (`npm run test:templates:chrome`, `npm run test:ai-eval`, `tests/browser/`, `tests/ui-audit/`, `scripts/`) are **excluded** from `npm test` and require an explicit task scope and budget.

## Every code task

- [ ] Scope, allowed files, and forbidden files are defined in the Kanban-linked brief (or explicit user/coordinator assignment).
- [ ] Existing Git branch, status, diff, and active writers were checked before writing (`docs/deliverables/_build/*` and other unrelated untracked paths preserved).
- [ ] Acceptance criteria describe observable behavior, including failure, edge, cancellation, and recovery paths.
- [ ] Relevant verification commands (`typecheck`, `lint`, `test`, and `build`/`package` only when authorized) were run from `flowgraph-extension/package.json`.
- [ ] Actual output records command, cwd, exit code, timestamp, branch/HEAD, and dirty-state reference.
- [ ] Diff is reviewed for unintended files, credentials, raw browser/session data, and generated bundle changes (`public/background/service-worker.js`, `dist/`).
- [ ] Pipo receives the evidence and remaining limitations; Gigi (or assigned read-only verifier) reviews independently when assigned.

## UI / runtime task

- [ ] Unit/typecheck/build evidence is separated from rendered-browser and live-provider evidence.
- [ ] Project gate, active project identity, node state, error/retry/cancel state, and exact media provenance are checked.
- [ ] Do not claim `RUNTIME_VERIFIED` from a palette entry, executor registration, mock callback, or historical README.
- [ ] For media: distinguish submitted, accepted/running, completed, playable, attributed, stitched, and downloaded.
- [ ] Exact media/project provenance is preserved; never substitute a nearby/latest item for an exact match, and keep `checkNodeConnectionSemantics()` fail-closed on local-vs-Flow provenance boundaries.
- [ ] Offline Stitch changes preserve `DEC-0005` and `DEC-0013` invariants (zero padding, offline WebCodecs+Mediabunny only, bounded cleanup, pre-publication byte coverage, static `SOURCE_PROBE` reason codes).
- [ ] Live Google Flow/browser/credit operations have explicit scope, budget, and bounded evidence.
- [ ] Current UI direction remains monochrome/minimal/no glow; historical neon/acrylic recipes do not override it.

## Security & sanitization gates

- [ ] **Zero sensitive data leakage:** Diffs, React UI state, workflow JSON (`localStorage`), `.ai/` records, docs, and evidence contain zero personal emails, cookies, bearer/API keys, reCAPTCHA tokens, raw provider error envelopes, or transient signed CDN URLs.
- [ ] **Persistence hygiene:** `workflowPersistence.ts` strips transient URL keys, IndexedDB-backed local media (`local-`/`dropped-`/`local-vid-`), `shotPreviews[].previewUrl`, and oversized inline `data:` URLs (`> 120_000` chars); `boundedDirectorHistory` strips base64 thumbnails before `localStorage` save.
- [ ] **Safe diagnostics & endpoints:** `OfflineStitchEngine.ts` emits only allowlisted static reason codes; `directorStreaming.ts` enforces `assertSafeGatewayEndpoint` (`https:` or loopback `http:`, no credentials/query/hash) and `redactSensitiveText` on gateway error bodies.
- [ ] **Manifest & permission boundary:** Any change to `public/manifest.json` or `public/manifest.prod.json` (`permissions`, `host_permissions`, `content_security_policy`) is explicitly audited; `nativeMessaging`, dev gateway hosts, and localhost ports remain absent from `public/manifest.prod.json`.
- [ ] **Autopilot & credit safeguards:** Destructive canvas operations (`clear_canvas` / canvas wipe) remain human-confirmed even in Full Autopilot; credit rerun confirmations remain bounded and readable (`confirmRerun` modal).

## Documentation-only task

- [ ] Only approved `.ai/` and documentation paths changed; `AGENTS.md` and unrelated untracked artifacts (e.g. `docs/deliverables/_build/*`) remain untouched unless explicitly assigned.
- [ ] Facts cite inspected source, git commits, or verified evidence files; unknowns remain explicitly unknown.
- [ ] No code (`.ts`/`.tsx`/`.css`), runtime config, package lock, build output (`dist/`), or generated service-worker bundle (`public/background/service-worker.js`) changed.
- [ ] All internal relative markdown links resolve to real files/directories on disk.
- [ ] Zero secrets, personal emails, cookies, bearer tokens, reCAPTCHA tokens, raw logs, or signed URLs were copied into docs or evidence.

## Result vocabulary

Use exactly one of: `PASS`, `FAIL`, `NOT RUN`, `BLOCKED`, `PARTIAL`.

A file existing, a mock executing, a registered node, a README claim, or a test command that was not actually run is not `PASS` evidence. A live result must state its provider/project/browser scope and limits.
