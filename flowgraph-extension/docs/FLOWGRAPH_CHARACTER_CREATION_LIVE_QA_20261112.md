# Character Creation — Live FlowGraph Studio Test (2026-11-12)

## Scope and result
Tested actual FlowGraph Studio node `characterCreate` through the built-in `Character Consistency (DNA Lock → T2I)` workflow with real T2I media. This node is a **local identity/DNA packing step**, not a standalone image generation model.

**Core Character Creation node: PASS (live UI).**
**End-to-end Character Consistency workflow: NOT PASS** because downstream scene T2I remains blocked.

### Evidence from the first live run
- Original Face T2I: `success`, media ID `96992fdd-6805-447e-a80e-eb8f2de31c45`.
- Character Creation: `success`, same media ID, runtime receipt includes both `character` and `image`.
- Downstream T2I: `failed` with `Composer prompt does not match the submitted prompt`. The original Character DNA fallback produced a long generic template with unresolved placeholders.

### Evidence from the second live run after template correction
- Original Face T2I: `success`, media ID `0259948a-5b66-4c47-8745-6a1a625e92d9`.
- Character Creation: `success`, same media ID, receipt `character` and `image` on the real UI.
- Added explicit reference input from Character Creation to scene T2I and connected the actual character concept prompt as DNA text.
- Downstream scene T2I: `failed` with `Flow Components search input is missing` in the responsive asset picker. A later button-only retry reached `Flow batch RPC ogiZ0b returned HTTP 400`; do not count as success and do not blindly resubmit.

### FlowGraph fixes
1. `src/ui/studio/workflowTemplates.ts`: added the character concept → Character Creation DNA prompt edge and Character Creation image → scene T2I reference edge, bringing the template from five to seven edges. This prevents generic empty DNA placeholders and supplies a real portrait reference for consistency.
2. `src/background/service-worker.ts`: expanded reference picker support to the responsive `.mobile-overlay` UI and `flow-mobile-add-menu-header input[aria-label="Search assets"]`, alongside existing desktop selectors.
3. `src/runtime/executors/CharacterCreateExecutor.ts`: enforced IMAGE-only and active-project image input, preserved exact provider media ID and project ID in both character/image results, and rejected VIDEO/foreign-project input instead of mislabeling as IMAGE.
4. `tests/unit/CharacterCreationLiveRegression.test.ts`: five new tests for real media identity, DNA prompt, wrong-media type, project isolation, missing input, configured existing image ID.

### Verification
- Real UI Character Creation: PASS twice.
- Runtime receipts: `character` and `image` present.
- Character execution and template regression: 22/22 PASS.
- Template integration suite: 48/48 PASS.
- TypeScript: PASS.
- Production build: PASS.
- Downstream scene generation, preview and export: **NOT VERIFIED / FAILED**. Never claim complete character-consistency E2E.
- No changes to Google Flow source, no commit or push.
