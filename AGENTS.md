# Flow_veo — Repository AI Entry Guide

This is the repository-local entry guide for FlowGraph. The parent `E:/AGENTS.md` remains in force; this file adds FlowGraph-specific context and does not grant permission to bypass user approval, Hermes policy, Git safety or project security rules.

## Startup for every meaningful AI session

1. Read this file and the selected `.ai/` context records.
2. Read the current Kanban task/brief supplied by Pipo when one exists.
3. Inspect the real Git branch, status and diff before writing. This repository may contain deliberate uncommitted work.
4. Work only inside the assigned scope. Preserve unrelated modified and untracked paths.
5. Record actual commands, exit codes, revision/dirty state and limitations in the task evidence or handoff.

## Authority and roles

- User approval and current Pipo/SOUL instructions are highest for scope and side effects.
- Hermes Kanban is the authority for task assignment, owner, status and dependencies when a task is routed there.
- `.ai/PROJECT_CONTEXT.md` and `.ai/DECISIONS.md` preserve project facts and decisions; they are not a second task scheduler.
- Git working tree/branch is the source of truth for code and uncommitted changes.
- Pipo owns coordination and final acceptance; Papi implements assigned code; Gigi reviews independently and read-only unless the user explicitly changes that scope.
- `.ai/HANDOFF.md` is a recovery aid, not proof that another writer has stopped. Confirm live ownership before taking over a dirty scope.

## Project commands

Run commands from `flowgraph-extension/`, or use the equivalent `npm --prefix flowgraph-extension ...` form from the repository root:

```text
npm run lint
npm run typecheck
npm test
npm run build
npm run package
```

The package's Vitest configuration currently selects `tests/unit/**/*.test.ts`, `tests/unit/**/*.test.tsx`, `tests/unit/**/*.spec.ts`, `src/qa/**/*.spec.ts`, `src/engine/__tests__/**/*.spec.ts`, and `src/engine/__tests__/**/*.test.ts`. Browser/live tests are separate and must be named explicitly. `npm run build` invokes `scripts/build-bridge.mjs`, which updates the built `public/background/service-worker.js` bundle (`service-worker.js` is gitignored, while `manifest.json` and `flow-content-script.js` are tracked under `public/`) and copies bridge files into `dist/`; do not run it casually in a dirty tree during read-only investigation.

## Safety boundaries

- This is a Chrome Manifest V3 extension around an authorized Google Flow browser session. Never expose cookies, bearer/access tokens, reCAPTCHA tokens, account data or raw session state in React UI, workflow JSON, `.ai/` records or evidence.
- Treat provider credits, Chrome debugger/content-script/service-worker activity, live media generation, downloads, browser profiles and signed media URLs as side-effectful. Live/browser/credit tests require an explicit task scope and budget.
- The runtime must fail closed on missing project/media provenance and must not turn a mocked or historical result into a live-success claim.
- Do not run `npm install`, build, package, browser automation or live Google Flow operations unless the assigned task explicitly authorizes them.
- Do not commit, push, reset, clean or overwrite unrelated work. Do not create a parallel backlog: Kanban remains authoritative.

## Project records

The selected `.ai/` files are a lightweight context/evidence layer. They do not create a coordinator, lock, scheduler or second source of task status. Use `.ai/templates/TASK.md` only when a Kanban-linked worker brief is useful; use `.ai/templates/EVIDENCE.md` for sanitized proof.
