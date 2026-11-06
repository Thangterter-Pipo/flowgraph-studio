# Checkpoint Events

Use one small, sanitized event record per meaningful checkpoint when a task needs durable history. Do not rewrite another writer's event. Events are evidence/history only; Kanban remains the status and dependency authority.

Include: Kanban task ID, unique session reference, timestamp, changed paths, actual verification result, evidence path, blocker and next action. Never include secrets, raw logs, cookies, browser storage or unbounded output.

Only this README is currently Git-visible. Event records remain local/ignored unless the integrator approves a narrow exact-path exception after redaction, or records the checkpoint in the existing Kanban task. Do not introduce an independently editable task-status index.
