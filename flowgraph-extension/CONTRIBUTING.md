# Contributing to FlowGraph Studio

Thank you for your interest in contributing to **FlowGraph Studio**! Whether you are fixing a selector drift bug, optimizing a WebGPU/WebCodecs media pipeline, adding a built-in template, or improving docs, your help is welcome.

## Development Setup

1. **Fork & Clone**
   ```bash
   git clone https://github.com/<your-username>/flowgraph-studio.git
   cd flowgraph-studio
   npm ci
   ```
2. **Run Quality Checks Locally**
   ```bash
   npm run typecheck   # Strict TypeScript build check
   npm run lint        # ESLint across src/ and tests/
   npm test            # Automated Vitest suite (zero credits used)
   npm run build       # Build Chrome MV3 extension into dist/
   ```
3. **Test in Chrome**
   Load `dist/` via `chrome://extensions/` → **Developer mode** → **Load unpacked**.

## Engineering Guidelines

- **Fail-Closed Provenance:** Never turn mocked or cached data into a live-provider success claim, and never bypass project isolation (`projectId`) checks.
- **Zero Secrets in Code or Workflow JSON:** Never commit API keys, cookies, OAuth/bearer tokens, or personal screenshots. Optional AI Gateway credentials must stay inside `src/shared/secretStore.ts` (`chrome.storage.local`).
- **No CAPTCHA / Quota Bypass:** Pull requests that attempt to solve, bypass, or spoof Google reCAPTCHA, authentication, or account entitlements will not be accepted.
- **Keep Tests Green:** Every logic or runtime change should include unit/contract tests under `tests/unit/` or `src/engine/__tests__/`.

## Pull Request Checklist

- [ ] `npm run typecheck` passes with 0 errors
- [ ] `npm run lint` passes with 0 errors
- [ ] `npm test` passes cleanly
- [ ] No personal account emails, tokens, or unredacted screenshots included
- [ ] Clear summary of what changed, why, and how it was verified
