# Security Policy

## Security Architecture & Trust Boundaries

FlowGraph Studio operates as a **100% client-side Chrome Manifest V3 extension** around an authorized Google Flow browser session:

- **Zero Backend:** No cookies, bearer tokens, Google account identifiers, or generated media are transmitted to a FlowGraph-controlled backend.
- **Secret Isolation (`SecretStore`):** Optional AI Gateway API keys are stored strictly in extension-private `chrome.storage.local` (`flowgraph.secrets.v1`), never written to React state dumps, `localStorage`, exported workflow `.json`, or diagnostic logs.
- **Fail-Closed Project Gate:** Dispatches and media bindings verify exact `projectId` and asset provenance before running.
- **Zero CAPTCHA or Entitlement Bypass:** FlowGraph strictly respects Google Flow login, reCAPTCHA verification, credit quotas, and account-tier boundaries.

## Reporting a Vulnerability

If you discover a security issue (such as credential leakage, cross-project media disclosure, or CSP/XSS concerns):

1. **Do not** open a public issue with exploit details or exposed secrets.
2. Report privately via [GitHub Security Advisories](https://github.com/Thangterter-Pipo/flowgraph-studio/security/advisories/new).
3. Include reproduction steps, affected component/file paths, and impact assessment.

We aim to acknowledge reports within **48 hours** and release coordinated fixes promptly.
