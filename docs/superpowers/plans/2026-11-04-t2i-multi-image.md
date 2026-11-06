# T2I Multi-Image Output Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Mở hỗ trợ Text-to-Image x2–x4 bằng output collection có thứ tự, giữ nguyên workflow x1 và fail-closed khi batch không đầy đủ.

**Architecture:** Mở rộng hợp đồng output của executor để một output port có thể chứa một `RuntimeValue` hoặc một `RuntimeValue[]`, nhưng chỉ port khai báo collection mới nhận list. T2I x1 tiếp tục phát `image`; x2–x4 phát `images`; batch provider phải trả đủ các media ref đã kiểm tra provenance trước khi runtime publish. Các node đơn ảnh không tự lấy phần tử đầu mà cần bước chọn/tách rõ ràng.

**Tech Stack:** TypeScript, React/React Flow, Vitest, existing Flow batch RPC and runtime cache/persistence; không thêm dependency.

**Spec:** `docs/superpowers/specs/2026-11-04-t2i-multi-image-design.md`

## Global Constraints

- Không cài dependency mới.
- Không dùng raw provider response, token, cookie hoặc signed URL trong workflow/cache/diagnostic.
- Mọi thay đổi production phải có test đỏ trước, rồi targeted green và full local gate.
- Thiếu media, sai project/type, duplicate identity, RPC error, timeout hoặc unknown outcome đều fail closed; không retry/fallback sau provider dispatch.
- T2I x1 phải giữ `outputs.image`; không publish “ảnh đầu tiên” như kết quả đầy đủ cho x2–x4.
- Không chạy browser/provider/credit test trong kế hoạch offline này; native acceptance vẫn là bước riêng khi CDP/session có sẵn.

## Review Focus

- Batch trả đúng số ảnh nhưng thứ tự không ổn định: test giữ thứ tự submit/provider.
- Một sibling thành công và một sibling fail/unknown: test không gọi `completeGenerate` và không publish output.
- Duplicate media ID hoặc project/type mismatch: test reject non-retryable trước publish.
- Cache/receipt round-trip: test giữ collection và loại bỏ transient signed preview URL.
- Collection nối vào port đơn ảnh: test validator reject, còn collection input nhận list theo thứ tự.

---

### Task 1: Define collection-capable runtime output contract

**Files:**
- Modify: `flowgraph-extension/src/engine/execution/NodeExecutor.ts`
- Modify: `flowgraph-extension/src/runtime/RuntimeValue.ts`
- Modify: `flowgraph-extension/src/runtime/WorkflowRuntime.ts`
- Test: `flowgraph-extension/tests/unit/RuntimeValue.test.ts`
- Test: `flowgraph-extension/tests/unit/WorkflowRuntime.test.ts`

**Interfaces:**
- `NodeExecutorOutput.outputs` becomes `Record<string, RuntimeValue | RuntimeValue[]>` (or an equivalent named alias).
- Add a small normalization/helper API for reading a scalar output versus an ordered collection without coercing a collection to its first item.
- Existing scalar executors remain source-compatible.

- [ ] **Step 1: Write failing tests** for an ordered collection output, scalar compatibility, and rejection/explicit handling when a collection is read as a scalar.
- [ ] **Step 2: Run the focused RuntimeValue/WorkflowRuntime tests and verify the new assertions fail for the missing type/behavior.**
- [ ] **Step 3: Implement the minimal output alias and helper behavior; update runtime maps/receipts only where TypeScript requires the widened union.**
- [ ] **Step 4: Run the focused tests and typecheck; verify scalar workflow tests remain green and collection order is preserved.**

### Task 2: Add collection port semantics and explicit selection boundary

**Files:**
- Modify: `flowgraph-extension/src/ui/studio/ports.ts`
- Modify: the graph validation/connection module identified by the existing `portTypesCompatible` implementation in `flowgraph-extension/src/ui/studio/ports.ts` or its current caller.
- Create or modify: the existing runtime executor registry/palette location for a minimal image collection select node.
- Test: `flowgraph-extension/tests/unit/GraphValidator.test.ts`
- Test: a new focused unit suite under `flowgraph-extension/tests/unit/` for collection port and selector behavior.

**Interfaces:**
- Add a distinct collection data type/flag for `images`, without making `IMAGE` accept lists implicitly.
- T2I declares `images` as an optional collection output in addition to its legacy `image` output; the selector consumes `images` and emits one `image` by zero-based index.
- Out-of-range, non-integer, missing collection and wrong input type produce non-retryable validation/runtime errors.

- [ ] **Step 1: Write failing connection/selector tests** covering collection-to-collection success, collection-to-scalar rejection, x1 legacy `image`, ordered index selection, and out-of-range errors.
- [ ] **Step 2: Run only the new suite and GraphValidator tests; confirm failures are due to missing collection semantics, not fixture errors.**
- [ ] **Step 3: Implement the smallest port metadata, compatibility rule, selector executor, and registry/palette entry consistent with current node conventions.**
- [ ] **Step 4: Run focused graph/selector tests and typecheck.**

