# Session Handoff Checkpoint

- **Kanban task ID:** `<exact ID or NONE>`
- **Agent / session:** `<role and unique session reference>`
- **Timestamp:** `<ISO timestamp with timezone>`
- **User goal:** `<current authorized goal>`
- **Mode:** `SOLO | HANDOFF | READ-ONLY REVIEW`
- **Verified completed:** `<facts + evidence paths>`
- **Changed paths:** `<exact paths>`
- **Uncommitted paths preserved:** `<baseline/diff reference>`
- **Commands/results:** `<actual commands, exit codes, result vocabulary>`
- **Unverified/blocked:** `<explicit limits>`
- **Next exact action:** `<one concrete next step>`
- **Writer ownership:** `<who may still be writing; never infer from chat ending>`

This is a recovery record, not a lock, heartbeat, scheduler or task-status authority.
