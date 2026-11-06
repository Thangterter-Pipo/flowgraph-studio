# Review — Fix `as29s` [5] NOT_FOUND for VIDEO in FlowBatchVideoPoller

Scope: the bug-fix diff in `flowgraph-extension` against `docs/.agents/tasks/video-rpc-fix-plan.md`
and `docs/AS29S_VIDEO_RPC_INVESTIGATION_2026-10-26.md`. Verdict: **CHANGES_REQUESTED** — one blocker.

## Diff reviewed

- `src/adapters/google-flow/batch/FlowBatchProtocol.ts` (+17): adds `findFlowVideoAssetId`.
- `src/adapters/google-flow/batch/FlowBatchPolling.ts` (+87/-17): extracts `readMedia`, rewrites
  `pollMedia`, adds `resolveVideoViaListing`.
- `tests/unit/FlowBatchProtocol.test.ts` (+28): helper unit test.
- `tests/unit/FlowBatchPolling.test.ts` (+127): five pollMedia cases.

## Correctness checks (all pass)

1. **Fallback only for the video/not-found case.** `pollMedia` reads once via `readMedia(mediaId)`.
   On success with a video URL it returns `SUCCESSFUL` immediately; the fallback lives only in the
   `catch` of the direct read, which is reached solely on the thrown `FlowBatchRpcError` ([5]). For an
   image, `as29s(mediaId)` succeeds (asset id == mediaId), so the catch is never entered and NO `Zzl0ze`
   call is made. Confirmed by the test "keeps the image-style direct read on the fast path with no
   Zzl0ze round-trip" (`PROJECT_MEDIA` calls === 0, `MEDIA` calls === 1).

2. **Fail-closed preserved — no fabricated URL.** `resolveVideoViaListing` returns `undefined` when
   `!projectId`, when `findFlowVideoAssetId` finds no mapping, or when the asset read has no `video`.
   In each case `pollMedia` re-throws the original error (throw path) or returns `PENDING` (poster-only
   path). No code path invents a URL. The service-worker caller `pollFlowBatchMediaStatus`
   (`src/background/service-worker.ts` ~L985) only returns the video on `SUCCESSFUL` + `result.url`; a
   throw maps to `mayFallbackFromBatch`/`FAILED`. Confirmed by the "no projectId", "no matching record",
   and "poster-only" tests.

3. **Helper is pure, reuses the list walk, exported, reads `record[0]`/`record[3][4]`.**
   `findFlowVideoAssetId(payload, workflowMediaId)` mirrors `findFlowMediaId`'s `walkLists` loop,
   matches `node[0] === workflowMediaId` with `node.length >= 4` and `Array.isArray(node[3])`, returns
   `node[3][4]` when a string. No Chrome/network, no input mutation; exported from the protocol module.
   Matches the listing shape documented in investigation §3/§5.

4. **RPC ids unchanged, no DOM read for video.** No change to `FLOW_BATCH_RPC`; the fallback uses the
   existing `PROJECT_MEDIA` (`Zzl0ze`) and `MEDIA` (`as29s`) via `buildFlowProjectMediaRequest` /
   `buildFlowMediaRequest`. No DOM path introduced.

5. **Required tests present with captured report ids** (`035082f4-…` workflow, `ccf32050-…` asset,
   `dfbb6531-…` project): helper unit test (match → asset id, unknown → undefined, missing `record[3][4]`
   → undefined); and the pollMedia cases — `[5]`→`Zzl0ze`→`as29s(assetId)` success asserting `SUCCESSFUL`
   with the asset-id URL and exactly one `Zzl0ze` + two `as29s` calls; the image fast path with NO
   `Zzl0ze`; the missing-projectId and missing-mapping re-throw cases; and the poster-only PENDING case.

The code and tests fully satisfy the plan. No correctness, security, or data-loss blocker found in the
change itself.

## Blocking finding — missing required verification evidence

The step requires reading the coder's recorded results for four commands (targeted vitest, `npm run
lint`, `npx tsc -b`, full vitest ~1370) and forbids re-running the suites in their place. No coder
verification evidence exists: there is no coder final message carrying command output in this review's
context, and no verification/report file anywhere in the repo (under `docs/.agents/tasks/` only
`video-rpc-fix-plan.md` — whose step checkboxes are all unchecked — plus this review's own files; a
repo-wide search for vitest/tsc/lint/`~1370` output turns up only plan text and unrelated docs). Per the
step instructions, missing required verification blocks approval, and I must not substitute my own run.

User-visible consequence: the fix cannot be confirmed to build clean (`tsc -b`), lint clean (`npm run
lint`), or keep the full suite green at the stated ~1370 count, so any change-induced regression would
be undetected at approval time.

Required correction: supply the recorded results for the four commands — targeted vitest on
`tests/unit/FlowBatchProtocol.test.ts` and `tests/unit/FlowBatchPolling.test.ts`; `npm run lint`; `npx
tsc -b`; and the full `vitest run` with its pass/total counts — so the evidence can be read on the next
pass.
