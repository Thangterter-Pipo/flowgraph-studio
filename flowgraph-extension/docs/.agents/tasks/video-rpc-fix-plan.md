# Implementation Plan — Fix `as29s` [5] NOT_FOUND for VIDEO in FlowBatchVideoPoller

Grounded in the investigation report (`docs/AS29S_VIDEO_RPC_INVESTIGATION_2026-10-26.md`) and the
current source. All work is in the user's checkout at `e:\Flow_veo\flowgraph-extension` (NO worktree,
NO commits). Leave a build-clean, test-green working tree.

## Context confirmed from the code

- `FlowBatchVideoPoller.pollMedia(mediaId, projectId?)` (`src/adapters/google-flow/batch/FlowBatchPolling.ts`)
  does exactly one `as29s(mediaId)` read: `executor.run(FLOW_BATCH_RPC.MEDIA, buildFlowMediaRequest(mediaId))`
  → `firstFlowBatchPayload(raw, MEDIA)` → `readFlowMediaUrls(payload, mediaId)`. If `urls.video` is
  falsy it returns `PENDING` (poster-only), else `SUCCESSFUL`.
- For VIDEO, `as29s(workflowMediaId)` returns a wrb.fr entry with `entry[2] == null` and `entry[5] == [5]`.
  `parseFlowBatchEnvelope` turns that into `{ rpcId, data:null, error:[5] }`, and `firstFlowBatchPayload`
  **throws `FlowBatchRpcError('as29s', [5])`** (message `as29s failed: [5]`). So the video-not-found case
  surfaces as a THROW out of `pollMedia`, not as a poster-only return.
- `findFlowMediaId(payload, operationId)` walks every list via `walkLists`, matches `node[0] === operationId`
  with `node.length >= 4` and `Array.isArray(node[3])`, and returns `node[3][4]` when it is a string. The new
  resolver must do the SAME walk but match on the workflow media id and also return `node[3][4]` (the asset id).
- `buildFlowProjectMediaRequest(projectId)` builds the `Zzl0ze` (PROJECT_MEDIA) request. Listing record shape
  (report §3/§5): `[ "<workflowId>", null, null, [ caption, [ts], null, null, "<assetId>", "<UPPER-UUID>", [ts] ], "<projectId>" ]`
  → workflow id at `record[0]`, asset id at `record[3][4]`.
- Caller `pollFlowBatchMediaStatus` in `src/background/service-worker.ts` (~line 985) calls
  `pollMedia(payload.mediaId, payload.projectId)`; `payload.projectId` is present and validated against the
  live tab. On `SUCCESSFUL` + `url` it returns the video; otherwise `ACTIVE` (pending); a throw maps to
  fallback-or-FAILED. The fix must keep: images unchanged (one read, no Zzl0ze), fail-closed (no fabricated URL).
- Test command: `npm run test` (= `vitest run`), env `node` (vitest.config.ts). Build/typecheck: `npm run typecheck`
  (`tsc -b --pretty false`). Existing suites: `tests/unit/FlowBatchProtocol.test.ts`, `tests/unit/FlowBatchPolling.test.ts`.
- IMPORTANT regression guard: the existing `FlowBatchPolling` test "supports direct media-id polling for
  workflow-backed text video" uses the SAME id for request and URL (image-style, assetId == mediaId). That direct
  read succeeds, so the fallback must NOT fire and NO Zzl0ze call must happen for it.

## Design decisions (made here, grounded in the above)

1. **New pure helper `findFlowVideoAssetId(payload, workflowMediaId)` in FlowBatchProtocol.ts**, not a
   parameter tweak to `findFlowMediaId`. Rationale: `findFlowMediaId` is already used by `pollOperation`
   matching on `operationId`; changing its contract risks that path. A sibling helper reuses the identical
   `walkLists` walk, matches `node[0] === workflowMediaId`, returns `node[3][4]`. Keep it pure (no Chrome/network),
   same module as the other wire helpers, and export it.
