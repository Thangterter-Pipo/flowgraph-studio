# Verification Evidence Record

Use one record per meaningful gate. Keep it sanitized and bounded; never paste secrets, cookies, bearer tokens, reCAPTCHA tokens, raw browser storage, personal data or unbounded logs.

- **Kanban task ID:** `<exact ID or NONE for bootstrap evidence>`
- **Check:** `<what this proves>`
- **Run at:** `<ISO timestamp with timezone>`
- **Working directory:** `<exact cwd>`
- **Branch / HEAD:** `<branch and revision>`
- **Dirty state:** `<baseline reference or concise summary>`
- **Command:** `<exact command>`
- **Exit code:** `<integer or NOT RUN>`
- **Result:** `PASS | FAIL | NOT RUN | BLOCKED | PARTIAL`
- **Evidence path:** `<sanitized log/report path, or NONE>`
- **Coverage:** `<what was actually exercised>`
- **Limits:** `<what remains unverified>`

A command must be executed in the stated directory before it can be marked `PASS`. Historical README totals, mock results, file existence or agent self-report are not execution evidence.