### Task 3: Return a complete ordered T2I batch from the provider boundary

**Files:**
- Modify: `flowgraph-extension/src/background/swBatchGenerate.ts`
- Modify: `flowgraph-extension/src/background/service-worker.ts`
- Modify: `flowgraph-extension/src/shared/bridge.ts` only if the internal bridge payload needs a collection-safe result shape.
- Test: `flowgraph-extension/tests/unit/FlowBatchImageNoResubmit.test.ts`
- Test: `flowgraph-extension/tests/unit/GenerationAdmission.test.ts`
- Test: a new focused T2I batch collection suite under `flowgraph-extension/tests/unit/`

**Interfaces:**
- Keep the current x1 `generateT2iViaBatch` scalar result for compatibility, or introduce a private `generateT2iBatchVariants` returning `NormalizedMediaRef[]` and map at the boundary.
- For x2–x4, require exactly `batchCount` successful refs, preserve variant index order, verify each ref has unique `mediaId`, `projectId === payload.projectId`, and type `IMAGE`.
- Do not call `completeGenerate` with a partial result; publish the collection only after all siblings pass validation.

- [ ] **Step 1: Write failing tests** for ordered x2/x4 success, duplicate IDs, missing IDs, project mismatch, wrong media type, partial success, and opaque RPC errors.
- [ ] **Step 2: Run the focused batch tests and verify the new success/provenance assertions fail while existing no-resubmit regressions remain meaningful.**
- [ ] **Step 3: Implement ordered result aggregation and provenance validation; keep `mayFallbackFromBatch` fail-closed for post-dispatch outcomes.**
- [ ] **Step 4: Replace the current direct T2I batch admission block only after the executor/output boundary can consume collections; retain x1 behavior and block invalid counts.**
- [ ] **Step 5: Run focused batch/admission/privacy tests and typecheck.**

### Task 4: Wire runtime execution, cache, receipts and UI result handling

**Files:**
- Modify: `flowgraph-extension/src/runtime/executors/TextToImageExecutor.ts`
- Modify: `flowgraph-extension/src/runtime/CacheStore.ts`
- Modify: `flowgraph-extension/src/ui/studio/runWorkflowExecution.ts`
- Modify: `flowgraph-extension/src/ui/studio/workflowRunMode.ts`
- Modify: the existing result/preview component that reads `runReceipt.outputs`.
- Test: `flowgraph-extension/tests/unit/TextToImageExecutor.test.ts`
- Test: `flowgraph-extension/tests/unit/WorkflowRunMode.test.ts`
- Test: `flowgraph-extension/tests/unit/CacheStore.test.ts`
- Test: a focused collection result/persistence suite under `flowgraph-extension/tests/unit/`

**Interfaces:**
- x1 maps the normalized ref to `outputs.image`; x2–x4 map the ordered refs to `outputs.images` and expose a collection-aware result summary without a fake single preview.
- Cache fingerprints include the requested batch count and resolved inputs; cache sanitization removes transient signed preview URLs recursively while preserving media identity/order.
- Run receipts and reload restore collection values without silently reducing them to one image.

- [ ] **Step 1: Write failing tests** for x1 compatibility, x2 ordered outputs, cache round-trip, signed URL stripping, reload/receipt restoration, and no fake single-image preview for collections.
- [ ] **Step 2: Run focused executor/cache/run-mode tests and confirm failures.**
- [ ] **Step 3: Implement the minimal runtime and UI plumbing; keep single-image components unchanged for scalar outputs and add explicit collection presentation/selection behavior.**
- [ ] **Step 4: Run all focused suites plus the existing media/provenance/persistence suites.**

### Task 5: Full verification and offline artifact refresh

**Files:**
- Modify only if verification exposes a real regression; preserve unrelated dirty paths.
- Evidence: `test/resume-local/<new-run>/result.json`, `test/release-build/<new-run>/result.json`, and update `.ai/HANDOFF.md`.

- [ ] **Step 1: Run the full local gate:** `python -B test/check_project_resume_local.py`.
- [ ] **Step 2: Read the fresh `result.json`; require all discovered tests passed, typecheck exit 0, lint 0 errors, and no source/bundle drift.**
- [ ] **Step 3: Run the authorized offline package verifier against that exact gate:** `python -B test/check_project_release_build.py --local-gates test/resume-local/<run>`.
- [ ] **Step 4: Read package result and record ZIP hash, syntax count, source-unmodified status, and limitations in `.ai/HANDOFF.md`.**
- [ ] **Step 5: Run `git diff --check` on the changed scope and report that CDP/provider/native acceptance remains separate if the endpoint is unavailable.**

## Self-review

- Spec coverage: all design goals map to Tasks 1–4; offline/full verification maps to Task 5.
- Type consistency: the collection output alias is defined in Task 1 and consumed by port, provider, runtime, cache and UI tasks.
- Review focus: each listed failure mode has an explicit test step in Tasks 1–4.
- Proportion: the plan stops at interfaces, files, tests and verification commands; implementation bodies remain for the executor.
