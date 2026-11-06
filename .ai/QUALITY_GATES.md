# Flow_veo Quality Gates

This file defines evidence expectations. It is not a replacement for CI, Vitest, TypeScript, browser verification or Kanban approval.

## Every code task

- [ ] Scope, allowed files and forbidden files are written in the Kanban-linked brief.
- [ ] Existing Git status/diff and active writers were checked before writing.
- [ ] Acceptance criteria describe observable behavior, including failure/edge/recovery paths.
- [ ] Relevant source tests, typecheck, lint and build commands were selected from `flowgraph-extension/package.json`.
- [ ] Actual output includes command, cwd, exit code, time, branch/HEAD and dirty-state reference.
- [ ] Diff is reviewed for unintended files, credentials, raw browser/session data and generated bundle changes.
- [ ] Pipo receives the evidence and remaining limitations; Gigi reviews independently when assigned.

## UI/runtime task

- [ ] Unit/typecheck/build evidence is separated from rendered-browser evidence.
- [ ] Project gate, active project identity, node state, error/retry/cancel state and media ownership are checked.
- [ ] Do not claim `RUNTIME_VERIFIED` from a palette entry, executor registration, mock callback or historical README.
- [ ] For media: distinguish submitted, accepted/running, completed, playable, attributed, stitched and downloaded.
- [ ] Exact media/project provenance is preserved; no nearby/latest substitution.
- [ ] Live Google Flow/browser/credit operations have explicit scope and bounded evidence.
- [ ] Current UI direction remains monochrome/minimal/no glow; historical neon/acrylic recipes do not override it.

## Documentation-only task

- [ ] Only approved `.ai/`/documentation paths changed; this bootstrap also permits the explicit trailing `.gitignore` document allowlist, not changes to its previous rules.
- [ ] Facts cite inspected source or an evidence file; unknowns remain explicitly unknown.
- [ ] No code, runtime config, package lock, build output or generated service-worker bundle changed.
- [ ] No secrets, cookies, bearer tokens, reCAPTCHA tokens, raw logs or unbounded media were copied into evidence.

## Result vocabulary

Use exactly one of: `PASS`, `FAIL`, `NOT RUN`, `BLOCKED`, `PARTIAL`.

A file existing, a mock executing, a registered node, a README claim or a test command that was not actually run is not `PASS` evidence. A live result must state its provider/project/browser scope and limits.