2. **Fallback trigger = catch the thrown `FlowBatchRpcError` OR a poster-only/empty direct read.** Rationale:
   the report confirms `[5]` arrives as a throw, but the contract in the task also asks to cover poster-only.
   Covering both is strictly safer and keeps images on the fast path (their first read yields a video/image URL
   directly). Catch broadly on the direct read (any error → attempt fallback) rather than string-matching `[5]`,
   so a genuine `[5]` is handled without brittle message parsing; if the fallback cannot resolve, re-throw the
   ORIGINAL error so the caller's existing error mapping is unchanged.
3. **Fallback runs at most once**, only when `projectId` is present. If `projectId` is absent, or Zzl0ze yields
   no matching asset id, or the second `as29s(assetId)` still has no video URL: preserve current fail-closed
   behavior (return `PENDING` for the poster-only/no-mapping case; propagate the original throw when the direct
   read threw and no fallback URL was obtained). Never invent a URL.

## Ordered steps

- [ ] 1. Add the pure asset-id resolver to the protocol module.
      Add `export function findFlowVideoAssetId(payload: unknown, workflowMediaId: string): string | undefined`
      in `FlowBatchProtocol.ts`, next to `findFlowMediaId`. Implementation mirrors `findFlowMediaId`'s
      `walkLists(payload)` loop but matches `node[0] === workflowMediaId` (with `node.length >= 4` and
      `Array.isArray(node[3])`) and returns `node[3][4]` when it is a string; else `undefined`. No Chrome/network;
      no mutation of input. (The existing listing shape puts the asset id at `record[3][4]`.)
      Files: `src/adapters/google-flow/batch/FlowBatchProtocol.ts`
      Verify: `npm run typecheck` is clean; covered by tests in step 4 via `npm run test`.

- [ ] 2. Refactor `pollMedia` to separate the single direct `as29s` read into a private helper and add the
      video fallback. In `FlowBatchPolling.ts`: import `findFlowVideoAssetId` (and `FlowBatchRpcError`) from
      `FlowBatchProtocol`. Extract the current direct-read body into a private
      `async readMedia(id: string): Promise<FlowBatchMediaUrls>` (run `as29s(id)` → `firstFlowBatchPayload`
      → `readFlowMediaUrls(payload, id)`). Rewrite `pollMedia(mediaId, projectId?)` to:
      (a) `try { urls = await this.readMedia(mediaId) }` — on video URL return `SUCCESSFUL`; on poster-only,
      attempt the fallback (step 3) and if it fails return the current `PENDING` poster-only result;
      (b) `catch (error)` — attempt the fallback; if the fallback yields no video URL, RE-THROW the original
      `error` (so service-worker error mapping is unchanged).
      Files: `src/adapters/google-flow/batch/FlowBatchPolling.ts`
      Verify: `npm run typecheck` clean; `npm run test` green (existing pollOperation/direct-media tests unchanged).

- [ ] 3. Implement the single-shot Zzl0ze→assetId→as29s fallback used by step 2. Add a private
      `async resolveVideoViaListing(mediaId: string, projectId?: string): Promise<FlowBatchMediaUrls | undefined>`
      on `FlowBatchVideoPoller`: if `!projectId` return `undefined`; run
      `this.executor.run(FLOW_BATCH_RPC.PROJECT_MEDIA, buildFlowProjectMediaRequest(projectId))`,
      parse with `firstFlowBatchPayload(raw, FLOW_BATCH_RPC.PROJECT_MEDIA)`, resolve
      `assetId = findFlowVideoAssetId(payload, mediaId)`; if no `assetId` return `undefined`; otherwise
      `const urls = await this.readMedia(assetId)` and return `urls` only if `urls.video` is truthy, else
      `undefined`. `pollMedia` uses the returned urls to build a `SUCCESSFUL` result (keep `mediaId` as the
      original workflow id in the result; `url = urls.video`, `posterUrl = urls.image`). Wrap the listing
      read's own parse failure so it degrades to `undefined` (fail-closed), never throws past the fallback.
      Files: `src/adapters/google-flow/batch/FlowBatchPolling.ts`
      Verify: `npm run typecheck` clean; `npm run test` green including the new cases from step 5.

