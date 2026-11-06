# Kanban-Linked Task Brief

This file is optional project context for one authorized task. **Kanban remains the authority for ID, owner, status and dependencies.** Do not use this template to create a second backlog.

- **Kanban task ID:** `<exact ID>`
- **Title:** `<short observable outcome>`
- **Owner:** `<Papi / Gigi / Pipo / named worker>`
- **Parent/spec:** `<path or Kanban reference>`
- **Blocked by:** `<exact Kanban IDs, or NONE>`
- **Allowed files/globs:** `<precise paths>`
- **Forbidden files/globs:** `<precise paths; include dirty unrelated scope>`
- **Status:** Read from Kanban; this document is not authoritative.

## Goal

`<user-visible or system-observable outcome>`

## Current evidence and constraints

- `<verified source/code/runtime fact>`
- `<existing dirty state or dependency that must be preserved>`

## Acceptance criteria

- [ ] `<observable criterion including failure/edge behavior>`
- [ ] `<security/provenance/compatibility criterion if relevant>`

## Verification commands

Run from the correct package directory. Record actual output in `.ai/evidence/` using `EVIDENCE.md`; do not claim a command was run from a plan.

```text
<exact command(s)>
```

## Handoff

Changed paths, evidence path, exit codes, remaining limits and unresolved gates go to the Kanban task and/or a sanitized evidence record. Do not include credentials, cookies, bearer tokens, raw logs or unbounded media.
