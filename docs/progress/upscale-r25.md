# R25 — Upscale boundary hardening and attribution investigation

Coordinator: Pipo. User asked to continue after Concat R24. This round keeps Image Upscale disabled before any provider action and performs local source/tests only. No provider generation/upscale, downloads, browser automation, credit action, native bridge, profile/model change or Git mutation is included.

## Confirmed root cause

`flowImageUpscaleUi.ts:37` deliberately throws on all download candidates; `service-worker.ts:1480` calls it before debugger attachment/navigation/click. The active product is fail-closed, not a currently working upscale. Timestamp/filename/referrer/raster similarity cannot link concurrent same-editor actions. Enabling requires a proven source/resolution request→response→download correlation chain, not a selector relaxation.

A separate local executor defect is reproduced: ImageUpscaleExecutor forces returned type IMAGE and JPEG; VideoUpscaleExecutor forces VIDEO/MP4 and drops terminal reply identity. Four actual executor unit regressions rejected by assertions because invalid replies resolved successfully; report `.ai/evidence/upscale-r25/result-red.json`. Baseline targeted51/51 passes did not cover those negative paths.

## Ownership and next gates

Papi scoped brief: `r25-papi-brief.txt`. Six-file maximum implementation scope (two executors, optional shared validation helper, dedicated result-boundary regression file, two existing executor test files). Parent does not edit those until released. Provider/worker/Concat code read-only. Gigi reviews after source freeze. Parent verifies source delta, exact report hashes, targeted/full lint/typecheck gates; no production build/reload in this local-only phase.

## Remaining live prerequisite

Exact image upscale action→download attribution is unresolved. Candidate approach for a separately authorized bounded probe: verify one exact source editor and entitled resolution; capture actual request with source/project/resolution identity, corresponding response/result URL and native download event/receipt (including frame/target identity); reject unrelated/same-resolution contenders. Blob creation/download URL alone does not prove the upstream source operation. No path is enabled or claimed live-success without complete transport and byte evidence.

### Documentation-backed constraints (not browser evidence)