- [ ] 4. Add a unit test for `findFlowVideoAssetId` in the protocol suite. Use report ids
      `workflowId = 035082f4-64e5-4571-8e1f-41d09442681f`, `assetId = ccf32050-adcc-4054-8aa2-1f65e090062e`,
      `projectId = dfbb6531-5dee-4592-982a-f721e2aed98d`. Build a listing payload with the documented record
      shape `[workflowId, null, null, [caption,[ts],null,null,assetId,"2EC55EF6-...",[ts]], projectId]` and
      assert: (a) matching `workflowId` returns `assetId`; (b) an unknown workflow id returns `undefined`;
      (c) a record missing `record[3][4]` returns `undefined` (fail-closed). Follow the existing describe/`it`
      style in the file.
      Files: `tests/unit/FlowBatchProtocol.test.ts`
      Verify: `npm run test` — new assertions pass.

- [ ] 5. Extend the poller suite with the video fallback cases, using a `FakeExecutor` whose `as29s` branches
      on the requested id. Reuse the existing `FakeExecutor`/`envelope` helpers; drive `as29s` by id with a
      function response so `as29s(workflowId)` returns the `[5]` error envelope
      (`[['wrb.fr', MEDIA_RPC, null, null, null, [5]]]`) while `as29s(assetId)` returns a record containing the
      video URL, and `Zzl0ze` returns the listing record mapping `workflowId → assetId`. Cases to add
      (ids = report ids above; video URL `https://flow-content.google/video/<assetId>?...`):
      - VIDEO happy path: `as29s(workflowId)`→[5], `Zzl0ze`→listing, `as29s(assetId)`→video record ⇒ result
        `SUCCESSFUL`, `url` is the asset-id video URL, `mediaId` is the workflow id; assert exactly one
        `Zzl0ze` call and two `as29s` calls (workflow then asset).
      - IMAGE-style path (assetId == mediaId): `as29s(mediaId)`→video/image URL directly ⇒ `SUCCESSFUL` with
        NO `Zzl0ze` call (assert `calls.filter(PROJECT_MEDIA).length === 0`).
      - Missing projectId: `pollMedia(workflowId)` with no projectId, `as29s(workflowId)`→[5] ⇒ the original
        `FlowBatchRpcError` is re-thrown (no fallback possible, no fake URL). Assert `await expect(...).rejects`.
      - Missing mapping: `as29s(workflowId)`→[5], `Zzl0ze`→listing with NO matching record ⇒ original
        `FlowBatchRpcError` re-thrown (fail-closed, no fabricated URL).
      - Poster-only after fallback: `as29s(workflowId)`→poster-only record (image URL, no video), `Zzl0ze`→listing,
        `as29s(assetId)`→poster-only ⇒ `PENDING` with `posterUrl` set, `url` undefined (no fake URL).
      Files: `tests/unit/FlowBatchPolling.test.ts`
      Verify: `npm run test` — all new and existing poller tests pass.

- [ ] 6. Full verification of the clean tree. Run typecheck then the whole suite; both must be green with no
      new warnings. Do not commit.
      Files: none (verification only)
      Verify: `npm run typecheck` → 0 errors; `npm run test` → all test files pass (existing + new cases).

## Notes / assumptions

- The task says "on video-not-found (thrown [5]) OR poster-only, attempt the fallback once." Step 2 catches
  ANY error from the direct read (not just string-matched `[5]`) and re-throws the original on fallback failure;
  this is strictly within the fail-closed contract and avoids brittle message parsing, while `[5]` is the only
  error observed in practice for this path.
- No RPC ids change; no DOM path for video; no loosening of fail-closed behavior. `findFlowMediaId` and the
  `pollOperation` path are left untouched (they already read the asset id via `detail[4]`).
- Result `mediaId` stays the original workflow id so the service-worker response
  (`media.mediaId = payload.mediaId`) and run-history binding remain consistent; only `url`/`posterUrl` come
  from the asset-id read.
