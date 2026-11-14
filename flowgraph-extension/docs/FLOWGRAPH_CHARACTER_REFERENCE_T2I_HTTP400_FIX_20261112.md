# FlowGraph Studio — Character Consistency T2I HTTP 400 Fix

Date: 2026-11-12 (live run completed around midnight ICT).

## Verified error
- UI: `Flow batch RPC ogiZ0b returned HTTP 400.`
- Failing node: `char-t2i` / Consistent Scene T2I in `Character Consistency (DNA Lock → T2I)`.
- The same runtime had already completed `char-init-img` and `char-node`. Their output image mediaId was `0259948a-5b66-4c47-8745-6a1a625e92d9`.
- Trigger: scalar T2I had an upstream `IMAGE` reference. `FlowCapabilityRouter` incorrectly admitted the image-conditioned request to the ordinary text-to-image `ogiZ0b` batch route, for which the reference-bearing request shape is not verified. HTTP 400 is evidence of provider rejection but does not prove the precise server-side validation cause.

## Fix applied to FlowGraph only
1. `src/adapters/google-flow/FlowCapabilityRouter.ts`: for `t2i` with non-empty `imageRefs`, route to `FLOW_UI` before submission and do not offer the batch fallback; prompt-only T2I retains batch eligibility. Avoid automatic replay of an HTTP 400 after a provider POST.
2. `src/background/service-worker.ts`: support desktop/mobile picker and wait up to 3.6 seconds for the visible `Search assets` input (previous single 300 ms snapshot failed), still requiring exact source thumbnail and committed media ID.
3. `tests/unit/CharacterReferenceTransport.test.ts`: new routing safety tests including no HTTP 400 transport replay.

## Verified live outcome (FlowGraph Studio, no mock)
- Reused initial IMAGE mediaId: `0259948a-5b66-4c47-8745-6a1a625e92d9`.
- Downstream Consistent Scene T2I: `success` with **new** image mediaId `468b3a94-4b8e-49ba-80bc-85a2a7f05a5f`.
- Export node: `success`, exact same new image media ID.
- Last run `6906c41c-380e-4b6a-84c1-79cf4913589e`: `success`.
- Canvas T2I and download node each show a fully loaded image, 1376x768.
- Downloaded via FlowGraph Studio UI: `C:\Users\thang\Downloads\hero-detective-scene.jpg`, Chrome download completed, **243,035 bytes**. FFprobe confirms 1376x768 JPEG (mjpeg).
- No new origin-face generation during successful retry.

## Remaining separate observation
- Origin Face and Character Creation old previews still display `Đã tạo · Tải lại ảnh` after a Studio reload (signed/ephemeral image preview not recovered). The media IDs and CHARACTER/IMAGE receipts were retained. Do not call that preview PASS.
- No measured facial identity similarity score between origin and newly generated image. Correct use of a face-reference input and a generated output do not alone prove visual consistency.

## Tests
- Routing/Character reference picker targeted tests: 15/15 PASS.
- TypeScript: PASS.
- Production build: PASS.
- `git diff --check`: PASS (line-ending warning only).
- First full regression: 2,334 passed / 3 failed; all three failures came from legacy CharacterCreateExecutor tests that supplied raw image objects rather than normalized IMAGE RuntimeValue. Updated those test fixtures without relaxing runtime IMAGE/project checks. Re-run of affected suites: 16/16 PASS. Full regression after that fixture correction has not been re-run. Evidence: `evidence/FLOWGRAPH_CHARACTER_REFERENCE_FIX_FULL_REGRESSION_20261112.log`.
- Google Flow source unchanged; no commit/push.