- [CDP Browser.downloadWillBegin](https://chromedevtools.github.io/devtools-protocol/tot/Browser/#event-downloadWillBegin) supplies frameId, download GUID, URL and suggested filename; it supplies no upstream upscale requestId/source/resolution. Same-frame attribution is necessary context, not action causality.
- [chrome.debugger restricted domains](https://developer.chrome.com/docs/extensions/reference/api/debugger#restricted-domains) lists Page/Network/Runtime but not Browser. An external browser-root CDP probe is not automatically an extension-only production mechanism. Do not add a localhost/native bridge to obtain Browser events.
- [chrome.downloads.DownloadItem](https://developer.chrome.com/docs/extensions/reference/api/downloads#type-DownloadItem) exposes download ID, URL/finalUrl/referrer/filename/state but no upstream operation identity. A completed receipt plus equal bytes proves the exported file, not the generation that produced it.
- In the FlowGraph product package, `FLOW_BATCH_RPC.UPSCALE_IMAGE = 'SPrCad'` remains only a protocol constant; no wired upscale batchexecute implementation was located. A separate FlowKit reference builder was subsequently inspected (source-only lead below), not integrated or accepted as a current live protocol.

These findings rule out enabling by timestamp/referrer/filename or substituting browser-root CDP. They do not assert that a correct extension-only correlation mechanism is impossible.

## Verified local implementation checkpoint

Papi completed the six-file scope and released it; the parent hash-verified all six files before freezing. Local checks were rerun on that exact snapshot:

- Targeted: **160/160 PASS**; full canonical Vitest suite: **2012/2012 PASS**, including **81 discovered regressions** in `UpscaleResultBoundary.test.ts`.
- Typecheck: exit 0. ESLint: exit 0, **0 errors / 524 warnings**. Scoped diff check: exit 0.
- Source changes: exactly the six assigned paths; no source drift during gates. Protected provider guard/worker/Concat files unchanged; disk `dist` hashes match R24. No build/reload, browser or provider operation was run.
- Proven fixes: wrong type/project and malformed IDs/MIME rejected before success; video terminal identity checked; metadata preserved instead of MIME invention; unsupported resolution/ambiguous inputs rejected before submission; explicit cancellation and late-poll rejection handled; structured errors and non-retryable TIMEOUT preserved.
- Evidence: `.ai/evidence/upscale-r25/local-gates.json`, `parent-verification.json`, `parent-snapshot.json`, and original RED/GREEN reports. Reproduction/verification: `test/check_upscale_r25.py`, `test/verify_upscale_r25.py`.

**Historical R25 checkpoint: PARTIAL — local gates passed, but Gigi required lifecycle cleanup; superseded by R25b acceptance below.** Review `upscale-r25/gigi-review.json` identifies stale `activeMediaIds` after Image settlement and Video fastpath; parent verified matching review hashes and the code path. R25b implements request-scoped tracking/release and late-callback regressions; Papi released ownership and parent verified the seven assigned hashes. Independent tracking probe now passes16/16 (previously14failed); actual runtime synthetic cancellation probe passes3/3 and negative-output/no-retry probe passes8/8. Gigi rereview now PASS/no findings with seven matching hashes and ownership released. Original parent full gate timed out600s without a complete report; retained as NOT PASS. The bounded serial retry in `upscale-r25b/gates-retry1/` subsequently passed on unchanged source; final acceptance is recorded below. Brief `r25b-papi-brief.txt`, baseline/backup/frozen snapshot `.ai/evidence/upscale-r25b/`. Do not sweep global active-ID differences: another job can start during an await. Provider action→download attribution remains BLOCKED. R25 totals describe the pre-lifecycle-fix snapshot only; future source changes require fresh gates/review and future builds need separate native acceptance.

## R25 + R25b final local acceptance — 2026-11-03T19:13:40+07:00

**PASS within local source/test scope.** Parent executed `python test/verify_upscale_r25b.py --gates-dir gates-retry1 --final` (exit0). Durable record: `.ai/evidence/upscale-r25b/acceptance.json`.

| Gate | Actual result |
| --- | --- |
| Targeted eight files |181/181passed |
| Complete canonical suite |2033/2033passed;172files exactly match configured test discovery |
| Dedicated result-boundary regressions |102discovered and passed |
| Lint / typecheck |0errors,524warnings / exit0 |
| Gigi independent rereview |PASS, no findings; seven exact source/test hashes verified |
| Parent lifecycle RED→GREEN |14/16failed on baseline;16/16passed after fix |
| Actual-runtime synthetic negatives / Stop |8/8no invalid publication or resubmit;3/3exact media ID cancellation and no late output |
| Source / disk bundle |No drift from frozen source; protected guard/Concat/runtime files and R24 bundles match |

The first full test run exceeded600s and produced no full report; it remains excluded in `gate-attempt1-timeout.json`. Fresh serial retry preserved all assertions and discovery, added progress reporting and bounded full execution at1800s. Actual full command finished in733.938s; all four gates exited0. The cause of the first timeout is not proven.

Implementation: request-owned media lease plus outer finally covers image success/error and video fastpath/polling. Unrelated and pre-existing same IDs remain tracked; callbacks after local settlement cannot re-add stale IDs. The optional `generateCancellable` tracker preserves default callers. No global tracking sweep, provider enablement, production build, reload, browser/CDP, credit use, install/package or Git mutation occurred.

**Remaining:** Image Upscale operation→response→download attribution is BLOCKED. Local cleanup does not prove remote cancellation. The existing Set-based API cannot distinguish a later concurrent owner of an identical ID; review records this inherited limitation. R24 remains the deployed/native-accepted build; R25/R25b are source-only, not full same-build all-node acceptance.

## Attribution source investigation — 2026-11-03T19:34:04+07:00

Parent executed `python test/check_upscale_protocol_lead.py`, exit0. Evidence: `.ai/evidence/upscale-attribution-local/source-lead.json`; five reference-file hashes plus actual pure-function outcomes. This is **SOURCE_REFERENCE_ONLY**, current provider schema/success **UNKNOWN**. R25b acceptance recheck still PASS; no application source, production bundle or provider state changed.

A useful reference exists in the separate `_flowkit_ref` checkout (HEAD `d7977fd51b87d4da2a25a05b896f5cdac064e030`; relevant source/tests/docs had clean scoped status):

- `agent/services/flow_batch.py:389` builds `SPrCad` inner payload `[media_id, resolution_code, context]`; reference codes2K→1,4K→2; context project slot is `None` (`:337`). These mappings were executed locally with a synthetic source ID, not sent to Flow.
- `flow_batch.py:620` reads encoded image data from response slot1. `flow_client.py:707` wraps it as JPEG and echoes the caller's source/project/resolution; those echoed fields are NOT server-attested provenance.
- `docs/IMAGE_API.md:97` claims synchronous JPEG/live2K; no corresponding native capture was established here. The unit transport is explicitly canned (`tests/unit/test_flow_client_batch.py:27`), and its test uses `'A' * 200` (`:234`).
- Independent execution confirms that the reference parser accepts that string even though it decodes to150zero bytes, not an image. Therefore do not copy its length-only admission or forced JPEG MIME into FlowGraph.
- Named fixture searches in reference `tests/fixtures`, `tests/data`, `evidence`, `fixtures` found no upscale/upsample/SPrCad filenames. This limited search is not proof that no capture exists anywhere. Historical raw network logs may contain credentials; never copy them into new evidence. Persist only sanitized structural metadata and byte hashes from an explicitly authorized capture.

The potential extension-only path is **capture the real UI's request and its exact response bytes**, then compare those bytes with the exact downloaded file. It is not approved production logic yet. Required evidence remains:

1. Exact source image membership in the active project, entitled selected resolution and trusted UI action; the reference request omits project, so an echoed local project is insufficient.
2. One unambiguous matching request on the owned tab/child session, keyed by `(debuggerSession, Network.requestId)` and matching source/resolution. Two matching contenders must reject, not select first/latest.
3. A successful exact RPC envelope from that request's response; bounded decoding of outer transport base64 if present and inner image encoding, actual image decode/dimensions/MIME, byte hash.
4. Exact native download receipt and file hash equal to the correlated response bytes. Timing/referrer/name/similarity alone remain insufficient. If response is unavailable after navigation, reject rather than fetch/submit another upscale.
5. Abort/timeout/navigation/session detach and concurrent-request/download negatives; remove listeners and release only owned debugger sessions. Keep `generationUiMutex`; no external/native/local bridge.

Official [Chrome debugger documentation](https://developer.chrome.com/docs/extensions/reference/api/debugger) confirms Network/Target are supported and child `sessionId` routing exists from Chrome125; [Network.getResponseBody](https://chromedevtools.github.io/devtools-protocol/tot/Network/#method-getResponseBody) is requestId-specific. This establishes API capability, not that current Flow exposes the required payload. No Browser-domain workaround or provider anti-abuse/schema probe was run. Browser inspection and any paid upscale remain separate, explicitly bounded approval gates.

## R26 authorized read-only browser survey — completed

User explicitly selected **“Cho phép khảo sát chỉ đọc”** for the existing Flow tab, with no upscale/generate/download, no credits, no extension reload and no workflow modification. This supersedes the earlier unanswered browser-scope question only for this read-only survey; it grants no paid/native operation.

`python test/verify_upscale_readonly_r26.py` exited0 at2026-11-03T20:15:05.894385+07:00. Record: `.ai/evidence/upscale-readonly-r26/survey-verification.json`. Inspected all3loaded application scripts reported under the Flow gstatic application prefix on the existing page; no app scripts arrived during collection. Recorded13structural claims with file/script/offset references and source hashes. No application functions were invoked; only read-only DOM evaluation and temporary Debugger enable/getScriptSource/disable were used.

### New current-bundle evidence (not a provider success capture)

- **SPrCad descriptor and request:** loaded script557 defines the RPC and request construction with field1=`mediaId`, field2=resolution code, field3=context. UI script558 maps2K→1 and4K→2.
- **Project context correction:** unlike `_flowkit_ref`'s `context(None)`, current route service `kN.ya` is explicitly `projectId` (script551); the download service passes it through `bLb → Vcb → Ucb → lR`, and `lR` writes context field6. This proves the bundle wiring, not the value sent in an actual HTTP request or source membership.
- **Response bytes:** RPC response accessor `N7()` reads bytes field2. The download handler reads those bytes through `Cd`, constructs a Blob through `y4a`, then passes it to `ZN`. The serialized wire slot and actual response remain uncaptured.
- **Download implementation:** MIME sniffing handles JPEG/PNG/WebP/GIF (with a JPEG fallback), then `bm` makes an object URL and `t1a` creates/clicks/removes a download anchor and schedules URL revocation. This is source inspection only; no blob/download was created by this survey. Do not force JPEG in an integration just because the old reference does.
- **Entitlement/pricing:** resolution availability code reads service-tier and model-usage data. The existing gallery DOM did not expose a2K/4K menu; no menu was opened and no account data or actual cost was read. Entitlement and billing remain UNKNOWN.

### Preservation and limits

Route/target and loaded code hashes remained unchanged. Every successful Debugger enable had a matching disable; final owned WebSocket close was awaited and confirmed. R25b source/bundle/evidence recheck remained PASS. No Input/Page navigation/focus/emulation, Network/Fetch interception, provider fetch/replay, hooks, credentials/storage reads, build or Git mutation.

Tab visibility changed hidden→visible and DOM counts changed10→9images,5→0videos during the survey; cause UNKNOWN, and visibility/DOM counts do not establish provider activity. First final-observation check failed because it incorrectly required unchanged visibility; original exit127 and Node `UV_HANDLE_CLOSING` shutdown diagnostic are retained in `final-observation-attempt1.json`. The corrected observer records the delta without restoring focus and waits for its socket close. No claim is made that the full UI or workflow storage is identical.

**Result:** read-only survey PASS / protocol facts BUNDLE_VERIFIED / actual Upscale, output bytes, pricing and operation→download causality NOT VERIFIED. Guard remains fail-closed. Next native evidence needs a separately approved exact source/resolution and credit ceiling; current approval must not be extended to clicking even a supposedly free upscale.

