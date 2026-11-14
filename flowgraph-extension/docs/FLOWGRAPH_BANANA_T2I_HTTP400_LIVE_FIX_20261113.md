# FlowGraph Banana 2 — T2I HTTP 400 / node Retry live fix

**Date:** 2026-11-13 (Asia/Ho_Chi_Minh)  
**Repository:** `E:\Flow_veo\flowgraph-extension`  
**Project:** `9952965e-0f72-465c-be42-1bdf0a383bb7`

## Original defect
- Actual canvas: Prompt → Text to Image (Banana 2, 16:9, x1) → Image Upscale → Image to Video → Video Upscale.
- Node `1794508046283`: `Flow batch RPC ogiZ0b returned HTTP 400.`
- Router sent ordinary prompt-only T2I x1 through the previously captured `ogiZ0b` batch contract. Current provider rejected that request with 400. A 400 response does **not** by itself prove the exact provider validation error.
- The existing `Thử lại` fallback tried to continue the **entire** saved workflow after a Studio reload. It was blocked by a **separate missing Prompt input at I2V**, so it did not attempt the desired T2I node.

## FlowGraph fixes (Google Flow code unchanged)
1. `src/adapters/google-flow/FlowCapabilityRouter.ts`: All T2I, including Banana 2 x1, go to the already-verified `FLOW_UI` composer **before any request**. Do not replay after a potentially accepted 400 response.
2. `src/ui/studio/runWorkflowExecution.ts`: Node-level Retry on a reloaded/non-retryable session scopes execution to the selected node and ancestors, retaining validated upstream outputs; downstream broken nodes do not block the selected retry. It does not start unrelated paid generations.
3. Clear stale prior `errorMessage`, `errorCode`, retry and diagnostic fields when a node is running or succeeds.
4. `src/ui/studio/workflowPersistence.ts`: normalize old success nodes that still carry an obsolete failure, preserving exact media ID and run receipt.
5. Regression coverage: `FlowCapabilityRouter.test.ts`, `CharacterReferenceTransport.test.ts`, `RetryNodeFallback.test.ts`, `RetryNodeScope.test.ts`, `SuccessfulNodeClearsOldError.test.ts`.

## New live evidence
**Isolated canvas**: Reused exact original Prompt and Banana 2 config from the user's canvas in a scoped two-node test. Both nodes SUCCESS, T2I media ID `35410e62-92d6-42aa-a244-2caa9bbad86d`. Log: `evidence/LIVE_UI_BANANA_T2I_20261113.json`. Original canvas was backed up and restored.

**Actual original five-node canvas**: Pressed the red node's **Thử lại** UI button. The scoped retry executed the T2I without the unrelated I2V validation block, then completed SUCCESS. Result:
- Node `1794508046283`
- Exact new provider media ID `cd378bd7-8cb8-45b2-a896-69bfe53f1eb6`
- A real loaded preview `<img>` 1376×768 after Studio reload.
- Persisted result type `image/jpeg` plus `image` run receipt.
- No error card rendered.
- Evidence: `evidence/RETRY_UI_1794508046283.json`; `scripts/verify_banana_t2i_live_canvas_image.mjs`.
- Original graph topology preserved (5 nodes, 4 edges).
- No Image Upscale/I2V/Video Upscale calls were triggered by the retry.

## Remaining separate workflow constraints
- The original Image Upscale remains `skipped` due to the previous failed run; success is NOT implied for that node in this run.
- Original I2V node still has no required Prompt input; do not claim complete end-to-end pipeline.
- The local image-idb upscale artifact cannot act as a Google Flow provider image ID; the I2V executor explicitly rejects this boundary until a compliant upload/consent workflow exists.
- 4K remains account-gated; unrelated to this T2I fix.

## Acceptance
- T2I UI routing targeted suite: 59/59 PASS.
- Node Retry scoped tests and receipt: PASS.
- Persistence regression: 14/14 PASS.
- TypeScript / production build: PASS; extension reloaded.
- Full controlled regression: `evidence/FLOWGRAPH_BANANA_T2I_HTTP400_FINAL_REGRESSION_20261113.log` (use the final summary; do not claim completion until process exits 0).
- No commit or push. All pre-existing unrelated edits left intact.

## Final regression acceptance (2026-11-13)
- Controlled full regression **214/214 suites PASS, 2351/2351 tests PASS**; exit code 0.
- `npm run typecheck` PASS, `npx eslint src tests --quiet` PASS, production build PASS, `git diff --check` PASS.
- FlowGraph extension reloaded; inspected actual original node after reload: `success`, no stale error, visible loaded image 1376x768, exact image ID and runReceipt preserved.
- The downstream Image Upscale remains skipped from the old run; I2V still lacks Prompt. These are separate graph issues and were intentionally not run by scoped T2I retry.
