// Manifest V3 background service worker — FlowGraph provider bridge.
import { FlowUiLease, FlowUiMutex, GenerationAdmissionGate } from './FlowUiLease';
import { dismissFlowOnboardingPopup } from './flowOnboardingDismiss';
import {
  clickEditorDownloadControl,
  clickEditorDownloadSubmenuItem,
  clickEditorResolutionMenuItem,
  findEditorDownloadControl,
  findEditorDownloadSubmenuItem,
  findEditorResolutionMenuItem,
  type EditorDownloadControlPoint,
  type ResolutionMenuProbe,
} from './flowVideoDownloadUi';
import { VideoResolveQueue } from './videoResolveQueue';
import { saveImageArtifact } from '../runtime/image/ImageArtifactStore';
import {
  // isDebuggerSessionError available in ./handlers/cdpDebugger
  debuggerSendCommand,
  // ensureDebuggerAttached available in ./handlers/cdpDebugger
  acquireFlowDebuggerSession,
  releaseFlowDebuggerSession,
  isFlowDebuggerSessionOwned,
  markFlowFocusEmulationEnabled,
  randomClickHoldMs,
  randomPauseMs,
  cdpClickAt,
} from './handlers/cdpDebugger';
import {
  configureMediaDownloadDeps,
  downloadMedia,
} from './handlers/mediaDownload';
import { handleProxyFetch } from './handlers/proxyFetch';
import {
  cleanupStitchBlobCaptureHook,
  installStitchBlobCaptureHook,
  cleanupImageUpscaleCaptureHook,
  installImageUpscaleCaptureHook,
} from './flowMainWorldBlobCapture';
import {
  bytesToValidatedImageDataUrl,
  collectAllowedFlowImageCandidates,
  evaluateFlowImageReadiness,
  isReadyFlowImageUrl,
  isSignedFlowContentImageUrl,
  pickBestFlowImagePreviewUrl,
  shouldFetchImageInPageMainWorldFirst,
  shouldIncludeFlowCredentials,
  type FlowImageDomTileState,
} from './flowImageCapture';
import {
  configureAccountAndProjectDeps,
  // unwrapTrpc moved to accountAndProjects
  // readFlowProjectCards moved to accountAndProjects
  handleAccountStatus,
  // detectFlowServiceTierFromUi moved to accountAndProjects
  handleCredits,
  handleProjectList,
  // handleLegacyProjectList moved to accountAndProjects
  handleProjectCreate,
} from './handlers/accountAndProjects';
// Responsibilities:
//  - message router with requestId correlation + timeout (FG-0103)
//  - OAuth bearer token held IN MEMORY ONLY (never persisted, never sent to UI)
//  - provider fetch calls to aisandbox-pa.googleapis.com (Bearer auth)
//  - content-script ping for Flow tab state (URL, projectId from path)
//  - media generation (t2i/i2v/...), polling, cancel, download
//
// Security: the bearer token and reCAPTCHA token live only in this worker's memory
// and are passed transiently to the content script per fetch. They are never
// written to chrome.storage / localStorage, never logged, and never returned to UI.

import {
  buildCancelRequest,
  // buildCreateProjectRequest moved to accountAndProjects
  // buildUploadRequest unused in DOM upload flow
} from '../shared/flowPayloads';
// Generation request builders (buildT2iRequest, buildI2vRequest, …) and
// clientContext now live behind swPayloadRouter.buildRequestPayload.
import {
  makeError,
  makeResponse,
  normalizeError,
  timeoutable,
  // AccountStatus re-exported via handlers
  type BridgeRequest,
  type BridgeResponse,
  // CreditsData re-exported via handlers
  // FlowStatus re-exported via swSession
  type GeneratePayload,
  // MediaDownloadData re-exported via mediaDownload
  type MediaDownloadPayload,
  type MediaStatusData,
  type MediaStatusPayload,
  type MediaUploadPayload,
  type NormalizedMediaRef,
  // ProjectCreateData re-exported via accountAndProjects
  type ProjectListData,
} from '../shared/bridge';
import {
  FLOW_READ_REFERENCE_CHIP_IDS_SRC,
  asbFingerprint,
  buildReferenceAsbPairs,
  chipReferenceIdentity,
} from './referenceMediaIdentity';
import {
  decideVideoTileArrival,
  editorPromptMatches,
  exactEditorPromptMatches,
  isPostSubmitClipId,
  selectAttributedImageMediaId,
  EDITOR_PLACEHOLDER_PREFIXES,
  type ImageCandidateAttribution,
} from './videoTileDetection';
import {
  MEDIA_WAIT_IMAGE_MS,
  MEDIA_WAIT_VIDEO_MS,
  VIDEO_TILE_MAX_CANDIDATES,
  VIDEO_TILE_RECOVERY_STEP_MS,
  DOWNLOAD_RESOLVE_BUDGET_MS,
} from '../shared/timeouts';
import {
  GENERATE_PROGRESS_TYPE,
  endGeneration,
  finalizeGenerateAgainstAbort,
  // finalizeBatchGenerateAgainstAbort handled in swBatchGenerate
  // generationAbortedError handled in generationAbort
  getGenerationFlight,
  getGenerationMediaIds,
  claimGenerationMediaCancellation,
  isGenerationAborted,
  markGenerationAborted,
  markGenerationTabLost,
  clearGenerationTabLost,
  throwIfGenerationAborted,
  trackGenerationMedia,
  trackGenerationStart,
  // untilGenerationAborted handled in generationAbort
  waitWhileNotAborted,
} from '../shared/generationAbort';
import {
  canSubmitGenerateWithComposerMode,
  canSubmitGenerateWithMediaBindings,
  canSubmitGenerateWithScalarSettings,
  composerChipMatchesRequestedModel,
  composerPromptMatchesExpected,
  expectedSubmittedPrompt,
  flowModelOptionMatchesRequested,
  isCostScalarField,
  preflightFailureCode,
  referenceMediaExactlyBound,
  shouldFailClosedOnMediaBindFailure,
  shouldFailClosedWhenDebuggerUnavailable,
  shouldToleratePreflightFailure,
  // truncateFlowPrompt used via expectedSubmittedPrompt
  type CostScalarField,
} from '../shared/generationPreflight';
import {
  mayFallbackFromBatch,
  resolveFlowCapabilityRoute,
} from '../adapters/google-flow/FlowCapabilityRouter';

// ─── Module: swConstants.ts ─────────────────────────────────────────────────
// Constants are imported from a dedicated module to keep this file focused.
import {
  REQUEST_TIMEOUT_MS,
  SYNC_WRITE_TIMEOUT_MS,
  DOWNLOAD_TIMEOUT_MS,
  // PROXY_FETCH_ALLOWED_HOSTS handled via handlers/proxyFetch
  // VIDEO_KINDS queried via isVideoKind
  isVideoKind,
} from './swConstants';

// ─── Module: swHelpers.ts ───────────────────────────────────────────────────
// Pure, stateless helpers extracted to keep this file focused and unit-testable.
import {
  bridgeError,
  projectIdFromUrl,
  flowProjectUrlForTab,
  isFlowUrl,
  isTargetProjectUrl,
  isUntrustedTabSender,
  focusTelemetryAction,
} from './swHelpers';

// ─── Module: swPayloadRouter.ts ─────────────────────────────────────────────
// Generation payload → endpoint/body routing extracted to keep this file focused.
import { endpointFor, buildRequestPayload } from './swPayloadRouter';
import {
  isMediaIdClaimed,
  markMediaIdClaimed,
  isVideoIdClaimed,
  markVideoIdClaimed,
} from './swClaimedMedia';
import {
  createFlowBatchGenerate,
  recordBatchDiagnostic,
  recordT2iBatchDiagnostic,
  toFlowBatchBridgeError,
  type T2iCollectionUiStage,
} from './swBatchGenerate';
import {
  FlowUiCollectionNetworkTracker,
  collectionPromptUsable,
  selectAttributedImageCollection,
} from './t2iCollectionAttribution';
// assertT2iCollectionRequest enforced inside t2iBatchDispatch / swBatchGenerate
import { createT2iBatchDispatch } from './t2iBatchDispatch';
import { verifyT2iProviderMembership } from './t2iProviderMembership';
import { runFlowBatchPageRpc } from './FlowBatchPageTransport';
import {
  FLOW_BATCH_RPC,
  buildFlowMediaRequest,
  buildFlowProjectMediaRequest,
  findFlowVideoAssetId,
  firstFlowBatchPayload,
  readFlowMediaUrls,
} from '../adapters/google-flow/batch/FlowBatchProtocol';
import {
  extractProviderProjectMediaIndex,
  parseProviderProjectMediaListing,
  type ProviderProjectMediaEntry,
} from '../ui/studio/providerProjectMedia';
import { flowSession, flowLibraryTabIds, isFlowGoogleOrigin } from './swSession';
// parseFlowCreditsBatchexecuteResponse used in accountAndProjects
import {
  batchRouteAllowed,
  noteBatchRouteUnavailable,
  rememberModelProof,
  hasFreshModelProof,
  clearModelProof,
} from './swPreflightCache';
import { watchFlowTab } from './swFlowTabWatchdog';
// sessionExpiryVerdict used in accountAndProjects
import { resolveExtendModelCommit } from '../shared/extendModelPolicy';
import {
  EXTEND_CHIP_TEXT_EXPRESSION,
  EXTEND_ENGAGE_EXPRESSION,
  FLOW_EXTEND_RPC,
  SCENE_BUILDER_TOAST_BUTTON_EXPRESSION,
  extendChipModelLabel,
  extendModeAllowsWrite,
  extendSubmitUsedWrongRpc,
  isExtendForwardPayload,
  isExtendRpcSubmitConfirmed,
} from './flowExtendMode';
import {
  FLOW_ASSET_PICKER_SEARCH_SELECTOR,
  FLOW_EXACT_TILE_READY_SRC,
  FLOW_FIND_ADD_TO_PROMPT_MENU_ITEM_SRC,
  FLOW_FIND_ANIMATE_MENU_ITEM_SRC,
  FLOW_FIND_TILE_MORE_BUTTON_SRC,
  FLOW_FRAME_PICKER_CONFIRM_EXACT_SRC,
  FLOW_FRAME_PICKER_RESOLVER_JS,
  FLOW_FRAME_PICKER_SELECT_EXACT_SRC,
  FLOW_SCROLL_GALLERY_STEP_SRC,
  FLOW_SCROLL_TILE_CLEAR_OF_COMPOSER_SRC,
  START_FRAME_BIND_ATTEMPTS,
  START_FRAME_BIND_VERIFY_TIMEOUT_MS,
  START_FRAME_TILE_READY_TIMEOUT_MS,
  pollUntil,
} from './flowStartFrameBind';

const EXTEND_ENGAGE_ATTEMPTS = 3;
import { extractAsbMediaPairs, extractBatchexecuteUuids, extractGeneratedMediaIds, extractVideoUrlMediaIds, isFlowGenerateRequest, isPromptCarryingBatchexecute } from './swGenerateResponseCapture';
import { FLOW_FRAME_BINDING_SRC } from './flowFrameBinding';
import { isAsbFingerprint, rememberVerifiedFrameFps, verifiedFrameFps } from './flowFrameFingerprints';
import { classifyFlowFailure, extractFlowErrorCode, formatFlowFailureMessage, planFlowFailureResponse } from './flowFailureClassifier';
import { flowGeneratePacer } from './flowGeneratePacer';

// At most one generate-response listener is ever live; a new submit replaces a
// listener left behind by a generation that threw before its wait loop.
let activeGenerateNetworkListener: ((source: chrome.debugger.Debuggee, method: string, params?: object) => void) | undefined;
const PROJECT_MEDIA_INDEX_CACHE_TTL_MS = 90_000;
let cachedProjectMediaBaseline: { projectId: string; at: number; entries: ProviderProjectMediaEntry[] } | null = null;

function rememberProjectMediaBaseline(
  projectId: string,
  refs: Array<NormalizedMediaRef | undefined>,
): void {
  if (!cachedProjectMediaBaseline || cachedProjectMediaBaseline.projectId !== projectId) return;
  const existing = new Set(cachedProjectMediaBaseline.entries.map((entry) => entry.mediaId.toLowerCase()));
  const nextEntries = [...cachedProjectMediaBaseline.entries];
  let added = false;
  for (const ref of refs) {
    if (!ref?.mediaId) continue;
    const key = ref.mediaId.toLowerCase();
    if (existing.has(key)) continue;
    existing.add(key);
    nextEntries.push({
      mediaId: ref.mediaId,
      mediaType: ref.type === 'VIDEO' ? 'VIDEO' : 'IMAGE',
      prompt: '',
      previewUrl: ref.previewUrl,
      thumbnailUrl: ref.previewUrl,
    });
    added = true;
  }
  if (added) {
    cachedProjectMediaBaseline = {
      projectId,
      at: Date.now(),
      entries: nextEntries,
    };
  }
}
import {
  SYNC_WRITE_TYPES,
  SYNC_RELAY_TYPES,
  SYNC_FOREGROUND_TYPES,
  isSyncRelayMessage,
} from './swSyncTypes';
import {
  FOCUS_TELEMETRY_REQUEST_TYPES,
  installFocusTelemetryListener,
  withProviderFocusTelemetry as withProviderFocusTelemetryImpl,
} from './swFocusTelemetry';
import {
  aisandboxFetch,
  fxApiGet,
  fxApiPost,
  providerError,
  recaptchaToken,
  type AiSandboxResponse,
} from './swProviderClient';

// Configure sidePanel to open automatically when clicking the extension icon
try {
  if (typeof chrome !== 'undefined' && chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }
} catch {}

// CDP debugger helpers (isDebuggerSessionError, debuggerSendCommand, ensureDebuggerAttached, cdpClickAt)
// live in ./handlers/cdpDebugger.ts.

// Session + Flow tab discovery live in swSession.ts (in-memory token only).
const ensureSession = () => flowSession.ensureSession();
const bearerHeaders = () => flowSession.bearerHeaders();
const findFlowTab = (expectedProjectId?: string) => flowSession.findFlowTab(expectedProjectId);
const ensureFlowContentScript = (tabId: number) => flowSession.ensureFlowContentScript(tabId);
const pingFlowTab = () => flowSession.pingFlowTab();
const broadcastCurrentFlow = () => flowSession.broadcastCurrentFlow();
const withProviderFocusTelemetry = <T>(
  action: string,
  requestId: string | undefined,
  sender: chrome.runtime.MessageSender,
  task: () => Promise<T>,
) => withProviderFocusTelemetryImpl(findFlowTab, action, requestId, sender, task);

installFocusTelemetryListener();

// Provider HTTP + reCAPTCHA: swProviderClient.ts
// BATCH_RPC generate/poll: swBatchGenerate.ts (wired after completeGenerate).

// Direct API generation path (uses verified aisandbox-pa.googleapis.com endpoints).
// If the backend returns 403 reCAPTCHA evaluation failed, this function throws
// CAPTCHA_REQUIRED so the user is prompted for legitimate security interaction.
async function generateApi(payload: GeneratePayload, requestId?: string): Promise<NormalizedMediaRef> {
  throwIfGenerationAborted(requestId);
  const token = await recaptchaToken(payload.projectId);
  throwIfGenerationAborted(requestId);
  const withToken = { ...payload, recaptchaToken: token } as GeneratePayload & { recaptchaToken: string };
  const body = buildRequestPayload(withToken);
  const json = await aisandboxFetch(endpointFor(payload), body) as Partial<AiSandboxResponse>;
  throwIfGenerationAborted(requestId);

  const media = json.media?.[0];
  if (!media?.name) throw bridgeError('MEDIA_FAILED', 'Provider returned no media id', false);
  emitGenerateProgress(requestId, media.name);
  const imageFife = media.image?.generatedImage?.fifeUrl;
  const previewUrl = imageFife
    ? (await resolveMediaUrl(media.name, 'IMAGE').catch(() => imageFife))
    : undefined;
  const isImageOutput = payload.kind === 't2i' || payload.kind === 'imageUpscale';
  return completeGenerate(requestId, {
    mediaId: media.name,
    type: isImageOutput ? 'IMAGE' : 'VIDEO',
    projectId: media.projectId ?? payload.projectId,
    workflowId: media.workflowId ?? json.workflows?.[0]?.name,
    previewUrl,
  }, payload.projectId);
}

function emitGenerateProgress(requestId: string | undefined, mediaId: string | undefined): void {
  if (!requestId || !mediaId) return;
  trackGenerationMedia(requestId, mediaId);
  try {
    void chrome.runtime.sendMessage({
      type: GENERATE_PROGRESS_TYPE,
      requestId,
      mediaId,
    });
  } catch {
    /* studio not listening */
  }
}

async function completeGenerate(
  requestId: string | undefined,
  result: NormalizedMediaRef,
  projectId: string,
): Promise<NormalizedMediaRef> {
  emitGenerateProgress(requestId, result.mediaId);
  return finalizeGenerateAgainstAbort(requestId, result, (mediaId) => handleCancel({ projectId, mediaId }));
}

const flowBatch = createFlowBatchGenerate({
  findFlowTab,
  recaptchaToken,
  completeGenerate,
  emitGenerateProgress,
  cancelMedia: (projectId, mediaId) => handleCancel({ projectId, mediaId }),
  recordT2iBatchDiagnostic,
  pacer: flowGeneratePacer,
});

// ---------------------------------------------------------------------------
// Media redirect resolution (content script uses page cookies — token never
// leaves the worker; only the resolved URL passes over the bridge once).
// ---------------------------------------------------------------------------

// After Google's labs.google/fx -> flow.google.com migration the old
// `media.getMediaUrlRedirect` endpoint returns 401 (SERVER_UNAUTHORIZED) for
// media created on the new domain, so it can no longer be used to download
// freshly generated assets. The Flow UI now serves every asset through a
// same-origin proxy at `https://flow.google.com/asb/<token>`: images expose it
// directly on their `[data-media-id]` element, and videos expose it on the
// `<video>` element once the tile has been played. We read that URL from the
// signed-in page (MAIN world, so page-owned state is visible) and hand it to
// chrome.downloads, which follows it with the site cookie jar. No token or
// cookie ever leaves the worker; only the resolved same-origin URL crosses the
// bridge once.
async function resolveMediaUrl(mediaId: string, mediaType?: 'IMAGE' | 'VIDEO', expectedProjectId?: string): Promise<string> {
  const tab = await findFlowTab(expectedProjectId);
  if (expectedProjectId && projectIdFromUrl(tab?.url ?? '') !== expectedProjectId) {
    throw bridgeError('PROJECT_MISMATCH', 'Media source recovery must stay in the exact Flow project.', false);
  }
  if (!tab || tab.id === undefined) throw bridgeError('NO_FLOW_TAB', 'No Google Flow tab is open.', false);
  // Videos: the signed CDN URL only materialises once Angular renders a
  // <video> in the editor, and the editor only opens in response to a genuine
  // pointer event — a synthetic element.click() is ignored by the Angular host,
  // and chrome.windows.update({focused}) does not reliably OS-foreground the
  // window when Chrome is occluded. We therefore drive the clip's own download
  // button with the DevTools Input domain over chrome.debugger (the same
  // trusted-click mechanism the generate path uses) and capture the signed URL
  // the app itself fetches.
  if (mediaType === 'VIDEO') {
    // Bound the trusted-click resolve loop on its own so it can never eat the
    // transfer budget below it (shared/timeouts.ts invariant).
    return timeoutable(
      resolveVideoUrlViaDebugger(tab.id, tab.url, mediaId),
      DOWNLOAD_RESOLVE_BUDGET_MS,
    );
  }
  // Images: read the same-origin /asb/ proxy URL that the [data-media-id] element already exposes.
  // Không giật active: true để người dùng giữ nguyên màn hình Studio Canvas
  const results = await timeoutable(
    chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      args: [mediaId, expectedProjectId ?? projectIdFromUrl(tab.url ?? '')],
      func: async (id: string, projectId?: string) => {
        const cleanProj = String(projectId || '').replace(/[^a-zA-Z0-9_-]/g, '');
        if (!cleanProj || !new RegExp(`^(?:/u/\\d+)?/project/${cleanProj}(?:/|$)`).test(location.pathname)) return { ok: false };
        const toAbsoluteUrl = (raw: string | null | undefined): string | null => {
          const trimmed = String(raw || '').trim();
          if (!trimmed) return null;
          try {
            return new URL(trimmed, location.href).href;
          } catch {
            return null;
          }
        };
        // Images: the [data-media-id] element (or its child img) already points at the asb proxy.
        const el = document.querySelector(`[data-media-id="${id}"]`);
        if (el) {
          const img = (el.tagName === 'IMG' ? el : el.querySelector('img')) as HTMLImageElement | null;
          const s = img ? toAbsoluteUrl(img.currentSrc || img.src || img.getAttribute('src')) : null;
          if (s) return { ok: true, url: s };
        }
        // A provider URL must identify this exact image, never a large neighbour.
        const editorImg = Array.from(document.querySelectorAll('img')).find((i) => {
          try {
            const url = new URL(i.currentSrc || i.src, location.href);
            return url.protocol === 'https:' && url.hostname === 'flow-content.google'
              && new RegExp(`^/image/${id}(?:=[a-z0-9_-]+)?$`, 'i').test(url.pathname);
          } catch { return false; }
        });
        if (editorImg) {
          const s = toAbsoluteUrl(editorImg.currentSrc || editorImg.src || editorImg.getAttribute('src'));
          if (s) return { ok: true, url: s };
        }

        return { ok: false, message: 'Could not find a same-origin /asb/ URL for this media on the Flow page.' };
      },
    }),
    DOWNLOAD_TIMEOUT_MS,
  );
  const reply = results?.[0]?.result as { ok?: boolean; url?: string; message?: string } | undefined;
  if (!reply?.ok || !reply.url) throw bridgeError('MEDIA_FAILED', reply?.message ?? 'Could not resolve media url', false);
  return reply.url as string;
}

// Google Flow is a provider tab, not the primary workspace. Automatic Studio
// operations must therefore never activate it or raise it above FlowGraph.
// `Emulation.setFocusEmulationEnabled` is enough to make background CDP input
// reachable without changing the user's active tab/window. If Google changes a
// control so that it genuinely requires foreground interaction, fail closed and
// ask for an explicit user action instead of silently stealing the screen.
async function ensureInputReachable(
  target: chrome.debugger.Debuggee,
): Promise<void> {
  // If the Google Flow tab is already visible in a focused window, it natively
  // accepts CDP input without faking focus or lifecycle state.
  if (target.tabId !== undefined && typeof chrome !== 'undefined' && chrome.tabs?.get) {
    try {
      const tab = await chrome.tabs.get(target.tabId);
      if (tab?.active) {
        const win = tab.windowId !== undefined && chrome.windows?.get
          ? await chrome.windows.get(tab.windowId).catch(() => undefined)
          : undefined;
        if (!win || win.focused) return;
      }
    } catch {
      /* fall through to background reachability */
    }
  }
  await chrome.debugger
    .sendCommand(target, 'Emulation.setFocusEmulationEnabled', { enabled: true })
    .catch(() => undefined);
  markFlowFocusEmulationEnabled(target.tabId);
}

async function ensureFlowProjectComposerReady(
  tab: chrome.tabs.Tab,
  projectId: string,
  // 45s: live 2026-10-31 01:10 a large gallery on a slow machine needed >20s to
  // remount the composer after a media-editor visit.
  timeoutMs = 45_000,
): Promise<chrome.tabs.Tab> {
  if (tab.id === undefined) throw bridgeError('NO_FLOW_TAB', 'No Google Flow tab is open.', false);
  const tabId = tab.id;
  const projectUrl = flowProjectUrlForTab(tab.url ?? '', projectId);
  let current = tab;

  // Media preview/download recovery temporarily visits /edit/<mediaId>. That
  // editor intentionally has no prompt composer. Before any UI-driven provider
  // operation, restore the project root in the same background tab and wait for
  // the real composer to mount; merely calling tabs.update() is not enough.
  if ((current.url ?? '').includes('/edit/')) {
    current = await chrome.tabs.update(tabId, { url: projectUrl });
  } else if ((current.url ?? '').includes('/scene/')) {
    current = await chrome.tabs.update(tabId, { url: projectUrl });
  }

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    current = await chrome.tabs.get(tabId);
    const liveProjectId = projectIdFromUrl(current.url ?? '');
    if (liveProjectId && liveProjectId !== projectId) {
      throw bridgeError(
        'PROJECT_MISMATCH',
        `Flow tab project ${liveProjectId} does not match generation project ${projectId}.`,
        false,
      );
    }
    if ((current.url ?? '').includes(`/project/${projectId}`) && !(current.url ?? '').includes('/edit/') && !(current.url ?? '').includes('/scene/')) {
      await dismissFlowOnboardingPopup(tabId);
      const ready = await chrome.scripting.executeScript({
        target: { tabId },
        func: () => {
          const blockingChangelog = Array.from(
            document.querySelectorAll<HTMLElement>('dialog[open], [role="dialog"], [aria-modal="true"]'),
          ).some((el) => {
            const rect = el.getBoundingClientRect();
            return rect.width > 0
              && rect.height > 0
              && Boolean(
                el.querySelector(
                  'iframe[src*="/flow/changelogs/"], iframe[title*="Nhật ký thay đổi" i], iframe[title*="Changelog" i]',
                ),
              );
          });
          if (blockingChangelog) return false;
          const editor = document.querySelector('[data-slate-editor="true"][contenteditable="true"]')
            || document.querySelector('.ProseMirror[contenteditable="true"]')
            || document.querySelector('[role="textbox"][contenteditable="true"]');
          const settings = document.querySelector('button.settings-trigger-button')
            || Array.from(document.querySelectorAll('button')).find((button) => {
              const aria = (button.getAttribute('aria-label') || '').toLowerCase();
              return button.getAttribute('aria-haspopup') === 'menu'
                && (aria.includes('settings') || aria.includes('cài đặt') || /video|image/i.test(button.textContent || ''));
            });
          return Boolean(editor && settings);
        },
      }).then((results) => Boolean(results?.[0]?.result)).catch(() => false);
      if (ready) return current;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw bridgeError(
    'UI_NOT_READY',
    'Google Flow project composer did not become ready after leaving the media editor.',
    true,
  );
}

async function tryResolveVideoOnGalleryViaDebugger(params: {
  tabId: number;
  target: chrome.debugger.Debuggee;
  projectId: string;
  mediaId: string;
  downloadToDisk: boolean;
  captureForStitch: boolean;
  upscaleResolution?: '270p' | '720p' | '1080p' | '4K';
  evalOnPage: <T = unknown>(expression: string) => Promise<T | undefined>;
  clickAt: (x: number, y: number) => Promise<void>;
}): Promise<string | undefined> {
  const {
    tabId, target, projectId, mediaId,
    downloadToDisk, captureForStitch, upscaleResolution,
    evalOnPage, clickAt,
  } = params;
  const initialPath = (await evalOnPage<string>('location.pathname')) ?? '';
  if (!initialPath.includes('/project/' + projectId) || initialPath.includes('/edit/')) {
    console.info('[FlowGraph][GALLERY_RESOLVE]', JSON.stringify({ mediaId, captureForStitch, stage: 'not-on-gallery' }));
    return undefined;
  }

  let entries: ProviderProjectMediaEntry[] = [];
  try {
    const rpcRes = await timeoutable(runFlowBatchPageRpc({
      tabId,
      rpcId: FLOW_BATCH_RPC.PROJECT_MEDIA,
      fReq: buildFlowProjectMediaRequest(projectId),
      maxText: 12_000_000,
    }), 6_000);
    const rpcPayload = firstFlowBatchPayload(rpcRes.text, FLOW_BATCH_RPC.PROJECT_MEDIA);
    entries = extractProviderProjectMediaIndex(rpcPayload, projectId);
  } catch {
    console.info('[FlowGraph][GALLERY_RESOLVE]', JSON.stringify({ mediaId, captureForStitch, stage: 'rpc-error' }));
    return undefined;
  }

  const normalizedId = mediaId.toLowerCase();
  const targetEntry = entries.find((e) => e.mediaType === 'VIDEO' && e.mediaId === normalizedId);
  const fp = asbFingerprint(targetEntry?.thumbnailUrl ?? '');
  if (!fp) {
    console.info('[FlowGraph][GALLERY_RESOLVE]', JSON.stringify({ mediaId, captureForStitch, stage: 'missing-fp' }));
    return undefined;
  }

  const sameFpVideos = entries.filter(
    (e) => e.mediaType === 'VIDEO' && asbFingerprint(e.thumbnailUrl ?? '') === fp,
  );
  if (sameFpVideos.length !== 1) {
    console.info('[FlowGraph][GALLERY_RESOLVE]', JSON.stringify({ mediaId, captureForStitch, stage: 'ambiguous-fp' }));
    return undefined;
  }

  let tileCenter: { x: number; y: number } | null = null;
  for (let probe = 0; probe < 4; probe += 1) {
    const tileCenterRes = await chrome.scripting.executeScript({
      target: { tabId }, world: 'MAIN', args: [projectId, fp],
      func: (pid: string, targetFp: string) => {
        if (!location.pathname.includes('/project/' + pid) || location.pathname.includes('/edit/')) return null;
        const re = /\/asb\/([A-Za-z0-9_-]{20,})(?:[=?&#/]|$)/;
        const matches = Array.from(document.querySelectorAll('flow-video-tile')).filter((tile) => {
          const img = tile.querySelector('img');
          const src = img?.currentSrc || img?.getAttribute('src') || '';
          return src.match(re)?.[1] === targetFp;
        });
        if (matches.length !== 1) return null;
        const tile = matches[0];
        tile.scrollIntoView?.({ block: 'center', inline: 'center' });
        const r = tile.getBoundingClientRect();
        if (r.width < 10 || r.height < 10) return null;
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      },
    }).catch(() => undefined);
    tileCenter = tileCenterRes?.[0]?.result ?? null;
    if (tileCenter) break;
    if (probe < 3) await new Promise((r) => setTimeout(r, 500));
  }
  if (!tileCenter) {
    console.info('[FlowGraph][GALLERY_RESOLVE]', JSON.stringify({ mediaId, captureForStitch, stage: 'tile-not-found' }));
    return undefined;
  }

  await debuggerSendCommand(target, 'Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: tileCenter.x, y: tileCenter.y,
  }).catch(() => undefined);
  await new Promise((r) => setTimeout(r, 350));

  const actionPointRes = await chrome.scripting.executeScript({
    target: { tabId }, world: 'MAIN', args: [projectId, fp],
    func: (pid: string, targetFp: string) => {
      if (!location.pathname.includes('/project/' + pid) || location.pathname.includes('/edit/')) return null;
      const re = /\/asb\/([A-Za-z0-9_-]{20,})(?:[=?&#/]|$)/;
      const matches = Array.from(document.querySelectorAll('flow-video-tile')).filter((tile) => {
        const img = tile.querySelector('img');
        const src = img?.currentSrc || img?.getAttribute('src') || '';
        return src.match(re)?.[1] === targetFp;
      });
      if (matches.length !== 1) return null;
      const tile = matches[0];
      const buttons = Array.from(tile.querySelectorAll('button')).filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 2 && r.height > 2 && !b.disabled;
      });
      const iconText = (b: HTMLButtonElement) =>
        (b.querySelector('mat-icon,i,.google-symbols,.material-icons,.material-symbols-outlined')?.textContent || '').trim();
      const pick = buttons.find((b) => /^(Download media|Tải nội dung nghe nhìn xuống|Download|Tải xuống)$/i.test((b.getAttribute('aria-label') || '').trim()))
        || buttons.find((b) => iconText(b) === 'download')
        || buttons.find((b) =>
          iconText(b) === 'more_vert'
          || /Khác|More options|Tuỳ chọn khác|Tùy chọn khác|\bMore\b/i.test((b.innerText || '') + ' ' + (b.getAttribute('aria-label') || '')));
      if (!pick) return null;
      const r = pick.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    },
  }).catch(() => undefined);
  const actionPoint = actionPointRes?.[0]?.result ?? null;
  if (!actionPoint) {
    console.info('[FlowGraph][GALLERY_RESOLVE]', JSON.stringify({ mediaId, captureForStitch, stage: 'action-button-missing' }));
    return undefined;
  }

  let galleryHookInstalled = false;
  let gallerySignedUrl = '';
  const downloadsBefore = downloadToDisk || captureForStitch
    ? new Set((await chrome.downloads.search({ limit: 50, orderBy: ['-startTime'] })).map((item) => item.id))
    : new Set<number>();

  const isGallerySignedVideo = (url: string): boolean =>
    /\/video\/[0-9a-f-]{20,}\?/i.test(url) && !/\.gif/i.test(url);

  const onGalleryDebuggerEvent = (
    source: chrome.debugger.Debuggee,
    method: string,
    params?: object,
  ): void => {
    if (captureForStitch || gallerySignedUrl || source.tabId !== tabId || method !== 'Network.requestWillBeSent') return;
    const url = (params as { request?: { url?: string } } | undefined)?.request?.url ?? '';
    if (isGallerySignedVideo(url)) gallerySignedUrl = url;
  };
  chrome.debugger.onEvent.addListener(onGalleryDebuggerEvent);

  const onGalleryPausedCopy = (
    source: chrome.debugger.Debuggee,
    method: string,
    params?: object,
  ): void => {
    if (captureForStitch || downloadToDisk || source.tabId !== tabId || method !== 'Fetch.requestPaused') return;
    const p = params as { requestId?: string; request?: { url?: string } } | undefined;
    const reqId = p?.requestId;
    if (!reqId) return;
    const url = p?.request?.url ?? '';
    if (isGallerySignedVideo(url)) gallerySignedUrl = url;
    void chrome.debugger
      .sendCommand(target, 'Fetch.failRequest', { requestId: reqId, errorReason: 'Aborted' })
      .catch(() => undefined);
  };
  chrome.debugger.onEvent.addListener(onGalleryPausedCopy);

  const onGallerySuppressedDownload = (item: chrome.downloads.DownloadItem): void => {
    if (!captureForStitch || downloadToDisk) return;
    if ((item.url || '').startsWith('blob:https://flow.google.com/') && !downloadsBefore.has(item.id)) {
      void chrome.downloads.cancel(item.id).catch(() => undefined);
      void chrome.downloads.erase({ id: item.id }).catch(() => undefined);
    }
  };
  if (captureForStitch && !downloadToDisk && chrome.downloads?.onCreated) {
    chrome.downloads.onCreated.addListener(onGallerySuppressedDownload);
  }

  let galleryCaptureFailed = false;
  const checkGalleryUiDownload = async (): Promise<string | undefined> => {
    if (!downloadToDisk && !captureForStitch) return undefined;
    if (captureForStitch) {
      const result = await chrome.scripting.executeScript({
        target: { tabId }, world: 'MAIN', args: [projectId],
        func: async (pid: string) => {
          type CaptureState = { pid: string; blobs: Blob[]; pending: Promise<void>[] };
          const state = (window as typeof window & { __fgGalleryStitchCapture?: CaptureState }).__fgGalleryStitchCapture;
          if (!state || state.pid !== pid || !location.pathname.includes('/project/' + pid) || location.pathname.includes('/edit/')) {
            return { error: 'Gallery context changed during video capture' };
          }
          if (!state.blobs.length) {
            if (state.pending.length) {
              await Promise.race([Promise.allSettled(state.pending), new Promise((resolve) => setTimeout(resolve, 250))]);
            }
            if (!state.blobs.length) return { pending: true };
          }
          const valid: Array<{ blob: Blob; buffer: Uint8Array }> = [];
          for (const blob of state.blobs) {
            if (blob.size < 1_000 || blob.size > 128 * 1024 * 1024) continue;
            const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
            if (header.length < 12 || header[4] !== 0x66 || header[5] !== 0x74
              || header[6] !== 0x79 || header[7] !== 0x70) continue;
            valid.push({ blob, buffer: new Uint8Array(await blob.arrayBuffer()) });
          }
          const unique: typeof valid = [];
          for (const candidate of valid) {
            if (!unique.some((existing) => existing.buffer.byteLength === candidate.buffer.byteLength
              && existing.buffer.every((b, i) => b === candidate.buffer[i]))) {
              unique.push(candidate);
            }
          }
          if (!unique.length) return { pending: true };
          if (unique.length !== 1) return { error: 'Ambiguous MP4 Blob count in gallery capture' };
          const { blob, buffer } = unique[0];
          const chunks: string[] = [];
          for (let start = 0; start < buffer.length; start += 32_768) {
            chunks.push(String.fromCharCode(...buffer.subarray(start, start + 32_768)));
          }
          return { base64: btoa(chunks.join('')), bytes: blob.size };
        },
      }).catch(() => undefined);
      const captured = result?.[0]?.result;
      if (captured?.error) {
        galleryCaptureFailed = true;
        return undefined;
      }
      if (captured?.pending) return undefined;
      if (!captured?.base64 || !captured.bytes) return undefined;
      return 'data:video/mp4;base64,' + captured.base64;
    }
    const fresh = (await chrome.downloads.search({ limit: 50, orderBy: ['-startTime'] }))
      .filter((item) => !downloadsBefore.has(item.id)
        && (item.url || '').startsWith('blob:https://flow.google.com/')
        && item.mime === 'video/mp4');
    if (fresh.length > 1) {
      galleryCaptureFailed = true;
      return undefined;
    }
    if (fresh.length !== 1) return undefined;
    const item = fresh[0];
    if (item?.state === 'interrupted') {
      galleryCaptureFailed = true;
      return undefined;
    }
    return item?.state === 'complete' ? 'download-id:' + item.id : undefined;
  };

  const hasVisibleMenu = async (): Promise<boolean> => {
    const res = await chrome.scripting.executeScript({
      target: { tabId }, world: 'MAIN',
      func: () => Array.from(document.querySelectorAll('mat-menu-item,[role="menuitem"]')).some((x) => {
        const r = x.getBoundingClientRect();
        return r.width > 2 && r.height > 2;
      }),
    }).catch(() => undefined);
    return res?.[0]?.result === true;
  };

  const hasResolutionMenuItem = async (): Promise<boolean> => {
    const res = await chrome.scripting.executeScript({
      target: { tabId }, world: 'MAIN',
      func: () => Array.from(document.querySelectorAll('mat-menu-item,[role="menuitem"]')).some((x) => {
        const r = x.getBoundingClientRect();
        return r.width > 2 && r.height > 2 && /\b(?:720p|1080p|4k)\b/i.test(x.textContent || '');
      }),
    }).catch(() => undefined);
    return res?.[0]?.result === true;
  };

  const closeOpenMenus = async (): Promise<void> => {
    await chrome.scripting.executeScript({
      target: { tabId }, world: 'MAIN',
      func: () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); },
    }).catch(() => undefined);
  };

  try {
    if (captureForStitch) {
      galleryHookInstalled = await installStitchBlobCaptureHook(tabId, '__fgGalleryStitchCapture', 'gallery', projectId);
      if (!galleryHookInstalled) {
        console.info('[FlowGraph][GALLERY_RESOLVE]', JSON.stringify({ mediaId, captureForStitch, stage: 'capture-hook-failed' }));
        return undefined;
      }
    }
    if (!downloadToDisk && !captureForStitch) {
      await debuggerSendCommand(target, 'Network.enable').catch(() => {});
      await chrome.debugger
        .sendCommand(target, 'Fetch.enable', {
          patterns: [{ urlPattern: 'https://flow-content.google/video/*', requestStage: 'Request' }],
        })
        .catch(() => {});
    }

    await clickAt(actionPoint.x, actionPoint.y);
    await new Promise((r) => setTimeout(r, 500));

    if (!(await hasVisibleMenu())) {
      await chrome.scripting.executeScript({
        target: { tabId }, world: 'MAIN', args: [projectId, fp],
        func: (pid: string, targetFp: string) => {
          if (!location.pathname.includes('/project/' + pid) || location.pathname.includes('/edit/')) return false;
          const re = /\/asb\/([A-Za-z0-9_-]{20,})(?:[=?&#/]|$)/;
          const matches = Array.from(document.querySelectorAll('flow-video-tile')).filter((tile) => {
            const img = tile.querySelector('img');
            const src = img?.currentSrc || img?.getAttribute('src') || '';
            return src.match(re)?.[1] === targetFp;
          });
          if (matches.length !== 1) return false;
          const tile = matches[0];
          const buttons = Array.from(tile.querySelectorAll('button')).filter((b) => {
            const r = b.getBoundingClientRect();
            return r.width > 2 && r.height > 2 && !b.disabled;
          });
          const iconText = (b: HTMLButtonElement) =>
            (b.querySelector('mat-icon,i,.google-symbols,.material-icons,.material-symbols-outlined')?.textContent || '').trim();
          const pick = buttons.find((b) => /^(Download media|Tải nội dung nghe nhìn xuống|Download|Tải xuống)$/i.test((b.getAttribute('aria-label') || '').trim()))
            || buttons.find((b) => iconText(b) === 'download')
            || buttons.find((b) =>
              iconText(b) === 'more_vert'
              || /Khác|More options|Tuỳ chọn khác|Tùy chọn khác|\bMore\b/i.test((b.innerText || '') + ' ' + (b.getAttribute('aria-label') || '')));
          if (!pick) return false;
          pick.click();
          return true;
        },
      }).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 500));
    }

    // Advance through Download submenu when opened from tile's more_vert menu.
    for (let hop = 0; hop < 2; hop += 1) {
      const submenuRes = await chrome.scripting.executeScript({
        target: { tabId }, world: 'MAIN',
        func: () => {
          const items = Array.from(document.querySelectorAll('mat-menu-item,[role="menuitem"]')).filter((x) => {
            const r = x.getBoundingClientRect();
            return r.width > 2 && r.height > 2 && !x.hasAttribute('disabled') && x.getAttribute('aria-disabled') !== 'true';
          });
          if (items.some((x) => /\b(?:720p|1080p|4k)\b/i.test(x.textContent || ''))) {
            return { alreadyHasResolution: true };
          }
          const dl = items.find((x) =>
            (x.querySelector('mat-icon,i,.google-symbols,.material-icons,.material-symbols-outlined')?.textContent || '').trim() === 'download'
            || /\b(download|tải xuống)\b|tải nội dung nghe nhìn xuống/i.test((x.textContent || '').normalize('NFC')),
          );
          if (!dl) return null;
          const r = dl.getBoundingClientRect();
          return { alreadyHasResolution: false, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
        },
      }).catch(() => undefined);
      const step = submenuRes?.[0]?.result as { alreadyHasResolution?: boolean; x?: number; y?: number } | null | undefined;
      if (!step || step.alreadyHasResolution || step.x === undefined || step.y === undefined) break;

      await debuggerSendCommand(target, 'Input.dispatchMouseEvent', {
        type: 'mouseMoved', x: step.x, y: step.y,
      }).catch(() => undefined);
      await clickAt(step.x, step.y);
      await new Promise((r) => setTimeout(r, 450));

      if (!(await hasResolutionMenuItem())) {
        await chrome.scripting.executeScript({
          target: { tabId }, world: 'MAIN',
          func: () => {
            const items = Array.from(document.querySelectorAll<HTMLElement>('mat-menu-item,[role="menuitem"]')).filter((x) => {
              const r = x.getBoundingClientRect();
              return r.width > 2 && r.height > 2 && !x.hasAttribute('disabled') && x.getAttribute('aria-disabled') !== 'true';
            });
            const dl = items.find((x) =>
              (x.querySelector('mat-icon,i,.google-symbols,.material-icons,.material-symbols-outlined')?.textContent || '').trim() === 'download'
              || /\b(download|tải xuống)\b|tải nội dung nghe nhìn xuống/i.test((x.textContent || '').normalize('NFC')),
            );
            if (!dl) return false;
            dl.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
            dl.click();
            return true;
          },
        }).catch(() => undefined);
        await new Promise((r) => setTimeout(r, 450));
      }
    }

    if (captureForStitch) {
      const label = upscaleResolution ?? '720p';
      const expectUpscale = upscaleResolution === '1080p' || upscaleResolution === '4K';
      const chosen = await chrome.scripting.executeScript({
        target: { tabId }, world: 'MAIN', args: [projectId, label, expectUpscale],
        func: (pid: string, targetLabel: string, upscale: boolean) => {
          if (!location.pathname.includes('/project/' + pid) || location.pathname.includes('/edit/')) return false;
          const escaped = targetLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const labelRe = new RegExp('\\b' + escaped + '\\b', 'i');
          const matches = Array.from(document.querySelectorAll<HTMLElement>('mat-menu-item, [role="menuitem"]')).filter((x) => {
            const r = x.getBoundingClientRect();
            const txt = (x.innerText || x.textContent || '').trim();
            return r.width > 2 && r.height > 2
              && labelRe.test(txt)
              && (upscale
                ? /Upscaled|Nâng cấp|Đã tăng độ phân giải/i.test(txt)
                : (/Original size|Kích thước gốc/i.test(txt) || !/Upscaled|Nâng cấp|Đã tăng độ phân giải|GIF/i.test(txt)))
              && !x.hasAttribute('disabled')
              && x.getAttribute('aria-disabled') !== 'true';
          });
          if (matches.length !== 1) return false;
          matches[0].click();
          return true;
        },
      }).catch(() => undefined);
      if (chosen?.[0]?.result !== true) {
        await closeOpenMenus();
        console.info('[FlowGraph][GALLERY_RESOLVE]', JSON.stringify({ mediaId, captureForStitch, stage: 'resolution-missing' }));
        return undefined;
      }
      for (let k = 0; k < 280 && !gallerySignedUrl && !galleryCaptureFailed; k += 1) {
        await new Promise((r) => setTimeout(r, 160));
        gallerySignedUrl = (await checkGalleryUiDownload()) ?? gallerySignedUrl;
      }
      const stage = gallerySignedUrl ? 'ok' : (galleryCaptureFailed ? 'capture-aborted' : 'capture-timeout');
      console.info('[FlowGraph][GALLERY_RESOLVE]', JSON.stringify({ mediaId, captureForStitch, stage }));
      if (!gallerySignedUrl && !galleryCaptureFailed && (upscaleResolution === '1080p' || upscaleResolution === '4K')) {
        throw bridgeError('MEDIA_FAILED', 'Flow gallery upscale timed out after action click; refusing duplicate upscale trigger.', false);
      }
      return gallerySignedUrl || undefined;
    }

    if (upscaleResolution && upscaleResolution !== '720p') {
      await closeOpenMenus();
      console.info('[FlowGraph][GALLERY_RESOLVE]', JSON.stringify({ mediaId, captureForStitch, stage: 'resolution-unsupported-on-gallery' }));
      return undefined;
    }

    const resItemRes = await chrome.scripting.executeScript({
      target: { tabId }, world: 'MAIN', args: [projectId],
      func: (pid: string) => {
        if (!location.pathname.includes('/project/' + pid) || location.pathname.includes('/edit/')) return null;
        const items = Array.from(document.querySelectorAll('mat-menu-item,[role="menuitem"]')).filter((x) => {
          const r = x.getBoundingClientRect();
          return r.width > 2 && r.height > 2 && !x.hasAttribute('disabled') && x.getAttribute('aria-disabled') !== 'true';
        });
        const matches = items.filter((x) => /\b720p\b/i.test(x.textContent || '') && !/gif/i.test(x.textContent || ''));
        if (matches.length !== 1) return null;
        const r = matches[0].getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      },
    }).catch(() => undefined);
    const resItem = resItemRes?.[0]?.result ?? null;
    if (!resItem) {
      await closeOpenMenus();
      console.info('[FlowGraph][GALLERY_RESOLVE]', JSON.stringify({ mediaId, captureForStitch, stage: 'resolution-missing' }));
      return undefined;
    }
    await clickAt(resItem.x, resItem.y);
    await new Promise((r) => setTimeout(r, 250));
    if (await hasVisibleMenu()) {
      await chrome.scripting.executeScript({
        target: { tabId }, world: 'MAIN', args: [projectId],
        func: (pid: string) => {
          if (!location.pathname.includes('/project/' + pid) || location.pathname.includes('/edit/')) return false;
          const items = Array.from(document.querySelectorAll<HTMLElement>('mat-menu-item,[role="menuitem"]')).filter((x) => {
            const r = x.getBoundingClientRect();
            return r.width > 2 && r.height > 2 && !x.hasAttribute('disabled') && x.getAttribute('aria-disabled') !== 'true';
          });
          const matches = items.filter((x) => /\b720p\b/i.test(x.textContent || '') && !/gif/i.test(x.textContent || ''));
          if (matches.length !== 1) return false;
          matches[0].click();
          return true;
        },
      }).catch(() => undefined);
    }
    for (let k = 0; k < 35 && !gallerySignedUrl && !galleryCaptureFailed; k += 1) {
      await new Promise((r) => setTimeout(r, 160));
      gallerySignedUrl = (await checkGalleryUiDownload()) ?? gallerySignedUrl;
    }
    console.info('[FlowGraph][GALLERY_RESOLVE]', JSON.stringify({ mediaId, captureForStitch, stage: gallerySignedUrl ? 'ok' : (galleryCaptureFailed ? 'capture-aborted' : 'capture-timeout') }));
    return gallerySignedUrl || undefined;
  } finally {
    chrome.debugger.onEvent.removeListener(onGalleryDebuggerEvent);
    chrome.debugger.onEvent.removeListener(onGalleryPausedCopy);
    if (captureForStitch && !downloadToDisk && chrome.downloads?.onCreated) {
      chrome.downloads.onCreated.removeListener(onGallerySuppressedDownload);
    }
    if (!downloadToDisk && !captureForStitch) {
      await debuggerSendCommand(target, 'Fetch.disable').catch(() => {});
      await debuggerSendCommand(target, 'Network.disable').catch(() => {});
    }
    if (galleryHookInstalled) {
      await cleanupStitchBlobCaptureHook(tabId, '__fgGalleryStitchCapture');
    }
  }
}
// Open a flow-video-tile in the editor with a real pointer click and read the
// signed CDN <video> src that embeds the mediaId. Reuses an already-attached
// debugger (e.g. while generate is in flight) and only detaches if it attached
// here, so it is safe to call from inside the generate CDP session.
// A single Flow project tab hosts all editor/CDP operations. Concurrent
// preview recovery and Stitch source reads must not navigate the same tab or
// detach its debugger during another active source read. Serialize only media
// URL/capture resolutions; generation remains on its own existing gate.
const flowVideoResolveQueue = new VideoResolveQueue();
let deferredGalleryReturnTimer: ReturnType<typeof setTimeout> | undefined;

function clearDeferredGalleryReturn(): void {
  if (deferredGalleryReturnTimer !== undefined) {
    clearTimeout(deferredGalleryReturnTimer);
    deferredGalleryReturnTimer = undefined;
  }
}

function scheduleDeferredGalleryReturn(tabId: number, projectUrl: string): void {
  clearDeferredGalleryReturn();
  deferredGalleryReturnTimer = setTimeout(() => {
    deferredGalleryReturnTimer = undefined;
    if (flowVideoResolveQueue.pendingCount() > 0) return;
    void flowVideoResolveQueue.enqueue(async () => {
      const releaseUi = await generationUiMutex.acquire();
      try {
        const current = await chrome.tabs.get(tabId).catch(() => undefined);
        if (!current || !(current.url || '').includes('/edit/')) return;
        const pid = projectIdFromUrl(projectUrl);
        if (pid) {
          await ensureFlowProjectComposerReady(current, pid, 20_000).catch(() => undefined);
        } else {
          await chrome.tabs.update(tabId, { url: projectUrl }).catch(() => undefined);
        }
      } finally {
        releaseUi();
      }
    }, { priority: 2, deadlineMs: Date.now() + 20_000 }).catch(() => undefined);
  }, 15_000);
}

interface ResolveVideoOptions {
  priority?: number;
  deadlineMs?: number;
  keepOnEditor?: boolean;
}

async function resolveVideoUrlViaDebugger(
  tabId: number,
  galleryUrl: string | undefined,
  mediaId: string,
  downloadToDisk = false,
  captureForStitch = false,
  upscaleResolution?: '270p' | '720p' | '1080p' | '4K',
  options?: ResolveVideoOptions,
): Promise<string> {
  return flowVideoResolveQueue.enqueue(async () => {
    const releaseUi = await generationUiMutex.acquire();
    try {
      return await resolveVideoUrlViaDebuggerExclusive(
        tabId, galleryUrl, mediaId, downloadToDisk, captureForStitch, upscaleResolution, options?.keepOnEditor === true,
      );
    } finally {
      releaseUi();
    }
  }, { priority: options?.priority ?? 0, deadlineMs: options?.deadlineMs });
}

async function resolveVideoUrlViaDebuggerExclusive(
  tabId: number,
  galleryUrl: string | undefined,
  mediaId: string,
  downloadToDisk = false,
  captureForStitch = false,
  upscaleResolution?: '270p' | '720p' | '1080p' | '4K',
  keepOnEditor = false,
): Promise<string> {
  clearDeferredGalleryReturn();
  const target: chrome.debugger.Debuggee = { tabId };
  let attachedHere = false;
  // Resolve video URL: KHÔNG giật active: true sang tab Flow để người dùng giữ nguyên màn hình Studio
  let projectUrl = '';
  let resolvedCleanly = false;
  let editorHookInstalled = false;
  try {
    await chrome.debugger.attach(target, '1.3');
    attachedHere = true;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (!/already attached/i.test(msg)) {
      throw bridgeError('MEDIA_FAILED', `Could not attach debugger to resolve video: ${msg}`, false);
    }
  }
  try {
    await ensureInputReachable(target);
    const evalOnPage = async <T = unknown>(expression: string): Promise<T | undefined> => {
      try {
        const res = (await debuggerSendCommand(target, 'Runtime.evaluate', {
          expression,
          returnByValue: true,
          awaitPromise: true,
        })) as { result?: { value?: T } } | undefined;
        return res?.result?.value;
      } catch {
        return undefined;
      }
    };
    const clickAt = (x: number, y: number): Promise<void> => cdpClickAt(target, x, y);
    // Live probing on flow.google.com (2026-09-05) proved two things that break
    // any mediaId-in-the-URL strategy:
    //   1. The /edit/<mediaId> page renders ZERO <video> elements until the clip
    //      is actually played, so reading a <video> src never resolves.
    //   2. The signed CDN object id is NOT the clip mediaId — e.g. media
    //      8c4a2b72-… downloads as flow-content.google/video/3d18515b-…. So we
    //      cannot match the mediaId inside the URL at all.
    // The only reliable, non-fakeable source of the signed URL is the app's own
    // download action: the clip tile exposes a `download` button that opens a
    // resolution menu ("720p Kích thước gốc" = the real generated MP4). We drive
    // that genuine pointer interaction over the debugger and capture the exact
    // request the app fires. We never forge activation or bypass security.
    const exactProjectId = projectIdFromUrl(galleryUrl ?? '');
    if (!exactProjectId || !/^[0-9a-f-]{36}$/i.test(mediaId)) {
      throw bridgeError('PROJECT_MISMATCH', 'Cannot resolve video from an unknown Flow project or media ID.', false);
    }
    // Construct /edit only from the verified project root. Never append it to
    // a stale /404 or an existing editor route.
    projectUrl = flowProjectUrlForTab(galleryUrl ?? '', exactProjectId);
    const editUrl = `${projectUrl}/edit/${mediaId}`;
    const currentPath = (await evalOnPage<string>('location.pathname')) ?? '';
    if (!currentPath.includes('/edit/')) {
      const galleryResolved = await tryResolveVideoOnGalleryViaDebugger({
        tabId, target, projectId: exactProjectId, mediaId, downloadToDisk, captureForStitch, upscaleResolution, evalOnPage, clickAt,
      }).catch((err) => {
        if (err && typeof err === 'object' && 'retryable' in err && (err as { retryable?: boolean }).retryable === false) {
          throw err;
        }
        return undefined;
      });
      if (galleryResolved) {
        resolvedCleanly = true;
        return galleryResolved;
      }
    }
    // The download button only exists once Angular has rendered the clip tile in
    // this editor, so wait for the real element instead of a fixed sleep.
    // Lưu ý: Nút download nằm ở thanh action bar của trang /edit/ (hoặc trong menu
    // overflow `more_vert` của flow-editor-header khi cửa sổ Flow hẹp).
    const downloadBtnXY = async (): Promise<EditorDownloadControlPoint | null> => {
      const res = await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        args: [mediaId, captureForStitch],
        func: findEditorDownloadControl,
      }).catch(() => undefined);
      return res?.[0]?.result ?? null;
    };
    const waitForButton = async (ms: number) => {
      const deadline = Date.now() + ms;
      for (;;) {
        const found = await downloadBtnXY();
        if (found) return found;
        if (Date.now() > deadline) return null;
        await new Promise((r) => setTimeout(r, 500));
      }
    };
    const here = await evalOnPage<string>('location.href');
    if (editUrl && !(here || '').includes(`/edit/${mediaId}`)) {
      if (captureForStitch) {
        // Navigate the actual browser tab, then wait for the committed editor
        // instead of trusting a possibly stale debugger navigation response.
        await chrome.tabs.update(tabId, { url: editUrl });
      } else {
        await debuggerSendCommand(target, 'Page.navigate', { url: editUrl }).catch(() => {});
      }
      await waitForButton(20_000);
    }

    if (captureForStitch && !(await waitForButton(20_000))) {
      throw bridgeError('UI_NOT_READY', 'Exact media-editor Download media control was not ready.', false);
    }

    // Stitch only: hold the exact MP4 Blob before Flow revokes its blob: URL
    // immediately after download. This temporary hook is scoped to /edit/<id>
    // and is always restored in finally (including errors/abort).
    if (captureForStitch) {
      editorHookInstalled = await installStitchBlobCaptureHook(tabId, '__fgStitchCapture', 'editor', mediaId);
      if (!editorHookInstalled) {
        throw bridgeError('MEDIA_FAILED', 'Cannot install exact-video capture in the requested Flow editor.', false);
      }
    }

    let signedUrl = '';
    const downloadsBefore = downloadToDisk || captureForStitch
      ? new Set((await chrome.downloads.search({ limit: 50, orderBy: ['-startTime'] })).map((item) => item.id))
      : new Set<number>();
    const checkExactUiDownload = async (): Promise<string | undefined> => {
      if (!downloadToDisk && !captureForStitch) return undefined;
      if (captureForStitch) {
        // The exact /edit/<mediaId> page already exposed its MP4 as a Blob to
        // URL.createObjectURL. Chrome's downloads history is an asynchronous,
        // global side channel: its receipt can appear after the object URL was
        // revoked or be confused with another tab's download. Read the captured
        // Blob directly from that exact editor and return only verified bytes.
        const result = await chrome.scripting.executeScript({
          target: { tabId }, world: 'MAIN', args: [mediaId],
          func: async (id: string) => {
            type CaptureState = { id: string; blobs: Blob[]; pending: Promise<void>[] };
            const state = (window as typeof window & { __fgStitchCapture?: CaptureState }).__fgStitchCapture;
            if (!state || state.id !== id || !location.pathname.endsWith('/edit/' + id)) {
              return { error: 'Exact editor identity changed during video capture' };
            }
            if (!state.blobs.length) {
              if (state.pending.length) await Promise.race([
                Promise.allSettled(state.pending), new Promise(resolve => setTimeout(resolve, 250)),
              ]);
              if (!state.blobs.length) return { pending: true };
            }
            const valid: Array<{ blob: Blob; buffer: Uint8Array }> = [];
            for (const blob of state.blobs) {
              if (blob.size < 1_000 || blob.size > 128 * 1024 * 1024) continue;
              const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
              if (header.length < 12 || header[4] !== 0x66 || header[5] !== 0x74
                || header[6] !== 0x79 || header[7] !== 0x70) continue;
              valid.push({ blob, buffer: new Uint8Array(await blob.arrayBuffer()) });
            }
            // Deduplicate capture of the SAME MP4 via createObjectURL and anchor.
            const unique: typeof valid = [];
            for (const candidate of valid) {
              if (!unique.some(existing => existing.buffer.byteLength === candidate.buffer.byteLength
                && existing.buffer.every((b, i) => b === candidate.buffer[i]))) {
                unique.push(candidate);
              }
            }
            if (!unique.length) return { pending: true };
            if (unique.length !== 1) return { error: 'Ambiguous MP4 Blob count in exact editor' };
            const { blob, buffer } = unique[0];
            const chunks: string[] = [];
            for (let start = 0; start < buffer.length; start += 32_768) {
              chunks.push(String.fromCharCode(...buffer.subarray(start, start + 32_768)));
            }
            return { base64: btoa(chunks.join('')), bytes: blob.size };
          },
        });
        const captured = result?.[0]?.result;
        if (captured?.error) throw bridgeError('MEDIA_FAILED', captured.error, false);
        if (captured?.pending) return undefined;
        if (!captured?.base64 || !captured.bytes) return undefined;
        return 'data:video/mp4;base64,' + captured.base64;
      }
      // Ordinary user download: verify an exact new browser download receipt.
      const fresh = (await chrome.downloads.search({ limit: 50, orderBy: ['-startTime'] }))
        .filter(item => !downloadsBefore.has(item.id)
          && (item.url || '').startsWith('blob:https://flow.google.com/')
          && item.mime === 'video/mp4');
      if (fresh.length > 1) {
        throw bridgeError('MEDIA_FAILED', 'Several Flow downloads appeared during exact video recovery; refusing ambiguous attribution.', false);
      }
      const item = fresh[0];
      if (item?.state === 'interrupted') throw bridgeError('MEDIA_FAILED', 'Exact Flow video download was interrupted.', false);
      return item?.state === 'complete' ? 'download-id:' + item.id : undefined;
    };
    // Video only — the same asset id also appears under /image/ for the poster.
    const isSignedVideo = (url: string): boolean =>
      /\/video\/[0-9a-f-]{20,}\?/i.test(url) && !/\.gif/i.test(url);
    const onDebuggerEvent = (
      source: chrome.debugger.Debuggee,
      method: string,
      params?: object,
    ): void => {
      if (captureForStitch || signedUrl || source.tabId !== tabId || method !== 'Network.requestWillBeSent') return;
      const url = (params as { request?: { url?: string } } | undefined)?.request?.url ?? '';
      if (isSignedVideo(url)) signedUrl = url;
    };
    chrome.debugger.onEvent.addListener(onDebuggerEvent);
    // Picking a resolution makes the app fetch the signed CDN URL and save it as
    // its own blob download. We only want the URL — the real artifact is written
    // by downloadMedia() once this returns — so pause that one request and abort
    // it. Cancelling after the fact proved useless: an 8 MB clip finishes before
    // onCreated is delivered, and leaving a duplicate in the user's Downloads on
    // every run is not acceptable. The pattern is scoped to the video asset host,
    // so nothing else the user is downloading can be touched.
    const pausedCopy = (
      source: chrome.debugger.Debuggee,
      method: string,
      params?: object,
    ): void => {
      if (captureForStitch || source.tabId !== tabId || method !== 'Fetch.requestPaused') return;
      const p = params as { requestId?: string; request?: { url?: string } } | undefined;
      const requestId = p?.requestId;
      if (!requestId) return;
      // Read the URL off the paused request itself: under interception this is the
      // authoritative signal, and it removes any ordering race with the Network
      // domain. Then abort so the app never writes its own copy.
      const url = p?.request?.url ?? '';
      if (isSignedVideo(url)) signedUrl = url;
      void chrome.debugger
        .sendCommand(target, 'Fetch.failRequest', { requestId, errorReason: 'Aborted' })
        .catch(() => undefined);
    };
    chrome.debugger.onEvent.addListener(pausedCopy);
    const onEditorSuppressedDownload = (item: chrome.downloads.DownloadItem): void => {
      if (!captureForStitch || downloadToDisk) return;
      if ((item.url || '').startsWith('blob:https://flow.google.com/') && !downloadsBefore.has(item.id)) {
        void chrome.downloads.cancel(item.id).catch(() => undefined);
        void chrome.downloads.erase({ id: item.id }).catch(() => undefined);
      }
    };
    if (captureForStitch && !downloadToDisk && chrome.downloads?.onCreated) {
      chrome.downloads.onCreated.addListener(onEditorSuppressedDownload);
    }
    const captureTrace: string[] = [];
    try {
      if (!downloadToDisk && !captureForStitch) {
        await debuggerSendCommand(target, 'Network.enable').catch(() => {});
        await chrome.debugger
          .sendCommand(target, 'Fetch.enable', {
            patterns: [{ urlPattern: 'https://flow-content.google/video/*', requestStage: 'Request' }],
          })
          .catch(() => {});
      }
      const openMenuAndPick = async (): Promise<boolean> => {
        const exactPath = await evalOnPage<string>('location.pathname');
        if (!exactPath?.endsWith('/edit/' + mediaId)) {
          captureTrace.push('wrong-editor-route');
          return false;
        }
        const btn = await downloadBtnXY();
        if (!btn) { captureTrace.push('download-button-missing'); return false; }
        captureTrace.push('header-btn:' + btn.mode);
        await clickAt(btn.x, btn.y);
        await new Promise((r) => setTimeout(r, 900));
        if (captureForStitch) {
          // A background pointer dispatch may not open the menu. Check for
          // actual visible menu items, then use one route-bound DOM click.
          const opened = await evalOnPage<boolean>("Array.from(document.querySelectorAll('[role=menuitem]')).some(x=>{const r=x.getBoundingClientRect();return r.width>2&&r.height>2})");
          if (!opened) {
            const fallback = await chrome.scripting.executeScript({
              target: { tabId },
              world: 'MAIN',
              args: [mediaId],
              func: clickEditorDownloadControl,
            }).catch(() => undefined);
            captureTrace.push('open-dom:' + String(fallback?.[0]?.result ?? 'null'));
            await new Promise((r) => setTimeout(r, 600));
          }
          // This provider version exposes a specific 720p Original size option
          // either directly under flow-editor-header Download media or nested
          // under flow-editor-header More options -> Download media on narrow
          // side-by-side windows. Never pick an unrelated menu action.
          const label = upscaleResolution ?? '720p';
          const expectUpscale = upscaleResolution === '1080p' || upscaleResolution === '4K';
          const probeResolution = async (): Promise<ResolutionMenuProbe> => {
            const res = await chrome.scripting.executeScript({
              target: { tabId },
              world: 'MAIN',
              args: [mediaId, label, expectUpscale],
              func: findEditorResolutionMenuItem,
            }).catch(() => undefined);
            return res?.[0]?.result ?? null;
          };
          const probeSubmenu = async () => {
            const res = await chrome.scripting.executeScript({
              target: { tabId },
              world: 'MAIN',
              args: [mediaId],
              func: findEditorDownloadSubmenuItem,
            }).catch(() => undefined);
            return res?.[0]?.result ?? null;
          };
          let item: ResolutionMenuProbe = await probeResolution();
          if (!item) {
            // If the header overflow menu opened (narrow viewport), expand its
            // exact Download media submenu via pointer hover, falling back to
            // a single route-bound DOM click if hover did not mount level 2.
            let submenu: { x: number; y: number } | null = null;
            for (let tries = 0; tries < 6 && !item && !submenu; tries += 1) {
              submenu = await probeSubmenu();
              if (submenu) break;
              item = await probeResolution();
              if (item) break;
              await new Promise((resolve) => setTimeout(resolve, 250));
            }
            if (!item && submenu) {
              captureTrace.push('submenu-hover');
              await debuggerSendCommand(target, 'Input.dispatchMouseEvent', {
                type: 'mouseMoved',
                x: submenu.x,
                y: submenu.y,
              }).catch(() => undefined);
              for (let tries = 0; tries < 6 && !item; tries += 1) {
                await new Promise((resolve) => setTimeout(resolve, 250));
                item = await probeResolution();
              }
              if (!item) {
                const subClicked = await chrome.scripting.executeScript({
                  target: { tabId },
                  world: 'MAIN',
                  args: [mediaId],
                  func: clickEditorDownloadSubmenuItem,
                }).catch(() => undefined);
                captureTrace.push('submenu-click:' + String(subClicked?.[0]?.result === true));
              }
            }
          }
          for (let tries = 0; tries < 10 && !item; tries += 1) {
            item = await probeResolution();
            if (item) break;
            await new Promise((resolve) => setTimeout(resolve, 250));
          }
          if (item && 'disabled' in item && item.disabled) {
            throw bridgeError('USER_ACTION_REQUIRED', 'Flow video upscale resolution is unavailable for this account.', false);
          }
          if (!item || !('x' in item)) {
            captureTrace.push(label + '-download-option-missing');
            return false;
          }
          // Select the single exact action in MAIN, rather than using potentially
          // stale coordinates after a React menu reflow. No Generate action.
          const chosen = await chrome.scripting.executeScript({
            target: { tabId },
            world: 'MAIN',
            args: [mediaId, label, expectUpscale],
            func: clickEditorResolutionMenuItem,
          }).catch(() => undefined);
          if (chosen?.[0]?.result !== true) { captureTrace.push('exact-menu-selection-failed'); return false; }
          captureTrace.push(label + '-download-dom-clicked');
          await new Promise((resolve) => setTimeout(resolve, 1200));
          // Never click twice after an accepted action; observe the receipt only.
          captureTrace.push('post-action:awaiting-blob');
          return true;
        }
        // New Flow hides Download under More > Download > original 720p.
        // Never pick the first non-GIF item: that can be Share/Delete/Upscale.
        for (let stage = 0; stage < 3; stage += 1) {
          const item = await evalOnPage<{ x: number; y: number; original: boolean } | null>(
            `(()=>{const its=[...document.querySelectorAll('mat-menu-item,[role="menuitem"]')].filter(x=>{const r=x.getBoundingClientRect();return r.width>2&&r.height>2&&!x.disabled&&x.getAttribute('aria-disabled')!=='true'});const original=its.find(x=>/\\b720p\\b/i.test(x.textContent||'')&&!/gif/i.test(x.textContent||''));const pick=original||its.find(x=>(x.querySelector('mat-icon,i,.google-symbols,.material-icons,.material-symbols-outlined')?.textContent||'').trim()==='download'||/\\b(download|tải xuống)\\b|tải nội dung nghe nhìn xuống/i.test((x.textContent||'').normalize('NFC')));if(!pick)return null;const r=pick.getBoundingClientRect();return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),original:!!original}})()`,
          );
          if (!item) return false;
          await clickAt(item.x, item.y);
          if (item.original) return true;
          await new Promise((r) => setTimeout(r, 400));
        }
        return false;
      };
      // A real 1080p upsample takes multiple seconds AFTER the click.
      // Re-clicking while its toast says 'Downloading your video…' starts
      // overlapping downloads and makes exact Blob attribution impossible.
      const maxAttempts = captureForStitch ? 1 : 3;
      for (let attempt = 0; attempt < maxAttempts && !signedUrl; attempt += 1) {
        const accepted = await openMenuAndPick();
        if (!accepted && captureForStitch) break;
        const maxPolls = captureForStitch ? 550 : 35;
        for (let k = 0; k < maxPolls && !signedUrl; k += 1) {
          await new Promise((r) => setTimeout(r, 160));
          signedUrl = (await checkExactUiDownload()) ?? signedUrl;
        }
        if (!signedUrl && editUrl && !captureForStitch) {
          // The menu can close without firing (stale overlay); reload the editor.
          await debuggerSendCommand(target, 'Page.navigate', { url: editUrl }).catch(() => {});
          await waitForButton(15_000);
        }
      }
    } finally {
      chrome.debugger.onEvent.removeListener(onDebuggerEvent);
      chrome.debugger.onEvent.removeListener(pausedCopy);
      if (captureForStitch && !downloadToDisk && chrome.downloads?.onCreated) {
        chrome.downloads.onCreated.removeListener(onEditorSuppressedDownload);
      }
      await debuggerSendCommand(target, 'Fetch.disable').catch(() => {});
      await debuggerSendCommand(target, 'Network.disable').catch(() => {});
    }
    if (signedUrl) {
      resolvedCleanly = true;
      return signedUrl;
    }
    const recentDownloads = captureForStitch
      ? (await chrome.downloads.search({ limit: 6, orderBy: ['-startTime'] }))
        .map((item) => ({
          fresh: !downloadsBefore.has(item.id),
          state: item.state,
          flowBlob: (item.url || '').startsWith('blob:https://flow.google.com/'),
        }))
      : [];
    throw bridgeError('MEDIA_FAILED', captureForStitch
      ? 'Exact clip capture did not get an accessible Flow blob: ' + JSON.stringify(recentDownloads) + ' menu:' + captureTrace.join('|')
      : downloadToDisk
        ? 'Flow did not complete the exact 720p video download.'
        : 'Could not resolve a signed video URL for this media on the Flow page.', false);
  } finally {
    if (editorHookInstalled) {
      await cleanupStitchBlobCaptureHook(tabId, '__fgStitchCapture');
    }
    if (attachedHere) {
      try {
        await chrome.debugger.detach(target);
      } catch {
        // best-effort
      }
    }
    // Hand the tab back to the project gallery. Leaving it on /edit/<mediaId>
    // strands the next run: the editor has no composer, so the content script
    // reports uiVerified=false and preflight blocks Generate with
    // NO_UI_COUNTERPART (observed live after the download unit test).
    if (projectUrl) {
      if (keepOnEditor && resolvedCleanly) {
        scheduleDeferredGalleryReturn(tabId, projectUrl);
      } else {
        try {
          const current = await chrome.tabs.get(tabId);
          const projectId = projectIdFromUrl(projectUrl);
          if (projectId) {
            await ensureFlowProjectComposerReady(current, projectId, 20_000);
          } else if ((current.url || '').includes('/edit/')) {
            await chrome.tabs.update(tabId, { url: projectUrl });
          }
        } catch {
          // best-effort: never fail media resolution because of provider cleanup;
          // the next UI-driven generation performs the same readiness check again.
        }
      }
    }
  }
}

async function resolveRedirectSafe(
  mediaId: string,
  mediaType?: 'IMAGE' | 'VIDEO',
  expectedProjectId?: string,
): Promise<string> {
  try {
    return await resolveMediaUrl(mediaId, mediaType, expectedProjectId);
  } catch {
    return '';
  }
}

// Media download + account/credits/projects handlers live in ./handlers/.
configureMediaDownloadDeps({
  findFlowTab,
  resolveVideoUrlViaDebugger,
  resolveMediaUrl,
  flowBatch,
});
const activeGenerationRequestIds = new Set<string>();
function hasActiveGenerationFlights(): boolean {
  return generationAdmissionGate.isBusy() || activeGenerationRequestIds.size > 0;
}

configureAccountAndProjectDeps({
  findFlowTab,
  ensureSession,
  bearerHeaders,
  clearSession: () => flowSession.clearSession(),
  setActiveProjectId: (id) => { flowSession.activeProjectId = id; },
  flowLibraryTabIds,
  fxApiGet,
  fxApiPost,
  bridgeError,
  providerError,
  dismissFlowOnboardingPopup,
  hasActiveGenerations: () => hasActiveGenerationFlights(),
});

type T2VPhase = 'pickerOnly' | 'all' | 'verify';
async function ensureT2VComposerClean(tab: chrome.tabs.Tab, projectId: string, phase: T2VPhase): Promise<void> {
  if (tab.id === undefined || projectIdFromUrl(tab.url ?? '') !== projectId)
    throw bridgeError('PROJECT_MISMATCH','T2V cleanup project mismatch',false);
  const reply = await timeoutable(chrome.tabs.sendMessage(tab.id, {
    type: 'FLOWGRAPH_INTERNAL_CLEAN_T2V_COMPOSER',projectId,phase,
  }),20_000) as {ok?:boolean;code?:string;message?:string;pickerOpen?:boolean;frameCount?:number;
    chipCount?:number;referenceCount?:number;unknownCount?:number};
  if (!reply?.ok) throw bridgeError(reply?.code ?? 'PREFLIGHT_FAILED',reply?.message ?? 'T2V cleanup failed',false);
  if (reply.pickerOpen !== false) throw bridgeError('PREFLIGHT_FAILED','T2V picker still open',false);
  if (phase !== 'pickerOnly' && [reply.frameCount,reply.chipCount,reply.referenceCount,reply.unknownCount]
    .some(value=>value!==0)) throw bridgeError('PREFLIGHT_FAILED','Lingering media in T2V Composer',false);
}

async function syncAndVerifyBeforeGenerate(
  tab: chrome.tabs.Tab,
  payload: GeneratePayload & { requestId?: string },
  explicitRequestId?: string,
  options?: { deferPromptToCdp?: boolean },
): Promise<{ limitations: string[]; assertScalarReadyToSubmit: () => Promise<void> }> {
  const requestId = explicitRequestId ?? payload.requestId;
  if (requestId) throwIfGenerationAborted(requestId);
  if (tab.id === undefined) throw bridgeError('NO_FLOW_TAB', 'No Google Flow tab is open.', false);
  const tabProjectId = projectIdFromUrl(tab.url ?? '');
  if (!tabProjectId || tabProjectId !== payload.projectId) {
    throw bridgeError(
      'PROJECT_MISMATCH',
      `Flow tab project ${tabProjectId ?? 'none'} does not match generation project ${payload.projectId}.`,
      false,
    );
  }

  if (payload.kind === 't2v' && (payload.startImage?.mediaId || payload.endImage?.mediaId
    || payload.videoInput?.mediaId || payload.imageRefs?.length))
    throw bridgeError('INVALID_INPUT','Pure T2V cannot contain media references',false);

  type PreflightWrite = { field: string; type: string; value: unknown; optional?: boolean };
  const modeWrite: PreflightWrite = {
    field: 'mode',
    type: 'FLOWGRAPH_SYNC_SET_MODE',
    value: isVideoKind(payload.kind) ? 'VIDEO' : 'IMAGE',
  };
  const settingWrites: PreflightWrite[] = [];
  if (payload.modelLabel) settingWrites.push({ field: 'model', type: 'FLOWGRAPH_SYNC_SET_MODEL', value: payload.modelLabel });
  // Extend/Edit runs operate in Flow's /edit/<mediaId> editor. There, aspect ratio
  // and output resolution are INHERITED from the source clip: neither has an
  // independent writable control, and the collapsed editor chip never exposes
  // their values (it only shows e.g. "8 giây"). Preflighting them made the scalar
  // verifier fail closed with "did not verify aspectRatio/targetResolution before
  // Generate" even though both were correct. Drop these two from preflight AND from
  // the submit-time scalar gate for editor runs. Duration still verifies (the chip
  // shows it), and fail-closed verification is unchanged for the main composer
  // where the user can actually set these.
  const editorInheritsScalars = Boolean(payload.videoInput?.mediaId);
  const aspectRatio = editorInheritsScalars
    ? undefined
    : payload.aspectRatio?.match(/\b\d{1,2}:\d{1,2}\b/)?.[0];
  if (aspectRatio) settingWrites.push({ field: 'aspectRatio', type: 'FLOWGRAPH_SYNC_SET_ASPECT_RATIO', value: aspectRatio });
  if (payload.durationSeconds !== undefined && Number.isFinite(payload.durationSeconds)) {
    settingWrites.push({ field: 'durationSeconds', type: 'FLOWGRAPH_SYNC_SET_DURATION', value: payload.durationSeconds });
  }
  if (payload.batchCount !== undefined && Number.isFinite(payload.batchCount) && payload.batchCount >= 1) {
    settingWrites.push({ field: 'batchCount', type: 'FLOWGRAPH_SYNC_SET_BATCH', value: String(Math.min(4, Math.floor(payload.batchCount))) });
  }
    // Explicit video resolution cannot be dropped on the main composer. Non-p values
    // fail closed in the writer unless the live composer has no variable counterpart
    // (NO_UI_COUNTERPART). In the Extend/Edit editor resolution is inherited, so skip it.
    const targetResolution = editorInheritsScalars ? undefined : payload.targetResolution;
    if (targetResolution && isVideoKind(payload.kind)) {
      settingWrites.push({ field: 'targetResolution', type: 'FLOWGRAPH_SYNC_SET_RESOLUTION', value: targetResolution });
    }
  if (payload.seed !== undefined && Number.isInteger(payload.seed)) {
    settingWrites.push({ field: 'seed', type: 'FLOWGRAPH_SYNC_SET_SEED', value: payload.seed });
  }
  // Extend Forward: once Flow is in "Mở rộng" mode the extension model and clip
  // length are fixed by Flow and the composer has no Settings trigger; writing
  // model/duration/batch/seed there either no-ops or knocks Flow out of extend
  // mode (live 2026-10-31: the run then submitted a new T2V clip via YhhmEf).
  const extendForward = isExtendForwardPayload(payload);
  if (extendForward) {
    for (let index = settingWrites.length - 1; index >= 0; index -= 1) {
      if (!extendModeAllowsWrite(settingWrites[index].field)) settingWrites.splice(index, 1);
    }
  }
  const promptWrite: PreflightWrite | undefined = payload.prompt === undefined
    ? undefined
    : { field: 'prompt', type: 'FLOWGRAPH_SYNC_SET_PROMPT', value: expectedSubmittedPrompt(payload.prompt) };

  const limitations: string[] = [];
  const scalarVerified: Partial<Record<CostScalarField, boolean>> = {};
  const scalarFixedByModel: Partial<Record<CostScalarField, boolean>> = {};
  const requestedScalars = extendForward ? {} : {
    aspectRatio,
    durationSeconds: payload.durationSeconds !== undefined && Number.isFinite(payload.durationSeconds)
      ? payload.durationSeconds
      : undefined,
    batchCount: payload.batchCount !== undefined && Number.isFinite(payload.batchCount) && payload.batchCount >= 1
      ? Math.min(4, Math.floor(payload.batchCount))
      : undefined,
    targetResolution: targetResolution && isVideoKind(payload.kind)
      ? targetResolution
      : undefined,
    seed: payload.seed !== undefined && Number.isInteger(payload.seed) ? payload.seed : undefined,
  };
  const applyWrites = async (writes: PreflightWrite[]): Promise<void> => {
    for (const write of writes) {
      if (requestId) throwIfGenerationAborted(requestId);
      const syncId = `preflight-${write.field}-${crypto.randomUUID()}`;
      const startedAt = Date.now();
      if (write.type === 'FLOWGRAPH_SYNC_SET_MODEL') {
        await bindRealtimeModelCached(tab, String(write.value ?? ''), { kind: payload.kind });
        console.info(`[FlowGraph Sync] ${write.field} PREFLIGHT SUCCESS ${Date.now() - startedAt}ms`, {
          syncId,
          projectId: payload.projectId,
        });
        continue;
      }
      let reply: { ok?: boolean; code?: string; message?: string } | undefined;
      if (write.type === 'FLOWGRAPH_SYNC_SET_DURATION') {
        try {
          await bindRealtimeDuration(tab, write.value);
          reply = { ok: true };
        } catch (err) {
          const norm = normalizeError(err);
          reply = { ok: false, code: norm.code, message: norm.message };
        }
      } else if (write.type === 'FLOWGRAPH_SYNC_SET_ASPECT_RATIO' && isFlowDebuggerSessionOwned(tab.id)) {
        try {
          await bindRealtimeAspectRatio(tab, write.value);
          reply = { ok: true };
        } catch (err) {
          const norm = normalizeError(err);
          reply = { ok: false, code: norm.code, message: norm.message };
        }
      } else if (write.type === 'FLOWGRAPH_SYNC_SET_BATCH' && isFlowDebuggerSessionOwned(tab.id)) {
        try {
          await bindRealtimeBatch(tab, write.value);
          reply = { ok: true };
        } catch (err) {
          const norm = normalizeError(err);
          reply = { ok: false, code: norm.code, message: norm.message };
        }
      } else {
        reply = await timeoutable(
          chrome.tabs.sendMessage(tab.id as number, {
            type: write.type,
            requestId: `sw:${syncId}`,
            payload: {
              syncId,
              source: 'FLOWGRAPH',
              projectId: payload.projectId,
              value: write.value,
              sequence: startedAt,
              originEventId: syncId,
            },
          }),
          SYNC_WRITE_TIMEOUT_MS,
        ).catch(() => undefined) as { ok?: boolean; code?: string; message?: string } | undefined;
      }
      if (reply?.ok) {
        if (isCostScalarField(write.field)) scalarVerified[write.field] = true;
        console.info(`[FlowGraph Sync] ${write.field} PREFLIGHT SUCCESS ${Date.now() - startedAt}ms`, {
          syncId,
          projectId: payload.projectId,
        });
        continue;
      }
      if (shouldToleratePreflightFailure(write, reply)) {
        if (isCostScalarField(write.field) && reply?.code === 'NO_UI_COUNTERPART') {
          scalarFixedByModel[write.field] = true;
        }
        limitations.push(write.field);
        console.info(`[FlowGraph Sync] ${write.field} PREFLIGHT tolerated fallback ${Date.now() - startedAt}ms`, {
          syncId,
          projectId: payload.projectId,
          reply,
        });
        continue;
      }
      throw bridgeError(
        preflightFailureCode(write, reply),
        reply?.message ?? `Google Flow did not verify ${write.field} before Generate.`,
        false,
      );
    }
  };

  // Mode must exist before media controls can be inspected. Set it one way
  // only: the physical CDP binder is idempotent when the mode is already correct
  // and fail-closed when the provider stayed on the old mode. The former
  // content-script write in front of it was not authoritative and only doubled
  // the work.
  if (requestId) throwIfGenerationAborted(requestId);
  await bindRealtimeMode(tab, modeWrite.value);
  const pureT2i = payload.kind === 't2i' && !(payload.imageRefs && payload.imageRefs.length > 0);
  if (payload.kind === 't2v' || pureT2i) {
    if (requestId) throwIfGenerationAborted(requestId);
    let alreadyClean = false;
    try {
      await ensureT2VComposerClean(tab, payload.projectId, 'verify');
      alreadyClean = true;
    } catch {
      alreadyClean = false;
    }
    if (!alreadyClean) {
      if (requestId) throwIfGenerationAborted(requestId);
      await ensureT2VComposerClean(tab, payload.projectId, 'pickerOnly');
      if (requestId) throwIfGenerationAborted(requestId);
      await clearRealtimeFrameBindings(tab, ['startImage', 'endImage']);
      if (requestId) throwIfGenerationAborted(requestId);
      await ensureT2VComposerClean(tab, payload.projectId, 'all');
    }
  } else if (payload.kind === 'i2v') {
    if (requestId) throwIfGenerationAborted(requestId);
    await clearRealtimeFrameBindings(tab, ['endImage']);
  }
  if (payload.startImage?.mediaId) {
    const startedAt = Date.now();
    try {
      // Bounded self-heal: a second full bind attempt (Escape closes any stray
      // menu first) before the binding is considered failed.
      for (let attempt = 1; ; attempt += 1) {
        if (requestId) throwIfGenerationAborted(requestId);
        try {
          await bindRealtimeStartImage(tab, payload.startImage.mediaId);
          break;
        } catch (bindErr) {
          if (requestId) throwIfGenerationAborted(requestId);
          if (attempt >= START_FRAME_BIND_ATTEMPTS) throw bindErr;
          console.info('[FlowGraph Sync] startImage bind retry', { attempt, error: String((bindErr as Error)?.message ?? bindErr) });
        }
      }
      console.info(`[FlowGraph Sync] startImage PREFLIGHT SUCCESS ${Date.now() - startedAt}ms`, {
        projectId: payload.projectId,
      });
    } catch (err) {
      if (requestId) throwIfGenerationAborted(requestId);
      if (shouldFailClosedOnMediaBindFailure(payload.kind, 'startImage')) throw err;
      console.warn('[FlowGraph Sync] startImage preflight warning, proceeding with generation:', err);
    }
  }
  if (payload.endImage?.mediaId) {
    if (requestId) throwIfGenerationAborted(requestId);
    const startedAt = Date.now();
    await bindRealtimeEndImage(tab, payload.endImage.mediaId);
    console.info(`[FlowGraph Sync] endImage PREFLIGHT SUCCESS ${Date.now() - startedAt}ms`, {
      projectId: payload.projectId,
    });
  }
  if (payload.kind !== 'imageUpscale' && payload.imageRefs && payload.imageRefs.length > 0) {
    if (requestId) throwIfGenerationAborted(requestId);
    const startedAt = Date.now();
    await bindRealtimeReferenceMedia(tab, payload.imageRefs.map((r) => ({ mediaId: r.mediaId })));
    // bindRealtimeReferenceMedia may reload the project route to hydrate /asb/
    // thumbnails for a freshly generated upstream image; re-confirm modality
    // (fast no-op when unchanged) so scalar/model writes apply to the right mode.
    if (requestId) throwIfGenerationAborted(requestId);
    await bindRealtimeMode(tab, modeWrite.value);
    console.info(`[FlowGraph Sync] referenceMedia PREFLIGHT SUCCESS ${Date.now() - startedAt}ms`, {
      projectId: payload.projectId,
      count: payload.imageRefs.length,
    });
  }
  if (payload.videoInput?.mediaId) {
    if (requestId) throwIfGenerationAborted(requestId);
    const startedAt = Date.now();
    await bindRealtimeVideoInput(tab, payload.videoInput.mediaId, payload.mode);
    console.info(`[FlowGraph Sync] videoInput PREFLIGHT SUCCESS ${Date.now() - startedAt}ms`, {
      projectId: payload.projectId,
      mediaId: payload.videoInput.mediaId,
    });
  }
  if (requestId) throwIfGenerationAborted(requestId);
  await applyWrites(settingWrites);
  if (payload.kind === 't2v' || pureT2i) {
    if (requestId) throwIfGenerationAborted(requestId);
    let alreadyClean = false;
    try {
      await ensureT2VComposerClean(tab, payload.projectId, 'verify');
      alreadyClean = true;
    } catch {
      alreadyClean = false;
    }
    if (!alreadyClean) {
      if (requestId) throwIfGenerationAborted(requestId);
      await ensureT2VComposerClean(tab, payload.projectId, 'pickerOnly');
      if (requestId) throwIfGenerationAborted(requestId);
      await clearRealtimeFrameBindings(tab, ['startImage', 'endImage']);
      if (requestId) throwIfGenerationAborted(requestId);
      await ensureT2VComposerClean(tab, payload.projectId, 'all');
    }
  }
  const deferPromptToCdp = options?.deferPromptToCdp ?? isFlowDebuggerSessionOwned(tab.id);
  if (promptWrite && !deferPromptToCdp) {
    if (requestId) throwIfGenerationAborted(requestId);
    await applyWrites([promptWrite]);
  }
  const assertScalarReadyToSubmit = async () => {
    if (requestId) throwIfGenerationAborted(requestId);
    // Read-back before Generate: the content-script writers compare the live
    // composer value first and only click when it differs, so this re-applies
    // only mismatches. The model is verified separately (and exactly) by
    // assertModelReadyToSubmit, so it is not switched a second time here.
    await applyWrites(
      settingWrites.filter((write) => write.type !== 'FLOWGRAPH_SYNC_SET_MODEL')
        .filter((write) => !(isCostScalarField(write.field) && scalarFixedByModel[write.field])),
    );
    if (!canSubmitGenerateWithScalarSettings({
      requested: requestedScalars,
      verified: scalarVerified,
      fixedByModel: scalarFixedByModel,
    })) {
      throw bridgeError(
        'INVALID_INPUT',
        'Requested generation settings were not verified on the Flow composer. Generation aborted.',
        false,
      );
    }
  };
  return { limitations, assertScalarReadyToSubmit };
}

async function generateImageUpscaleViaFlowUi(
  tab: chrome.tabs.Tab,
  payload: GeneratePayload,
  requestId?: string,
): Promise<NormalizedMediaRef> {
  const { imageMenuAction, selectImageUpscaleFromEditor, verifyUpscaleRaster, decodeImageFile, sameEditorUrl } = await import('./flowImageUpscaleUi');
  const tabId = tab.id;
  if (tabId === undefined) throw bridgeError('NO_FLOW_TAB', 'No Google Flow tab is open.', false);
  const mediaId = payload.imageRefs?.[0]?.mediaId || (payload as { mediaId?: string }).mediaId;
  if (!mediaId) throw bridgeError('INVALID_INPUT', 'imageUpscale requires an image mediaId', false);
  const configured = payload.targetResolution;
  if (!['2K', '4K', 'UPSAMPLE_IMAGE_RESOLUTION_2K', 'UPSAMPLE_IMAGE_RESOLUTION_4K'].includes(configured || '')) {
    throw bridgeError('INVALID_INPUT', 'An exact supported image upscale resolution is required.', false);
  }
  const targetResolution = configured === 'UPSAMPLE_IMAGE_RESOLUTION_4K' || configured === '4K' ? '4K' : '2K';
  const projectUrl = flowProjectUrlForTab(tab.url ?? '', payload.projectId);
  const editorUrl = `${projectUrl}/edit/${mediaId}`;
  // Fail before any provider action while download provenance is unverified.
  const target: chrome.debugger.Debuggee = { tabId };
  let attachedHere = false;
  let imageHookInstalled = false;
  try {
    try {
      await chrome.debugger.attach(target, '1.3');
      attachedHere = true;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (!/already attached/i.test(msg)) throw bridgeError('UI_NOT_READY', `Could not attach debugger for image upscale: ${msg}`, true);
    }
    await ensureInputReachable(target);
    const evaluate = async <T = unknown>(expression: string): Promise<T | undefined> => {
      const res = (await debuggerSendCommand(target, 'Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      })) as { result?: { value?: T }; exceptionDetails?: { text?: string; exception?: { description?: string } } } | undefined;
      if (res?.exceptionDetails) {
        throw bridgeError('UI_NOT_READY',
          'Flow editor script failed: ' + (res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'unknown runtime error').slice(0, 320),
          false);
      }
      return res?.result?.value;
    };
    const waitFor = async <T>(fn: () => Promise<T | undefined>, predicate: (value: T | undefined) => boolean, ms: number): Promise<T | undefined> => {
      const deadline = Date.now() + ms;
      for (;;) {
        throwIfGenerationAborted(requestId);
        const value = await fn();
        throwIfGenerationAborted(requestId);
        if (predicate(value)) return value;
        if (Date.now() > deadline) return value;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    };
    const escape = async (): Promise<void> => {
      await debuggerSendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => {});
      await debuggerSendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => {});
    };

    throwIfGenerationAborted(requestId);
    const projectPathname = new URL(projectUrl).pathname.replace(/\/$/, '');
    let activeEditorUrl = editorUrl;
    const isActiveEditorWithMedia = (urlStr: string) =>
      sameEditorUrl(urlStr, activeEditorUrl)
      || (() => {
        try {
          const u = new URL(urlStr);
          return u.origin === new URL(projectUrl).origin && u.pathname.startsWith(projectPathname + '/edit/');
        } catch { return false; }
      })();

    const here = await evaluate<string>('location.href') || '';
    const hasHeaderInHere = await evaluate<boolean>(`Boolean(document.querySelector('flow-editor-header') && document.querySelector('[data-media-id=${JSON.stringify(mediaId)}]'))`).catch(() => false);
    if (!isActiveEditorWithMedia(here) || !hasHeaderInHere) {
      if (!here.startsWith(projectUrl) || here.includes('/edit/')) {
        throwIfGenerationAborted(requestId);
        await debuggerSendCommand(target, 'Page.navigate', { url: projectUrl });
        await waitFor(() => evaluate<boolean>(`Boolean(location.href.startsWith(${JSON.stringify(projectUrl)}) && !location.pathname.includes('/edit/'))`), Boolean, 15_000);
      }
      const tileCenter = await waitFor(
        () => evaluate<{ x: number; y: number } | null>(`(()=>{const el=document.querySelector('[data-media-id=${JSON.stringify(mediaId)}]');if(!el)return null;const tile=el.closest('flow-image-tile,flow-tile-container,[role="button"]')||el;tile.scrollIntoView({block:'center',inline:'center'});const r=el.getBoundingClientRect();return r.width>8&&r.height>8?{x:r.left+r.width/2,y:r.top+r.height/2}:null})()`),
        (v) => Boolean(v),
        12_000,
      );
      if (tileCenter) {
        await cdpClickAt(target, tileCenter.x, tileCenter.y, 60);
        const openedEditor = await waitFor(
          () => evaluate<string | null>(`(()=>{const p=location.pathname;if(!p.startsWith(${JSON.stringify(projectPathname + '/edit/')}))return null;return document.querySelector('flow-editor-header')?location.href:null})()`),
          (v) => Boolean(v),
          15_000,
        );
        if (openedEditor) activeEditorUrl = openedEditor;
      } else {
        throwIfGenerationAborted(requestId);
        await debuggerSendCommand(target, 'Page.navigate', { url: editorUrl });
      }
    } else {
      activeEditorUrl = here;
    }

    const editorReady = await waitFor(() => evaluate<string>('location.href'), (url) => isActiveEditorWithMedia(url || ''), 20_000);
    if (!isActiveEditorWithMedia(editorReady || '')) throw bridgeError('PROJECT_MISMATCH', 'Exact image editor was not available.', false);
    if (editorReady) activeEditorUrl = editorReady;
    const assertEditor = async () => {
      throwIfGenerationAborted(requestId);
      const current = await evaluate<string>('location.href') || '';
      if (sameEditorUrl(current, activeEditorUrl)) return;
      if (current === projectUrl) {
        throwIfGenerationAborted(requestId);
        await debuggerSendCommand(target, 'Page.navigate', { url: activeEditorUrl });
        const recovered = await waitFor(() => evaluate<string>('location.href'), (url) => sameEditorUrl(url || '', activeEditorUrl), 20_000);
        if (sameEditorUrl(recovered || '', activeEditorUrl)) return;
      }
      throw bridgeError('PROJECT_MISMATCH', 'Image editor changed during upscale.', false);
    };
    const sourceUrl = await waitFor(
      () => evaluate<string>(`(()=>{const id=${JSON.stringify(mediaId)};const image=[...document.querySelectorAll('img[src*="/image/"]')].find((img)=>{try{return new URL(img.currentSrc||img.src).pathname==='/image/'+id}catch{return false}});if(image?.currentSrc||image?.src)return image.currentSrc||image.src;const attr=document.querySelector('[data-media-id="'+id+'"]');const attrImg=(attr?.tagName==='IMG'?attr:attr?.querySelector('img'));if(attrImg?.currentSrc||attrImg?.src)return attrImg.currentSrc||attrImg.src;return ''})()`),
      (url) => Boolean(url),
      20_000,
    ) || await resolveRedirectSafe(mediaId, 'IMAGE');
    if (!sourceUrl) throw bridgeError('MEDIA_FAILED', 'Source image bytes could not be resolved.', false);
    let sourceBlob: Blob;
    const directRes = await fetch(sourceUrl).catch(() => null);
    if (directRes?.ok) {
      sourceBlob = await directRes.blob();
    } else {
      const pageBytes = await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        args: [sourceUrl],
        func: async (u: string) => {
          const resp = await fetch(u, { credentials: 'include' });
          if (!resp.ok) return { ok: false, status: resp.status };
          const blob = await resp.blob();
          const buf = new Uint8Array(await blob.arrayBuffer());
          const chunks: string[] = [];
          for (let i = 0; i < buf.length; i += 32768) chunks.push(String.fromCharCode(...buf.subarray(i, i + 32768)));
          return { ok: true, mimeType: blob.type || 'image/png', base64: btoa(chunks.join('')) };
        },
      });
      const fetched = pageBytes?.[0]?.result as { ok?: boolean; mimeType?: string; base64?: string } | undefined;
      if (!fetched?.ok || !fetched.base64) throw bridgeError('MEDIA_FAILED', 'Source image bytes could not be read.', false);
      sourceBlob = await (await fetch(`data:${fetched.mimeType};base64,${fetched.base64}`)).blob();
    }
    const sourceRaster = await decodeImageFile(sourceBlob);
    const _action = async (name: 'more' | 'download' | '2K' | '4K') => {
      await assertEditor();
      throwIfGenerationAborted(requestId);
      return evaluate<boolean>(`(${imageMenuAction.toString()})(${JSON.stringify(name)})`);
    };

    // Capture only the exact image Blob emitted by the selected Flow upscale
    // action. Global download history has no reliable media-id provenance.
    if (!(await installImageUpscaleCaptureHook(tabId, mediaId, projectPathname))) {
      throw bridgeError('MEDIA_FAILED', 'Cannot capture upscale output from exact image editor.', false);
    }
    imageHookInstalled = true;
    await assertEditor();
    const hasOpenOverlay = await evaluate<boolean>(`Boolean([...document.querySelectorAll(".cdk-overlay-pane")].some(p => p.getBoundingClientRect().width > 0))`).catch(() => false);
    if (hasOpenOverlay) {
      await escape();
      await waitFor(
        () => evaluate<boolean>(`!([...document.querySelectorAll(".cdk-overlay-pane")].some(p => p.getBoundingClientRect().width > 0))`),
        Boolean,
        1_500,
      );
    }
    await waitFor(
      () => evaluate<boolean>(`Boolean([...document.querySelectorAll('flow-editor-header button')].some((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !b.disabled; }))`),
      Boolean,
      5_000,
    );
    // The whole click happens within one Flow-page task. Separate CDP awaits
    // previously let Angular close/rebuild the Download menu between checks.
    // This routine clicks exactly once and never retries a submitted action.
    const editorPath = new URL(activeEditorUrl).pathname;
    if (!editorPath.startsWith(`${projectPathname}/edit/`)) {
      throw bridgeError('PROJECT_MISMATCH', 'Exact image editor route was not active.', false);
    }
    const selected = await evaluate<{ status: string }>(
      `(${selectImageUpscaleFromEditor.toString()})("${targetResolution}", ${JSON.stringify(editorPath)}, 16000)`,
    );
    if (selected?.status !== 'clicked') {
      const failure = selected?.status || 'unknown';
      if (failure === 'disabled') {
        throw bridgeError('USER_ACTION_REQUIRED', `Google Flow has disabled ${targetResolution} Upscaled in this editor.`, false);
      }
      throw bridgeError('UI_NOT_READY',
        `Google Flow ${targetResolution} upscale menu was not ready (state: ${failure}); no download action was submitted.`, false);
    }
    const readExactBlob = () => chrome.scripting.executeScript({
      target: { tabId }, world: 'MAIN', args: [mediaId, new URL(projectUrl).pathname],
      func: async (id: string, projectPath: string) => {
        type Capture = { id: string; blobs: Blob[] };
        const state = (window as typeof window & { __fgImageUpscaleCapture?: Capture }).__fgImageUpscaleCapture;
        // Google Flow can navigate from the source editor to the upscaled
        // image's editor (or back to the same project) immediately after
        // download. The capture is still operation-scoped by source media ID
        // and the Blob/raster is verified below; an exact source-editor URL
        // is not required *after* the action. Never accept another project.
        const sameProject = location.pathname === projectPath
          || location.pathname.startsWith(projectPath + '/edit/');
        if (!state || state.id !== id || !sameProject) {
          return {
            error: 'Flow image capture lost its source-scoped hook or left the original project.',
            detail: { hookPresent: Boolean(state), idMatches: state?.id === id, sameProject },
          };
        }
        if (!state.blobs.length) return { pending: true };
        if (state.blobs.length !== 1) return { error: 'Ambiguous upscale image Blob count.' };
        const blob = state.blobs[0];
        try {
          const bitmap = await createImageBitmap(blob);
          try {
            const canvas = new OffscreenCanvas(16, 16);
            const ctx = canvas.getContext('2d');
            if (!ctx) return { error: 'Upscale raster decoder unavailable.' };
            ctx.drawImage(bitmap, 0, 0, 16, 16);
            const pixels = Array.from(ctx.getImageData(0, 0, 16, 16).data)
              .filter((_, i) => i % 4 !== 3);
            const bytes = new Uint8Array(await blob.arrayBuffer());
            const chunks: string[] = [];
            for (let pos = 0; pos < bytes.length; pos += 32768) {
              chunks.push(String.fromCharCode(...bytes.subarray(pos, pos + 32768)));
            }
            return { raster: { width: bitmap.width, height: bitmap.height, pixels,
              base64: btoa(chunks.join('')), mimeType: blob.type } };
          } finally { bitmap.close(); }
        } catch {
          return { error: 'Upscale image Blob could not be decoded.' };
        }
      },
    });
    let raster: Awaited<ReturnType<typeof decodeImageFile>> | undefined;
    const downloadDeadline = Date.now() + 90_000;
    while (Date.now() <= downloadDeadline) {
      throwIfGenerationAborted(requestId);
      const captured = (await readExactBlob())?.[0]?.result;
      if (captured?.error) {
        console.warn('[FlowGraph] Image upscale capture context', captured.detail || {});
        throw bridgeError('MEDIA_FAILED', captured.error, false);
      }
      if (captured?.raster) { raster = captured.raster; break; }
      await new Promise(resolve => setTimeout(resolve, 400));
    }
    if (!raster) throw bridgeError('MEDIA_FAILED', 'Exact Flow image upscale Blob was not produced.', false);
    verifyUpscaleRaster(sourceRaster, raster, targetResolution);
    const afterDownloadUrl = await evaluate<string>('location.href');
    // Flow sometimes opens the result's editor, which has a new media ID.
    // The exact source-scoped capture and raster verification above are the
    // identity checks; permit only this same-project editor transition.
    const afterPath = (() => { try { return new URL(afterDownloadUrl || '').pathname; } catch { return ''; } })();
    const projectPath = new URL(projectUrl).pathname;
    if (new URL(afterDownloadUrl || projectUrl).origin !== new URL(projectUrl).origin
      || !(afterPath === projectPath || afterPath.startsWith(projectPath + '/edit/'))) {
      throw bridgeError('PROJECT_MISMATCH', 'Flow left the original project during upscale.', false);
    }
    throwIfGenerationAborted(requestId);
    const projectOrigin = new URL(projectUrl).origin;
    const normalizedProjectPath = projectPath.replace(/\/+$/, '');
    const isAtProjectRoot = (url?: string): boolean => {
      try {
        const parsed = new URL(url || '');
        return parsed.origin === projectOrigin && parsed.pathname.replace(/\/+$/, '') === normalizedProjectPath;
      } catch {
        return false;
      }
    };
    if (!isAtProjectRoot(afterDownloadUrl)) {
      // Prefer in-app Angular SPA back navigation inside flow-editor-header so
      // leaving /edit/<mediaId> preserves the hydrated project shell instead of
      // triggering a cold reload that can stall on <flow-loading-page> in a
      // background tab.
      const clickedBack = await evaluate<boolean>(`(()=>{
        const btns=[...document.querySelectorAll('flow-editor-header button')].filter((b)=>{
          const r=b.getBoundingClientRect();
          return r.width>0&&r.height>0&&!b.disabled&&b.getAttribute('aria-disabled')!=='true';
        });
        const back=btns.filter((b)=>{
          const ic=(b.querySelector('mat-icon,i,.google-symbols,.material-icons,.material-symbols-outlined')?.textContent||'').trim();
          const aria=(b.getAttribute('aria-label')||'').toLowerCase();
          return ic==='arrow_back'||/back|quay lại/i.test(aria);
        });
        if(back.length!==1)return false;
        back[0].click();
        return true;
      })()`).catch(() => false);
      const spaReturned = clickedBack
        ? await waitFor(() => evaluate<string>('location.href'), (url) => isAtProjectRoot(url), 4_000)
        : undefined;
      if (!isAtProjectRoot(spaReturned)) {
        await debuggerSendCommand(target, 'Page.setWebLifecycleState', { state: 'active' }).catch(() => undefined);
        await debuggerSendCommand(target, 'Page.navigate', { url: projectUrl });
      }
    }
    const composerReady = await waitFor(() => evaluate<string>('location.href'), (url) => isAtProjectRoot(url), 20_000);
    if (!isAtProjectRoot(composerReady)) throw bridgeError('PROJECT_MISMATCH', 'Original project did not recover.', false);
    await debuggerSendCommand(target, 'Page.setWebLifecycleState', { state: 'active' }).catch(() => undefined);
    await waitFor(
      () => evaluate<boolean>(`Boolean(!document.querySelector('flow-loading-page') && document.querySelector('button.add-menu-trigger, button[aria-label*="add media" i], button[aria-label*="trình đơn thêm nội dung nghe nhìn" i], [data-slate-editor="true"][contenteditable="true"]'))`),
      Boolean,
      25_000,
    );
    const fileName = 'upscale-' + mediaId + '-' + targetResolution + '.' +
      (raster.mimeType === 'image/png' ? 'png' : raster.mimeType === 'image/webp' ? 'webp' : 'jpg');
    // Uploading back to Flow prompts for image-rights confirmation.
    // Never accept user rights on their behalf. Save the provider-verified
    // output as a durable FlowGraph-local artifact instead of forging mediaId.
    throwIfGenerationAborted(requestId);
    const blob = await (await fetch('data:' + raster.mimeType + ';base64,' + raster.base64)).blob();
    if (!blob.size || blob.size > 45_000_000) {
      throw bridgeError('MEDIA_FAILED', 'Upscaled IMAGE exceeds the safe artifact size.', false);
    }
    const artifactId = await saveImageArtifact(payload.projectId, blob);
    throwIfGenerationAborted(requestId);
    return completeGenerate(requestId, {
      mediaId: artifactId, type: 'IMAGE', projectId: payload.projectId,
      fileName, mimeType: raster.mimeType, completedViaUi: true,
    }, payload.projectId);
  } finally {
    if (imageHookInstalled) {
      await cleanupImageUpscaleCaptureHook(tabId);
    }
    if (attachedHere) {
      await chrome.debugger.detach(target).catch(() => {});
    }
  }
}

const generationUiMutex = new FlowUiMutex();
// Admission spans the whole generation, not just composer interaction. Multiple
// Studio documents must not bypass the verified limit when T2V yields its UI lease.
const generationAdmissionGate = new GenerationAdmissionGate();
const generationAdmissionMutex = {
  acquire: (check?: () => void) => generationAdmissionGate.acquireExclusive(check),
} as FlowUiMutex;
const dispatchT2iBatch = createT2iBatchDispatch(generationAdmissionMutex, {
  // 2026-11-05: x2–x4 runs through the Flow UI composer. The direct ogiZ0b batch
  // RPC returned [5] on every recorded attempt; there is no fallback to it.
  submit: (payload, requestId) => generateT2iCollectionViaFlowUi(payload, requestId),
  cancel: (projectId, mediaId) => handleCancel({ projectId, mediaId }),
  providerProjectVerified: async (projectId, mediaIds) => {
    const tab = await findFlowTab(projectId);
    if (!tab?.id || projectIdFromUrl(tab.url ?? '') !== projectId || tab.discarded) return false;
    return verifyT2iProviderMembership(projectId, mediaIds, async (rpcId, fReq) => {
      const response = await timeoutable(runFlowBatchPageRpc({ tabId: tab.id!, rpcId, fReq }), REQUEST_TIMEOUT_MS);
      return response.text;
    });
  },
});

/**
 * Non-intrusive liveness probe for the Google Flow tab while a generation is in flight.
 * Races `chrome.scripting.executeScript` with a content-script `FLOWGRAPH_PING_FLOW`
 * message so background-tab throttling or transient script-injection stalls never
 * trigger a false `FLOW_TAB_LOST[UNRESPONSIVE]` while the renderer is still alive.
 */
async function pingFlowTabAlive(tabId: number): Promise<boolean> {
  const probes: Array<Promise<boolean>> = [
    chrome.scripting.executeScript({ target: { tabId }, func: () => true })
      .then((results) => results?.[0]?.result === true)
      .catch(() => false),
    new Promise<boolean>((resolve) => {
      try {
        chrome.tabs.sendMessage(tabId, { type: 'FLOWGRAPH_PING_FLOW' }, (resp: unknown) => {
          if (chrome.runtime?.lastError) {
            resolve(false);
            return;
          }
          resolve(Boolean(resp && typeof resp === 'object'));
        });
      } catch {
        resolve(false);
      }
    }),
  ];
  return new Promise<boolean>((resolve) => {
    let remaining = probes.length;
    let settled = false;
    for (const probe of probes) {
      void probe.then((ok) => {
        if (settled) return;
        if (ok) {
          settled = true;
          resolve(true);
          return;
        }
        remaining -= 1;
        if (remaining === 0) {
          settled = true;
          resolve(false);
        }
      });
    }
  });
}

function wakeSuspectFlowTab(tabId: number): void {
  void Promise.resolve(chrome.tabs.update?.(tabId, { autoDiscardable: false })).catch(() => undefined);
  void debuggerSendCommand({ tabId }, 'Page.setWebLifecycleState', { state: 'active' }).catch(() => undefined);
}

async function handleGenerate(payload: GeneratePayload, requestId?: string): Promise<NormalizedMediaRef> {
  if (payload.kind === 't2i' && payload.batchCount !== undefined && payload.batchCount !== 1) {
    throw bridgeError(
      'INVALID_INPUT',
      'BATCH_OUTPUT_NOT_SUPPORTED: Text-to-Image x2–x4 is blocked until its multi-image output contract is verified.',
      false,
    );
  }
  await flowGeneratePacer.ensureReady();
  const checkAdmission = flowGeneratePacer.admissionCheck();
  const check = () => { throwIfGenerationAborted(requestId); checkAdmission(); };
  const lease = new FlowUiLease(generationUiMutex, check);
  // Google Flow generations are strictly serialized (1-at-a-time) to avoid unusual-activity flags.
  const releaseGeneration = await generationAdmissionGate.acquireExclusive(check);
  let releaseOnWorkSettlement = false;
  let deferLeaseYieldToWork = false;
  let watch: ReturnType<typeof watchFlowTab> | undefined;
  try {
    await lease.acquire();
    check();
    // Live 2026-10-31 02:07 (UTC+7): the Flow renderer died mid-Extend and the node
    // hung ~18 min. Fail fast (Vietnamese FLOW_TAB_LOST) when the tab is closed,
    // discarded, or stays unloaded/unresponsive. Never cancels or deletes media.
    const watchedTab = await findFlowTab(payload.projectId).catch(() => undefined);
    const work = handleGenerateWithLease(payload, requestId, lease);
    releaseOnWorkSettlement = true;
    deferLeaseYieldToWork = true;
    void work.finally(() => {
      lease.yield();
      releaseGeneration();
    }).catch(() => undefined);
    if (watchedTab?.id === undefined) return await work;
    const watchedTabId = watchedTab.id;
    watch = watchFlowTab(watchedTabId, {
      getTab: (id) => chrome.tabs.get(id).catch(() => undefined),
      ping: (id) => pingFlowTabAlive(id),
      onSuspect: (id) => wakeSuspectFlowTab(id),
      addRemovedListener: (fn) => chrome.tabs.onRemoved.addListener(fn),
      removeRemovedListener: (fn) => chrome.tabs.onRemoved.removeListener(fn),
    });
    void work.finally(() => clearGenerationTabLost(requestId)).catch(() => undefined);
    return await Promise.race([
      work,
      watch.lost.catch((error: Error) => {
        markGenerationTabLost(requestId, error);
        console.warn('[FlowGraph] Flow tab lost during generation:', error.message);
        throw error;
      }),
    ]);
  } finally {
    watch?.stop();
    if (!deferLeaseYieldToWork) lease.yield();
    if (!releaseOnWorkSettlement) releaseGeneration();
  }
}

/**
 * Submit for FLOWGRAPH_GENERATE_BATCH (T2I x2–x4) through the Flow UI composer.
 * The dispatcher already holds generationAdmissionMutex and tracks the flight, so
 * this takes only the composer lease and the tab watch. One Generate click, no
 * retry, no fallback to the batch RPC. Records a sanitized FLOW_UI diagnostic.
 */
async function generateT2iCollectionViaFlowUi(payload: GeneratePayload, requestId?: string): Promise<NormalizedMediaRef[]> {
  const count = Number(payload.batchCount);
  const run: FlowUiCollectionRun = { count, stage: 'preflight', matchedCount: 0, orphanIds: [] };
  const record = (outcome: 'SUCCEEDED' | 'FAILED', error?: unknown) => {
    const snapshot = run.network?.snapshot();
    const normalized = error === undefined ? undefined : normalizeError(error);
    recordT2iBatchDiagnostic({
      capability: 't2i', batchCount: count, outcome, at: new Date().toISOString(), transport: 'FLOW_UI',
      uiStage: outcome === 'SUCCEEDED' ? 'returned' : run.stage,
      rpcCount: snapshot?.rpcCount ?? 0, matchedCount: run.matchedCount,
      code: normalized?.code ?? null, reason: run.reason ?? normalized?.reason ?? null,
      rpcErrorCodes: snapshot?.rpcErrorCodes ?? [], requestShapes: snapshot?.requestShapes ?? [],
      returnedMediaIds: outcome === 'SUCCEEDED' ? (run.refs ?? []).map((ref) => ref.mediaId) : run.orphanIds,
      variants: [],
    });
  };
  await flowGeneratePacer.ensureReady();
  const checkAdmission = flowGeneratePacer.admissionCheck();
  const check = () => { throwIfGenerationAborted(requestId); checkAdmission(); };
  const lease = new FlowUiLease(generationUiMutex, check);
  let watch: ReturnType<typeof watchFlowTab> | undefined;
  try {
    if (!Number.isInteger(count) || count < 2 || count > 4) {
      throw bridgeError('INVALID_INPUT', 'Flow UI image batch requires x2–x4.', false);
    }
    if (!collectionPromptUsable(payload.prompt ?? '')) {
      throw bridgeError('INVALID_INPUT', 'Image batch needs a prompt of at least 8 characters so its own Flow requests can be identified.', false);
    }
    await lease.acquire();
    check();
    const watchedTab = await findFlowTab(payload.projectId).catch(() => undefined);
    const work = handleGenerateWithLease({ ...payload, transportPreference: 'FLOW_UI' }, requestId, lease, run);
    if (watchedTab?.id === undefined) {
      await work;
    } else {
      watch = watchFlowTab(watchedTab.id, {
        getTab: (id) => chrome.tabs.get(id).catch(() => undefined),
        ping: (id) => pingFlowTabAlive(id),
        onSuspect: (id) => wakeSuspectFlowTab(id),
        addRemovedListener: (fn) => chrome.tabs.onRemoved.addListener(fn),
        removeRemovedListener: (fn) => chrome.tabs.onRemoved.removeListener(fn),
      });
      void work.finally(() => clearGenerationTabLost(requestId)).catch(() => undefined);
      await Promise.race([
        work,
        watch.lost.catch((error: Error) => {
          markGenerationTabLost(requestId, error);
          throw error;
        }),
      ]);
    }
    const refs = run.refs;
    if (!refs || refs.length !== count) {
      throw bridgeError('BATCH_PROTOCOL_ERROR', 'Flow UI image batch did not return a complete ordered collection.', false);
    }
    record('SUCCEEDED');
    return refs;
  } catch (error) {
    record('FAILED', error);
    // Never retryable: the UI may already have created some images.
    throw Object.assign(error instanceof Error ? error : new Error(String(error)), { retryable: false });
  } finally {
    watch?.stop();
    lease.yield();
  }
}

/**
 * T2I x2–x4 through the Flow UI composer (spec 2026-11-05-t2i-multi-image-flow-ui-design.md).
 * Passed only by generateT2iCollectionViaFlowUi; the scalar x1 path never sets it.
 * The UI path fills `refs` with the ordered collection and returns refs[0] only to
 * satisfy its scalar signature — the caller reads `refs`, never that return value.
 */
interface FlowUiCollectionRun {
  count: number;
  stage: T2iCollectionUiStage;
  refs?: NormalizedMediaRef[];
  network?: FlowUiCollectionNetworkTracker;
  matchedCount: number;
  orphanIds: string[];
  reason?: string;
}

async function handleGenerateWithLease(payload: GeneratePayload, requestId: string | undefined, lease: FlowUiLease, collection?: FlowUiCollectionRun): Promise<NormalizedMediaRef> {
  throwIfGenerationAborted(requestId);
  await flowGeneratePacer.waitTurn(() => throwIfGenerationAborted(requestId));
  try {
    const result = await executeGenerateWithLease(payload, requestId, lease, collection);
    rememberProjectMediaBaseline(payload.projectId, [result, ...(collection?.refs ?? [])]);
    await flowGeneratePacer.recordComplete();
    return result;
  } catch (error) {
    if (cachedProjectMediaBaseline?.projectId === payload.projectId) {
      cachedProjectMediaBaseline = null;
    }
    await flowGeneratePacer.observeError(error);
    throw error;
  }
}

async function executeGenerateWithLease(payload: GeneratePayload, requestId: string | undefined, lease: FlowUiLease, collection?: FlowUiCollectionRun): Promise<NormalizedMediaRef> {
  throwIfGenerationAborted(requestId);
  let tab = await findFlowTab(payload.projectId);
  if (!tab || tab.id === undefined) throw bridgeError('NO_FLOW_TAB', 'No Google Flow tab is open.', false);
  let tabId = tab.id;

  // Enforce project isolation against the active Google Flow project
  const expectedProjectId = projectIdFromUrl(tab.url ?? '');
  if (!expectedProjectId || expectedProjectId !== payload.projectId) {
    throw bridgeError(
      'PROJECT_MISMATCH',
      `Active Google Flow tab project (${expectedProjectId || 'none'}) does not match request projectId (${payload.projectId}).`,
      false,
    );
  }

  // Video Upscale is exposed by the runtime through the legacy `upscale` alias
  // as well as `videoUpscale`. Both map to the same verified direct provider
  // endpoint and must never fall through to composer-settings automation. A
  // fallthrough is especially fragile after video preview resolution because
  // Flow may still be on /edit/<mediaId>, which has no composer settings menu.
  if (payload.kind === 'imageUpscale') {
    await ensureFlowContentScript(tabId);
    return generateImageUpscaleViaFlowUi(tab, payload, requestId);
  }
  const isDirectApiPath = payload.kind === 'videoUpscale'
    || payload.kind === 'upscale';
  if (isDirectApiPath) {
    return generateApi(payload, requestId);
  }

  // Leave /edit/<mediaId> or /scene/<id> before the content-bridge ping. After
  // i2v/t2v the tab may still sit on the editor document mid-commit, where
  // sendMessage fails. When already on the project root, avoid running
  // ensureFlowProjectComposerReady twice before Flow UI generation.
  if ((tab.url ?? '').includes('/edit/') || (tab.url ?? '').includes('/scene/')) {
    tab = await ensureFlowProjectComposerReady(tab, payload.projectId);
    if (tab.id === undefined) throw bridgeError('NO_FLOW_TAB', 'No Google Flow tab is open.', false);
    tabId = tab.id;
  }
  await ensureFlowContentScript(tabId);

  const capabilityRoute = resolveFlowCapabilityRoute(payload);
  // A collection never takes the batch RPC route (it returned [5] on every
  // recorded attempt) and never falls back between transports.
  if (payload.kind === 't2i' && !collection && capabilityRoute.primary === 'BATCH_RPC' && batchRouteAllowed()) {
    try {
      return await flowBatch.generateT2iViaBatch(payload, requestId);
    } catch (error) {
      const batchError = toFlowBatchBridgeError(error);
      const code = String(batchError.code ?? 'BATCH_RPC_UNAVAILABLE');
      if (capabilityRoute.fallback !== 'FLOW_UI' || !mayFallbackFromBatch(code, batchError.reason)) {
        throw batchError;
      }
      noteBatchRouteUnavailable();
      console.info(
        `[FlowGraph] Batch T2I unavailable (${code}); falling back to verified Flow UI transport.`,
      );
    }
  }

  if (payload.kind === 't2v' && capabilityRoute.primary === 'BATCH_RPC' && batchRouteAllowed()) {
    try {
      return await flowBatch.generateT2vViaBatch(payload, requestId);
    } catch (error) {
      const batchError = toFlowBatchBridgeError(error);
      recordBatchDiagnostic('t2v', batchError);
      const code = String(batchError.code ?? 'BATCH_RPC_UNAVAILABLE');
      if (capabilityRoute.fallback !== 'FLOW_UI' || !mayFallbackFromBatch(code, batchError.reason)) {
        throw batchError;
      }
      noteBatchRouteUnavailable();
      console.info(
        `[FlowGraph] Batch Omni T2V unavailable (${code}); falling back to verified Flow UI transport.`,
      );
    }
  }

  if (payload.kind === 'i2v' && capabilityRoute.primary === 'BATCH_RPC' && batchRouteAllowed()) {
    try {
      return await flowBatch.generateI2vViaBatch(payload, requestId);
    } catch (error) {
      const batchError = toFlowBatchBridgeError(error);
      recordBatchDiagnostic('i2v', batchError);
      const code = String(batchError.code ?? 'BATCH_RPC_UNAVAILABLE');
      if (capabilityRoute.fallback !== 'FLOW_UI' || !mayFallbackFromBatch(code, batchError.reason)) {
        throw batchError;
      }
      noteBatchRouteUnavailable();
      console.info(
        `[FlowGraph] Batch Omni I2V unavailable (${code}); falling back to verified Flow UI transport.`,
      );
    }
  }

  if (payload.kind === 'interpolation' && capabilityRoute.primary === 'BATCH_RPC' && batchRouteAllowed()) {
    try {
      return await flowBatch.generateInterpolationViaBatch(payload, requestId);
    } catch (error) {
      const batchError = toFlowBatchBridgeError(error);
      recordBatchDiagnostic('interpolation', batchError);
      const code = String(batchError.code ?? 'BATCH_RPC_UNAVAILABLE');
      if (capabilityRoute.fallback !== 'FLOW_UI' || !mayFallbackFromBatch(code, batchError.reason)) {
        throw batchError;
      }
      noteBatchRouteUnavailable();
      console.info(
        `[FlowGraph] Batch Omni First+Last unavailable (${code}); falling back to verified Flow UI transport.`,
      );
    }
  }

  if (payload.kind === 'reference' && capabilityRoute.primary === 'BATCH_RPC' && batchRouteAllowed()) {
    try {
      return await flowBatch.generateReferenceVideoViaBatch(payload, requestId);
    } catch (error) {
      const batchError = toFlowBatchBridgeError(error);
      recordBatchDiagnostic('reference', batchError);
      const code = String(batchError.code ?? 'BATCH_RPC_UNAVAILABLE');
      if (capabilityRoute.fallback !== 'FLOW_UI' || !mayFallbackFromBatch(code, batchError.reason)) {
        throw batchError;
      }
      noteBatchRouteUnavailable();
      console.info(
        `[FlowGraph] Batch Omni Reference Video unavailable (${code}); falling back to verified Flow UI transport.`,
      );
    }
  }

  // UI-driven generation requires the actual project composer. Media preview
  // resolution may have left the provider tab on /edit/<mediaId>; recover the
  // project route and wait for its composer without activating the tab.
  const composerTab = await ensureFlowProjectComposerReady(tab, payload.projectId);
  await ensureFlowContentScript(tabId);

  // Upscale operates via direct media transform or optional prompt. Default prompt if absent.
  const prompt = (payload.prompt ?? (payload.kind === 'videoUpscale' || payload.kind === 'upscale' ? 'High quality detailed upscale' : '')).trim();
  if (!prompt) {
    throw bridgeError(
      'INVALID_INPUT',
      `Refusing to generate: the ${payload.kind ?? 'unknown'} node produced an empty prompt. `
        + 'Connect a Prompt node (or set a prompt on the node) instead of letting the UI fall back to a placeholder.',
      false,
    );
  }
  // Extend already rendered on the scene editor. Reuse that clip instead of
  // submitting another extension.
  if (payload.kind === 'extend') {
    const needle = prompt.replace(/\s+/g, ' ').trim().slice(0, 48).toLowerCase();
    const sceneClipId = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      args: [needle],
      func: (expected: string) => {
        if (!location.pathname.includes('/scene/') || !expected) return null;
        if (!(document.body.innerText || '').toLowerCase().includes(expected)) return null;
        const ids: string[] = [];
        for (const entry of performance.getEntriesByType('resource')) {
          const match = String(entry.name).match(/\/video\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
          if (match) ids.push(match[1].toLowerCase());
        }
        const fresh = [...new Set(ids)];
        return fresh.length ? fresh[fresh.length - 1] : null;
      },
    }).then((results) => results?.[0]?.result ?? null).catch(() => null);
    if (sceneClipId) {
      return completeGenerate(requestId, {
        mediaId: sceneClipId,
        type: 'VIDEO',
        projectId: payload.projectId,
        completedViaUi: true,
      }, payload.projectId);
    }
  }
  // Canonical gallery URL (project root, no /edit/... suffix) so the video-tile
  // recovery helper can always return to the grid after opening an editor.
  const galleryUrl = (composerTab.url ?? tab.url ?? '').replace(/\/(?:edit|scene)\/[0-9a-zA-Z_-]+.*$/, '');

  const target: chrome.debugger.Debuggee = { tabId };
  let attached = false;
  let debuggerOwned = false;
  // Why attach failed (DevTools / another debugger). Included in the fail-closed
  // misconfiguration error so the run is not mistaken for a provider timeout.
  let attachFailure = '';
  // Background-only provider execution: generation/config/media work must not
  // activate the Google Flow tab. Explicit navigation belongs to user-invoked
  // "Open Google Flow" actions in the UI, never to the automatic worker.
  // Attach ONCE for the entire node lifecycle so syncAndVerifyBeforeGenerate
  // helpers reuse this session instead of attaching/detaching 5-7 times/node.
  try {
    const session = await acquireFlowDebuggerSession(target);
    debuggerOwned = session.owned;
    attached = true;
    if (!session.reused) {
      // Keep the provider renderer input-reachable without changing the user's
      // active tab. FlowGraph remains the foreground workspace throughout Run.
      await ensureInputReachable(target);
    }
  } catch (error) {
    attachFailure = normalizeError(error).message;
    if (debuggerOwned) {
      await releaseFlowDebuggerSession(target, true);
      debuggerOwned = false;
    }
    attached = false;
  }

  // Path 1: CDP-attached browser UI automation. This deliberately uses the
  // signed-in Google Flow page rather than forging/bypassing reCAPTCHA. It is
  // still automation (not a claim of trusted user activation), so provider
  // security challenges must be surfaced instead of bypassed.
  if (attached) {
    try {
    // Fail closed before the real Generate click. The content adapter verifies
    // each supported counterpart after applying it; fixed/absent optional UI
    // controls are reported as NO_UI_COUNTERPART and do not fabricate state.
    // Defer prompt insertion to trusted CDP input below (avoids deprecated
    // document.execCommand + untrusted synthetic input events on ProseMirror).
    if (requestId) payload = { ...payload, requestId } as GeneratePayload;
    const { assertScalarReadyToSubmit } = await syncAndVerifyBeforeGenerate(composerTab, { ...payload, prompt });
    throwIfGenerationAborted(requestId);

    const evalOnPage = async <T = unknown>(expression: string): Promise<T | undefined> => {
      try {
        const res = (await debuggerSendCommand(target, 'Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })) as { result?: { value?: T } } | undefined;
        return res?.result?.value;
      } catch {
        return undefined;
      }
    };

    // Dispatch a real pointer click via the DevTools Input domain. Radix menus
    // and the Flow tile hover state only respond to genuine pointer events, so
    // synthetic `element.dispatchEvent(...)` bubbles are not sufficient.
    const clickAt = (x: number, y: number): Promise<void> => cdpClickAt(target, x, y, randomClickHoldMs(), requestId);

    // The Google Flow prompt composer has a settings trigger button with two modes:
    // Image ("Nano Banana 2") for Text-to-Image and Video ("Video · …") for
    // Image-to-Video / Interpolation. The chip does NOT auto-switch based on
    // the selected upstream media, so we must explicitly choose the right mode per kind.
    const setComposerMode = async (kind: string): Promise<string> => {
      const wantVideo = isVideoKind(kind);

      // 1. Kiểm tra trạng thái hiện tại trước. Empty/unknown chip is not proof.
      const currentStatus = await evalOnPage<{ isVideo: boolean; text: string }>(`(() => {
        const btn = document.querySelector('button.settings-trigger-button');
        const text = btn ? (btn.innerText || '').replace(/\\s+/g, ' ').trim().toLowerCase() : '';
        const isVideo = text.includes('video') || text.includes('veo') || text.includes('omni');
        return { isVideo, text };
      })()`);

      if (canSubmitGenerateWithComposerMode({ kind, liveChipText: currentStatus?.text })) {
        return currentStatus?.text ?? '';
      }

      // 2. Click mở popup cài đặt bằng CDP Click tọa độ thực (Angular CDK trigger)
      const triggerCoords = await evalOnPage<{ ok: boolean; x?: number; y?: number }>(`(() => {
        const btn = document.querySelector('button.settings-trigger-button');
        if (!btn) return { ok: false };
        const rect = btn.getBoundingClientRect();
        return { ok: true, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      })()`);

      if (triggerCoords?.ok && triggerCoords.x !== undefined && triggerCoords.y !== undefined) {
        await clickAt(triggerCoords.x, triggerCoords.y);
        await waitWhileNotAborted(400, requestId);
      }

      // 3. Click chọn tab Hình ảnh / Video bằng CDP tọa độ thực bên trong .cdk-overlay-pane
      const tabCoords = await evalOnPage<{ ok: boolean; x?: number; y?: number; tabs?: string[] }>(`(() => {
        const pane = document.querySelector('.cdk-overlay-pane');
        const buttons = pane ? Array.from(pane.querySelectorAll('button, [role="tab"], [role="radio"], .mat-button-toggle-button')) : [];
        const wantedTab = buttons.find((b) => {
          const text = (b.innerText || '').toLowerCase();
          return ${wantVideo} ? (text.includes('video') || text.includes('videocam')) : (text.includes('hình ảnh') || text.includes('image'));
        });
        if (!wantedTab) {
          return { ok: false, tabs: buttons.map(b => (b.innerText || '').trim().slice(0, 30)) };
        }
        const rect = wantedTab.getBoundingClientRect();
        return { ok: true, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      })()`);

      if (tabCoords?.ok && tabCoords.x !== undefined && tabCoords.y !== undefined) {
        clearModelProof();
        await clickAt(tabCoords.x, tabCoords.y);
        await waitWhileNotAborted(400, requestId);
      }

      // 4. Đóng pane bằng CDP Escape thực để tránh overlay CDK kẹt mở sang bước kế tiếp
      for (let esc = 0; esc < 5; esc += 1) {
        const openCount = await evalOnPage<number>(`[...document.querySelectorAll('.cdk-overlay-pane, [role="menu"][data-state="open"]')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2; }).length`) ?? 0;
        if (!openCount) break;
        await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
          type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
        }).catch(() => undefined);
        await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
          type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
        }).catch(() => undefined);
        await waitWhileNotAborted(140, requestId);
      }
      await waitWhileNotAborted(160, requestId);

      const after = await evalOnPage<{ isVideo: boolean; text: string }>(`(() => {
        const btn = document.querySelector('button.settings-trigger-button');
        const text = btn ? (btn.innerText || '').replace(/\\s+/g, ' ').trim().toLowerCase() : '';
        const isVideo = text.includes('video') || text.includes('veo') || text.includes('omni');
        return { isVideo, text };
        })()`);

        if (!canSubmitGenerateWithComposerMode({ kind, liveChipText: after?.text })) {
          throw bridgeError(
            'INVALID_INPUT',
            `Composer mode does not match ${wantVideo ? 'video' : 'image'} (chip: ${after?.text || 'none'}). Generation aborted.`,
            false,
          );
        }
        return after?.text ?? '';
        };

    const readMediaIds = () => evalOnPage<string[]>(`
      (() => {
        const ids = new Set();
        const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
        const take = (value) => {
          const text = String(value || '');
          if (UUID.test(text)) ids.add(text.match(UUID)[0]);
        };
        // New Angular Flow UI (flow.google.com): media elements expose the raw
        // UUID via data-media-id, and image/video src points at a /asb/ proxy
        // that does NOT contain the id. Read the attribute directly so polling
        // detects freshly generated media instead of timing out.
        document.querySelectorAll('[data-media-id]').forEach((el) => take(el.getAttribute('data-media-id')));
        // Image tiles sometimes nest the id only on child img / aria hooks.
        document.querySelectorAll('flow-image-tile, flow-tile-container, [role="listitem"]').forEach((tile) => {
          take(tile.getAttribute('data-media-id'));
          tile.querySelectorAll('[data-media-id], img, a').forEach((el) => {
            take(el.getAttribute('data-media-id'));
            take(el.getAttribute('aria-label'));
            take(el.getAttribute('href'));
          });
        });
        // Legacy labs.google/fx UI + new Angular Flow CDN URLs:
        document.querySelectorAll('img, video, a').forEach((el) => {
          const src = el.currentSrc || el.src || el.href || '';
          const m = src.match(/getMediaUrlRedirect\\?name=([0-9a-f-]{36})/i)
            || src.match(/\\/media\\/([0-9a-f-]{36})/i)
            || src.match(/flow-content\\.google\\/image\\/([0-9a-f-]{36})/i)
            || src.match(/\\/image\\/([0-9a-f-]{36})/i);
          if (m && m[1]) ids.add(m[1]);
        });
        return Array.from(ids);
      })()
    `);

    // After the labs.google/fx -> flow.google migration a freshly generated video
    // tile no longer exposes its mediaId anywhere in the gallery DOM: the tile's
    // only stable identifier is its poster URL. Live probing showed that poster is
    // usually the same-origin proxy `https://flow.google.com/asb/<opaqueToken>` but
    // is *not always* — it can also be `flow-content.google/image/<uuid>` or a
    // cross-origin signed URL. A `/asb/`-only regex therefore makes a real video
    // tile invisible and the run falsely reports TIMEOUT.
    //
    // So the token is derived from whatever the poster src actually is: a
    // query-stripped origin+pathname signature. That keeps the "did a new video
    // tile appear?" comparison stable across re-renders (the signed query changes,
    // the path does not) and works for every poster shape.
    const POSTER_TOKEN_JS = `
      ((el) => {
        const s = el.currentSrc || el.src || '';
        if (!s) return '';
        try {
          const u = new URL(s, location.href);
          const asb = u.pathname.match(/\\/asb\\/([A-Za-z0-9_-]+)/);
          if (asb) return 'asb:' + asb[1];
          return 'p:' + u.host + u.pathname;
        } catch { return 'r:' + s.split('?')[0].slice(-80); }
      })`;
    const readVideoPosterTokens = () => evalOnPage<string[]>(`
      (() => {
        const key = ${POSTER_TOKEN_JS};
        return Array.from(document.querySelectorAll('flow-video-tile')).map((t) => {
          const img = t.querySelector('img');
          return img ? key(img) : '';
        });
      })()
    `);

    // Open a video tile with a real pointer click (Angular ignores synthetic
    // clicks), read the mediaId from the resulting `/edit/<mediaId>` URL, then
    // return to the gallery. The tile is picked either by poster token or by
    // index, because a lazy poster means "which tile is new?" is not always
    // answerable from the src alone. Best-effort: returns undefined when the tile
    // cannot be located or the editor URL does not expose a UUID.
    const openVideoTileAndGetId = async (
      pick: { token?: string; index?: number },
      // When the opened clip is ours, stay on its editor: the playback resolver
      // needs exactly this /edit/<mediaId> page, so bouncing to the gallery and
      // straight back cost two extra page loads per generated video.
      keepEditorIf?: (editorPrompt: string) => boolean,
    ): Promise<{ mediaId: string; editorPrompt: string } | undefined> => {
      const pos = await evalOnPage<{ x: number; y: number } | null>(`((sel) => {
        const key = ${POSTER_TOKEN_JS};
        const tiles = Array.from(document.querySelectorAll('flow-video-tile'));
        let t = null;
        if (sel.token !== undefined) {
          t = tiles.find((x) => { const i = x.querySelector('img'); return i && key(i) === sel.token; }) || null;
        } else if (sel.index !== undefined) {
          t = tiles[sel.index] || null;
        }
        if (!t) return null;
        const tileImg = t.querySelector('img');
        const tileSrc = tileImg?.currentSrc || tileImg?.getAttribute('src') || '';
        const tileText = (t.innerText || '').trim();
        if (!tileSrc || /\\b\\d{1,3}%/.test(tileText)) return null;
        t.scrollIntoView?.({ block: 'center', inline: 'center' });
        const b = t.getBoundingClientRect();
        if (b.width < 10 || b.height < 10) return null;
        return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };
      })(${JSON.stringify(pick)})`);
      if (!pos) return undefined;
      // Extend/Edit waits on the source clip's /edit/<id> editor, where Flow keeps
      // the pending extension. Live e2e 2026-10-30: the old opener matched that
      // already-current editor URL at once and then navigated to the gallery,
      // abandoning the pending Extend (it never rendered; 3 TIMEOUTs). Only accept
      // a *different* editor id, and never leave the editor when none appeared.
      const startHref = (await evalOnPage<string>(`location.href`)) ?? '';
      const startEditId = startHref.match(/\/edit\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i)?.[1];
      throwIfGenerationAborted(requestId);
      await clickAt(pos.x, pos.y);
      for (let k = 0; k < 15; k += 1) {
        throwIfGenerationAborted(requestId);
        await waitWhileNotAborted(400, requestId);
        const href = await evalOnPage<string>(`location.href`);
        const m = href && href.match(/\/edit\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
        if (!m || !m[1] || m[1] === startEditId) continue;
        // Read the clip's own prompt back so the caller can prove this tile is
        // *our* generation rather than an older clip that happens to sit at the
        // same index.
        //
        // Live probing on /edit/<mediaId> (2026-09-05) showed the rich-text
        // composer is NOT the prompt: it holds the localised placeholder
        // "Mô tả cách chỉnh sửa video này…", which made every tile look like a
        // mismatch and killed a node that had actually succeeded. The real
        // prompt renders in <flow-expandable-prompt> / .prompt-text, so that is
        // read first. The composer is only a fallback, and any text equal to a
        // known placeholder is discarded so a placeholder can never match.
        const editorPrompt = (await evalOnPage<string>(`(async () => {
          const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim();
          const PLACEHOLDER = ${JSON.stringify(EDITOR_PLACEHOLDER_PREFIXES)};
          const isPlaceholder = (t) => PLACEHOLDER.some((p) => t.toLowerCase().startsWith(p));
          const read = () => {
            for (const s of ['flow-expandable-prompt', '.prompt-text', '.expandable-prompt-container']) {
              for (const el of document.querySelectorAll(s)) {
                const t = norm(el.textContent);
                if (t.length > 3 && !isPlaceholder(t)) return t;
              }
            }
            return '';
          };
          // The editor hydrates asynchronously after navigation; give it a beat.
          for (let k = 0; k < 10; k += 1) {
            const t = read();
            if (t) return t.slice(0, 2000);
            await new Promise((resolve) => setTimeout(resolve, 500));
          }
          return '';
        })()`)) ?? '';
        if (!keepEditorIf?.(editorPrompt)) {
          await debuggerSendCommand(target, 'Page.navigate', { url: galleryUrl }).catch(() => {});
          await waitWhileNotAborted(3000, requestId);
        }
        return { mediaId: m[1], editorPrompt };
      }
      if (!startEditId) {
        await debuggerSendCommand(target, 'Page.navigate', { url: galleryUrl }).catch(() => {});
        await waitWhileNotAborted(3000, requestId);
      }
      return undefined;
    };

    try {
      const beforeIds = (await readMediaIds()) ?? [];
      // Per-tile poster tokens in DOM order. The array shape (not a deduped set)
      // is deliberate: a poster can still be '' while it lazy-loads, so the length
      // doubles as the video-tile count and the first extra entry is the new tile.
      const beforeVidTokens = (await readVideoPosterTokens()) ?? [];
      // Zero-click attribution helper: reads Flow's Zzl0ze project media listing
      // over the signed-in page session so both image and video attribution can
      // match new mediaId + prompt without clicking tiles or opening /edit/.
      const fetchProjectMediaSnapshot = async (
        rpcTimeoutMs = 8_000,
      ): Promise<{ rawPayload: unknown; entries: ProviderProjectMediaEntry[] }> => {
        try {
          const response = await timeoutable(runFlowBatchPageRpc({
            tabId,
            rpcId: FLOW_BATCH_RPC.PROJECT_MEDIA,
            fReq: buildFlowProjectMediaRequest(payload.projectId),
            maxText: 12_000_000,
          }), rpcTimeoutMs);
          const rpcPayload = firstFlowBatchPayload(response.text, FLOW_BATCH_RPC.PROJECT_MEDIA);
          const entries = extractProviderProjectMediaIndex(rpcPayload, payload.projectId);
          cachedProjectMediaBaseline = { projectId: payload.projectId, at: Date.now(), entries };
          return {
            rawPayload: rpcPayload,
            entries,
          };
        } catch {
          return { rawPayload: undefined, entries: [] };
        }
      };
      const fetchProjectMediaIndex = async (rpcTimeoutMs = 8_000): Promise<ProviderProjectMediaEntry[]> =>
        (await fetchProjectMediaSnapshot(rpcTimeoutMs)).entries;
      const isVideoMediaReadyViaAs29s = async (candidateMediaId: string): Promise<boolean> => {
        try {
          const response = await timeoutable(runFlowBatchPageRpc({
            tabId,
            rpcId: FLOW_BATCH_RPC.MEDIA,
            fReq: buildFlowMediaRequest(candidateMediaId),
            maxText: 500_000,
          }), 5_000);
          const mediaPayload = firstFlowBatchPayload(response.text, FLOW_BATCH_RPC.MEDIA);
          return Boolean(readFlowMediaUrls(mediaPayload, candidateMediaId).video);
        } catch {
          return false;
        }
      };
      const readReadyImageMediaUrlViaAs29s = async (
        candidateMediaId: string,
        secondaryAssetId?: string,
      ): Promise<string | undefined> => {
        const idsToCheck = [candidateMediaId];
        if (secondaryAssetId && secondaryAssetId.toLowerCase() !== candidateMediaId.toLowerCase()) {
          idsToCheck.push(secondaryAssetId);
        }
        for (const id of idsToCheck) {
          try {
            const response = await timeoutable(runFlowBatchPageRpc({
              tabId,
              rpcId: FLOW_BATCH_RPC.MEDIA,
              fReq: buildFlowMediaRequest(id),
              maxText: 500_000,
            }), 5_000);
            const mediaPayload = firstFlowBatchPayload(response.text, FLOW_BATCH_RPC.MEDIA);
            const url = readFlowMediaUrls(mediaPayload, id).image;
            if (isReadyFlowImageUrl(url)) return url;
          } catch {
            /* try next candidate id or rely on DOM readiness */
          }
        }
        return undefined;
      };
      const inspectDomImageTileState = async (candidateMediaId: string): Promise<FlowImageDomTileState> => {
        await pumpHiddenVirtualScrollFrame(target).catch(() => undefined);
        const state = await evalOnPage<FlowImageDomTileState>(`((id) => {
          const targetLower = String(id || '').toLowerCase();
          const attrMatches = (node) => {
            if (!node || typeof node.getAttribute !== 'function') return false;
            for (const key of ['data-media-id', 'data-asset-id', 'data-id']) {
              if (String(node.getAttribute(key) || '').toLowerCase() === targetLower) return true;
            }
            return false;
          };
          const toAbs = (raw) => {
            const trimmed = String(raw || '').trim();
            if (!trimmed) return '';
            try { return new URL(trimmed, location.href).href; } catch { return ''; }
          };
          let host = Array.from(document.querySelectorAll('[data-media-id], [data-asset-id], [data-id]'))
            .find((el) => attrMatches(el) && !el.closest('flow-prompt-box, [role="dialog"], .cdk-overlay-pane')) || null;
          let img = host
            ? (host.tagName === 'IMG' ? host : host.querySelector('img'))
            : null;
          if (!img) {
            img = Array.from(document.querySelectorAll('img')).find((candidate) => {
              if (candidate.closest('flow-prompt-box, [role="dialog"], .cdk-overlay-pane')) return false;
              const src = String(candidate.currentSrc || candidate.src || candidate.getAttribute('src') || '');
              return src.toLowerCase().includes('/image/' + targetLower);
            }) || null;
            if (img && !host) host = img;
          }
          if (!host) return { mounted: false, generating: false, loaded: false };
          const tile = host.closest('flow-image-tile, flow-tile-container, [role="listitem"]') || host;
          const tileText = (tile.innerText || '').replace(/\\s+/g, ' ').trim();
          const hasVisibleSpinner = Array.from(tile.querySelectorAll(
            'mat-progress-spinner, mat-spinner, mat-progress-bar, [role="progressbar"], .loading-spinner, .generating-indicator',
          )).some((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 2 && r.height > 2;
          });
          const src = img ? toAbs(img.currentSrc || img.src || img.getAttribute('src')) : '';
          const loaded = Boolean(img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0 && src);
          const generating = hasVisibleSpinner || (!loaded && /\\b\\d{1,3}%/.test(tileText));
          return { mounted: true, generating, loaded, src: src || undefined };
        })(${JSON.stringify(candidateMediaId)})`).catch(() => undefined);
        return state ?? { mounted: false, generating: false, loaded: false };
      };
      const confirmImageReady = async (
        candidateMediaId: string,
        entry?: ProviderProjectMediaEntry,
      ) => {
        const dom = await inspectDomImageTileState(candidateMediaId);
        if (dom.mounted && (dom.generating || (!dom.loaded && !isReadyFlowImageUrl(dom.src)))) {
          return evaluateFlowImageReadiness({ dom, rpcPreviewUrl: entry?.previewUrl });
        }
        const as29sImageUrl = await readReadyImageMediaUrlViaAs29s(candidateMediaId, entry?.assetId);
        return evaluateFlowImageReadiness({
          dom,
          rpcPreviewUrl: entry?.previewUrl,
          as29sImageUrl,
        });
      };
      const needsFreshMediaFingerprints = Boolean(
        payload.startImage?.mediaId
        || payload.endImage?.mediaId
        || (payload.imageRefs && payload.imageRefs.length > 0),
      );
      const reusableBaseline = !needsFreshMediaFingerprints
        && cachedProjectMediaBaseline
        && cachedProjectMediaBaseline.projectId === payload.projectId
        && (Date.now() - cachedProjectMediaBaseline.at) < PROJECT_MEDIA_INDEX_CACHE_TTL_MS
        ? cachedProjectMediaBaseline.entries
        : null;
      const beforeRpcEntries = reusableBaseline ?? await fetchProjectMediaIndex(4_000);
      const rpcEntryAsbFp = (id?: string): string => {
        if (!id) return '';
        const low = id.toLowerCase();
        const match = beforeRpcEntries.find((entry) => entry.mediaId.toLowerCase() === low);
        return asbFingerprint(match?.thumbnailUrl || match?.previewUrl || '') ?? '';
      };
      let expectedStartAsbFp = rpcEntryAsbFp(payload.startImage?.mediaId);
      const expectedEndAsbFp = rpcEntryAsbFp(payload.endImage?.mediaId);
      // Verified fingerprints = RPC token + any fresh token the frame picker proved
      // for this exact mediaId during preflight binding (see flowFrameFingerprints).
      const startFpArg = (id: string | undefined) => JSON.stringify(verifiedFrameFps(payload.projectId, id, [expectedStartAsbFp]));
      const endFpArg = (id: string | undefined) => JSON.stringify(verifiedFrameFps(payload.projectId, id, [expectedEndAsbFp]));
      const beforeRpcVideoIds = isVideoKind(payload.kind)
        ? beforeRpcEntries
            .filter((entry) => entry.mediaType === 'VIDEO')
            .map((entry) => entry.mediaId)
        : [];
      const beforeRpcImageIds = !isVideoKind(payload.kind)
        ? beforeRpcEntries
            .filter((entry) => entry.mediaType === 'IMAGE')
            .map((entry) => entry.mediaId)
        : [];
      const beforeVideoBaselineIds = [...new Set([...beforeIds, ...beforeRpcVideoIds])];
      const beforeImageBaselineIds = [...new Set([...beforeIds, ...beforeRpcImageIds])];
      const beforeImageBaselineSet = new Set(beforeImageBaselineIds.map((id) => id.toLowerCase()));

      // Explicitly set the composer mode before interacting with media / prompt.
      throwIfGenerationAborted(requestId);
      if (!isExtendForwardPayload(payload)) {
        await setComposerMode(payload.kind);
      }

      // syncAndVerifyBeforeGenerate already binds and verifies the semantic
      // Start slot. Keep the older tile path only as a recovery path if that
      // exact binding drifted between preflight and debugger attachment.
      const exactStartAlreadyBound = payload.kind === 'i2v' && payload.startImage?.mediaId
        ? Boolean((await evalOnPage<{ ok?: boolean }>(
            `(${FLOW_FRAME_BINDING_SRC})(${JSON.stringify(payload.startImage.mediaId)}, ${JSON.stringify(payload.projectId)}, 'start', ${startFpArg(payload.startImage.mediaId)})`,
          ))?.ok)
        : false;

      if (payload.kind === 'i2v' && !exactStartAlreadyBound) {
        const startImageId = payload.startImage?.mediaId;
        if (!startImageId) throw bridgeError('INVALID_INPUT', 'Image-to-Video requires startImage.mediaId.', false);

        // Dismiss any stray overlay/menu/picker left open by an earlier attempt
        // before interacting with gallery tiles or frame slots.
        for (let esc = 0; esc < 4; esc += 1) {
          throwIfGenerationAborted(requestId);
          const hasPane = await evalOnPage<boolean>(`Boolean([...document.querySelectorAll('.cdk-overlay-pane, .cdk-overlay-backdrop, [role="menu"][data-state="open"], .mat-mdc-menu-panel')].some((el) => el.getBoundingClientRect().width > 0))`);
          if (!hasPane) break;
          await debuggerSendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => undefined);
          await debuggerSendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => undefined);
          await waitWhileNotAborted(150, requestId);
        }

        // Primary path: bind via the exact gallery tile's context menu
        // (hover -> "more_vert" -> "Tạo ảnh động" / motion_blur). When the tile
        // is virtualized off-screen, hidden in narrow/mobile layout, or the menu
        // click leaves the slot empty, fall through cleanly to the hardened
        // Start Frame slot picker (`bindFrameSlotViaPicker`) before failing closed.
        const tileReadyBudgetMs = expectedStartAsbFp ? 2_500 : START_FRAME_TILE_READY_TIMEOUT_MS;
        const tileReady = await pollUntil(async () => {
          throwIfGenerationAborted(requestId);
          return Boolean((await evalOnPage<{ ready?: boolean }>(
            `(${FLOW_EXACT_TILE_READY_SRC})(${JSON.stringify(startImageId)})`,
          ))?.ready);
        }, { timeoutMs: tileReadyBudgetMs, intervalMs: 400 });

        let tileMenuClicked = false;
        if (tileReady) {
          const mediaCenter = await evalOnPage<{ ok?: boolean; reason?: string; x?: number; y?: number }>(
            `(${FLOW_SCROLL_TILE_CLEAR_OF_COMPOSER_SRC})(${JSON.stringify(startImageId)})`,
          );
          if (mediaCenter?.ok && mediaCenter.x !== undefined && mediaCenter.y !== undefined) {
            await pumpHiddenVirtualScrollFrame(target);
            await debuggerSendCommand(target, 'Input.dispatchMouseEvent', {
              type: 'mouseMoved', x: mediaCenter.x, y: mediaCenter.y,
            });
            await waitWhileNotAborted(450, requestId);

            const moreVert = await evalOnPage<{ ok?: boolean; reason?: string; x?: number; y?: number; openedDirectly?: boolean }>(
              `(${FLOW_FIND_TILE_MORE_BUTTON_SRC})(${JSON.stringify(startImageId)}, false)`,
            );
            if (moreVert?.ok) {
              if (!moreVert.openedDirectly && moreVert.x !== undefined && moreVert.y !== undefined) {
                await clickAt(moreVert.x, moreVert.y);
              }
              await waitWhileNotAborted(550, requestId);

              let motionItem = await evalOnPage<{ ok?: boolean; reason?: string; x?: number; y?: number; clickedDirectly?: boolean }>(
                `(${FLOW_FIND_ANIMATE_MENU_ITEM_SRC})(false)`,
              );
              // If the pointer click on more_vert missed (e.g. .hover-overlay faded),
              // force semantic button.click() on the exact tile trigger once.
              if (!motionItem?.ok && !moreVert.openedDirectly) {
                const directMore = await evalOnPage<{ ok?: boolean; openedDirectly?: boolean }>(
                  `(${FLOW_FIND_TILE_MORE_BUTTON_SRC})(${JSON.stringify(startImageId)}, true)`,
                );
                if (directMore?.ok) {
                  await waitWhileNotAborted(450, requestId);
                  motionItem = await evalOnPage<{ ok?: boolean; reason?: string; x?: number; y?: number; clickedDirectly?: boolean }>(
                    `(${FLOW_FIND_ANIMATE_MENU_ITEM_SRC})(false)`,
                  );
                }
              }
              for (let retry = 0; retry < 5 && !motionItem?.ok; retry += 1) {
                await waitWhileNotAborted(180, requestId);
                motionItem = await evalOnPage<{ ok?: boolean; reason?: string; x?: number; y?: number; clickedDirectly?: boolean }>(
                  `(${FLOW_FIND_ANIMATE_MENU_ITEM_SRC})(false)`,
                );
              }
              if (motionItem?.ok) {
                tileMenuClicked = true;
                if (!motionItem.clickedDirectly && motionItem.x !== undefined && motionItem.y !== undefined) {
                  await clickAt(motionItem.x, motionItem.y);
                  await waitWhileNotAborted(250, requestId);
                  // If mat-menu animation swallowed the pointer click and the item
                  // is still mounted in the open menu, click it semantically in DOM.
                  const stillOpen = await evalOnPage<{ ok?: boolean }>(
                    `(${FLOW_FIND_ANIMATE_MENU_ITEM_SRC})(true)`,
                  );
                  if (stillOpen?.ok) await waitWhileNotAborted(250, requestId);
                } else {
                  await waitWhileNotAborted(300, requestId);
                }
              }
            }
          }
        }

        // Fail closed: confirm the composer now has the exact upstream image as
        // its bound start thumbnail before we allow generation. This prevents
        // an I2V run from using whatever tile happened to be "last selected".
        let bindCheckExpression = `(${FLOW_FRAME_BINDING_SRC})(${JSON.stringify(startImageId)}, ${JSON.stringify(payload.projectId)}, 'start', ${startFpArg(startImageId)})`;
        let bindCheck: { ok?: boolean; reason?: string } | undefined;
        if (tileMenuClicked) {
          await pollUntil(async () => {
            throwIfGenerationAborted(requestId);
            bindCheck = await evalOnPage<{ ok?: boolean; reason?: string }>(bindCheckExpression);
            return Boolean(bindCheck?.ok);
          }, { timeoutMs: 4_500 });
        }

        // Hardened fallback: if tile context menu missed, left slot-empty, or the
        // tile was virtualized off-screen, bind via Flow's Start Frame slot picker
        // (`Bắt đầu` -> `<flow-add-menu-popover-content>`) with RPC `/asb/` lookup,
        // search reset, virtualized scroll wrap, and strict exact-identity verify.
        if (!bindCheck?.ok) {
          console.info('[FlowGraph] I2V tile Animate path left start slot unbound; recovering via Start Frame picker', {
            startImageId,
            reason: bindCheck?.reason ?? (tileReady ? 'tile-menu-unactivated' : 'tile-not-mounted'),
          });
          const pickerResult = await bindFrameSlotViaPicker({
            target,
            tab: composerTab,
            expectedProjectId: payload.projectId,
            slot: 'start',
            mediaId: startImageId,
            requestId,
            cachedRpcEntries: beforeRpcEntries,
            clearStaleEndOnModeSwitch: true,
          });
          if (pickerResult.asbFp && pickerResult.asbFp !== expectedStartAsbFp) {
            expectedStartAsbFp = pickerResult.asbFp;
          }
          // Always rebuild: the picker may have proven an extra fresh /asb/ token.
          bindCheckExpression = `(${FLOW_FRAME_BINDING_SRC})(${JSON.stringify(startImageId)}, ${JSON.stringify(payload.projectId)}, 'start', ${startFpArg(startImageId)})`;
          if (!pickerResult.ok) {
            console.info('[FlowGraph] I2V Start Frame picker did not verify immediately', JSON.stringify({
              startImageId,
              reason: pickerResult.reason ?? null,
              hasFp: Boolean(expectedStartAsbFp),
            }));
          }
          await pollUntil(async () => {
            throwIfGenerationAborted(requestId);
            bindCheck = await evalOnPage<{ ok?: boolean; reason?: string }>(bindCheckExpression);
            return Boolean(bindCheck?.ok);
          }, { timeoutMs: START_FRAME_BIND_VERIFY_TIMEOUT_MS });
        }

        if (!bindCheck?.ok) {
          throw bridgeError(
            'MEDIA_FAILED',
            `Upstream image ${startImageId} was not bound as the Flow video start image (${bindCheck?.reason ?? 'unknown'}).`,
            true,
          );
        }
      }

      // Slate updates its DOM before every internal React state transition has fully
      // settled. Preflight normally committed the prompt already. Only repeat a
      // physical edit if it drifted, and suppress that extension-originated CDP
      // echo before Chrome exposes it as a trusted `beforeinput` event.
      // Google Flow hard caps prompt input at 1,200 characters. If model enhancement produced > 1200 chars,
      // safely slice at word boundary so Google Flow Generate button never gets disabled.
      const safePrompt = expectedSubmittedPrompt(prompt);
      const normalizedPrompt = safePrompt;
      const readComposerText = async (): Promise<string> => String(await evalOnPage<string>(`(() => {
        const ed = document.querySelector('[data-slate-editor="true"][contenteditable="true"]')
          || document.querySelector('.ProseMirror[contenteditable="true"]')
          || document.querySelector('[role="textbox"][contenteditable="true"]');
        return ed?.innerText || ed?.textContent || '';
      })()`) ?? '');
      let promptCommitted = composerPromptMatchesExpected(await readComposerText(), normalizedPrompt);
      const assertPromptReadyToSubmit = async () => {
        throwIfGenerationAborted(requestId);
        if (payload.kind === 't2v') await ensureT2VComposerClean(tab,payload.projectId,'verify');
        throwIfGenerationAborted(requestId);
        if (!composerPromptMatchesExpected(await readComposerText(), normalizedPrompt)) {
          throw bridgeError(
            'INVALID_INPUT',
            'Composer prompt does not match the submitted prompt. Generation aborted.',
            false,
          );
        }
      };
      const extendForwardRun = isExtendForwardPayload(payload);
      // Extend Forward proof: Flow's own "Mở rộng" chip must be on the composer.
      // Self-heal once by re-engaging; never open Settings (that leaves extend mode).
      const assertExtendModeReadyToSubmit = async () => {
        throwIfGenerationAborted(requestId);
        let chip = String(await evalOnPage<string>(EXTEND_CHIP_TEXT_EXPRESSION) ?? '');
        if (!chip) {
          const again = await evalOnPage<{ ok: boolean; stage: string; chip: string }>(EXTEND_ENGAGE_EXPRESSION);
          console.info('[FlowGraph] extend re-engage before submit', JSON.stringify(again ?? {}));
          chip = String(again?.chip ?? '');
        }
        if (!chip) {
          throw bridgeError(
            'MEDIA_FAILED',
            'EXTEND_MODE_NOT_ENGAGED: Flow left Extend ("Mở rộng") mode before Generate, so nothing was submitted.',
            false,
          );
        }
        if (payload.modelLabel) {
          console.info('[FlowGraph Sync] Extend uses Flow-committed model', JSON.stringify({ requested: payload.modelLabel, committed: extendChipModelLabel(chip) }));
        }
      };
      const assertModeReadyToSubmit = async () => {
        if (extendForwardRun) return assertExtendModeReadyToSubmit();
        throwIfGenerationAborted(requestId);
        const chip = String(await evalOnPage<string>(`(() => {
          const btn = document.querySelector('button.settings-trigger-button');
          return btn ? (btn.innerText || '').replace(/\\s+/g, ' ').trim() : '';
        })()`) ?? '');
        if (!canSubmitGenerateWithComposerMode({ kind: payload.kind, liveChipText: chip })) {
          throw bridgeError(
            'INVALID_INPUT',
            `Composer mode does not match ${payload.kind} (chip: ${chip || 'none'}). Generation aborted.`,
            false,
          );
        }
      };
      const assertModelReadyToSubmit = async () => {
        throwIfGenerationAborted(requestId);
        if (!payload.modelLabel) return;
        if (extendForwardRun) return;
        // The compact composer chip no longer exposes the model name. Reuse the
        // exact Settings-menu verifier so Generate can never accept a stale or
        // different provider model (for example Studio Omni vs Flow Veo Lite).
        await bindRealtimeModelCached(tab, payload.modelLabel, { kind: payload.kind });
        throwIfGenerationAborted(requestId);
      };
      const assertMediaReadyToSubmit = async () => {
        throwIfGenerationAborted(requestId);
        if (payload.kind === 'i2v') {
          const proof = await evalOnPage<{ ok?: boolean; reason?: string }>(
            `(${FLOW_FRAME_BINDING_SRC})(${JSON.stringify(payload.startImage?.mediaId ?? '')}, ${JSON.stringify(payload.projectId)}, 'start', ${startFpArg(payload.startImage?.mediaId)})`,
          );
          if (!proof?.ok) {
            throw bridgeError('MEDIA_FAILED', `Exact Start Frame changed before Generate (${proof?.reason ?? 'unverified'}). Nothing was submitted.`, false);
          }
        }
        if (payload.kind === 'interpolation') {
          const startId = payload.startImage?.mediaId;
          const endId = payload.endImage?.mediaId;
          const startBound = !startId || Boolean((await evalOnPage<{ ok?: boolean }>(
            `(${FLOW_FRAME_BINDING_SRC})(${JSON.stringify(startId)}, ${JSON.stringify(payload.projectId)}, 'start', ${startFpArg(startId)})`,
          ))?.ok);
          const endBound = !endId || Boolean((await evalOnPage<{ ok?: boolean }>(
            `(${FLOW_FRAME_BINDING_SRC})(${JSON.stringify(endId)}, ${JSON.stringify(payload.projectId)}, 'end', ${endFpArg(endId)})`,
          ))?.ok);
          if (!canSubmitGenerateWithMediaBindings({
            kind: 'interpolation',
            hasStart: Boolean(startId),
            hasEnd: Boolean(endId),
            startBound,
            endBound,
          })) {
            throw bridgeError(
              'MEDIA_FAILED',
              `Interpolation frames were not verified before Generate (start ${startId ?? 'none'} bound=${startBound}, end ${endId ?? 'none'} bound=${endBound}).`,
              false,
            );
          }
        }
        if (payload.kind === 't2i' && !(payload.imageRefs && payload.imageRefs.length > 0)) {
          await ensureT2VComposerClean(tab, payload.projectId, 'verify');
        }
        if ((payload.kind === 'reference' || payload.kind === 't2i') && payload.imageRefs && payload.imageRefs.length > 0) {
          const expected = payload.imageRefs.map((ref) => ref.mediaId.trim().toLowerCase());
          const buildPairs = (entries: ProviderProjectMediaEntry[]) => buildReferenceAsbPairs({
            rpcEntries: entries,
            verifiedByMediaId: expected.map((id) => {
              const entry = entries.find((e) => e.mediaId.toLowerCase() === id);
              return {
                mediaId: id,
                fps: verifiedFrameFps(payload.projectId, id, [
                  asbFingerprint(entry?.thumbnailUrl || entry?.previewUrl || ''),
                ]),
              };
            }),
          });
          let applied = (await evalOnPage<string[]>(
            `(${FLOW_READ_REFERENCE_CHIP_IDS_SRC})(${JSON.stringify(buildPairs(beforeRpcEntries))})`,
          )) ?? [];
          if (!referenceMediaExactlyBound(expected, applied) && (applied.includes('__unverified__') || beforeRpcEntries.length === 0)) {
            const freshEntries = await fetchProjectMediaIndex(8_000);
            if (freshEntries.length > 0) {
              applied = (await evalOnPage<string[]>(
                `(${FLOW_READ_REFERENCE_CHIP_IDS_SRC})(${JSON.stringify(buildPairs(freshEntries))})`,
              )) ?? [];
            }
          }
          const referenceBound = referenceMediaExactlyBound(expected, applied);
          if (!canSubmitGenerateWithMediaBindings({
            kind: payload.kind,
            hasRefs: true,
            referenceBound,
          })) {
            throw bridgeError(
              'MEDIA_FAILED',
              `Flow Reference Media was not verified before Generate (requested ${expected.join(', ')}, bound ${applied.join(', ')}).`,
              false,
            );
          }
        }
      };
      if (!promptCommitted) {
        await timeoutable(chrome.tabs.sendMessage(tabId, {
          type: 'FLOWGRAPH_SYNC_SUPPRESS_ECHO',
          field: 'prompt',
          value: normalizedPrompt,
        }), 2_000).catch(() => undefined);
        const editor = await evalOnPage<{ ok?: boolean; x?: number; y?: number }>(`(() => {
          const ed = document.querySelector('[data-slate-editor="true"][contenteditable="true"]')
            || document.querySelector('.ProseMirror[contenteditable="true"]')
            || document.querySelector('[role="textbox"][contenteditable="true"]');
          if (!ed) return { ok: false };
          ed.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
          const rect = ed.getBoundingClientRect();
          return rect.width && rect.height
            ? { ok: true, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
            : { ok: false };
        })()`);
        if (editor?.ok && editor.x !== undefined && editor.y !== undefined) {
          await clickAt(editor.x, editor.y);
          await waitWhileNotAborted(200, requestId);
          // Clear existing text
          await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
            type: 'keyDown', key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17,
          });
          await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
            type: 'rawKeyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2,
          });
          await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
            type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2,
          });
          await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
            type: 'keyUp', key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17,
          });
          await waitWhileNotAborted(randomPauseMs(80, 160), requestId);
          await debuggerSendCommand(target, 'Input.insertText', { text: safePrompt });
          await waitWhileNotAborted(randomPauseMs(180, 320), requestId);

          // Wake Angular/ProseMirror dirty detection using trusted CDP key events
          // (Space then Backspace) instead of deprecated document.execCommand or
          // untrusted synthetic input/change events.
          await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
            type: 'keyDown', key: ' ', code: 'Space', text: ' ', unmodifiedText: ' ', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32,
          }).catch(() => undefined);
          await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
            type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32,
          }).catch(() => undefined);
          await waitWhileNotAborted(randomPauseMs(60, 120), requestId);
          await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
            type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8,
          }).catch(() => undefined);
          await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
            type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8,
          }).catch(() => undefined);
          await waitWhileNotAborted(randomPauseMs(200, 360), requestId);
        }
      }

      // Wait until the visible editor really contains the prompt, then give Flow
      // a short natural stabilization window before clicking Generate.
      const promptDeadline = Date.now() + 4_000;
      while (Date.now() < promptDeadline) {
        promptCommitted = composerPromptMatchesExpected(await readComposerText(), normalizedPrompt);
        if (promptCommitted) break;
        await waitWhileNotAborted(150, requestId);
      }
      if (!promptCommitted) {
        await assertPromptReadyToSubmit();
      }
      await waitWhileNotAborted(randomPauseMs(950, 1_550), requestId);

      let generateButton: { ok?: boolean; reason?: string; detail?: string; x?: number; y?: number } | null | undefined = null;
      for (let attempt = 0; attempt < 12; attempt++) {
        throwIfGenerationAborted(requestId);
        generateButton = await evalOnPage<{
          ok?: boolean;
          reason?: string;
          detail?: string;
          x?: number;
          y?: number;
        }>(`(() => {
          const buttons = Array.from(document.querySelectorAll('button'));
          const gen = buttons.find((button) => {
            const aria = (button.getAttribute('aria-label') || '').trim().toLowerCase();
            if (button.classList.contains('generate-icon-button')
              || /bắt đầu tạo|start creat|begin creat/.test(aria)) {
              return true;
            }
            const icon = Array.from(button.querySelectorAll('i.google-symbols, .google-symbols'))
              .find((candidate) => (candidate.textContent || '').trim() === 'arrow_forward');
            return Boolean(icon);
          });
          if (!gen) {
            const warning = buttons.find((button) => {
              const r = button.getBoundingClientRect();
              if (!r.width || !r.height) return false;
              const aria = (button.getAttribute('aria-label') || '').trim();
              return button.classList.contains('prompt-warning-button')
                || /không đủ tín dụng|insufficient credits?|not enough credits?/i.test(aria);
            });
            if (warning) {
              return {
                ok: false,
                reason: 'insufficient-credits',
                detail: (warning.getAttribute('aria-label') || warning.textContent || 'Insufficient credits').trim(),
              };
            }
            return { ok: false, reason: 'generate-button-not-found' };
          }

          // If disabled, click editor or dispatch input event to ensure Angular notices prompt commit
          if (gen.disabled || gen.getAttribute('aria-disabled') === 'true') {
            const ed = document.querySelector('[data-slate-editor="true"][contenteditable="true"]')
              || document.querySelector('.ProseMirror[contenteditable="true"]')
              || document.querySelector('[role="textbox"][contenteditable="true"]');
            if (ed) {
              ed.dispatchEvent(new Event('input', { bubbles: true }));
              ed.dispatchEvent(new Event('change', { bubbles: true }));
            }
          }

          gen.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
          const rect = gen.getBoundingClientRect();
          if (!rect.width || !rect.height) return { ok: false, reason: 'generate-button-not-visible' };
          return {
            ok: !gen.disabled && gen.getAttribute('aria-disabled') !== 'true',
            reason: (gen.disabled || gen.getAttribute('aria-disabled') === 'true') ? 'generate-button-disabled' : undefined,
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
          };
        })()`);
        if (generateButton?.ok || generateButton?.reason === 'insufficient-credits') break;
        await waitWhileNotAborted(600, requestId);
      }

      if (generateButton?.reason === 'insufficient-credits') {
        throw bridgeError(
          'INSUFFICIENT_CREDITS',
          `Google Flow reported insufficient credits (${generateButton.detail || 'not enough credits'}).`,
          false,
        );
      }
      if (!generateButton?.ok || generateButton.x === undefined || generateButton.y === undefined) {
        throw bridgeError(
          'INVALID_INPUT',
          `Google Flow Generate button is not ready (${generateButton?.reason ?? 'unknown'}).`,
          true,
        );
      }
      throwIfGenerationAborted(requestId);

      // Click the actual visible arrow button through the DevTools Input domain.
      // Do not force-enable the control or synthesize a reCAPTCHA token; Google Flow
      // remains responsible for its normal UI/security checks.
      //
      // The coordinates measured above are already stale by the time the debugger
      // attaches: committing a long prompt makes Flow's ProseMirror editor grow from
      // one line to several, which pushes the whole composer band (and the Generate
      // button with it) down by tens of pixels. A click at the pre-growth coordinate
      // silently lands inside the prompt editor instead, so Flow never starts the
      // render and we burn the full wait window. Re-measure and hit-test immediately
      // before every attempt, then confirm the click actually registered — the real
      // submit both clears the prompt editor and disables the button.
      const measureGenerateButton = () =>
        evalOnPage<{ x?: number; y?: number; disabled?: boolean; hitOk?: boolean }>(`(() => {
          const gen = Array.from(document.querySelectorAll('button')).find((b) =>
            b.classList.contains('generate-icon-button'));
          if (!gen) return {};
          const rect = gen.getBoundingClientRect();
          if (!rect.width || !rect.height) return {};
          const x = rect.left + rect.width / 2;
          const y = rect.top + rect.height / 2;
          const hit = document.elementFromPoint(x, y);
          const hitOk = Boolean(hit && (hit === gen || gen.contains(hit)));
          return { x, y, disabled: Boolean(gen.disabled), hitOk };
        })()`);

      // Re-measure and hit-test the Generate button right before dispatching the
      // CDP pointer click because assertScalar/ModelReadyToSubmit may have opened
      // and closed Settings overlays or shifted composer height since `fresh` was read.
      const clickAtCenter = async (x: number, y: number, opts?: { isRetry?: boolean }): Promise<void> => {
        let targetX = x;
        let targetY = y;
        if (!opts?.isRetry) {
          for (let recheck = 0; recheck < 6; recheck += 1) {
            const live = await measureGenerateButton();
            if (live?.disabled) return;
            if (live?.hitOk && live.x !== undefined && live.y !== undefined) {
              targetX = live.x;
              targetY = live.y;
              break;
            }
            if (recheck < 5) await waitWhileNotAborted(150, requestId);
          }
        }
        await cdpClickAt(target, targetX, targetY, randomClickHoldMs(), requestId);
      };

      // A real submit consumes the prompt: Flow clears the editor back to its
      // placeholder. Treat "the typed prompt is gone" as the acceptance signal
      // instead of trusting that a dispatched click landed on the button.
      const promptConsumed = () =>
        evalOnPage<boolean>(`((expected) => {
          const ed = document.querySelector('[data-slate-editor="true"][contenteditable="true"]')
            || document.querySelector('.ProseMirror[contenteditable="true"]')
            || document.querySelector('[role="textbox"][contenteditable="true"]');
          if (!ed) return false;
          const text = (ed.textContent || '').replace(/\\s+/g, ' ').trim();
          return text.length === 0 || !text.includes(expected);
        })(${JSON.stringify(normalizedPrompt)})`);

      let submitAccepted = false;
      const submitTrace: string[] = [];
      const submitStartedAt = Date.now();
      // Capture the new media id from Flow's own Generate response so the video
      // wait does not have to open the clip editor just to learn it.
      const capturedMediaIds: string[] = [];
      const observedAsbToMediaId = new Map<string, string>();
      const recordObservedMedia = (body: string) => {
        const excl = [...inputMediaIds, payload.projectId];
        for (const id of extractVideoUrlMediaIds(body, excl)) if (!capturedMediaIds.includes(id)) capturedMediaIds.push(id);
        for (const { fp, mediaId } of extractAsbMediaPairs(body, excl)) {
          const prev = observedAsbToMediaId.get(fp);
          if (!prev) observedAsbToMediaId.set(fp, mediaId);
          else if (prev !== mediaId) observedAsbToMediaId.set(fp, '__ambiguous__');
        }
      };
      // Ids seen in the batchexecute Generate reply: hints only (the reply is
      // unkeyed protobuf-JSON), recorded in the trace when a candidate matches.
      const responseHintIds: string[] = [];
      const generateRequests = new Map<string, string>();
      const extendRpcRequestIds = new Set<string>();
      let extendRpcPending = 0;
      let extendRpcResponseCount = 0;
      let extendRpcHintCount = 0;
      const inputMediaIds = [payload.projectId, payload.startImage?.mediaId, payload.endImage?.mediaId, payload.videoInput?.mediaId,
        ...(payload.imageRefs ?? []).map((ref) => ref.mediaId)].filter((id): id is string => Boolean(id));
      let submitPostsLogged = 0;
      let flowNetworkErrorCode: string | undefined;
      const flowPostRequests = new Map<string, string>();
      const pendingPostDataChecks = new Map<string, Promise<void>>();
      let flowErrorBodiesRead = 0;
      // T2I x2–x4: every image this submit produced must be attested by one of
      // its own prompt-carrying image RPC responses (spec 2026-11-05).
      const collectionNetwork = collection ? new FlowUiCollectionNetworkTracker(normalizedPrompt, inputMediaIds) : undefined;
      if (collection) collection.network = collectionNetwork;
      let networkCaptureOpen = true;
      const observeCollectionNetwork = (method: string, p: { requestId?: string; request?: { url?: string; method?: string; postData?: string } }) => {
        if (!networkCaptureOpen || !collectionNetwork || !p.requestId) return;
        const id = p.requestId;
        if (method === 'Network.requestWillBeSent' && p.request?.url) {
          if (collectionNetwork.onRequestWillBeSent(id, p.request.url, p.request.method, p.request.postData) !== 'NEEDS_POST_DATA') return;
          void chrome.debugger.sendCommand(target, 'Network.getRequestPostData', { requestId: id })
            .then((reply) => { if (networkCaptureOpen) collectionNetwork.onPostData(id, String((reply as { postData?: string } | undefined)?.postData ?? '')); })
            .catch(() => { if (networkCaptureOpen) collectionNetwork.onPostData(id, undefined); });
        } else if ((method === 'Network.loadingFinished' || method === 'Network.loadingFailed') && collectionNetwork.isTracked(id)) {
          if (method === 'Network.loadingFailed') { collectionNetwork.onResponseBody(id, ''); return; }
          void chrome.debugger.sendCommand(target, 'Network.getResponseBody', { requestId: id })
            .then((reply) => {
              if (!networkCaptureOpen) return;
              const r = (reply ?? {}) as { body?: string; base64Encoded?: boolean };
              collectionNetwork.onResponseBody(id, r.base64Encoded ? atob(r.body ?? '') : String(r.body ?? ''));
            })
            .catch(() => { if (networkCaptureOpen) collectionNetwork.onResponseBody(id, ''); });
        }
      };
      const handleLoadingFinished = async (reqId: string) => {
        const pendingCheck = pendingPostDataChecks.get(reqId);
        if (pendingCheck) {
          await Promise.race([
            pendingCheck.catch(() => undefined),
            new Promise((resolve) => setTimeout(resolve, 400)),
          ]);
        }
        if (!networkCaptureOpen) return;
        if (generateRequests.has(reqId)) {
          const path = generateRequests.get(reqId);
          generateRequests.delete(reqId);
          const wasExtendRpc = extendRpcRequestIds.delete(reqId);
          void chrome.debugger.sendCommand(target, 'Network.getResponseBody', { requestId: reqId })
            .then((reply) => {
              if (!networkCaptureOpen) return;
              const r = (reply ?? {}) as { body?: string; base64Encoded?: boolean };
              const body = r.base64Encoded ? atob(r.body ?? '') : String(r.body ?? '');
              recordObservedMedia(body);
              const code = extractFlowErrorCode(body);
              if (code) {
                flowNetworkErrorCode = code;
                submitTrace.push(`neterr:${code}`);
                if (/UNUSUAL_ACTIVITY|TOO_MUCH_TRAFFIC/i.test(code)) {
                  void flowGeneratePacer.observeError(new Error(code));
                }
              }
              if (path?.endsWith('#be')) {
                const hints = extractBatchexecuteUuids(body, inputMediaIds).slice(0, 8);
                for (const id of hints) if (!responseHintIds.includes(id)) responseHintIds.push(id);
                if (wasExtendRpc && !code && hints.length > 0) {
                  extendRpcResponseCount += 1;
                  extendRpcHintCount += hints.length;
                }
                console.info('[FlowGraph] generate response captured', JSON.stringify({ path, ids: hints, hint: true, code, bytes: body.length }));
                submitTrace.push(`resphint${hints.length}`);
                return;
              }
              const ids = extractGeneratedMediaIds(body, inputMediaIds);
              for (const id of ids) if (!capturedMediaIds.includes(id)) capturedMediaIds.push(id);
              console.info('[FlowGraph] generate response captured', JSON.stringify({ path, ids }));
              submitTrace.push(`resp${ids.length}`);
            })
            .catch(() => undefined)
            .finally(() => {
              if (wasExtendRpc) extendRpcPending = Math.max(0, extendRpcPending - 1);
            });
        } else if (flowPostRequests.has(reqId)) {
          // Flow's batchexecute replies carry provider error codes (quota, policy,
          // session). Only error codes are read from them, never media ids.
          const path = flowPostRequests.get(reqId);
          flowPostRequests.delete(reqId);
          if (flowErrorBodiesRead >= 60) return;
          flowErrorBodiesRead += 1;
          void chrome.debugger.sendCommand(target, 'Network.getResponseBody', { requestId: reqId })
            .then((reply) => {
              if (!networkCaptureOpen) return;
              const r = (reply ?? {}) as { body?: string; base64Encoded?: boolean };
              const body = r.base64Encoded ? atob(r.body ?? '') : String(r.body ?? '');
              recordObservedMedia(body);
              const code = extractFlowErrorCode(body);
              if (code) {
                // Hard anti-abuse refusals (UNUSUAL_ACTIVITY / TOO_MUCH_TRAFFIC) on any
                // Flow batchexecute POST during an active submit must always propagate so
                // handleFlowFailure never misclassifies the refusal as TRANSIENT and retries.
                if (/UNUSUAL_ACTIVITY|TOO_MUCH_TRAFFIC/i.test(code)) {
                  flowNetworkErrorCode = flowNetworkErrorCode ?? code;
                  submitTrace.push(`neterr:${code}`);
                  void flowGeneratePacer.observeError(new Error(code));
                } else {
                  submitTrace.push('aux-neterr');
                }
                console.info('[FlowGraph] auxiliary flow error code', JSON.stringify({ path, code }));
              }
            })
            .catch(() => undefined);
        }
      };
      const onGenerateNetwork = (source: chrome.debugger.Debuggee, method: string, params?: object) => {
        if (!networkCaptureOpen || source.tabId !== tabId) return;
        const p = (params ?? {}) as { requestId?: string; request?: { url?: string; method?: string } };
        observeCollectionNetwork(method, p);
        if (method === 'Network.requestWillBeSent' && p.requestId && p.request?.url) {
          let path = '';
          try { const u = new URL(p.request.url); path = u.host + u.pathname; } catch { path = ''; }
          if ((p.request.method ?? '').toUpperCase() === 'POST' && submitPostsLogged < 20 && /googleapis|flow\.google/.test(path)) {
            submitPostsLogged += 1;
            console.info('[FlowGraph] submit POST', path);
          }
          if (isFlowGenerateRequest(p.request.url, p.request.method)) generateRequests.set(p.requestId, path);
          else if (isPromptCarryingBatchexecute(p.request.url, p.request.method, (p.request as { postData?: string }).postData, normalizedPrompt)) {
            let rpc = '';
            try { rpc = new URL(p.request.url).searchParams.get('rpcids') ?? ''; } catch { rpc = ''; }
            generateRequests.set(p.requestId, `${path}?rpcids=${rpc}#be`);
            if (extendForwardRun && rpc === FLOW_EXTEND_RPC && !extendRpcRequestIds.has(p.requestId)) {
              extendRpcRequestIds.add(p.requestId);
              extendRpcPending += 1;
            }
            console.info('[FlowGraph] generate RPC detected', JSON.stringify({ path, rpc }));
            submitTrace.push(`rpc:${rpc}`);
            if (isExtendForwardPayload(payload) && extendSubmitUsedWrongRpc(rpc)) {
              console.warn('[FlowGraph] EXTEND_WRONG_RPC', JSON.stringify({ rpc }));
              submitTrace.push(`extend-wrong-rpc:${rpc}`);
            }
          } else if ((p.request as { hasPostData?: boolean; postData?: string }).hasPostData && !(p.request as { postData?: string }).postData && /\/batchexecute\b/.test(p.request.url)) {
            // Large form bodies are not inlined in the event; fetch them once and track
            // the promise so fast-failing loadingFinished events wait before classifying.
            const reqId = p.requestId;
            const reqUrl = p.request.url;
            flowPostRequests.set(reqId, path);
            const checkPromise = Promise.resolve(
              chrome.debugger.sendCommand(target, 'Network.getRequestPostData', { requestId: reqId }),
            )
              .then((reply) => {
                if (!networkCaptureOpen) return;
                const postData = String((reply as { postData?: string } | undefined)?.postData ?? '');
                if (!isPromptCarryingBatchexecute(reqUrl, 'POST', postData, normalizedPrompt)) return;
                let rpc = '';
                try { rpc = new URL(reqUrl).searchParams.get('rpcids') ?? ''; } catch { rpc = ''; }
                generateRequests.set(reqId, `${path}?rpcids=${rpc}#be`);
                flowPostRequests.delete(reqId);
                if (extendForwardRun && rpc === FLOW_EXTEND_RPC && !extendRpcRequestIds.has(reqId)) {
                  extendRpcRequestIds.add(reqId);
                  extendRpcPending += 1;
                }
                console.info('[FlowGraph] generate RPC detected', JSON.stringify({ path, rpc, lazy: true }));
                submitTrace.push(`rpc:${rpc}`);
              })
              .catch(() => undefined)
              .finally(() => {
                pendingPostDataChecks.delete(reqId);
              });
            pendingPostDataChecks.set(reqId, checkPromise);
          }
          else if ((p.request.method ?? '').toUpperCase() === 'POST' && /googleapis|flow\.google/.test(path)) flowPostRequests.set(p.requestId, path);
        } else if (method === 'Network.loadingFailed' && p.requestId) {
          if (extendRpcRequestIds.delete(p.requestId)) {
            extendRpcPending = Math.max(0, extendRpcPending - 1);
          }
          pendingPostDataChecks.delete(p.requestId);
          generateRequests.delete(p.requestId);
          flowPostRequests.delete(p.requestId);
        } else if (method === 'Network.responseReceived' && p.requestId) {
          const status = Number((params as { response?: { status?: number } }).response?.status ?? 0);
          if (status >= 400 && (generateRequests.has(p.requestId) || pendingPostDataChecks.has(p.requestId))) {
            flowNetworkErrorCode = flowNetworkErrorCode ?? `http${status}`;
            submitTrace.push(`neterr:http${status}`);
          }
        } else if (method === 'Network.loadingFinished' && p.requestId) {
          if (generateRequests.has(p.requestId) || flowPostRequests.has(p.requestId) || pendingPostDataChecks.has(p.requestId)) {
            void handleLoadingFinished(p.requestId);
          }
        }
      };
      if (activeGenerateNetworkListener) chrome.debugger.onEvent.removeListener(activeGenerateNetworkListener);
      activeGenerateNetworkListener = onGenerateNetwork;
      chrome.debugger.onEvent.addListener(onGenerateNetwork);
      await debuggerSendCommand(target, 'Network.enable', {}).catch(() => undefined);
      // Flow marks a refused render with its own card ("Không thành công · Rất
      // tiếc, không tạo được video này" + retry/undo/delete buttons). Live
      // 2026-10-30 23:33 showed Flow can render that card within seconds of the
      // click, so the baseline is counted BEFORE Generate is pressed; only a card
      // that appears after it ends (or retries) this generation.
      type FlowFailureCardEntry = { raw: string; tileText: string; promptSnippet: string; rx: number; ry: number };
      const buildFailureBaseline = (cards: FlowFailureCardEntry[]): Map<string, number> => {
        const counts = new Map<string, number>();
        for (const entry of cards) {
          const sig = `${entry.raw.slice(0, 320)}|${entry.promptSnippet.slice(0, 120)}`;
          counts.set(sig, (counts.get(sig) ?? 0) + 1);
        }
        return counts;
      };
      const readFlowFailureCard = async (viaScripting = false) => {
        const scanFlowFailureCardsInDom = (): FlowFailureCardEntry[] => {
          const headingRe = /^(?:⚠️\s*)?(Không thành công|Failed|Generation failed|Something went wrong|Unable to generate|Could(?:n't| not) generate)$/i;
          const providerRefusalRe = /lợi ích của các nhà cung cấp|nhà cung cấp nội dung bên thứ ba|third[- ]?party content|Vui lòng chỉnh sửa câu lệnh/i;
          const leaves = [...document.querySelectorAll('body *')].filter((e) => {
            if (e.children.length > 0) return false;
            const r = e.getBoundingClientRect();
            if (r.width <= 0 || r.height <= 0) return false;
            const t = (e.textContent || '').trim();
            return headingRe.test(t) || (t.length <= 260 && providerRefusalRe.test(t) && !e.closest('[contenteditable="true"], textarea, input'));
          });
          const seenCards = new Set<Element>();
          const cards: FlowFailureCardEntry[] = [];
          const label = (b: Element) => (
            ((b as HTMLElement).innerText || '')
            + ' ' + (b.getAttribute('aria-label') || '')
            + ' ' + ((b as HTMLElement).title || '')
          ).trim();
          for (const leaf of leaves) {
            let card: Element = leaf;
            for (let i = 0; i < 6 && card.parentElement; i += 1) {
              const next = card.parentElement;
              if (next === document.body || next.tagName === 'MAIN' || next.querySelectorAll('[data-media-id]').length > 1) break;
              if ((next.textContent || '').length > 2000) break;
              card = next;
              if (card.querySelectorAll('button').length >= 2) break;
            }
            if (seenCards.has(card)) continue;
            seenCards.add(card);
            const raw = [...card.querySelectorAll('*')]
              .filter((e) => e.children.length === 0 && !e.closest('button,mat-icon,i,.material-icons,.material-symbols-outlined,.google-symbols'))
              .map((e) => (e.textContent || '').trim())
              .filter(Boolean)
              .join(' · ')
              .slice(0, 1000);
            const tileEl = card.closest('flow-tile-container, flow-image-tile, flow-video-tile, [data-tile-id], [role="listitem"]') || card;
            const tileText = ((tileEl as HTMLElement).innerText || tileEl.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 1000);
            const promptEl = tileEl.querySelector('.prompt-text, flow-expandable-prompt');
            const promptSnippet = (promptEl?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 400);
            const btn = [...card.querySelectorAll('button')].find(
              (b) => /refresh|thử lại|retry/i.test(label(b)) && !/delete|undo|xóa|hoàn tác/i.test(label(b)),
            );
            const r = btn ? btn.getBoundingClientRect() : null;
            cards.push({
              raw,
              tileText,
              promptSnippet,
              rx: r && r.width > 0 ? r.x + r.width / 2 : -1,
              ry: r && r.width > 0 ? r.y + r.height / 2 : -1,
            });
          }
          return cards;
        };
        const cards = viaScripting
          ? await chrome.scripting.executeScript({ target: { tabId }, func: scanFlowFailureCardsInDom })
              .then((res) => (res?.[0]?.result as FlowFailureCardEntry[] | undefined) ?? [])
              .catch(() => [] as FlowFailureCardEntry[])
          : ((await evalOnPage<FlowFailureCardEntry[]>(`(${scanFlowFailureCardsInDom.toString()})()`)) ?? []);
        const last = cards[cards.length - 1];
        return {
          count: cards.length,
          cards,
          raw: last?.raw ?? '',
          rx: last?.rx ?? -1,
          ry: last?.ry ?? -1,
        };
      };
      const baselineFailureSnapshot = await readFlowFailureCard();
      let failCardsAtSubmit = baselineFailureSnapshot.count;
      let baselineFailureSigs = buildFailureBaseline(baselineFailureSnapshot.cards);
      // Snapshot the composer after a click so a rejected submit is diagnosable from
      // the run record alone: which node had focus, whether the button is still live,
      // and whether the gallery actually grew (a growing gallery means the submit did
      // land and only the prompt-clear signal was wrong).
      const composerSnapshot = () =>
        evalOnPage<string>(`(() => {
          const gen = Array.from(document.querySelectorAll('button')).find((b) =>
            b.classList.contains('generate-icon-button'));
          const ed = document.querySelector('.ProseMirror[contenteditable="true"]')
            || document.querySelector('[data-slate-editor="true"][contenteditable="true"]');
          const ae = document.activeElement;
          const chip = Array.from(document.querySelectorAll('.agent-mode-chip')).map((c) =>
            (c.getAttribute('aria-pressed') || c.className.includes('active') ? 'on' : 'off'))[0] || 'none';
          return 'focus=' + (ae ? ae.tagName + '.' + (typeof ae.className === 'string' ? ae.className.trim().split(/\\s+/)[0] : '') : 'null')
            + ' btn=' + (gen ? (gen.disabled ? 'dis' : 'en') : 'none')
            + ' tiles=' + document.querySelectorAll('[data-media-id]').length
            + ' agent=' + chip
            + ' ed=' + ((ed && ed.textContent) || '').replace(/\\s+/g, ' ').slice(0, 24);
        })()`);

      // Compact end-of-run composer state so a TIMEOUT says whether the submit
      // ever left the composer: mode chip, start-slot binding, and how many
      // video tiles/posters the page currently exposes.
      const composerDiag = () =>
        evalOnPage<string>(`(() => {
          const chip = Array.from(document.querySelectorAll('button'))
            .map((b) => (b.innerText || '').replace(/\\s+/g, ' ').trim())
            .find((t) => t.includes('Video \u00b7') || t.includes('Nano Banana')) || 'nochip';
          const swap = Array.from(document.querySelectorAll('button')).find((b) =>
            Array.from(b.querySelectorAll('i,span')).some((i) => (i.textContent || '').trim() === 'swap_horiz'));
          const root = swap?.previousElementSibling;
          const bound = root ? (root.querySelector('img,video') ? 'bound' : 'empty') : 'noslot';
          return 'chip=' + chip.slice(0, 22) + ' slot=' + bound
            + ' vtiles=' + document.querySelectorAll('flow-video-tile').length
            + ' posters=' + Array.from(document.querySelectorAll('flow-video-tile img'))
              .filter((i) => Boolean(i.currentSrc || i.src)).length
            + ' tiles=' + document.querySelectorAll('[data-media-id]').length;
        })()`);
      const composerDiagViaScripting = async (): Promise<string> => {
        try {
          const results = await chrome.scripting.executeScript({
            target: { tabId },
            func: () => {
              const chip = Array.from(document.querySelectorAll('button'))
                .map((b) => (b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim())
                .find((t) => t.includes('Video ·') || t.includes('Nano Banana')) || 'nochip';
              const swap = Array.from(document.querySelectorAll('button')).find((b) =>
                Array.from(b.querySelectorAll('i,span')).some((i) => (i.textContent || '').trim() === 'swap_horiz'));
              const root = swap?.previousElementSibling;
              const bound = root ? (root.querySelector('img,video') ? 'bound' : 'empty') : 'noslot';
              return 'chip=' + chip.slice(0, 22) + ' slot=' + bound
                + ' vtiles=' + document.querySelectorAll('flow-video-tile').length
                + ' posters=' + Array.from(document.querySelectorAll('flow-video-tile img'))
                  .filter((i) => Boolean((i as HTMLImageElement).currentSrc || (i as HTMLImageElement).src)).length
                + ' tiles=' + document.querySelectorAll('[data-media-id]').length;
            },
          });
          return String(results?.[0]?.result ?? 'noeval');
        } catch {
          return 'noeval';
        }
      };

      const checkSubmitRefusal = () => {
        if (/UNUSUAL_ACTIVITY|TOO_MUCH_TRAFFIC/i.test(flowNetworkErrorCode ?? '')) {
          throw bridgeError('MEDIA_FAILED', 'PUBLIC_ERROR_UNUSUAL_ACTIVITY: Google Flow refused generation; no resubmit.', false);
        }
      };
      if (collection) collection.stage = 'submit';
      for (let attempt = 0; attempt < (payload.kind === 't2v' ? 1 : 4) && !submitAccepted; attempt += 1) {
        throwIfGenerationAborted(requestId);
        if (attempt > 0) await waitWhileNotAborted(1_500, requestId);
        const measured = await measureGenerateButton();
        submitTrace.push(`a${attempt}:${measured === undefined ? 'EVAL_UNDEF' : `x${Math.round(measured.x ?? -1)}y${Math.round(measured.y ?? -1)}d${measured.disabled ? 1 : 0}h${measured.hitOk ? 1 : 0}`}`);
        const fresh = measured ?? {};
        if (fresh.x === undefined || fresh.y === undefined) {
          // The composer may still be settling after the prompt commit.
          continue;
        }
        if (fresh.disabled) {
          // Either the previous attempt already submitted, or Flow is not ready.
          if (await promptConsumed()) {
            submitAccepted = true;
            break;
          }
          continue;
        }
        if (!fresh.hitOk) {
          // Something overlaps the button (mid-animation layout). Wait and re-measure
          // rather than dispatching a click that would land on the overlapping node.
          continue;
        }
        throwIfGenerationAborted(requestId);
        await assertScalarReadyToSubmit();
        await assertModeReadyToSubmit();
        await assertModelReadyToSubmit();
        await assertPromptReadyToSubmit();
        await assertMediaReadyToSubmit();
        throwIfGenerationAborted(requestId);
        checkSubmitRefusal();
        flowGeneratePacer.admissionCheck()();
        const submitRecorded = flowGeneratePacer.recordSubmit();
        try {
          await clickAtCenter(fresh.x, fresh.y);
        } finally {
          await submitRecorded;
        }
        for (let settle = 0; settle < (extendForwardRun && extendRpcPending > 0 ? 24 : 12) && !submitAccepted; settle += 1) {
          throwIfGenerationAborted(requestId);
          await waitWhileNotAborted(500, requestId);
          const consumed = await promptConsumed();
          const extendRpcConfirmed = isExtendRpcSubmitConfirmed({
            extendForward: extendForwardRun,
            extendRpcResponseCount,
            extendRpcHintCount,
            flowNetworkErrorCode,
          });
          if (settle === 2 || settle === 11) {
            const snap = await composerSnapshot();
            submitTrace.push(`a${attempt}s${settle}:${consumed === undefined ? 'EVAL_UNDEF' : consumed ? 'CONSUMED' : 'TYPED'}{${snap ?? 'noeval'}}`);
          }
          if (consumed || extendRpcConfirmed) {
            submitAccepted = true;
            if (!consumed && extendRpcConfirmed) submitTrace.push('extend-rpc-confirmed');
          }
        }
        // A collection gets exactly one Generate gesture: a second click or Enter
        // after an unconfirmed first one could start a second N-image batch.
        if (collection) break;
        // Pointer click landed on a live, hit-testable button but Flow did not take
        // the prompt yet. If a generate RPC is already in flight (e.g. slow reCAPTCHA
        // scoring), wait longer instead of sending a duplicate Enter submission.
        if (!submitAccepted && (generateRequests.size > 0 || pendingPostDataChecks.size > 0)) {
          for (let extraSettle = 0; extraSettle < 8 && !submitAccepted; extraSettle += 1) {
            throwIfGenerationAborted(requestId);
            checkSubmitRefusal();
            await waitWhileNotAborted(500, requestId);
            if (await promptConsumed()) {
              submitAccepted = true;
              break;
            }
          }
          checkSubmitRefusal();
        }
        // Flow's composer also submits on Enter, so try that only when no RPC is in flight.
        if (!submitAccepted && payload.kind !== 't2v') {
          if (generateRequests.size > 0 || pendingPostDataChecks.size > 0) continue;
          await assertScalarReadyToSubmit();
          await assertModeReadyToSubmit();
          await assertModelReadyToSubmit();
          await assertPromptReadyToSubmit();
          await evalOnPage(`(() => {
            const ed = document.querySelector('[data-slate-editor="true"][contenteditable="true"]')
              || document.querySelector('.ProseMirror[contenteditable="true"]')
              || document.querySelector('[role="textbox"][contenteditable="true"]');
            if (ed) ed.focus();
          })()`);
          await waitWhileNotAborted(300, requestId);
          await assertMediaReadyToSubmit();
          throwIfGenerationAborted(requestId);
          checkSubmitRefusal();
          flowGeneratePacer.admissionCheck()();
          const enterRecorded = flowGeneratePacer.recordSubmit();
          try {
            await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
              type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13,
            });
            await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
              type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13,
            });
          } finally {
            await enterRecorded;
          }
          for (let settle = 0; settle < (extendForwardRun && extendRpcPending > 0 ? 24 : 12) && !submitAccepted; settle += 1) {
            throwIfGenerationAborted(requestId);
            await waitWhileNotAborted(500, requestId);
            const consumed = await promptConsumed();
            const extendRpcConfirmed = isExtendRpcSubmitConfirmed({
              extendForward: extendForwardRun,
              extendRpcResponseCount,
              extendRpcHintCount,
              flowNetworkErrorCode,
            });
            if (consumed || extendRpcConfirmed) {
              submitAccepted = true;
              if (!consumed && extendRpcConfirmed) submitTrace.push('extend-rpc-confirmed');
            }
          }
          submitTrace.push(`a${attempt}enter:${submitAccepted ? 'CONSUMED' : 'TYPED'}`);
        }
      }
      if (!submitAccepted) {
        throw bridgeError(
          'PROVIDER_ERROR',
          'Flow submission is unconfirmed or its queue is full. Check the Flow tab before retrying; no automatic resubmit. '
            + `Trace ${submitTrace.join(' | ')}`,
          false,
        );
      }

      // Overlapping multi-clip submission is disabled so Flow sees strictly 1 active generation at a time.
      const pipelined = false;
      if (pipelined) {
        networkCaptureOpen = false;
        chrome.debugger.onEvent.removeListener(onGenerateNetwork);
        if (activeGenerateNetworkListener === onGenerateNetwork) activeGenerateNetworkListener = undefined;
        await releaseFlowDebuggerSession(target, debuggerOwned);
        debuggerOwned = false;
        attached = false;
        lease.yield();
      }

      // Images commit to the gallery in seconds; a real video render takes minutes.
      // Live run 74d4c22b proved the old flat 180s ceiling could expire while Omni
      // Flash was still rendering, which reported a healthy in-progress video as a
      // node-3 TIMEOUT. Budget per media kind, and keep both below the adapter's
      // overall ceiling so this loop's diagnostic trace is what the UI shows.
      const maxWaitMs = isVideoKind(payload.kind) ? MEDIA_WAIT_VIDEO_MS : MEDIA_WAIT_IMAGE_MS;
      const startMs = Date.now();
      let waitTick = 0;
      // Attribution costs a real click plus two navigations per candidate, so it
      // is rate limited instead of running on every 4s poll tick.
      let lastAttributionMs = 0;
      const openedDisprovedPosterTokens = new Set<string>();
      const rpcSkippedPosterTokens = new Set<string>();
      const disprovedMediaIds = new Set<string>();
      const wantVideo = isVideoKind(payload.kind);
      // Runtime exception events are not enabled; rely on provider failure signals.
      // Classify a new Flow failure card. Only the generic "Không thành công" is
      // retried, through Flow's own retry button, at most twice with backoff;
      // a retry never lowers the bar for attribution (claims still reject any
      // clip we already used). Delete/undo are never clicked.
      let flowRetriesUsed = 0;
      const pickTargetFailureCard = (snapshot: Awaited<ReturnType<typeof readFlowFailureCard>>) => {
        const seenCounts = new Map<string, number>();
        const newCards: FlowFailureCardEntry[] = [];
        for (const entry of snapshot.cards) {
          const sig = `${entry.raw.slice(0, 320)}|${entry.promptSnippet.slice(0, 120)}`;
          const seen = (seenCounts.get(sig) ?? 0) + 1;
          seenCounts.set(sig, seen);
          if (seen > (baselineFailureSigs.get(sig) ?? 0)) {
            newCards.push(entry);
          }
        }
        const candidates = newCards.length > 0 ? newCards : snapshot.cards;
        const cleanFlowWords = (rawText: string) =>
          rawText
            .split(' · ')
            .filter((part) => part.length < 12 || !normalizedPrompt.includes(part))
            .join(' · ')
            .slice(0, 320);
        const analyzed = candidates.map((entry) => {
          const hasOwnPrompt = normalizedPrompt.length >= 16
            && (editorPromptMatches(entry.promptSnippet, prompt) || editorPromptMatches(entry.tileText, prompt));
          const looksForeign = pipelined
            && entry.promptSnippet.length >= 20
            && normalizedPrompt.length >= 16
            && !editorPromptMatches(entry.promptSnippet, prompt);
          return {
            entry,
            cleanedRaw: cleanFlowWords(entry.raw),
            hasOwnPrompt,
            looksForeign,
          };
        });
        return analyzed.find((c) => c.hasOwnPrompt) ?? analyzed.find((c) => !c.looksForeign);
      };
      const handleFlowFailure = async () => {
        const snapshot = await readFlowFailureCard(pipelined);
        if (snapshot.count <= failCardsAtSubmit) return;
        const matchedCard = pickTargetFailureCard(snapshot);
        if (!matchedCard) return;
        const cardRaw = matchedCard.cleanedRaw || snapshot.raw.slice(0, 320);
        let kind = classifyFlowFailure(cardRaw, flowNetworkErrorCode);
        // Wait briefly for any in-flight generate/batchexecute response body to finish
        // decoding before treating an ambiguous generic failure card as TRANSIENT.
        if (kind === 'TRANSIENT' && !flowNetworkErrorCode && (pendingPostDataChecks.size > 0 || generateRequests.size > 0)) {
          await waitWhileNotAborted(400, requestId);
          kind = classifyFlowFailure(cardRaw, flowNetworkErrorCode);
        }
        submitTrace.push(`w${Math.round((Date.now() - submitStartedAt) / 1000)}s:flow-fail:${kind}${flowNetworkErrorCode ? `:${flowNetworkErrorCode}` : ''}`);
        console.warn('[FlowGraph] Flow failure card', JSON.stringify({ kind, raw: cardRaw, code: flowNetworkErrorCode, retriesUsed: flowRetriesUsed, pipelined }));
        const plan = planFlowFailureResponse(kind, flowRetriesUsed);
        // Never auto-retry inside a collection: Flow's retry re-creates a single
        // variant, which would break the one-submit/N-images attribution.
        if (plan.action === 'RETRY' && matchedCard.entry.rx >= 0 && !collection) {
          await waitWhileNotAborted(plan.delayMs, requestId);
          // Re-evaluate after delay: if a late UNUSUAL_ACTIVITY / SESSION code arrived,
          // abort instead of clicking Retry.
          const recheckedKind = classifyFlowFailure(cardRaw, flowNetworkErrorCode);
          if (recheckedKind !== 'TRANSIENT') {
            throw bridgeError(
              'MEDIA_FAILED',
              formatFlowFailureMessage({ kind: recheckedKind, raw: cardRaw, code: flowNetworkErrorCode, retries: flowRetriesUsed, trace: submitTrace.join(' | ') }),
              false,
            );
          }
          flowGeneratePacer.admissionCheck()();
          await flowGeneratePacer.waitTurn(() => throwIfGenerationAborted(requestId));
          throwIfGenerationAborted(requestId);
          const againSnapshot = await readFlowFailureCard(pipelined);
          const againCard = againSnapshot.count > failCardsAtSubmit ? pickTargetFailureCard(againSnapshot) : undefined;
          if (againCard && againCard.entry.rx >= 0) {
            flowRetriesUsed += 1;
            const retryRecorded = flowGeneratePacer.recordSubmit();
            try {
              if (pipelined) {
                await lease.acquire();
                let retryOwned = false;
                try {
                  const retrySession = await acquireFlowDebuggerSession(target);
                  retryOwned = retrySession.owned;
                  debuggerOwned = retryOwned;
                  attached = true;
                  if (!retrySession.reused) await ensureInputReachable(target);
                  await clickAtCenter(againCard.entry.rx, againCard.entry.ry, { isRetry: true });
                } finally {
                  if (retryOwned || attached) {
                    await releaseFlowDebuggerSession(target, retryOwned);
                    debuggerOwned = false;
                    attached = false;
                  }
                  lease.yield();
                }
              } else {
                await clickAtCenter(againCard.entry.rx, againCard.entry.ry, { isRetry: true });
              }
            } finally {
              await retryRecorded;
            }
            submitTrace.push(`retry${flowRetriesUsed}`);
            console.info('[FlowGraph] Flow retry clicked', JSON.stringify({ retry: flowRetriesUsed, afterMs: plan.delayMs }));
            await waitWhileNotAborted(3000, requestId);
            const postRetrySnapshot = await readFlowFailureCard(pipelined);
            failCardsAtSubmit = Math.min(againSnapshot.count, postRetrySnapshot.count);
            baselineFailureSigs = buildFailureBaseline(postRetrySnapshot.cards);
            flowNetworkErrorCode = undefined;
            return;
          }
        }
        throw bridgeError(
          'MEDIA_FAILED',
          formatFlowFailureMessage({ kind, raw: cardRaw, code: flowNetworkErrorCode, retries: flowRetriesUsed, trace: submitTrace.join(' | ') }),
          false,
        );
      };
      try {
      // Google Flow can answer a real Generate click with an interactive
      // reCAPTCHA Enterprise "I am not a robot" challenge instead of starting the
      // render. We must surface that honestly and let the human solve it — never
      // bypass it.
      //
      // Detection has to reject the mandatory Google reCAPTCHA *branding badge*.
      // Flow always ships a `.grecaptcha-badge` anchor iframe (256x60) that is
      // parked off the right edge of the viewport with `visibility: hidden`, so a
      // naive "is there a visible recaptcha iframe" check reports a false positive
      // on every single run. A genuine challenge is an anchor widget that is
      // actually on screen, inherited-visible, and hit-testable at its centre.
      const captchaGraceMs = 25_000;
      const detectInteractiveCaptcha = () =>
        evalOnPage<boolean>(
          `(()=>{for(const f of document.querySelectorAll('iframe')){if(!/recaptcha/i.test(f.src||''))continue;const r=f.getBoundingClientRect();if(r.width<120||r.height<40)continue;const cx=r.x+r.width/2,cy=r.y+r.height/2;if(cx<0||cy<0||cx>=innerWidth||cy>=innerHeight)continue;let el=f,vis=true;while(el){const cs=getComputedStyle(el);if(cs.display==='none'||cs.visibility==='hidden'||Number(cs.opacity)===0){vis=false;break}el=el.parentElement}if(!vis)continue;const hit=document.elementFromPoint(cx,cy);if(hit&&(hit===f||f.contains(hit)))return true}return false})()`,
        );

      const readVideoPosterTokensViaScripting = async (): Promise<string[]> => {
        try {
          const results = await chrome.scripting.executeScript({
            target: { tabId },
            func: () => {
              const key = (el: HTMLImageElement) => {
                const s = el.currentSrc || el.src || '';
                if (!s) return '';
                try {
                  const u = new URL(s, location.href);
                  const asb = u.pathname.match(/\/asb\/([A-Za-z0-9_-]+)/);
                  if (asb) return 'asb:' + asb[1];
                  return 'p:' + u.host + u.pathname;
                } catch { return 'r:' + s.split('?')[0].slice(-80); }
              };
              return Array.from(document.querySelectorAll('flow-video-tile')).map((t) => {
                const img = t.querySelector('img');
                return img ? key(img) : '';
              });
            },
          });
          return (results?.[0]?.result as string[]) ?? [];
        } catch {
          return [];
        }
      };

      // Prompt shown in a gallery tile's info panel (falls back to the tile text).
      // Poll for panel hydration and dismiss via real CDP Escape (never blindly
      // click footerBtn a second time, which re-opens flow-info-panel and blocks
      // the next node's config clicks).
      const readImagePromptText = async (candidateId: string): Promise<string> => {
        const result = (await evalOnPage<{ text: string; panelOpened: boolean }>(`(async (id) => {
                const el = Array.from(document.querySelectorAll('img, [data-media-id]')).find((candidate) => {
                  const src = String(candidate.getAttribute('src') || candidate.src || '');
                  const attr = String(candidate.getAttribute('data-media-id') || '');
                  return attr === id || src.includes(id);
                });
                if (!el) return { text: '', panelOpened: false };
                const tile = el.closest('flow-tile-container, flow-image-tile') || el.closest('[role="button"]') || el.parentElement;
                if (!tile) return { text: '', panelOpened: false };
                const footerBtn = tile.querySelector('.footer-left');
                if (footerBtn) {
                  const alreadyOpen = Boolean(document.querySelector('flow-info-panel'));
                  if (!alreadyOpen) footerBtn.click();
                  let fullText = '';
                  for (let tick = 0; tick < 6; tick += 1) {
                    await new Promise((r) => setTimeout(r, 150));
                    const infoPanel = document.querySelector('flow-info-panel');
                    const promptEl = infoPanel?.querySelector('flow-expandable-prompt .prompt-text') || infoPanel;
                    fullText = promptEl ? (promptEl.innerText || '').replace(/\\s+/g, ' ').trim() : '';
                    if (fullText) break;
                  }
                  return { text: fullText || (tile.innerText || '').replace(/\\s+/g, ' ').trim(), panelOpened: true };
                }
                return { text: (tile.innerText || '').replace(/\\s+/g, ' ').trim(), panelOpened: false };
              })(${JSON.stringify(candidateId)})`)) ?? { text: '', panelOpened: false };
        if (result.panelOpened) {
          for (let esc = 0; esc < 4; esc += 1) {
            const stillOpen = await evalOnPage<boolean>(`(() => {
              const p = document.querySelector('flow-info-panel');
              if (!p) return false;
              const r = p.getBoundingClientRect();
              return r.width > 2 && r.height > 2;
            })()`).catch(() => false);
            if (!stillOpen) break;
            await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
              type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
            }).catch(() => undefined);
            await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
              type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
            }).catch(() => undefined);
            await waitWhileNotAborted(140, requestId);
          }
          // Last-resort close ONLY if flow-info-panel is still visibly open after CDP Escape.
          await evalOnPage<void>(`((id) => {
            const p = document.querySelector('flow-info-panel');
            if (!p) return;
            const r = p.getBoundingClientRect();
            if (r.width <= 2 || r.height <= 2) return;
            const closeBtn = p.querySelector('button[aria-label*="Close" i], button[aria-label*="Đóng" i]');
            if (closeBtn) { closeBtn.click(); return; }
            const el = Array.from(document.querySelectorAll('img, [data-media-id]')).find((c) =>
              String(c.getAttribute('data-media-id') || '') === id || String(c.getAttribute('src') || c.src || '').includes(id));
            const tile = el?.closest('flow-tile-container, flow-image-tile');
            tile?.querySelector('.footer-left')?.click();
          })(${JSON.stringify(candidateId)})`).catch(() => undefined);
        }
        return result.text;
      };

      // T2I x2–x4 (spec 2026-11-05): one tick of ordered collection attribution.
      // Resolves the ordered refs on COMPLETE, undefined while PENDING; every other
      // state throws non-retryable after claiming the prompt-matching tiles so no
      // other node can pick them up.
      const collectionMatches = new Set<string>();
      const collectionTick = async (timedOut: boolean): Promise<NormalizedMediaRef | undefined> => {
        if (!collection || !collectionNetwork) return undefined;
        collection.stage = 'attribution';
        const snapshot = collectionNetwork.snapshot();
        const current = (await readMediaIds()) ?? [];
        const domNewIds = current.filter((id) => !beforeImageBaselineSet.has(id.toLowerCase()));
        const responseCandidateIds = snapshot.responses
          .flatMap((ids) => ids ?? [])
          .filter((id) => !beforeImageBaselineSet.has(id.toLowerCase()));
        const shouldPollRpc = timedOut || domNewIds.length > 0 || responseCandidateIds.length > 0 || waitTick % 4 === 0;
        const rpcIndex = shouldPollRpc ? await fetchProjectMediaIndex() : [];
        const rpcById = new Map(
          rpcIndex
            .filter((entry) => entry.mediaType === 'IMAGE')
            .map((entry) => [entry.mediaId.toLowerCase(), entry]),
        );
        const rpcNewIds = rpcIndex
          .filter((entry) => entry.mediaType === 'IMAGE' && !beforeImageBaselineSet.has(entry.mediaId.toLowerCase()))
          .map((entry) => entry.mediaId);
        const mergedIds: string[] = [];
        const seenLower = new Set<string>();
        for (const id of [...responseCandidateIds, ...domNewIds, ...rpcNewIds]) {
          const low = id.toLowerCase();
          if (seenLower.has(low) || beforeImageBaselineSet.has(low)) continue;
          seenLower.add(low);
          mergedIds.push(id);
        }
        const newIds = mergedIds.slice(0, collection.count + 6);
        const claimedIds: string[] = [];
        const candidates: Array<{ mediaId: string; matchedPrompt: boolean }> = [];
        for (const id of newIds) {
          if (collectionMatches.has(id)) { candidates.push({ mediaId: id, matchedPrompt: true }); continue; }
          if (await isMediaIdClaimed(payload.projectId, id, 'IMAGE')) { claimedIds.push(id); continue; }
          const rpcEntry = rpcById.get(id.toLowerCase());
          let matched = Boolean(rpcEntry?.prompt && exactEditorPromptMatches(rpcEntry.prompt, normalizedPrompt));
          if (!matched && domNewIds.some((domId) => domId.toLowerCase() === id.toLowerCase())) {
            // Only a positive match is cached: the info panel may hydrate late.
            matched = exactEditorPromptMatches(await readImagePromptText(id), normalizedPrompt);
          }
          if (matched) collectionMatches.add(id);
          candidates.push({ mediaId: id, matchedPrompt: matched });
        }
        const fail = async (code: string, message: string, reason: string): Promise<never> => {
          collection.reason = reason;
          const responseIds = snapshot.responses.flatMap((ids) => ids ?? []);
          for (const id of [...collectionMatches, ...responseIds]) {
            if (!collection.orphanIds.includes(id)) collection.orphanIds.push(id);
          }
          for (const id of collectionMatches) {
            await markMediaIdClaimed(payload.projectId, id, 'IMAGE');
            emitGenerateProgress(requestId, id);
          }
          throw Object.assign(bridgeError(code, message, false), { reason });
        };
        if (snapshot.rpcErrorCodes.length > 0) {
          return fail('PROVIDER_ERROR', 'Google Flow refused part of the image batch; inspect Flow before retrying.', 'BATCH_RPC_ERROR');
        }
        const verdict = selectAttributedImageCollection({
          count: collection.count, baselineIds: beforeImageBaselineIds, claimedIds, candidates,
          responses: snapshot.responses, pendingRequests: snapshot.unverified, timedOut,
        });
        collection.matchedCount = verdict.state === 'COMPLETE' ? verdict.mediaIds.length : verdict.matched;
        if (verdict.state === 'PENDING') return undefined;
        if (verdict.state === 'AMBIGUOUS') {
          return fail('BATCH_PROTOCOL_ERROR', `Flow UI image batch attribution was ambiguous (${verdict.reason}); inspect Flow before retrying.`, verdict.reason);
        }
        if (verdict.state === 'PARTIAL') {
          return fail('BATCH_PARTIAL_RESULT', `Flow UI image batch produced ${verdict.matched}/${collection.count} verified images; inspect Flow before retrying.`, 'BATCH_PARTIAL_RESULT');
        }
        const readyPreviewById = new Map<string, string>();
        for (const mediaId of verdict.mediaIds) {
          const rpcEntry = rpcById.get(mediaId.toLowerCase());
          const readiness = await confirmImageReady(mediaId, rpcEntry);
          if (!readiness.ready && !timedOut) {
            return undefined;
          }
          if (readiness.previewUrl) readyPreviewById.set(mediaId.toLowerCase(), readiness.previewUrl);
        }
        for (const mediaId of verdict.mediaIds) {
          await markMediaIdClaimed(payload.projectId, mediaId, 'IMAGE');
          emitGenerateProgress(requestId, mediaId);
        }
        const refs: NormalizedMediaRef[] = [];
        for (const mediaId of verdict.mediaIds) {
          const rpcPreview = rpcById.get(mediaId.toLowerCase())?.previewUrl;
          const resolvedPreview = readyPreviewById.get(mediaId.toLowerCase())
            || pickBestFlowImagePreviewUrl(rpcPreview)
            || await resolveRedirectSafe(mediaId, 'IMAGE', payload.projectId);
          refs.push({ mediaId, type: 'IMAGE', projectId: payload.projectId, previewUrl: resolvedPreview, mimeType: 'image/jpeg', completedViaUi: true });
        }
        collection.refs = refs;
        submitTrace.push(`collection:${refs.length}/${collection.count}`);
        // Scalar signature only; generateT2iCollectionViaFlowUi reads collection.refs.
        return refs[0];
      };

      const pollIntervalMs = wantVideo ? 4000 : 2000;
      while (Date.now() - startMs < maxWaitMs) {
        await waitWhileNotAborted(pollIntervalMs, requestId);
        throwIfGenerationAborted(requestId);
        const elapsed = Date.now() - startMs;
        waitTick += 1;
        await handleFlowFailure();
        if (!wantVideo && collection) {
          const done = await collectionTick(Date.now() - startMs + pollIntervalMs >= maxWaitMs);
          if (done) return done;
          if (elapsed >= captchaGraceMs && (await detectInteractiveCaptcha())) {
            throw bridgeError('CAPTCHA_REQUIRED', 'Google Flow presented an interactive reCAPTCHA challenge during an image batch. Solve it in the Flow tab and inspect Flow before running again.', false);
          }
          continue;
        }
        if (!wantVideo) {
          // Images: combine Zzl0ze RPC + network response hints + DOM mediaIds so
          // virtualized galleries or delayed data-media-id attributes never cause
          // missed IDs or false timeouts, and match exact prompts to prevent
          // shared-prefix collisions across consecutive T2I nodes.
          const current = (await readMediaIds()) ?? [];
          const newIds = current.filter((id) => !beforeImageBaselineSet.has(id.toLowerCase()));
          const inputExcludeSet = new Set(inputMediaIds.map((id) => id.toLowerCase()));
          // Avoid hammering Zzl0ze every 2s while Flow is still rendering: poll it
          // immediately once DOM/network shows a candidate, or lazily every ~8s.
          const shouldPollImageRpc = newIds.length > 0
            || capturedMediaIds.length > 0
            || responseHintIds.length > 0
            || waitTick % 4 === 0;
          const rpcIndex = shouldPollImageRpc ? await fetchProjectMediaIndex() : [];
          const rpcImages = rpcIndex.filter((entry) => entry.mediaType === 'IMAGE');
          if (rpcImages.length > 0) {
            const byId = new Map(rpcImages.map((entry) => [entry.mediaId.toLowerCase(), entry]));
            const rpcCandidateIds: string[] = [];
            const seenRpcLower = new Set<string>();
            const pushRpcCandidate = (id: string) => {
              const low = id.toLowerCase();
              if (!low || seenRpcLower.has(low) || beforeImageBaselineSet.has(low) || inputExcludeSet.has(low)) return;
              seenRpcLower.add(low);
              rpcCandidateIds.push(id);
            };
            for (const id of [...capturedMediaIds, ...responseHintIds]) pushRpcCandidate(id);
            for (const id of newIds.slice(0, 6)) pushRpcCandidate(id);
            for (const entry of rpcImages) pushRpcCandidate(entry.mediaId);

            const rpcCandidates: ImageCandidateAttribution[] = [];
            for (const candidateId of rpcCandidateIds) {
              if (await isMediaIdClaimed(payload.projectId, candidateId, 'IMAGE')) continue;
              const entry = byId.get(candidateId.toLowerCase());
              if (!entry?.prompt) continue;
              rpcCandidates.push({
                mediaId: entry.mediaId,
                editorPrompt: entry.prompt,
                matchedPrompt: exactEditorPromptMatches(entry.prompt, normalizedPrompt),
              });
            }
            const fastAttributedId = selectAttributedImageMediaId({ candidates: rpcCandidates, expectedPrompt: normalizedPrompt });
            if (fastAttributedId) {
              const fastEntry = byId.get(fastAttributedId.toLowerCase());
              const readiness = await confirmImageReady(fastAttributedId, fastEntry);
              if (readiness.ready) {
                submitTrace.push(`fast-img-rpc:${readiness.reason}`);
                await markMediaIdClaimed(payload.projectId, fastAttributedId, 'IMAGE');
                emitGenerateProgress(requestId, fastAttributedId);
                const fastPreviewUrl = readiness.previewUrl || fastEntry?.previewUrl;
                const fastIsBare403 = Boolean(
                  fastPreviewUrl
                  && fastPreviewUrl.startsWith('https://flow-content.google/image/')
                  && !fastPreviewUrl.includes('?'),
                );
                const domPreviewUrl = (!fastPreviewUrl || fastIsBare403)
                  ? await resolveRedirectSafe(fastAttributedId, 'IMAGE', payload.projectId)
                  : '';
                const previewUrl = pickBestFlowImagePreviewUrl(readiness.previewUrl, domPreviewUrl, fastPreviewUrl) || domPreviewUrl || fastPreviewUrl || '';
                return completeGenerate(requestId, { mediaId: fastAttributedId, type: 'IMAGE', projectId: payload.projectId, previewUrl, completedViaUi: true }, payload.projectId);
              }
              if (waitTick % 3 === 0) {
                submitTrace.push(`w${Math.round(elapsed / 1000)}s:img-pending:${readiness.reason}`);
              }
              if (elapsed >= captchaGraceMs && (await detectInteractiveCaptcha())) {
                throw bridgeError(
                  'CAPTCHA_REQUIRED',
                  'Google Flow presented an interactive reCAPTCHA challenge for this generation. Solve it in the Flow tab, then run the workflow again.',
                  true,
                );
              }
              continue;
            }
          }
          // Fallback when Zzl0ze has not indexed the fresh DOM tile yet.
          const candidatesToInspect = newIds.slice(0, 6);
          if (candidatesToInspect.length > 0) {
            const candidates: ImageCandidateAttribution[] = [];
            for (const candidateId of candidatesToInspect) {
              if (await isMediaIdClaimed(payload.projectId, candidateId, 'IMAGE')) {
                continue;
              }
              const text = await readImagePromptText(candidateId);
              const matchedPrompt = exactEditorPromptMatches(text, normalizedPrompt);
              candidates.push({ mediaId: candidateId, editorPrompt: text, matchedPrompt });
            }
            let attributedId = selectAttributedImageMediaId({ candidates, expectedPrompt: normalizedPrompt });
            // Unique prompt tokens (credit-matrix harness) + a brand-new mediaId is
            // enough proof when the info panel prompt is empty/slow to hydrate.
            if (!attributedId && candidates.length === 1 && /FlowGraph credit matrix/i.test(prompt)) {
              attributedId = candidates[0]?.mediaId;
            }
            if (attributedId) {
              const matchedRpcEntry = rpcImages.find((entry) => entry.mediaId.toLowerCase() === attributedId!.toLowerCase());
              const readiness = await confirmImageReady(attributedId, matchedRpcEntry);
              if (readiness.ready) {
                await markMediaIdClaimed(payload.projectId, attributedId, 'IMAGE');
                emitGenerateProgress(requestId, attributedId);
                const previewUrl = readiness.previewUrl
                  || await resolveRedirectSafe(attributedId, 'IMAGE', payload.projectId)
                  || matchedRpcEntry?.previewUrl
                  || '';
                return completeGenerate(requestId, { mediaId: attributedId, type: 'IMAGE', projectId: payload.projectId, previewUrl, completedViaUi: true }, payload.projectId);
              }
              if (waitTick % 3 === 0) {
                submitTrace.push(`w${Math.round(elapsed / 1000)}s:img-dom-pending:${readiness.reason}`);
              }
            }
          }
          if (waitTick % 5 === 0) {
            submitTrace.push(
              `w${Math.round(elapsed / 1000)}s:img ids=${current.length} new=${newIds.length} rpc=${rpcImages.length} hints=${responseHintIds.length}`,
            );
          }
          if (elapsed >= captchaGraceMs && (await detectInteractiveCaptcha())) {
            throw bridgeError(
              'CAPTCHA_REQUIRED',
              'Google Flow presented an interactive reCAPTCHA challenge for this generation. Solve it in the Flow tab, then run the workflow again.',
              true,
            );
          }
          continue;
        }
        // A finished Extend lands on /scene/ or stays on /edit/ with the prompt in the history/timeline.
        // The clip id is the /video/<uuid> Flow already fetched for that scene/editor.
        // Accept it instead of waiting for a gallery tile or opening the player.
        // A T2V render has yielded its debugger lease. Even a read through
        // evalOnPage would auto-attach and strand the later attribution acquire.
        const sceneClipId = payload.kind === 'extend' ? await evalOnPage<string | null>(`(() => {
          const isSceneOrEdit = location.pathname.includes('/scene/') || location.pathname.includes('/edit/');
          if (!isSceneOrEdit) return null;
          const expected = ${JSON.stringify(normalizedPrompt.slice(0, 48).toLowerCase())};
          if (!expected) return null;
          // SceneBuilder Extend leaves the prompt in the composer after submit;
          // only count the prompt once Flow renders it in history/timeline UI.
          const historyText = [...document.querySelectorAll('flow-editor-history-panel, flow-expandable-prompt, .prompt-text')]
            .filter((el) => !el.closest('flow-edit-video-prompt-box, [contenteditable="true"]'))
            .map((el) => (el.textContent || ''))
            .join(' ')
            .replace(/\\s+/g, ' ')
            .toLowerCase();
          if (!historyText.includes(expected)) return null;
          const ids = [];
          for (const entry of performance.getEntriesByType('resource')) {
            const match = String(entry.name).match(/\\/video\\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
            if (match) ids.push(match[1].toLowerCase());
          }
          const fresh = [...new Set(ids)];
          return fresh.length ? fresh[fresh.length - 1] : null;
        })()`) : null;
        if (
          sceneClipId
          && isPostSubmitClipId(sceneClipId, beforeVideoBaselineIds)
          && !(await isVideoIdClaimed(payload.projectId, sceneClipId))
        ) {
          submitTrace.push('scene-clip');
          await markVideoIdClaimed(payload.projectId, sceneClipId);
          emitGenerateProgress(requestId, sceneClipId);
          return completeGenerate(requestId, {
            mediaId: sceneClipId,
            type: 'VIDEO',
            projectId: payload.projectId,
            completedViaUi: true,
          }, payload.projectId);
        }
        // Videos: a new <flow-video-tile> only appears once Flow finishes rendering
        // the clip, so the tile list growing past the pre-submit snapshot is the
        // completion signal. The reasoning lives in videoTileDetection.ts so the
        // observed gallery shapes stay unit tested; each candidate tile is only
        // accepted when the editor prompt matches the prompt we submitted, so a
        // stale clip can never be reported as this node's success.
        const tokens = pipelined
          ? (await readVideoPosterTokensViaScripting())
          : ((await readVideoPosterTokens()) ?? []);
        const inspectProjectMediaRpc = async (): Promise<{
          rpcOk: boolean;
          hasFreshUnclaimedVideo: boolean;
          hasUnresolvedRpcVideo: boolean;
          matchedEntry?: ProviderProjectMediaEntry;
          matchSource?: 'workflow-rpc' | 'prompt-rpc';
        }> => {
          const { rawPayload, entries: rpcIndex } = await fetchProjectMediaSnapshot();
          if (rpcIndex.length === 0) return { rpcOk: false, hasFreshUnclaimedVideo: false, hasUnresolvedRpcVideo: false };
          const videoById = new Map(
            rpcIndex
              .filter((entry) => entry.mediaType === 'VIDEO')
              .map((entry) => [entry.mediaId.toLowerCase(), entry]),
          );
          const confirmVideoReady = async (candidate: ProviderProjectMediaEntry): Promise<boolean> => {
            if (!candidate.thumbnailUrl) return false;
            return isVideoMediaReadyViaAs29s(candidate.mediaId);
          };
          let identifiedPendingVideo = false;
          if (responseHintIds.length > 0 && rawPayload !== undefined) {
            const workflowMatches: ProviderProjectMediaEntry[] = [];
            const seenWorkflowAssetIds = new Set<string>();
            for (const hint of responseHintIds) {
              const resolved = findFlowVideoAssetId(rawPayload, hint)?.toLowerCase() ?? hint.toLowerCase();
              if (!resolved || seenWorkflowAssetIds.has(resolved)) continue;
              const entry = videoById.get(resolved);
              if (!entry) continue;
              if (!isPostSubmitClipId(entry.mediaId, beforeVideoBaselineIds)) continue;
              if (await isVideoIdClaimed(payload.projectId, entry.mediaId)) continue;
              if (disprovedMediaIds.has(entry.mediaId.toLowerCase())) continue;
              // SceneBuilder Extend (fZytfe) returns both a cloned parent clip
              // (carrying the original shot's prompt) and the new extended clip;
              // require prompt alignment so the un-extended parent copy is never claimed.
              if (extendForwardRun && (!entry.prompt || !exactEditorPromptMatches(entry.prompt, normalizedPrompt))) continue;
              seenWorkflowAssetIds.add(resolved);
              workflowMatches.push(entry);
            }
            if (workflowMatches.length === 1) {
              if (await confirmVideoReady(workflowMatches[0])) {
                rpcSkippedPosterTokens.clear();
                return {
                  rpcOk: true,
                  hasFreshUnclaimedVideo: true,
                  hasUnresolvedRpcVideo: false,
                  matchedEntry: workflowMatches[0],
                  matchSource: 'workflow-rpc',
                };
              }
              identifiedPendingVideo = true;
            }
          }
          const freshUnclaimedVideos: ProviderProjectMediaEntry[] = [];
          const promptMatches: ProviderProjectMediaEntry[] = [];
          for (const entry of rpcIndex) {
            if (entry.mediaType !== 'VIDEO') continue;
            if (!isPostSubmitClipId(entry.mediaId, beforeVideoBaselineIds)) continue;
            if (await isVideoIdClaimed(payload.projectId, entry.mediaId)) continue;
            if (disprovedMediaIds.has(entry.mediaId.toLowerCase())) continue;
            freshUnclaimedVideos.push(entry);
            if (entry.prompt && exactEditorPromptMatches(entry.prompt, normalizedPrompt)) {
              promptMatches.push(entry);
            }
          }
          if (promptMatches.length === 1) {
            if (await confirmVideoReady(promptMatches[0])) {
              rpcSkippedPosterTokens.clear();
              return {
                rpcOk: true,
                hasFreshUnclaimedVideo: true,
                hasUnresolvedRpcVideo: false,
                matchedEntry: promptMatches[0],
                matchSource: 'prompt-rpc',
              };
            }
            identifiedPendingVideo = true;
          }
          const hasUnresolvedRpcVideo = !identifiedPendingVideo
            && freshUnclaimedVideos.some((entry) => Boolean(entry.thumbnailUrl) && (!entry.prompt || entry.prompt.length < 20));
          if (hasUnresolvedRpcVideo) rpcSkippedPosterTokens.clear();
          return {
            rpcOk: true,
            hasFreshUnclaimedVideo: freshUnclaimedVideos.length > 0,
            hasUnresolvedRpcVideo,
            matchedEntry: undefined,
            matchSource: undefined,
          };
        };
        const tryFastPipelinedVideoRpc = async (): Promise<NormalizedMediaRef | undefined> => {
          const rpcProbe = await inspectProjectMediaRpc();
          if (rpcProbe.matchedEntry) {
            const matchedRpc = rpcProbe.matchedEntry;
            submitTrace.push(rpcProbe.matchSource === 'workflow-rpc' ? 'fast-vid-workflow-rpc' : (pipelined ? 'fast-vid-rpc-pipelined' : 'fast-vid-rpc'));
            await markVideoIdClaimed(payload.projectId, matchedRpc.mediaId);
            emitGenerateProgress(requestId, matchedRpc.mediaId);
            return completeGenerate(requestId, {
              mediaId: matchedRpc.mediaId,
              type: 'VIDEO',
              projectId: payload.projectId,
              completedViaUi: true,
            }, payload.projectId);
          }
          return undefined;
        };
        if (pipelined && waitTick % 3 === 0) {
          const periodicMatch = await tryFastPipelinedVideoRpc();
          if (periodicMatch) return periodicMatch;
        } else if (!pipelined && waitTick % 3 === 0) {
          const periodicOnEditor = String((await evalOnPage<string>('location.pathname')) ?? '').includes('/edit/');
          if (!periodicOnEditor) {
            const periodicMatch = await tryFastPipelinedVideoRpc();
            if (periodicMatch) return periodicMatch;
          }
        }
        const verdict = decideVideoTileArrival(
          { tokens: beforeVidTokens },
          { tokens },
          VIDEO_TILE_MAX_CANDIDATES,
        );
        verdict.candidates = verdict.candidates.filter((idx) => {
          const tok = tokens[idx];
          return !tok || (!openedDisprovedPosterTokens.has(tok) && !rpcSkippedPosterTokens.has(tok));
        });
        if (verdict.candidates.length === 0) verdict.appeared = false;
        if (!verdict.appeared) {
          if (waitTick % 8 === 0) {
            // Record whether Flow ever started the render (tile count) and whether
            // the start slot stayed bound, instead of only reporting the deadline.
            // `rot` means posters were re-signed without a new tile: cosmetic, not a
            // failure, and worth knowing when reading a TIMEOUT trace.
            submitTrace.push(
              `w${Math.round(elapsed / 1000)}s:vt${tokens.length}`
                + `${verdict.rotated ? `:rot${verdict.unknownIndexes.length}` : ''}`
                + `:${pipelined ? 'pipelined' : (await composerDiag()) ?? 'noeval'}`,
            );
          }
          if (elapsed >= captchaGraceMs && !pipelined && (await detectInteractiveCaptcha())) {
            throw bridgeError(
              'CAPTCHA_REQUIRED',
              'Google Flow presented an interactive reCAPTCHA challenge for this generation. Solve it in the Flow tab, then run the workflow again.',
              true,
            );
          }
          continue;
        }
        // Record that a new tile showed up even when attribution is rate limited,
        // so a final TIMEOUT trace still says whether the render ever landed.
        submitTrace.push(
          `w${Math.round(elapsed / 1000)}s:vt${tokens.length}:${verdict.grew ? 'new' : 'repl'}`,
        );
        if (pipelined) {
          const rpcProbe = await inspectProjectMediaRpc();
          if (rpcProbe.matchedEntry) {
            const matchedRpc = rpcProbe.matchedEntry;
            submitTrace.push(rpcProbe.matchSource === 'workflow-rpc' ? 'fast-vid-workflow-rpc' : 'fast-vid-rpc-pipelined');
            await markVideoIdClaimed(payload.projectId, matchedRpc.mediaId);
            emitGenerateProgress(requestId, matchedRpc.mediaId);
            return completeGenerate(requestId, {
              mediaId: matchedRpc.mediaId,
              type: 'VIDEO',
              projectId: payload.projectId,
              completedViaUi: true,
            }, payload.projectId);
          }
          if (rpcProbe.rpcOk && !rpcProbe.hasUnresolvedRpcVideo) {
            for (const tok of tokens) {
              if (tok) rpcSkippedPosterTokens.add(tok);
            }
            submitTrace.push('rpc-no-new-video');
            continue;
          }
        }
        if (elapsed - lastAttributionMs < VIDEO_TILE_RECOVERY_STEP_MS) continue;
        lastAttributionMs = elapsed;

        if (pipelined) {
          await lease.acquire();
          const currentTab = await chrome.tabs.get(tabId);
          if (projectIdFromUrl(currentTab.url || '') !== payload.projectId) {
            throw bridgeError('PROJECT_MISMATCH', 'Flow project changed while video was rendering.', false);
          }
          await ensureFlowProjectComposerReady(currentTab, payload.projectId);
          let attachedHere = false;
          try {
            const attrSession = await acquireFlowDebuggerSession(target);
            attachedHere = attrSession.owned;
            debuggerOwned = attrSession.owned;
            attached = true;
            if (!attrSession.reused) await ensureInputReachable(target);
          } catch {
            if (attachedHere) await releaseFlowDebuggerSession(target, true);
            debuggerOwned = false;
            attached = false;
            lease.yield();
            submitTrace.push('attach-busy-retry');
            continue;
          }
        }

        try {
        let matched: { mediaId: string; editorPrompt: string } | undefined;
        // Only a candidate whose real prompt was actually read can *disprove*
        // attribution. A tile that would not open, or whose prompt the editor
        // never surfaced, is unknown — failing on that produced a false
        // MEDIA_FAILED for run a82e1b01, where the clip existed but the prompt
        // was misread as the composer placeholder.
        // Only a tile list that actually grew proves a clip is new, so that is the
        // one case where "every candidate mismatched" may fail the node. On a
        // same-length list an unexplained poster can also be a signed-URL rotation
        // on an older clip, and failing there would turn a cosmetic re-sign into a
        // false MEDIA_FAILED; keep waiting instead and let the deadline decide.
        // On the gallery a new tile only appears once the render finished. The
        // clip id is already in Flow's generate response (JSON media id, or the
        // single fresh UUID from the batchexecute reply). Opening the tile plays
        // the video and is not required. The Extend editor still uses the opener:
        // its pending card is not a gallery tile and must be a different clip.
        const onEditor = String((await evalOnPage<string>('location.pathname')) ?? '').includes('/edit/');
        const idPool = onEditor ? [] : (capturedMediaIds.length > 0 ? capturedMediaIds : responseHintIds);
        const freshIds = idPool.filter((id) => isPostSubmitClipId(id, beforeIds));
        const freshUnclaimed = !onEditor && freshIds.length === 1 && !(await isVideoIdClaimed(payload.projectId, freshIds[0]))
          ? freshIds
          : [];
        const responseId = freshUnclaimed.length === 1 ? freshUnclaimed[0] : undefined;
        if (responseId) {
          if (capturedMediaIds.length > 0) {
            matched = { mediaId: responseId, editorPrompt: '' };
            submitTrace.push('resp-id');
          } else {
            // Unkeyed batchexecute UUIDs can be workflowIds before mediaIds;
            // verify the real tile via openVideoTileAndGetId instead of guessing.
            submitTrace.push(`resp-hint-verify:${responseId.slice(0, 8)}`);
          }
        } else if (!onEditor && freshIds.length !== 1) {
          submitTrace.push(`no-open:${freshIds.length}`);
        }
        if (!matched && !onEditor && !pipelined && observedAsbToMediaId.size > 0 && verdict.candidates.length > 0) {
          const tileFps = await evalOnPage<Array<{ index: number; fp: string }>>(`((indices) => {
            const tiles = [...document.querySelectorAll('flow-video-tile')];
            const re = /\\/asb\\/([A-Za-z0-9_-]{20,})(?:[=?&#/]|$)/;
            return indices.map((index) => {
              const img = tiles[index]?.querySelector('img');
              const src = img?.currentSrc || img?.getAttribute('src') || '';
              return { index, fp: src.match(re)?.[1] || '' };
            }).filter((x) => x.fp);
          })(${JSON.stringify(verdict.candidates)})`).catch(() => []);
          for (const { fp } of tileFps ?? []) {
            const mapped = observedAsbToMediaId.get(fp);
            if (!mapped || mapped === '__ambiguous__') continue;
            const mappedLower = mapped.toLowerCase();
            if (disprovedMediaIds.has(mappedLower)) continue;
            if (!isPostSubmitClipId(mapped, beforeIds)) continue;
            if (beforeRpcVideoIds.length > 0 && !isPostSubmitClipId(mapped, beforeRpcVideoIds)) continue;
            if (responseHintIds.length > 0 && !responseHintIds.includes(mappedLower)) continue;
            if (await isVideoIdClaimed(payload.projectId, mapped)) continue;
            matched = { mediaId: mapped, editorPrompt: '' };
            submitTrace.push('fast-asb-id');
            break;
          }
        }
        if (!matched && !onEditor) {
          const rpcProbe = await inspectProjectMediaRpc();
          if (rpcProbe.matchedEntry) {
            matched = { mediaId: rpcProbe.matchedEntry.mediaId, editorPrompt: rpcProbe.matchedEntry.prompt };
            submitTrace.push(rpcProbe.matchSource === 'workflow-rpc' ? 'fast-vid-workflow-rpc' : 'fast-vid-rpc');
          } else if (rpcProbe.rpcOk && !rpcProbe.hasUnresolvedRpcVideo) {
            for (const tok of tokens) {
              if (tok) rpcSkippedPosterTokens.add(tok);
            }
            submitTrace.push('rpc-no-new-video-skip-open');
            continue;
          }
        }
        let everyCandidateDisproved = !matched && onEditor && verdict.grew && verdict.candidates.length > 0;
        let clickedCandidateInPass = false;
        for (const index of (matched ? [] : verdict.candidates)) {
          const opened = await openVideoTileAndGetId({ index }, (editorPrompt) => exactEditorPromptMatches(editorPrompt, normalizedPrompt));
          if (!opened) {
            everyCandidateDisproved = false;
            submitTrace.push(`v${index}:noeditor`);
            continue;
          }
          clickedCandidateInPass = true;
          const openedIdLower = opened.mediaId.toLowerCase();
          if (responseHintIds.includes(openedIdLower)) submitTrace.push(`v${index}:resp-hint-match`);
          if (!isPostSubmitClipId(opened.mediaId, beforeIds)) {
            // The clip was already on the page before Generate: an older run's
            // (possibly same-prompt) clip, never this node's result.
            disprovedMediaIds.add(openedIdLower);
            if (tokens[index]) openedDisprovedPosterTokens.add(tokens[index]);
            submitTrace.push(`v${index}:pre-submit`);
            if ((await evalOnPage<string>('location.href'))?.includes('/edit/')) {
              await debuggerSendCommand(target, 'Page.navigate', { url: galleryUrl }).catch(() => {});
              await waitWhileNotAborted(3000, requestId);
            }
            everyCandidateDisproved = false;
            continue;
          }
          if (beforeRpcVideoIds.length > 0 && !isPostSubmitClipId(opened.mediaId, beforeRpcVideoIds)) {
            disprovedMediaIds.add(openedIdLower);
            if (tokens[index]) openedDisprovedPosterTokens.add(tokens[index]);
            submitTrace.push(`v${index}:pre-submit-rpc`);
            if ((await evalOnPage<string>('location.href'))?.includes('/edit/')) {
              await debuggerSendCommand(target, 'Page.navigate', { url: galleryUrl }).catch(() => {});
              await waitWhileNotAborted(3000, requestId);
            }
            everyCandidateDisproved = false;
            continue;
          }
          if (await isVideoIdClaimed(payload.projectId, opened.mediaId)) {
            // A same-prompt clip that is already claimed kept its editor open;
            // return to the gallery before inspecting the next candidate.
            disprovedMediaIds.add(openedIdLower);
            if (tokens[index]) openedDisprovedPosterTokens.add(tokens[index]);
            if ((await evalOnPage<string>('location.href'))?.includes('/edit/')) {
              await debuggerSendCommand(target, 'Page.navigate', { url: galleryUrl }).catch(() => {});
              await waitWhileNotAborted(3000, requestId);
            }
            everyCandidateDisproved = false;
            continue;
          }
          if (!exactEditorPromptMatches(opened.editorPrompt, normalizedPrompt)) {
            if (!opened.editorPrompt) everyCandidateDisproved = false;
            else disprovedMediaIds.add(openedIdLower);
            if (tokens[index]) openedDisprovedPosterTokens.add(tokens[index]);
            // Not our clip — keep looking instead of claiming someone else's media.
            submitTrace.push(`v${index}:mismatch:${opened.editorPrompt.slice(0, 24)}`);
            continue;
          }
          matched = opened;
          break;
        }
        if (!matched && everyCandidateDisproved && !pipelined) {
          // Every candidate was explainable as an older clip. Surface that honestly
          // rather than returning a mediaId we cannot attribute to this node.
          throw bridgeError(
            'MEDIA_FAILED',
            'New video tile(s) appeared on Flow but none had an editor prompt matching this node, so the pipeline cannot claim them. '
              + `Trace ${submitTrace.slice(-6).join(' | ')}`,
            true,
          );
        }
        if (!matched) {
          if (clickedCandidateInPass) {
            const afterReloadTokens = (await readVideoPosterTokens()) ?? [];
            for (const tok of afterReloadTokens) {
              if (tok) openedDisprovedPosterTokens.add(tok);
            }
          }
          // A new tile exists but could not be attributed yet; keep waiting so a
          // late-hydrating editor gets another chance before the deadline.
          continue;
        }
        // The exact /edit/<mediaId> route and verified prompt prove the media
        // exists. A signed playback URL may hydrate later or need a separate
        // download operation; that must not turn a completed generation into a
        // false TIMEOUT and skip downstream narrative nodes.
        // Never wait on a playback/preview URL here (it drove Flow's download UI
        // for up to DOWNLOAD_RESOLVE_BUDGET_MS). Downstream nodes resolve the
        // exact source on demand (as29s) and the Studio preview is best-effort.
        const previewUrl: string | undefined = await evalOnPage<string | undefined>(`(() => {
          const rawPath = location.pathname;
          const projIdx = rawPath.indexOf('/project/');
          const normalizedPath = rawPath.startsWith('/u/') && projIdx > 3 && [...rawPath.slice(3, projIdx)].every((c) => c >= '0' && c <= '9')
            ? rawPath.slice(projIdx)
            : rawPath;
          if (normalizedPath !== ${JSON.stringify(`/project/${payload.projectId}/edit/${matched.mediaId}`)}) return undefined;
          const videos = [...document.querySelectorAll('video')];
          if (videos.length !== 1) return undefined;
          const video = videos[0];
          if (video.error || video.readyState < 2 || !video.currentSrc) return undefined;
          try {
            const url = new URL(video.currentSrc);
            return url.protocol === 'https:' && url.hostname === 'flow-content.google' && url.pathname.startsWith('/video/')
              ? video.currentSrc : undefined;
          } catch { return undefined; }
        })()`);
        submitTrace.push(previewUrl ? 'matched-video-preview-ready' : 'matched-video-preview-deferred');
        // Redacted provider/network attribution evidence for Studio QA. No
        // response bodies, tokens, full prompts, signed CDN URLs or headers.
        console.info('[FlowGraph][MEDIA_ATTRIBUTION]', JSON.stringify({
          requestId,
          projectId: payload.projectId,
          mediaId: matched.mediaId,
          mediaType: 'VIDEO',
          completedViaUi: true,
          previewReady: Boolean(previewUrl),
          providerResponseMediaHints: responseHintIds.length,
          providerDirectMediaIds: capturedMediaIds.length,
          networkErrorCode: flowNetworkErrorCode ?? null,
          networkTrace: submitTrace.filter(part =>
            /^(?:rpc:|neterr:|resphint|resp\d|resp-hint|matched-video-)/.test(part)).slice(-20),
          elapsedMs: Date.now() - submitStartedAt,
        }));
        await markVideoIdClaimed(payload.projectId, matched.mediaId);
        // The tile only appears once Flow finishes rendering the clip, its id was
        // recovered from the /edit/<mediaId> URL, and its prompt matches, so
        // completion is proven on the real UI. Mark it so the video executor skips
        // the dead bearer poll.
        emitGenerateProgress(requestId, matched.mediaId);
        return completeGenerate(requestId, { mediaId: matched.mediaId, type: 'VIDEO', projectId: payload.projectId, previewUrl, completedViaUi: true }, payload.projectId);
        } finally {
          if (pipelined) {
            if (attached || debuggerOwned) await releaseFlowDebuggerSession(target, debuggerOwned);
            debuggerOwned = false;
            attached = false;
            lease.yield();
          }
        }
      }
      // A collection always gets a final, fail-closed attribution verdict.
      if (collection && !wantVideo) {
        const done = await collectionTick(true);
        if (done) return done;
      }
      const timeoutDiag = attached ? await composerDiag() : await composerDiagViaScripting();
      throw bridgeError(
        'TIMEOUT',
        'Timed out waiting for generated media to appear on Flow page via CDP. '
          + `Trace ${submitTrace.join(' | ')} | ${timeoutDiag}`,
        true,
      );
      } finally {
        chrome.debugger.onEvent.removeListener(onGenerateNetwork);
        if (activeGenerateNetworkListener === onGenerateNetwork) activeGenerateNetworkListener = undefined;
      }
    } finally {
      if (attached || debuggerOwned) {
        await releaseFlowDebuggerSession(target, debuggerOwned);
        debuggerOwned = false;
        attached = false;
      }
    }
    } finally {
      if (attached || debuggerOwned) {
        await releaseFlowDebuggerSession(target, debuggerOwned);
        debuggerOwned = false;
        attached = false;
      }
    }
  }

  // Path 2 used to send FLOWGRAPH_UI_GENERATE when CDP attach failed. That
  // fallback cannot re-prove mode/prompt/media invariants and must not spend
  // credits. Fail closed instead of a Generate click/Enter.
  throwIfGenerationAborted(requestId);
  if (shouldFailClosedWhenDebuggerUnavailable(attached)) {
    throw bridgeError(
      'UI_NOT_READY',
      `Chrome debugger is unavailable; generation aborted without a Generate click${attachFailure ? `: ${attachFailure}` : ''}.`,
      false,
    );
  }
  throw bridgeError(
    'UI_NOT_READY',
    'Chrome debugger is unavailable; generation aborted without a Generate click.',
    false,
  );
}

async function handleMediaStatus(payload: MediaStatusPayload): Promise<MediaStatusData> {
  if (payload.playbackRecovery) {
    // Never select a stale /404 tab or another Flow project when recovering
    // the exact completed video. Recovery is scoped by the requested project.
    const tab = await findFlowTab(payload.projectId);
    if (tab?.id === undefined) return { status: 'FAILED' };
    const tabPath = (() => {
      try { return new URL(tab.url || '').pathname; } catch { return ''; }
    })();
    const exactProjectActive = tabPath.split('/').includes(payload.projectId);
    if (!/^[0-9a-f-]{36}$/i.test(payload.mediaId) || !exactProjectActive) {
      return {
        status: 'FAILED',
        errorMessage: 'Playback recovery requires the exact provider video in its active Flow project.',
      };
    }
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id }, world: 'MAIN', args: [payload.mediaId, payload.projectId],
      func: (id: string, projectId: string) => {
        if (!/^[0-9a-f-]{36}$/i.test(id) || !location.pathname.split('/').includes(projectId)) return null;
        const exactTile = document.querySelector(`[data-media-id="${id}"]`);
        const candidates = exactTile ? Array.from(exactTile.querySelectorAll('video')) :
          location.pathname.endsWith(`/edit/${id}`) ? Array.from(document.querySelectorAll('video')) : [];
        // Never choose a neighbouring clip, poster, or unvalidated URL.
        if (candidates.length !== 1) return null;
        const video = candidates[0];
        if (video.error || video.readyState < 2 || !video.currentSrc) return null;
        return video.currentSrc;
      },
    });
    const passiveUrl = results[0]?.result;
    if (typeof passiveUrl === 'string' && passiveUrl) {
      return {
        status: 'SUCCESSFUL',
        media: { mediaId: payload.mediaId, projectId: payload.projectId, type: 'VIDEO', previewUrl: passiveUrl },
      };
    }
    // Read-only exact source: Flow's own media record (as29s, via the project
    // listing for workflow ids) carries a fresh signed flow-content.google
    // URL. No editor navigation, no download UI, no generation.
    // On an explicit exact-source refresh, do not short-circuit to the
    // project listing. Live 2026-11-12: as29s returned the SAME signed CDN
    // /video/ object for two distinct media IDs and different prompts.
    // Reusing it in Stitch silently duplicates the wrong shot.
    if (payload.playbackRefresh !== true) {
      const batchSource = await flowBatch.pollFlowBatchMediaStatus({ mediaId: payload.mediaId, projectId: payload.projectId, mediaType: 'VIDEO' }, 'VIDEO').catch(() => undefined);
      if (batchSource?.status === 'SUCCESSFUL' && batchSource.media?.previewUrl
        && /^https:\/\/[^/]*(flow-content\.google|googleapis\.com|googleusercontent\.com)\//.test(batchSource.media.previewUrl)) {
        return {
          status: 'SUCCESSFUL',
          media: {
            mediaId: payload.mediaId,
            projectId: payload.projectId,
            type: batchSource.media.type ?? 'VIDEO',
            previewUrl: batchSource.media.previewUrl,
          },
        };
      }
    }

    // Only an explicit user retry may drive Flow's own exact-video download UI
    // to refresh the signed source. Passing captureForStitch=true suppresses any
    // Downloads write and captures both flow-content.google URLs and Flow blob:
    // MP4 downloads into a clean base64 data URI for preview caching.
    if (payload.playbackRefresh === true) {
      try {
        const refreshedUrl = await timeoutable(
          resolveVideoUrlViaDebugger(tab.id, tab.url, payload.mediaId, false, true, undefined, {
            priority: 1,
            deadlineMs: Date.now() + DOWNLOAD_RESOLVE_BUDGET_MS,
          }),
          DOWNLOAD_RESOLVE_BUDGET_MS,
        );
        if (refreshedUrl) {
          return {
            status: 'SUCCESSFUL',
            media: { mediaId: payload.mediaId, projectId: payload.projectId, type: 'VIDEO', previewUrl: refreshedUrl },
          };
        }
      } catch {
        // Fail closed below. Never substitute another clip/poster/latest URL.
      }
    }

    return {
      status: 'FAILED',
      errorMessage: payload.playbackRefresh
        ? 'Could not refresh the exact video source from Flow.'
        : 'Exact video is not playable on the Flow page. Retry to refresh this exact clip.',
    };
  }

  // Current Flow batch transport exposes media readiness through as29s.
  // Prefer that browser-bound signal before touching legacy REST polling. A
  // poster-only response is ACTIVE, never SUCCESSFUL, so downstream cannot
  // accidentally treat a still image as a completed video.
  const batchStatus = await flowBatch.pollFlowBatchMediaStatus(payload, payload.mediaType);
  if (batchStatus && batchStatus.status !== 'ACTIVE' && batchStatus.status !== 'UNKNOWN') return batchStatus;
  if (payload.mediaType !== 'IMAGE') return batchStatus ?? { status: 'ACTIVE' };
  try {
    const previewUrl = await resolveMediaUrl(payload.mediaId, 'IMAGE', payload.projectId);
    if (previewUrl) {
      return {
        status: 'SUCCESSFUL',
        media: {
          mediaId: payload.mediaId,
          type: 'IMAGE',
          projectId: payload.projectId,
          previewUrl,
        },
      };
    }
  } catch {}
  return batchStatus ?? { status: 'ACTIVE' };
}

async function uploadImageViaFlowTabDom(payload: MediaUploadPayload, ownedTarget?: chrome.debugger.Debuggee, check: () => void = () => {}): Promise<{ mediaId: string }> {
  // Only the upscale caller may pass its existing UI lease/debugger target.
  const releaseUi = ownedTarget ? () => {} : await generationUiMutex.acquire();
  let target: chrome.debugger.Debuggee | undefined = ownedTarget;
  let attachedHere = false;
  let interceptEnabled = false;
  let chooserListener: ((source: chrome.debugger.Debuggee, method: string, params?: object) => void) | undefined;
  const objectGroup = `flowgraph-upload-${crypto.randomUUID()}`;
  try {
    check();
    const { uploadedImageIdentity, confirmGeneratedImageRightsDialog } = await import('./flowImageUpscaleUi');
    const isTrustedGeneratedUpscale = payload.autoConfirmGeneratedImageRights === true
      && /^(flowgraph-upscale-[0-9a-f]{8}-[0-9a-f-]{27}|last-frame-[a-z0-9._-]+|storyboard-[a-z0-9._-]+-shot-[a-z0-9._-]+)\.(png|jpg|jpeg|webp)$/i.test(payload.fileName || '')
      && /^image\/(png|jpeg|webp)$/i.test(payload.mimeType || '');
    if (!target) {
      const tab = await findFlowTab(payload.projectId);
      if (tab?.id === undefined) throw bridgeError('NO_FLOW_TAB', 'Open Google Flow first.', false);
      target = { tabId: tab.id };
    }
    if (!ownedTarget) try {
      await chrome.debugger.attach(target, '1.3');
      attachedHere = true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/already attached/i.test(message)) {
        throw bridgeError('MEDIA_FAILED', `Could not attach debugger for image upload: ${message}`, true);
      }
    }

    // Keep Flow's renderer active even when its window is minimized; do not
    // activate the provider tab or steal focus from Studio.
    await debuggerSendCommand(target, 'Emulation.setFocusEmulationEnabled', { enabled: true });
    await debuggerSendCommand(target, 'Page.setWebLifecycleState', { state: 'active' }).catch(() => undefined);
    await debuggerSendCommand(target, 'Page.enable');
    await debuggerSendCommand(target, 'Page.setInterceptFileChooserDialog', { enabled: true });
    interceptEnabled = true;
    const uploadTarget = target;
    const evaluate = async <T = unknown>(expression: string): Promise<T | undefined> => {
      const result = await debuggerSendCommand(uploadTarget, 'Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      }) as { result?: { value?: T } } | undefined;
      return result?.result?.value;
    };
    const assertProject = async () => {
      check();
      const url = await evaluate<string>('location.href');
      if (!url || !isFlowUrl(url) || projectIdFromUrl(url) !== payload.projectId) throw bridgeError('PROJECT_MISMATCH', 'Flow project changed during image upload.', false);
      const consent = await evaluate<boolean>(`[...document.querySelectorAll('[role="dialog"],mat-dialog-container')].some((el)=>el.getBoundingClientRect().width>0&&/(?:rights to this image|rights to use this image|quyền sử dụng hình ảnh này)/i.test((el.textContent||'').normalize('NFC')))`);
      if (consent) {
        if (!isTrustedGeneratedUpscale) throw bridgeError('USER_ACTION_REQUIRED',
          'Google Flow requires image-rights confirmation for an external or unverified image.', false);
        const accepted = await evaluate<'absent' | 'confirmed' | 'ambiguous'>(
          `(${confirmGeneratedImageRightsDialog.toString()})()`);
        if (accepted !== 'confirmed') throw bridgeError('USER_ACTION_REQUIRED',
          'Flow image rights dialog did not match the authorized generated-image confirmation.', false);
        // One click, no repeated agreement. Wait for this exact dialog to close.
        const deadline = Date.now() + 5_000;
        let closed = false;
        while (Date.now() < deadline) {
          check();
          const remaining = await evaluate<boolean>(`[...document.querySelectorAll('[role="dialog"],mat-dialog-container')].some(el=>el.getBoundingClientRect().width>0&&/(?:rights to this image|rights to use this image|quyền sử dụng hình ảnh này)/i.test((el.textContent||'').normalize('NFC')))`);
          if (!remaining) { closed = true; break; }
          await new Promise(resolve => setTimeout(resolve, 160));
        }
        if (!closed) throw bridgeError('USER_ACTION_REQUIRED',
          'Google Flow did not close the generated-image rights dialog after the authorized click.', false);
      }
      check();
    };
    await assertProject();
    if (!ownedTarget) {
      const currentUrl = await evaluate<string>('location.href');
      if (currentUrl && currentUrl.includes('/edit/')) {
        const clickedBack = await evaluate<boolean>(`(()=>{
          const btns=[...document.querySelectorAll('flow-editor-header button')].filter((b)=>{
            const r=b.getBoundingClientRect();
            return r.width>0&&r.height>0&&!b.disabled&&b.getAttribute('aria-disabled')!=='true';
          });
          const back=btns.filter((b)=>{
            const ic=(b.querySelector('mat-icon,i,.google-symbols,.material-icons,.material-symbols-outlined')?.textContent||'').trim();
            const aria=(b.getAttribute('aria-label')||'').toLowerCase();
            return ic==='arrow_back'||/back|quay lại/i.test(aria);
          });
          if(back.length!==1)return false;
          back[0].click();
          return true;
        })()`).catch(() => false);
        let leftEditor = false;
        if (clickedBack) {
          const spaDeadline = Date.now() + 4_000;
          while (Date.now() < spaDeadline) {
            check();
            const u = await evaluate<string>('location.href').catch(() => '');
            if (u && !u.includes('/edit/')) { leftEditor = true; break; }
            await new Promise((resolve) => setTimeout(resolve, 200));
          }
        }
        if (!leftEditor) {
          await debuggerSendCommand(target, 'Page.setWebLifecycleState', { state: 'active' }).catch(() => undefined);
          await debuggerSendCommand(target, 'Page.navigate', { url: flowProjectUrlForTab(currentUrl, payload.projectId) });
        }
        const navDeadline = Date.now() + 45_000;
        while (Date.now() < navDeadline) {
          check();
          const u = await evaluate<string>('location.href').catch(() => '');
          const hasMenu = await evaluate<boolean>(`Boolean(!document.querySelector('flow-loading-page') && document.querySelector('button.add-menu-trigger, button[aria-label*="add media" i], button[aria-label*="trình đơn thêm nội dung nghe nhìn" i]'))`).catch(() => false);
          if (u && !u.includes('/edit/') && hasMenu) break;
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
        // Re-assert focus emulation and file-chooser interception after leaving /edit/
        // so a fallback Page.navigate never leaves interception disarmed.
        await debuggerSendCommand(target, 'Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => undefined);
        await debuggerSendCommand(target, 'Page.setWebLifecycleState', { state: 'active' }).catch(() => undefined);
        await debuggerSendCommand(target, 'Page.setInterceptFileChooserDialog', { enabled: true });
      }
      const hadOverlay = await evaluate<boolean>(`(()=>{const hasPopover=Boolean(document.querySelector('.cdk-overlay-container [role="menu"], .mat-mdc-menu-panel'))||[...document.querySelectorAll('.cdk-overlay-container [role="dialog"]')].some((d)=>!/(?:rights to this image|rights to use this image|quyền sử dụng hình ảnh này)/i.test((d.textContent||'').normalize('NFC')));if(hasPopover){document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));}return Boolean(hasPopover||document.querySelector('.cdk-overlay-container .mat-menu-panel-exit-animation'));})()`).catch(() => false);
      if (hadOverlay) {
        const clearDeadline = Date.now() + 1_200;
        while (Date.now() < clearDeadline) {
          check();
          const stillMounted = await evaluate<boolean>(`Boolean(document.querySelector('.cdk-overlay-container [role="menu"], .cdk-overlay-container .mat-mdc-menu-panel, .cdk-overlay-container .mat-menu-panel-exit-animation'))`).catch(() => false);
          if (!stillMounted) break;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      }
    }
    const baseFileName = (payload.fileName || 'upload.png').replace(/[^a-zA-Z0-9._-]/g, '_');
    const ext = payload.mimeType === 'image/jpeg' ? '.jpg' : payload.mimeType === 'image/webp' ? '.webp' : payload.mimeType === 'image/gif' ? '.gif' : '.png';
    const safeFileName = /\.(png|jpe?g|webp|gif)$/i.test(baseFileName) ? baseFileName : `${baseFileName}${ext}`;
    const fileName = `flowgraph-${crypto.randomUUID()}-${safeFileName}`;

    const waitForUpload = async <T>(
      read: () => Promise<T | undefined>,
      accept: (value: T | undefined) => boolean,
      timeoutMs: number,
    ): Promise<T | undefined> => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() <= deadline) {
        await assertProject();
        const value = await read();
        check();
        if (accept(value)) return value;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      return undefined;
    };

    const beforeIds = await evaluate<string[]>(`[...new Set([...document.querySelectorAll('img[src*="/image/"], img[data-media-id], [data-media-id], a[href*="/edit/"]')].map((el)=>((el.getAttribute('src')||el.getAttribute('href')||'').match(/\\/(?:image|edit)\\/([0-9a-f-]{36})/i)||[])[1]||el.getAttribute('data-media-id')||'').filter((id)=>/^[0-9a-f-]{36}$/i.test(id)))]`);
    const opened = await waitForUpload(() => evaluate<boolean>(`(()=>{const ready=(x)=>x.getBoundingClientRect().width>0&&!x.disabled&&x.getAttribute('aria-disabled')!=='true';const all=[...document.querySelectorAll('button')];const mediaMenus=all.filter((x)=>/add media|trình đơn thêm nội dung nghe nhìn/i.test(x.getAttribute('aria-label')||'')&&ready(x));const buttons=mediaMenus.length>0?mediaMenus:all.filter((x)=>x.matches('.add-menu-trigger')&&ready(x));if(buttons.length!==1)return false;buttons[0].click();return true})()`), Boolean, 45_000);
    if (!opened) throw bridgeError('UI_NOT_READY', 'Could not open Flow add-media menu.', true);

    const uploadPointExpression = `(()=>{
      const buttons=[...document.querySelectorAll('.cdk-overlay-container button')].filter((b)=>{
        const r=b.getBoundingClientRect(),s=getComputedStyle(b);
        const label=(b.innerText||'').normalize('NFC').replace(/\\s+/g,' ').trim();
        return !b.closest?.('.mat-menu-panel-exit-animation')&&b.getAttribute('role')!=='tab'&&!/tệp tải lên|uploaded|assets|library/i.test(label)&&/tải lên|upload/i.test(label)&&!b.disabled&&!b.matches(':disabled')&&b.getAttribute('aria-disabled')!=='true'&&!b.hidden&&r.width>0&&r.height>0&&s.display!=='none'&&s.visibility==='visible'&&s.opacity!=='0';
      });
      if(buttons.length!==1)return null;
      const button=buttons[0],r=button.getBoundingClientRect();
      // Prefer the right side: Flow's add-media tooltip can cover the center.
      for(const xf of [.85,.75,.65,.5,.35,.2])for(const yf of [.25,.5,.75]){
        const x=r.left+r.width*xf,y=r.top+r.height*yf,hit=document.elementFromPoint(x,y);
        if(!hit||(hit!==button&&!button.contains(hit)))continue;
        if(hit.closest('.mdc-tooltip,[role="tooltip"],.cdk-overlay-backdrop'))continue;
        return{x,y};
      }
      return null;
    })()`;
    const readUploadPoint = () => evaluate<{ x: number; y: number } | null>(uploadPointExpression);

    const tree = await debuggerSendCommand(target, 'Page.getFrameTree') as { frameTree?: { frame?: { id?: string } } };
    const frameId = tree?.frameTree?.frame?.id;
    if (!frameId) throw bridgeError('UI_NOT_READY', 'Upload chooser frame was unavailable.', false);
    const choosers: number[] = [];
    let invalidChooser = false;
    let unexpectedChooser = false;
    let armed = false;
    chooserListener = (source, method, params) => {
      if (source.tabId !== uploadTarget.tabId || method !== 'Page.fileChooserOpened') return;
      if (!armed) {
        unexpectedChooser = true;
        return;
      }
      const event = params as { frameId?: string; backendNodeId?: number; mode?: string } | undefined;
      if (event?.frameId !== frameId || !event.backendNodeId || !['selectSingle', 'selectMultiple'].includes(event.mode || '')) {
        invalidChooser = true;
        return;
      }
      choosers.push(event.backendNodeId);
    };
    chrome.debugger.onEvent.addListener(chooserListener);
    await assertProject();

    // Require the overlay hit point to settle across polling samples, not
    // merely be reachable during its opening animation. Recheck at submission.
    type UploadPoint = { x: number; y: number };
    const sameUploadPoint = (a?: UploadPoint | null, b?: UploadPoint | null) => Boolean(
      a && b && Number.isFinite(a.x) && Number.isFinite(a.y)
      && Number.isFinite(b.x) && Number.isFinite(b.y)
      && Math.abs(a.x - b.x) <= 0.5 && Math.abs(a.y - b.y) <= 0.5,
    );
    let previousUploadPoint: UploadPoint | null | undefined;
    const uploadPoint = await waitForUpload(
      readUploadPoint,
      (value) => {
        const stable = sameUploadPoint(previousUploadPoint, value);
        previousUploadPoint = value;
        return stable;
      },
      5_000,
    );
    if (!uploadPoint) throw bridgeError('UI_NOT_READY', 'Flow upload action was not available.', true);
    await assertProject();
    const finalUploadPoint = await readUploadPoint();
    if (!finalUploadPoint || !sameUploadPoint(uploadPoint, finalUploadPoint)) {
      throw bridgeError('UI_NOT_READY', 'Flow upload action moved before submission.', true);
    }
    await assertProject();
    check();
    if (unexpectedChooser) throw bridgeError('UI_NOT_READY', 'Unexpected upload chooser before trusted click.', false);
    // No causal token exists: only a unique chooser in this narrow activation
    // window is supported. A concurrent same-frame user click remains a race.
    armed = true;
    try {
      await cdpClickAt(target, finalUploadPoint.x, finalUploadPoint.y);
      await waitForUpload(async () => invalidChooser || choosers.length > 0, Boolean, 3_500);
    } finally {
      armed = false;
    }
    await assertProject();
    // Live Flow 2026-12-06: in a non-focused window right after /edit/ -> arrow_back,
    // .mat-mdc-menu-panel.add-menu can stall at transform:scale(0.8)/opacity:0 and
    // drop a single CDP pointer click without firing Page.fileChooserOpened.
    // Recover ONCE ONLY when zero choosers fired (never on unexpected/invalid/duplicate),
    // using a trusted CDP userGesture DOM click on the exact unique Upload button so
    // Chrome still emits a real intercepted Page.fileChooserOpened event.
    if (!unexpectedChooser && !invalidChooser && choosers.length === 0) {
      const exactUploadBtnFilter = `const buttons=[...document.querySelectorAll('.cdk-overlay-container button')].filter((b)=>{
        const r=b.getBoundingClientRect(),s=getComputedStyle(b);
        const label=(b.innerText||'').normalize('NFC').replace(/\\s+/g,' ').trim();
        return !b.closest?.('.mat-menu-panel-exit-animation')&&b.getAttribute('role')!=='tab'&&!/tệp tải lên|uploaded|assets|library/i.test(label)&&/tải lên|upload/i.test(label)&&!b.disabled&&!b.matches(':disabled')&&b.getAttribute('aria-disabled')!=='true'&&!b.hidden&&r.width>0&&r.height>0&&s.display!=='none'&&s.visibility==='visible'&&s.opacity!=='0';
      });`;
      const hasExactUploadBtn = await evaluate<boolean>(`(()=>{${exactUploadBtnFilter}return buttons.length===1;})()`).catch(() => false);
      if (!hasExactUploadBtn) {
        const reopened = await evaluate<boolean>(`(()=>{const ready=(x)=>x.getBoundingClientRect().width>0&&!x.disabled&&x.getAttribute('aria-disabled')!=='true';const all=[...document.querySelectorAll('button')];const mediaMenus=all.filter((x)=>/add media|trình đơn thêm nội dung nghe nhìn/i.test(x.getAttribute('aria-label')||'')&&ready(x));const buttons=mediaMenus.length>0?mediaMenus:all.filter((x)=>x.matches('.add-menu-trigger')&&ready(x));if(buttons.length!==1)return false;buttons[0].click();return true})()`).catch(() => false);
        if (reopened) {
          await waitForUpload(() => evaluate<boolean>(`(()=>{${exactUploadBtnFilter}return buttons.length===1;})()`), Boolean, 3_000);
        }
      }
      await assertProject();
      check();
      if (!unexpectedChooser && !invalidChooser && choosers.length === 0) {
        armed = true;
        try {
          const ugRes = await debuggerSendCommand(uploadTarget, 'Runtime.evaluate', {
            expression: `(()=>{${exactUploadBtnFilter}if(buttons.length!==1)return false;buttons[0].click();return true;})()`,
            returnByValue: true,
            awaitPromise: true,
            userGesture: true,
          }) as { result?: { value?: boolean } } | undefined;
          if (ugRes?.result?.value) {
            await waitForUpload(async () => invalidChooser || choosers.length > 0, Boolean, 3_500);
          }
        } finally {
          armed = false;
        }
        await assertProject();
      }
    }
    if (unexpectedChooser || invalidChooser || choosers.length !== 1) {
      throw bridgeError(
        'UI_NOT_READY',
        `Exact upload chooser was missing or ambiguous (count=${choosers.length}, unexpected=${unexpectedChooser ? 1 : 0}, invalid=${invalidChooser ? 1 : 0}).`,
        false,
      );
    }
    const resolved = await debuggerSendCommand(target, 'DOM.resolveNode', { backendNodeId: choosers[0], objectGroup }) as { object?: { objectId?: string } };
    const objectId = resolved?.object?.objectId;
    if (!objectId) throw bridgeError('UI_NOT_READY', 'Actual upload chooser input could not be resolved.', false);
    await assertProject();
    if (unexpectedChooser || invalidChooser || choosers.length !== 1) throw bridgeError('UI_NOT_READY', 'Upload chooser changed before submission.', false);
    check();
    const injected = await debuggerSendCommand(target, 'Runtime.callFunctionOn', {
      objectId,
      functionDeclaration: `function(b64,mime,name,project){const seg=location.pathname.split('/').filter(Boolean);const direct=seg[0]==='project'&&seg[1]===project;const accountScoped=seg[0]==='u'&&seg[1]!==''&&Number.isInteger(Number(seg[1]))&&Number(seg[1])>=0&&seg[2]==='project'&&seg[3]===project;if(!direct&&!accountScoped)return false;const input=this;if(!(input instanceof HTMLInputElement)||input.type!=='file'||input.disabled)return false;const raw=atob(b64),bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);const dt=new DataTransfer();dt.items.add(new File([bytes],name,{type:mime}));input.files=dt.files;input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));return input.files.length===1;}`,
      arguments: [
        { value: payload.imageBytesBase64 },
        { value: payload.mimeType || 'image/png' },
        { value: fileName },

        { value: payload.projectId },
      ],
      returnByValue: true,
      awaitPromise: true,
    }) as { result?: { value?: boolean } } | undefined;
    if (!injected?.result?.value) throw bridgeError('MEDIA_FAILED', 'Flow file input rejected the uploaded image bytes.', false);

    const oldIds = JSON.stringify(beforeIds ?? []);
    const uploadToken = fileName.slice(0, 46).toLowerCase();
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;
    let directMediaId = '';
    let galleryPollAttempt = 0;
    const tileReady = await waitForUpload(
      async () => {
        galleryPollAttempt += 1;
        // 1. Check whether the newly uploaded image already exposes its unique provider mediaId
        //    directly on the gallery DOM (e.g. flow-image-tile img[data-media-id] with a hover-only
        //    footer button whose bounding box is 0x0 until hovered).
        const immediateId = await evaluate<string>(`(${uploadedImageIdentity.toString()})(${JSON.stringify(fileName)},${oldIds})`);
        if (typeof immediateId === 'string' && uuidPattern.test(immediateId)) {
          directMediaId = immediateId;
          return true;
        }
        // 2. Periodically reset gallery virtual scroll to top & ensure All media / Images view is active
        //    so newly uploaded tiles at index 0 are rendered into the DOM even after long workflows.
        if (galleryPollAttempt === 1 || galleryPollAttempt % 6 === 0) {
          await evaluate<boolean>(`(()=>{
            const norm=(s)=>(s||'').toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').replace(/đ/g,'d').replace(/\\s+/g,' ').trim();
            const navButtons=[...document.querySelectorAll('nav button, aside button, [role="navigation"] button, button')].filter((b)=>b.getBoundingClientRect().width>0&&b.getBoundingClientRect().left<280&&!b.disabled);
            const activeFiltered=navButtons.some((b)=>(b.getAttribute('aria-current')==='page'||b.getAttribute('aria-pressed')==='true'||b.classList.contains('active')||b.classList.contains('selected'))&&/^(?:videos?|characters?|scenes?|nhan vat|canh)$/.test(norm(b.innerText||b.getAttribute('aria-label'))));
            if(activeFiltered){
              const allMedia=navButtons.find((b)=>/^(?:all media|tat ca noi dung nghe nhin|tat ca)$/.test(norm(b.innerText||b.getAttribute('aria-label'))));
              allMedia?.click();
            }
            for(const sc of document.querySelectorAll('cdk-virtual-scroll-viewport, main, [class*="scroll"], [class*="gallery"]')){
              if(sc instanceof HTMLElement&&sc.scrollTop>0&&sc.scrollHeight>sc.clientHeight){sc.scrollTop=0;}
            }
            if(window.scrollY>0)window.scrollTo(0,0);
            return true;
          })()`).catch(() => false);
        }
        // 3. Click the unique newly uploaded tile button (exact aria-label first, then unique flowgraph-<uuid> token fallback).
        return await evaluate<boolean>(`(()=>{
          const exact=[...document.querySelectorAll('button')].filter((b)=>(b.getAttribute('aria-label')||'')===${JSON.stringify(fileName)}&&b.getBoundingClientRect().width>0&&!b.disabled&&b.getAttribute('aria-disabled')!=='true');
          if(exact.length===1){exact[0].click();return true;}
          const tok=${JSON.stringify(uploadToken)};
          const fallback=[...document.querySelectorAll('button,[role="button"],a')].filter((el)=>{
            if(el.hasAttribute('disabled')||el.getAttribute('aria-disabled')==='true')return false;
            const aria=(el.getAttribute('aria-label')||'').toLowerCase();
            if(aria.includes(tok))return true;
            const img=el.querySelector('img[alt]');
            return Boolean(img&&(img.getAttribute('alt')||'').toLowerCase().includes(tok));
          });
          if(fallback.length===1){
            const targetEl=fallback[0];
            if(targetEl.getBoundingClientRect().width>0){targetEl.click();return true;}
            const tile=targetEl.closest('flow-image-tile');
            if(tile instanceof HTMLElement&&tile.getBoundingClientRect().width>0){tile.click();return true;}
          }
          return false;
        })()`);
      },
      Boolean,
      40_000,
    );
    if (!tileReady) throw bridgeError('MEDIA_FAILED', 'Uploaded image did not appear in the Flow gallery.', true);
    const mediaId = directMediaId || await waitForUpload(
      () => evaluate<string>(`(${uploadedImageIdentity.toString()})(${JSON.stringify(fileName)},${oldIds})`),
      (value) => uuidPattern.test(value || ''),
      15_000,
    );
    if (!mediaId) throw bridgeError('MEDIA_FAILED', 'Uploaded image appeared, but its provider media id could not be resolved.', true);
    await evaluate<boolean>(`(()=>{if(document.querySelector('.cdk-overlay-container [role="menu"], .mat-mdc-menu-panel')){document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));}return true})()`).catch(() => false);
    await assertProject();
    return { mediaId };
  } finally {
    if (chooserListener) chrome.debugger.onEvent.removeListener(chooserListener);
    if (target && interceptEnabled) {
      await debuggerSendCommand(target, 'Page.setInterceptFileChooserDialog', { enabled: false }).catch(() => undefined);
    }
    if (target && attachedHere) {
      await debuggerSendCommand(target, 'Runtime.evaluate', {
        expression: `(() => { const dlg = [...document.querySelectorAll('[role="dialog"],mat-dialog-container')].find(el => el.getBoundingClientRect().width > 0 && /(?:rights to this image|rights to use this image|quyền sử dụng hình ảnh này)/i.test((el.textContent || '').normalize('NFC'))); if (!dlg) return false; const cancel = [...dlg.querySelectorAll('button')].find(b => /^(cancel|hủy|huỷ)$/i.test((b.textContent || '').trim())); cancel?.click(); return Boolean(cancel); })()`,
        returnByValue: true,
      }).catch(() => undefined);
    }
    if (target) await debuggerSendCommand(target, 'Runtime.releaseObjectGroup', { objectGroup }).catch(() => undefined);
    if (target && attachedHere) {
      await chrome.debugger.detach(target).catch(() => undefined);
    }
    releaseUi();
  }
}

// Removed dead legacy upload helper: async function uploadImageViaFlowTab(
async function handleMediaUpload(payload: MediaUploadPayload): Promise<NormalizedMediaRef> {
  // 1. Thử upload trực tiếp qua DOM tab Google Flow (đảm bảo ảnh xuất hiện 100% trong Gallery dự án)
  // DOM upload may already have submitted, or be awaiting user consent.
  // Preserve any post-click/submission error; a second API upload is never safe here.
  // Only strictly pre-submission UI layout shifts (thrown before cdpClickAt / chooser
  // arming) are safely retried up to 2 times after a brief settle pause.
  const isRetryablePreSubmitUiShift = (error: unknown): boolean => {
    if (!error || typeof error !== 'object') return false;
    const err = error as { code?: unknown; retryable?: unknown; message?: unknown };
    return err.code === 'UI_NOT_READY'
      && err.retryable === true
      && typeof err.message === 'string'
      && /^(?:Flow upload action moved before submission\.|Flow upload action was not available\.)$/.test(err.message);
  };
  let domRes: { mediaId: string } | undefined;
  const maxPreSubmitAttempts = 3;
  for (let attempt = 1; attempt <= maxPreSubmitAttempts; attempt += 1) {
    try {
      domRes = await uploadImageViaFlowTabDom(payload);
      break;
    } catch (error) {
      if (attempt < maxPreSubmitAttempts && isRetryablePreSubmitUiShift(error)) {
        await new Promise((resolve) => setTimeout(resolve, 350 * attempt));
        continue;
      }
      throw error;
    }
  }
  if (domRes?.mediaId) {
    return {
      mediaId: domRes.mediaId,
      type: 'IMAGE',
      projectId: payload.projectId,
      mimeType: payload.mimeType,
      fileName: payload.fileName,
    };
  }
  throw bridgeError('MEDIA_FAILED', 'DOM upload returned no verified media id; refusing an API resubmission.', false);
}

async function handleCancel(payload: {
  projectId: string;
  mediaId: string;
  requestId?: string;
}): Promise<Record<string, unknown>> {
  const mediaId = String(payload?.mediaId ?? '').trim();
  const projectId = String(payload?.projectId ?? '').trim();
  const stoppedPollers = flowBatch.stopBatchPolling({
    requestId: payload?.requestId,
    projectId: projectId || undefined,
    mediaId: mediaId || undefined,
  });
  const abortedRequestIds: string[] = [];
  if (payload?.requestId) {
    markGenerationAborted(payload.requestId);
    abortedRequestIds.push(payload.requestId);
  }
  if (mediaId) {
    for (const reqId of activeGenerationRequestIds) {
      if (getGenerationMediaIds(reqId).includes(mediaId)) {
        markGenerationAborted(reqId);
        flowBatch.stopBatchPolling({ requestId: reqId, projectId: projectId || undefined, mediaId });
        if (!abortedRequestIds.includes(reqId)) abortedRequestIds.push(reqId);
      }
    }
  }
  if (!mediaId) {
    return {
      ok: true,
      providerCancelled: false,
      localAborted: true,
      stoppedPollers,
      abortedRequestIds,
      warning: 'No provider mediaId was recorded yet; aborted local request and stopped active pollers.',
    };
  }
  const tab = await findFlowTab(projectId || undefined).catch(() => null);
  if (!tab) {
    return {
      ok: false,
      providerCancelled: false,
      localAborted: true,
      stoppedPollers,
      abortedRequestIds,
      warning: 'No active Google Flow tab was open to deliver provider cancellation.',
    };
  }
  if (isFlowGoogleOrigin(tab.url)) {
    const flowCancel = await flowSession.cancelFlowGoogleMedia(tab, projectId, mediaId);
    return {
      ...flowCancel,
      localAborted: true,
      stoppedPollers,
      abortedRequestIds,
    };
  }
  const legacy = (await aisandboxFetch('flowMedia:cancelGeneration', buildCancelRequest(mediaId))) as Record<string, unknown> | null;
  return {
    ...(legacy ?? {}),
    ok: true,
    origin: 'labs.google',
    providerCancelled: true,
    localAborted: true,
    stoppedPollers,
    abortedRequestIds,
  };
}

// Share one in-flight library scan across Side Panel/Studio refresh requests.
let projectListFlight: Promise<ProjectListData> | undefined;
function loadProjectListOnce(): Promise<ProjectListData> {
  if (!projectListFlight) {
    const work = handleProjectList();
    projectListFlight = work;
    void work.finally(() => { if (projectListFlight === work) projectListFlight = undefined; }).catch(() => {});
  }
  return projectListFlight;
}

async function handleRequest(request: BridgeRequest): Promise<BridgeResponse<unknown>> {
  try {
    switch (request.type) {
      case 'FLOWGRAPH_ACCOUNT_STATUS':
        return makeResponse(request.requestId, await handleAccountStatus());
      case 'FLOWGRAPH_FLOW_STATUS':
        return makeResponse(request.requestId, await pingFlowTab());
      case 'FLOWGRAPH_CREDITS':
        return makeResponse(request.requestId, await handleCredits());
      case 'FLOWGRAPH_PROJECT_LIST': {
        const data = await loadProjectListOnce();
        return makeResponse(request.requestId, data);
      }
      case 'FLOWGRAPH_PROJECT_MEDIA_LIST': {
        const projectId = (request.payload as { projectId?: string } | undefined)?.projectId || '';
        if (!/^[0-9a-f-]{36}$/i.test(projectId)) {
          throw bridgeError('INVALID_INPUT', 'An exact Google Flow project ID is required.', false);
        }
        const tab = await findFlowTab(projectId);
        if (!tab?.id || projectIdFromUrl(tab.url ?? '') !== projectId || tab.discarded) {
          throw bridgeError('PROJECT_MISMATCH', 'Open the matching Google Flow project to list its media.', false);
        }
        const response = await timeoutable(runFlowBatchPageRpc({
          tabId: tab.id,
          rpcId: FLOW_BATCH_RPC.PROJECT_MEDIA,
          fReq: buildFlowProjectMediaRequest(projectId),
          maxText: 12_000_000,
        }), REQUEST_TIMEOUT_MS);
        const payload = firstFlowBatchPayload(response.text, FLOW_BATCH_RPC.PROJECT_MEDIA);
        return makeResponse(request.requestId, parseProviderProjectMediaListing(payload, projectId));
      }
      case 'FLOWGRAPH_PROJECT_CREATE': {
        const payload = (request.payload ?? {}) as { projectTitle?: string };
        const rawTitle = typeof payload.projectTitle === 'string' ? payload.projectTitle.trim().slice(0, 100) : '';
        return makeResponse(request.requestId, await handleProjectCreate(rawTitle));
      }
      case 'FLOWGRAPH_PROJECT_SELECT': {
        if (hasActiveGenerationFlights()) {
          throw bridgeError(
            'GENERATION_IN_PROGRESS',
            'Cannot switch Google Flow projects while a generation is in progress.',
            false,
          );
        }
        const payload = request.payload as { projectId?: string };
        if (!payload?.projectId) throw bridgeError('INVALID_INPUT', 'projectId is required', false);
        // Select the real Flow tab before modifying remembered session state.
        // A tabs.update() ACK alone does not prove navigation committed.
        const existing = await findFlowTab();
        if (!existing?.id || !existing.url || !isFlowGoogleOrigin(existing.url)) {
          throw bridgeError('FLOW_ACCOUNT_UNVERIFIED', 'Hãy mở Google Flow bằng đúng tài khoản rồi chọn dự án. Không thể đoán tài khoản từ cache.', false);
        }
        const currentFlowUrl = new URL(existing.url);
        if (/^\/404(?:\/|$)/.test(currentFlowUrl.pathname)) {
          throw bridgeError('FLOW_ACCOUNT_UNVERIFIED', 'Tab Flow đang ở trang 404; mở lại đúng tài khoản Google trước khi chọn dự án.', false);
        }
        const accountSlot = currentFlowUrl.pathname.match(/^\/u\/(\d+)(?:\/|$)/)?.[1];
        // Preserve Google's explicit account slot; /project/<id> silently uses the
        // default Google account and can open another user's project as a 404.
        const targetUrl = `https://flow.google.com/${accountSlot === undefined ? '' : `u/${accountSlot}/`}project/${payload.projectId}`;
        let targetTabId: number | undefined;
        try {
          if (existing?.id !== undefined) {
            targetTabId = existing.id;
            if (!isTargetProjectUrl(existing.url, payload.projectId, accountSlot)) {
              await chrome.tabs.update(targetTabId, { url: targetUrl });
            }
          } else {
            const created = await chrome.tabs.create({ url: targetUrl, active: false });
            targetTabId = created.id;
          }
          if (targetTabId === undefined) throw new Error('Flow tab was not created');
          let confirmed = false;
          let retriedNavigation = false;
          for (let attempt = 0; attempt < 30; attempt++) {
            const current = await chrome.tabs.get(targetTabId);
            const onTargetUrl = isTargetProjectUrl(current.url, payload.projectId, accountSlot);

            if (!onTargetUrl && current.status === 'complete' && isFlowGoogleOrigin(current.url ?? '')) {
              const dismissed = attempt === 0 || attempt % 4 === 0
                ? await dismissFlowOnboardingPopup(targetTabId)
                : false;
              if (dismissed || (!retriedNavigation && attempt >= 6)) {
                retriedNavigation = true;
                await chrome.tabs.update(targetTabId, { url: targetUrl }).catch(() => undefined);
                await new Promise(resolve => setTimeout(resolve, 350));
                continue;
              }
            }

            if (current.status === 'complete' && onTargetUrl &&
                !current.title?.includes('Không tìm thấy trang')) {
              const probe = await chrome.scripting.executeScript({
                target: { tabId: targetTabId },
                world: 'ISOLATED',
                func: () => ({
                  url: location.href,
                  notFound: /404|not found|không tìm thấy trang/i.test(document.title),
                  hasProjectSurface: Boolean(document.querySelector('textarea, [contenteditable="true"], [data-testid*="project"], [class*="project"]')),
                }),
              }).catch(() => []);
              const observed = probe[0]?.result;
              if (observed && isTargetProjectUrl(observed.url, payload.projectId, accountSlot) &&
                  !observed.notFound && observed.hasProjectSurface) {
                await dismissFlowOnboardingPopup(targetTabId);
                confirmed = true;
                break;
              }
              if (attempt % 4 === 0) {
                await dismissFlowOnboardingPopup(targetTabId);
              }
            }
            await new Promise(resolve => setTimeout(resolve, 350));
          }
          if (!confirmed) throw new Error('Flow project editor was not verified after navigation');
          flowSession.activeProjectId = payload.projectId;
        } catch {
          throw bridgeError('PROJECT_SELECT_UNCONFIRMED',
            'Không thể mở đúng dự án trên tab Google Flow. Kiểm tra tab Flow và thử lại.', true);
        }
        return makeResponse(request.requestId, { projectId: payload.projectId, selectedAt: new Date().toISOString() });
      }
      case 'FLOWGRAPH_MEDIA_UPLOAD':
        return makeResponse(request.requestId, await handleMediaUpload(request.payload as MediaUploadPayload));
      case 'FLOWGRAPH_ABORT_GENERATE': {
        const abortPayload = request.payload as { requestId?: string } | undefined;
        const targetId = abortPayload?.requestId || request.requestId;
        markGenerationAborted(targetId);
        const flight = getGenerationFlight(targetId);
        const stoppedPollers = flowBatch.stopBatchPolling({
          requestId: targetId,
          projectId: flight?.projectId || undefined,
        });
        let providerCancelled = false;
        const warnings: string[] = [];
        if (flight?.projectId) {
          for (const mediaId of getGenerationMediaIds(targetId)) {
            if (claimGenerationMediaCancellation(targetId, mediaId)) {
              const res = await handleCancel({
                projectId: flight.projectId,
                mediaId,
                requestId: targetId,
              }).catch((err: unknown) => ({
                providerCancelled: false,
                warning: err instanceof Error ? err.message : String(err),
              }));
              if (res.providerCancelled === true) providerCancelled = true;
              if (typeof res.warning === 'string' && res.warning) warnings.push(res.warning);
            }
          }
        }
        return makeResponse(request.requestId, {
          aborted: true,
          requestId: targetId,
          stoppedPollers,
          providerCancelled,
          ...(warnings.length ? { warning: warnings[0] } : {}),
        });
      }
      case 'FLOWGRAPH_GENERATE_PROGRESS':
        return makeResponse(request.requestId, { ok: true });
      case 'FLOWGRAPH_GENERATE_BATCH': {
        const payload = request.payload as GeneratePayload;
        activeGenerationRequestIds.add(request.requestId);
        try {
          return makeResponse(request.requestId, await dispatchT2iBatch(payload, request.requestId));
        } finally {
          activeGenerationRequestIds.delete(request.requestId);
        }
      }
      case 'FLOWGRAPH_GENERATE': {
        const genPayload = request.payload as GeneratePayload;
        // Route videoUpscale through handleGenerate so admission and project gates apply.
        activeGenerationRequestIds.add(request.requestId);
        trackGenerationStart(request.requestId, genPayload.projectId);
        try {
          if (isGenerationAborted(request.requestId)) {
            return makeError(request.requestId, 'CANCELLED', 'Generation aborted', false);
          }
          const data = await handleGenerate(genPayload, request.requestId);
          // generateApi invoked inside handleGenerateWithLease after project/admission gates
          // end handleGenerate dispatch
          if (data?.mediaId) emitGenerateProgress(request.requestId, data.mediaId);
          if (isGenerationAborted(request.requestId)) {
            flowBatch.stopBatchPolling({
              requestId: request.requestId,
              projectId: genPayload.projectId,
              mediaId: data?.mediaId,
            });
            if (data?.mediaId && claimGenerationMediaCancellation(request.requestId, data.mediaId)) {
              const cancelOutcome = await handleCancel({
                projectId: genPayload.projectId,
                mediaId: data.mediaId,
                requestId: request.requestId,
              }).catch((err: unknown) => ({
                providerCancelled: false,
                warning: err instanceof Error ? err.message : String(err),
              }));
              if (cancelOutcome.providerCancelled === false && typeof cancelOutcome.warning === 'string') {
                console.warn('[FlowGraph] Late generation abort provider warning:', cancelOutcome.warning);
              }
            }
            return makeError(request.requestId, 'CANCELLED', 'Generation aborted', false);
          }
          return makeResponse(request.requestId, data);
        } finally {
          activeGenerationRequestIds.delete(request.requestId);
          endGeneration(request.requestId);
        }
      }
      case 'FLOWGRAPH_MEDIA_STATUS':
        return makeResponse(request.requestId, await handleMediaStatus(request.payload as MediaStatusPayload));
      case 'FLOWGRAPH_MEDIA_DOWNLOAD':
        return makeResponse(request.requestId, await downloadMedia(request.payload as MediaDownloadPayload));
      case 'FLOWGRAPH_STITCH_CAPTURE': {
        const payload = request.payload as { mediaId?: string; projectId?: string };
        if (!payload || !/^[0-9a-f-]{36}$/i.test(payload.mediaId ?? '') || !/^[0-9a-f-]{36}$/i.test(payload.projectId ?? '')) {
          throw bridgeError('INVALID_INPUT', 'Stitch capture requires exact project and VIDEO media IDs.', false);
        }
        const tab = await findFlowTab(payload.projectId);
        if (!tab?.id || projectIdFromUrl(tab.url ?? '') !== payload.projectId) {
          throw bridgeError('PROJECT_MISMATCH', 'Stitch capture must stay in the correct Flow project.', false);
        }
        // This is a read of an already-completed VIDEO; it does not Generate.
        // Flow's 720p download action creates a browser blob URL which must be
        // consumed before leaving the editor. Return a data URI to Studio; do
        // not pass the revoked blob: URL across browser origins.
        const targetResolution = (payload as {targetResolution?: string}).targetResolution;
        if (targetResolution !== undefined && !['270p', '720p', '1080p', '4K'].includes(targetResolution)) {
          throw bridgeError('INVALID_INPUT', 'Video resolution must be 270p, 720p, 1080p or 4K.', false);
        }
        const keepOnEditor = (payload as { keepOnEditor?: boolean }).keepOnEditor === true;
        const dataUrl = await resolveVideoUrlViaDebugger(
          tab.id, tab.url, payload.mediaId!, false, true,
          targetResolution as '270p' | '720p' | '1080p' | '4K' | undefined,
          { priority: 0, keepOnEditor },
        );
        if (!dataUrl.startsWith('data:video/mp4;base64,')) {
          throw bridgeError('MEDIA_FAILED', 'Provider returned no verified video bytes.', false);
        }
        return makeResponse(request.requestId, {
          mediaId: payload.mediaId, projectId: payload.projectId, mimeType: 'video/mp4', dataUrl,
        });
      }
      case 'FLOWGRAPH_IMAGE_CAPTURE': {
        const payload = request.payload as { mediaId?: string; projectId?: string; url?: string };
        if (!payload || !/^[0-9a-f-]{36}$/i.test(payload.mediaId ?? '') || !payload.projectId) {
          throw bridgeError('INVALID_INPUT', 'Image capture requires exact project and IMAGE media IDs.', false);
        }
        const mediaId = payload.mediaId!;
        const projectId = payload.projectId;
        const tab = await findFlowTab(projectId);
        if (!tab?.id || projectIdFromUrl(tab.url ?? '') !== projectId) {
          throw bridgeError('PROJECT_MISMATCH', 'Image capture must stay in the correct Flow project.', false);
        }
        const tabId = tab.id;

        type CaptureResult = { mimeType: string; dataUrl: string };
        const fetchBytesInServiceWorker = async (url: string): Promise<CaptureResult | null> => {
          const modes: RequestCredentials[] = shouldIncludeFlowCredentials(url)
            ? ['include', 'omit']
            : ['omit', 'include'];
          for (const credentials of modes) {
            try {
              const resp = await timeoutable(fetch(url, { credentials }), DOWNLOAD_TIMEOUT_MS);
              if (!resp.ok) continue;
              const bytes = new Uint8Array(await resp.arrayBuffer());
              const validated = bytesToValidatedImageDataUrl(bytes);
              if (validated) return validated;
            } catch {
              /* try next credentials mode or fallback */
            }
          }
          return null;
        };

        const fetchBytesInMainWorld = async (url: string): Promise<CaptureResult | null> => {
          try {
            const res = await timeoutable(
              chrome.scripting.executeScript({
                target: { tabId },
                world: 'MAIN',
                args: [projectId, url],
                func: async (expectedProject: string, targetUrl: string) => {
                  const cleanProj = expectedProject.replace(/[^a-zA-Z0-9_-]/g, '');
                  if (!new RegExp(`^(?:/u/\\d+)?/project/${cleanProj}(?:/|$)`).test(location.pathname)) {
                    return { ok: false };
                  }
                  const encodeRasterBuf = (buf: Uint8Array) => {
                    if (buf.byteLength < 12 || buf.byteLength > 45_000_000) return null;
                    const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
                    const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
                    const isWebp = buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46
                      && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50;
                    const isGif = buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38;
                    const isAvif = buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70;
                    if (!isPng && !isJpg && !isWebp && !isGif && !isAvif) return null;
                    const mimeType = isPng ? 'image/png' : isJpg ? 'image/jpeg' : isWebp ? 'image/webp' : isGif ? 'image/gif' : 'image/avif';
                    const chunks: string[] = [];
                    for (let i = 0; i < buf.length; i += 32_768) {
                      chunks.push(String.fromCharCode(...buf.subarray(i, i + 32_768)));
                    }
                    return { ok: true, mimeType, dataUrl: `data:${mimeType};base64,${btoa(chunks.join(''))}` };
                  };
                  let parsedTarget: URL;
                  try {
                    parsedTarget = new URL(targetUrl, location.href);
                  } catch {
                    return { ok: false };
                  }
                  const sameOrigin = parsedTarget.origin === location.origin;
                  const accountPrefix = /^\/u\/\d+(?=\/|$)/.exec(location.pathname)?.[0] ?? '';
                  const urlsToTry = [parsedTarget.href];
                  if (sameOrigin && accountPrefix && /^\/asb\/.+/i.test(parsedTarget.pathname)) {
                    urlsToTry.push(`${location.origin}${accountPrefix}${parsedTarget.pathname}${parsedTarget.search}`);
                  }
                  // flow-content.google returns Access-Control-Allow-Origin: *; credentials: 'include'
                  // triggers a browser CORS failure, so omit cookies first for cross-origin hosts.
                  const credModes: RequestCredentials[] = sameOrigin
                    ? ['include', 'omit']
                    : ['omit', 'include'];
                  for (const candidateUrl of urlsToTry) {
                    for (const credentials of credModes) {
                      try {
                        const resp = await fetch(candidateUrl, { credentials });
                        if (!resp.ok) continue;
                        const encoded = encodeRasterBuf(new Uint8Array(await resp.arrayBuffer()));
                        if (encoded) return encoded;
                      } catch {
                        /* try next credentials mode or image element fallback */
                      }
                    }
                  }
                  // Fallback for URLs intercepted by Flow's own page Service Worker on destination==='image'.
                  try {
                    const img = new Image();
                    if (!sameOrigin) img.crossOrigin = 'anonymous';
                    const loaded = await new Promise<boolean>((resolve) => {
                      const timer = setTimeout(() => resolve(false), 6_000);
                      img.onload = () => { clearTimeout(timer); resolve(true); };
                      img.onerror = () => { clearTimeout(timer); resolve(false); };
                      img.src = urlsToTry[0];
                    });
                    if (loaded && img.naturalWidth > 0 && img.naturalHeight > 0) {
                      const canvas = document.createElement('canvas');
                      canvas.width = img.naturalWidth;
                      canvas.height = img.naturalHeight;
                      const ctx = canvas.getContext('2d');
                      if (ctx) {
                        ctx.drawImage(img, 0, 0);
                        const rendered = canvas.toDataURL('image/png');
                        if (rendered.startsWith('data:image/png;base64,')) {
                          return { ok: true, mimeType: 'image/png', dataUrl: rendered };
                        }
                      }
                    }
                  } catch {
                    /* tainted canvas or decode error */
                  }
                  return { ok: false };
                },
              }),
              DOWNLOAD_TIMEOUT_MS,
            );
            const captured = res?.[0]?.result as { ok?: boolean; mimeType?: string; dataUrl?: string } | undefined;
            if (captured?.ok && captured.mimeType && captured.dataUrl?.startsWith('data:image/')) {
              return { mimeType: captured.mimeType, dataUrl: captured.dataUrl };
            }
          } catch {
            /* ignore and try fallback */
          }
          return null;
        };

        const tabAccountSlot = (() => {
          try {
            return new URL(tab.url ?? '').pathname.match(/^\/u\/(\d+)(?:\/|$)/)?.[1];
          } catch {
            return undefined;
          }
        })();
        const attemptedUrls = new Set<string>();
        const tryCandidates = async (
          urls: Array<string | undefined | null>,
          provenanceVerified = false,
          skipMainWorldUrl?: string,
        ): Promise<CaptureResult | null> => {
          for (const candidate of collectAllowedFlowImageCandidates(urls, mediaId, {
            provenanceVerified,
            accountSlot: tabAccountSlot,
          })) {
            if (attemptedUrls.has(candidate)) continue;
            attemptedUrls.add(candidate);
            const mainFirst = shouldFetchImageInPageMainWorldFirst(candidate);
            if (mainFirst) {
              const fromMain = candidate === skipMainWorldUrl
                ? null
                : await fetchBytesInMainWorld(candidate);
              if (fromMain) return fromMain;
              const fromSw = await fetchBytesInServiceWorker(candidate);
              if (fromSw) return fromSw;
            } else {
              const fromSw = await fetchBytesInServiceWorker(candidate);
              if (fromSw) return fromSw;
              const fromMain = await fetchBytesInMainWorld(candidate);
              if (fromMain) return fromMain;
            }
          }
          return null;
        };

        // Stage 0: Prefer full-resolution signed flow-content.google GCS URL from read-only
        // as29s media record before gallery DOM /asb/ thumbnails (which often serve =s512).
        const rpcMediaStatus = await flowBatch
          .pollFlowBatchMediaStatus({ mediaId, projectId, mediaType: 'IMAGE' }, 'IMAGE')
          .catch(() => undefined);
        const rpcVerifiedUrl = (
          rpcMediaStatus?.status === 'SUCCESSFUL'
          && rpcMediaStatus.media?.mediaId === mediaId
          && rpcMediaStatus.media.projectId === projectId
          && rpcMediaStatus.media.type === 'IMAGE'
          && rpcMediaStatus.media.previewUrl
        ) ? rpcMediaStatus.media.previewUrl : undefined;
        if (rpcVerifiedUrl && isSignedFlowContentImageUrl(rpcVerifiedUrl)) {
          const fullResCaptured = await tryCandidates([rpcVerifiedUrl], true);
          if (fullResCaptured?.dataUrl?.startsWith('data:image/')) {
            return makeResponse(request.requestId, {
              mediaId,
              projectId,
              mimeType: fullResCaptured.mimeType || 'image/png',
              dataUrl: fullResCaptured.dataUrl,
            });
          }
        }

        // Stage 1: Probe exact Flow DOM element in MAIN world. When a same-origin /asb/
        // URL is mounted, capture its exact bytes immediately in the same script turn.
        const pageProbe = await timeoutable(
          chrome.scripting.executeScript({
            target: { tabId },
            world: 'MAIN',
            args: [mediaId, projectId],
            func: async (id: string, expectedProject: string) => {
              const cleanProj = expectedProject.replace(/[^a-zA-Z0-9_-]/g, '');
              if (!new RegExp(`^(?:/u/\\d+)?/project/${cleanProj}(?:/|$)`).test(location.pathname)) {
                return { ok: false, error: 'Project route mismatch during image capture.' };
              }
              const toAbsolute = (raw: string | null | undefined): string => {
                const trimmed = String(raw || '').trim();
                if (!trimmed) return '';
                try { return new URL(trimmed, location.href).href; } catch { return ''; }
              };
              const domUrls: string[] = [];
              const pushUrl = (raw: string | null | undefined) => {
                const resolved = toAbsolute(raw);
                if (resolved && !domUrls.includes(resolved)) domUrls.push(resolved);
              };
              const targetLower = id.toLowerCase();
              const attrMatches = (node: Element | null | undefined) => {
                if (!node) return false;
                for (const key of ['data-media-id', 'data-asset-id', 'data-id']) {
                  if (String(node.getAttribute(key) || '').toLowerCase() === targetLower) return true;
                }
                return false;
              };
              const tileImg = Array.from(document.querySelectorAll('img')).find((img) => {
                if (attrMatches(img)) return true;
                const holder = img.closest('flow-image-tile, flow-tile-container, [data-media-id], [data-asset-id], [data-id]');
                return attrMatches(holder);
              }) as HTMLImageElement | undefined;
              if (tileImg) {
                pushUrl(tileImg.currentSrc);
                pushUrl(tileImg.src);
                pushUrl(tileImg.getAttribute('src'));
              }
              const exactIdImg = Array.from(document.querySelectorAll('img')).find((img) => {
                try {
                  const u = new URL(img.currentSrc || img.src, location.href);
                  return u.protocol === 'https:' && u.hostname === 'flow-content.google'
                    && new RegExp(`^/image/${id}(?:=[a-z0-9_-]+)?$`, 'i').test(u.pathname);
                } catch { return false; }
              }) as HTMLImageElement | undefined;
              if (exactIdImg) {
                pushUrl(exactIdImg.currentSrc);
                pushUrl(exactIdImg.src);
              }

              const sameOriginCandidate = domUrls.find((u) => {
                try {
                  const parsed = new URL(u);
                  return parsed.origin === location.origin && /^(?:\/u\/\d+)?\/asb\/.+/i.test(parsed.pathname);
                } catch { return false; }
              });
              if (sameOriginCandidate) {
                try {
                  const resp = await fetch(sameOriginCandidate, { credentials: 'include' });
                  if (resp.ok) {
                    const buf = new Uint8Array(await resp.arrayBuffer());
                    if (buf.byteLength >= 12 && buf.byteLength <= 45_000_000) {
                      const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
                      const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
                      const isWebp = buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46
                        && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50;
                      const isGif = buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38;
                      const isAvif = buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70;
                      if (isPng || isJpg || isWebp || isGif || isAvif) {
                        const mimeType = isPng ? 'image/png' : isJpg ? 'image/jpeg' : isWebp ? 'image/webp' : isGif ? 'image/gif' : 'image/avif';
                        const chunks: string[] = [];
                        for (let i = 0; i < buf.length; i += 32_768) {
                          chunks.push(String.fromCharCode(...buf.subarray(i, i + 32_768)));
                        }
                        return { ok: true, mimeType, dataUrl: `data:${mimeType};base64,${btoa(chunks.join(''))}`, domUrls };
                      }
                    }
                  }
                } catch { /* fall through to SW / RPC resolution */ }
              }

              // Optional fallback snapshot from an already-decoded same-origin exact tile <img>.
              let canvasDataUrl: string | undefined;
              const decodedImg = tileImg || exactIdImg;
              if (decodedImg && decodedImg.complete && decodedImg.naturalWidth > 0 && decodedImg.naturalHeight > 0) {
                try {
                  const canvas = document.createElement('canvas');
                  canvas.width = decodedImg.naturalWidth;
                  canvas.height = decodedImg.naturalHeight;
                  const ctx = canvas.getContext('2d');
                  if (ctx) {
                    ctx.drawImage(decodedImg, 0, 0);
                    const rendered = canvas.toDataURL('image/png');
                    if (rendered.startsWith('data:image/png;base64,')) canvasDataUrl = rendered;
                  }
                } catch { /* tainted cross-origin canvas; lossless fetch handles it below */ }
              }
              return { ok: false, domUrls, triedSameOriginUrl: sameOriginCandidate, canvasDataUrl };
            },
          }),
          DOWNLOAD_TIMEOUT_MS,
        );

        const probeResult = pageProbe?.[0]?.result as {
          ok?: boolean;
          mimeType?: string;
          dataUrl?: string;
          domUrls?: string[];
          triedSameOriginUrl?: string;
          canvasDataUrl?: string;
          error?: string;
        } | undefined;
        if (probeResult?.ok && probeResult.dataUrl?.startsWith('data:image/')) {
          return makeResponse(request.requestId, {
            mediaId,
            projectId,
            mimeType: probeResult.mimeType || 'image/png',
            dataUrl: probeResult.dataUrl,
          });
        }

        const skipMainWorldUrl = probeResult?.triedSameOriginUrl;

        // Stage 2: Fetch verified DOM URLs (provenanceVerified) and caller hint URL (strict mediaId match).
        let captured = await tryCandidates(probeResult?.domUrls ?? [], true, skipMainWorldUrl);
        if (!captured && payload.url) {
          captured = await tryCandidates([payload.url], false, skipMainWorldUrl);
        }

        // Stage 3: Fallback to remaining as29s URL (e.g. /asb/ when gallery tile is virtualized
        // off-screen or Flow is on /edit/<videoId>) and read-only PROJECT_MEDIA (Zzl0ze).
        if (!captured && rpcVerifiedUrl) {
          captured = await tryCandidates([rpcVerifiedUrl], true, skipMainWorldUrl);
        }
        if (!captured) {
          try {
            const listing = await timeoutable(
              runFlowBatchPageRpc({
                tabId,
                rpcId: FLOW_BATCH_RPC.PROJECT_MEDIA,
                fReq: buildFlowProjectMediaRequest(projectId),
              }),
              10_000,
            );
            const listingPayload = firstFlowBatchPayload(listing.text, FLOW_BATCH_RPC.PROJECT_MEDIA);
            const entry = extractProviderProjectMediaIndex(listingPayload, projectId).find(
              (item) => item.mediaId.toLowerCase() === mediaId.toLowerCase() && item.mediaType === 'IMAGE',
            );
            if (entry) {
              captured = await tryCandidates([entry.previewUrl, entry.thumbnailUrl], true);
            }
          } catch {
            /* preserve fail-closed behavior */
          }
        }

        // Stage 4: Last-resort decoded same-origin tile snapshot if lossless network fetches failed.
        if (!captured && probeResult?.canvasDataUrl?.startsWith('data:image/png;base64,')) {
          captured = { mimeType: 'image/png', dataUrl: probeResult.canvasDataUrl };
        }

        if (!captured?.dataUrl?.startsWith('data:image/')) {
          throw bridgeError('MEDIA_FAILED', probeResult?.error || 'Could not capture Flow image bytes.', false);
        }
        return makeResponse(request.requestId, {
          mediaId,
          projectId,
          mimeType: captured.mimeType || 'image/png',
          dataUrl: captured.dataUrl,
        });
      }
      case 'FLOWGRAPH_CANCEL':
        return makeResponse(request.requestId, await handleCancel(request.payload as { projectId: string; mediaId: string }));
      case 'FLOWGRAPH_PROXY_FETCH':
        return handleProxyFetch(request.requestId, request.payload);
      case 'FLOWGRAPH_SYNC_SET_BATCH':
      case 'FLOWGRAPH_SYNC_SET_BATCH_COUNT':
        return makeResponse(request.requestId, await forwardSyncWrite(request));
      default:
        return makeError(request.requestId, 'UNSUPPORTED_MESSAGE', `Unsupported message type: ${request.type}`);
    }
  } catch (error) {
    const normalized = normalizeError(error);
    return makeError(request.requestId, normalized.code, normalized.message, normalized.retryable, normalized.reason);
  }
}

// Realtime sync classification: swSyncTypes.ts
// Focus-steal telemetry: swFocusTelemetry.ts (listener installed at module load)

// Chromium freezes requestAnimationFrame on background/occluded tabs even after
// Page.setWebLifecycleState('active'). Angular CDK's CdkVirtualScrollViewport
// schedules virtual row updates on animationFrameScheduler, so mutating
// scrollTop in a hidden Flow tab leaves the viewport frozen on its initial slice
// until a compositor frame runs. A tiny 1x1 JPEG capture pumps one BeginMainFrame
// without foregrounding the tab or stealing window focus.
async function pumpHiddenVirtualScrollFrame(
  target: chrome.debugger.Debuggee,
): Promise<void> {
  const hidden = await debuggerSendCommand(target, 'Runtime.evaluate', {
    expression: `document.visibilityState === 'hidden'`,
    returnByValue: true,
  })
    .then((res) => Boolean((res as { result?: { value?: boolean } } | undefined)?.result?.value))
    .catch(() => false);
  if (!hidden) return;
  await timeoutable(
    debuggerSendCommand(target, 'Page.captureScreenshot', {
      format: 'jpeg',
      quality: 1,
      clip: { x: 0, y: 0, width: 1, height: 1, scale: 1 },
      optimizeForSpeed: true,
    }),
    2_500,
  ).catch(() => undefined);
}

async function clearRealtimeFrameBindings(
  tab: chrome.tabs.Tab,
  fields: Array<'startImage' | 'endImage'>,
): Promise<void> {
  if (tab.id === undefined || fields.length === 0) return;
  const expectedProjectId = projectIdFromUrl(tab.url ?? '');
  if (!expectedProjectId) {
    throw bridgeError('PROJECT_MISMATCH', 'Cannot clear frame bindings outside an exact Flow project.', false);
  }
  // Giữ nguyên tab hiện tại, không cướp active: true
  const target: chrome.debugger.Debuggee = { tabId: tab.id };
  let debuggerOwned = false;
  try {
    let reused = false;
    try {
      const session = await acquireFlowDebuggerSession(target);
      debuggerOwned = session.owned;
      reused = session.reused;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw bridgeError('UI_NOT_READY', `Cannot attach debugger to clear frame bindings: ${message}`, true);
    }
    if (!reused) await ensureInputReachable(target);
    const inspectField = async (field: 'startImage' | 'endImage') => {
      const response = await debuggerSendCommand(target, 'Runtime.evaluate', {
        expression: `((field, projectId) => {
          const onProject = location.pathname.includes('/project/' + projectId);
          if (!onProject) return { onProject: false, uiReady: false, hasMedia: false };
          const swap = [...document.querySelectorAll('button')].find((button) =>
            [...button.querySelectorAll('i.google-symbols, .google-symbols, i.material-icons')]
              .some((icon) => (icon.textContent || '').trim() === 'swap_horiz'));
          if (!swap) {
            const editor = document.querySelector('[data-slate-editor="true"][contenteditable="true"]')
              || document.querySelector('.ProseMirror[contenteditable="true"]')
              || document.querySelector('[role="textbox"][contenteditable="true"]');
            // Accept both Image chips (Nano Banana / Imagen / settings-trigger-button)
            // and Video chips (including collapsed duration-only labels like "8 giây" / "720p · 8s").
            const composerChip = [...document.querySelectorAll('button')]
              .some((button) => {
                const rect = button.getBoundingClientRect();
                if (rect.width <= 0 || rect.height <= 0) return false;
                if (button.classList.contains('settings-trigger-button')) return true;
                if (button.getAttribute('aria-haspopup') !== 'menu') return false;
                const text = (button.innerText || '').replace(/\\s+/g, ' ').trim();
                return /^(?:video|veo|omni|nano\\s*banana|imagen)\\b|video\\s*·|\\d+\\s*(?:giây|s\\b|secs?|seconds?)|\\b(?:720p|1080p|4k)\\b|crop_/i.test(text);
              });
            const generate = [...document.querySelectorAll('button')].some((button) =>
              button.classList.contains('generate-icon-button')
              || (button.classList.contains('prompt-warning-button') && button.getBoundingClientRect().width > 0)
              || /không đủ tín dụng|insufficient credits?|not enough credits?/i.test(button.getAttribute('aria-label') || '')
              || [...button.querySelectorAll('i.google-symbols, .google-symbols, .material-icons, .material-symbols-outlined')]
                .some((icon) => (icon.textContent || '').trim() === 'arrow_forward'));
            // Plain Image or Video composer: frame slots are introduced only after the
            // user chooses Animate. A stable editor/chip/Generate (or credit-warning) trio proves
            // that absent slot controls mean there is no stale frame to clear.
            return { onProject: true, uiReady: Boolean(editor && composerChip && generate), hasMedia: false };
          }
          const root = field === 'startImage' ? swap.previousElementSibling : swap.nextElementSibling;
          const hasMedia = Boolean(root?.querySelector('img, video, [data-media-id]'));
          const button = root?.matches?.('button') ? root : root?.querySelector('button');
          return {
            onProject: true,
            uiReady: true,
            hasMedia,
            clickable: Boolean(button),
          };
        })(${JSON.stringify(field)}, ${JSON.stringify(expectedProjectId)})`,
        returnByValue: true,
      }) as { result?: { value?: { onProject?: boolean; uiReady?: boolean; hasMedia?: boolean; clickable?: boolean } } };
      return response.result?.value;
    };

    // Clear End before Start and re-query after every React update. Clicking
    // two stale slot nodes synchronously can corrupt Flow's composer state.
    // Use semantic DOM activation instead of coordinates because Flow may move
    // the foreground tab's composer while the service worker is attaching.
    for (const field of [...fields].reverse()) {
      const readyDeadline = Date.now() + 4_000;
      let before: Awaited<ReturnType<typeof inspectField>>;
      do {
        before = await inspectField(field);
        if (!before?.onProject) {
          throw bridgeError('PROJECT_MISMATCH', 'Flow navigated away from the expected project.', false);
        }
        if (before.uiReady) break;
        await new Promise((resolve) => setTimeout(resolve, 150));
      } while (Date.now() < readyDeadline);
      if (!before?.uiReady) {
        throw bridgeError('UI_NOT_READY', 'Flow frame controls did not become ready after mode switch.', true);
      }
      if (!before.hasMedia) continue;
      if (!before.clickable) {
        throw bridgeError('UI_NOT_READY', `Flow ${field} control is not clickable.`, true);
      }
      const activation = await debuggerSendCommand(target, 'Runtime.evaluate', {
        expression: `((field, projectId) => {
          if (!location.pathname.includes('/project/' + projectId)) {
            return { ok: false, reason: 'project-mismatch' };
          }
          const swap = [...document.querySelectorAll('button')].find((button) =>
            [...button.querySelectorAll('i.google-symbols, .google-symbols, i.material-icons')]
              .some((icon) => (icon.textContent || '').trim() === 'swap_horiz'));
          const root = field === 'startImage' ? swap?.previousElementSibling : swap?.nextElementSibling;
          const button = root?.matches?.('button') ? root : root?.querySelector('button');
          if (!button || !root?.querySelector('img, video, [data-media-id]')) {
            return { ok: false, reason: 'bound-slot-not-found' };
          }
          button.click();
          return { ok: true };
        })(${JSON.stringify(field)}, ${JSON.stringify(expectedProjectId)})`,
        returnByValue: true,
      }) as { result?: { value?: { ok?: boolean; reason?: string } } };
      if (!activation.result?.value?.ok) {
        throw bridgeError(
          activation.result?.value?.reason === 'project-mismatch' ? 'PROJECT_MISMATCH' : 'UI_NOT_READY',
          `Could not activate Flow ${field} control (${activation.result?.value?.reason ?? 'unknown'}).`,
          true,
        );
      }

      const deadline = Date.now() + 3_000;
      let after: Awaited<ReturnType<typeof inspectField>>;
      let cleared = false;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 150));
        after = await inspectField(field);
        if (!after?.onProject) {
          throw bridgeError('PROJECT_MISMATCH', 'Flow navigated away while clearing frame media.', false);
        }
        if (after.uiReady && !after.hasMedia) {
          cleared = true;
          break;
        }
      }
      if (!cleared) {
        throw bridgeError('PREFLIGHT_FAILED', `Could not clear stale Flow frame binding: ${field}.`, true);
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    const verification = await debuggerSendCommand(target, 'Runtime.evaluate', {
      expression: `((fields, projectId) => {
        const onProject = location.pathname.includes('/project/' + projectId);
        if (!onProject) return { onProject: false, uiReady: false, remaining: [] };
        const swap = [...document.querySelectorAll('button')].find((button) =>
          [...button.querySelectorAll('i.google-symbols, .google-symbols, i.material-icons')]
            .some((icon) => (icon.textContent || '').trim() === 'swap_horiz'));
        if (!swap) {
          const editor = document.querySelector('[data-slate-editor="true"][contenteditable="true"]')
            || document.querySelector('.ProseMirror[contenteditable="true"]')
            || document.querySelector('[role="textbox"][contenteditable="true"]');
          const composerChip = [...document.querySelectorAll('button')]
            .some((button) => {
              const rect = button.getBoundingClientRect();
              if (rect.width <= 0 || rect.height <= 0) return false;
              if (button.classList.contains('settings-trigger-button')) return true;
              if (button.getAttribute('aria-haspopup') !== 'menu') return false;
              const text = (button.innerText || '').replace(/\\s+/g, ' ').trim();
              return /^(?:video|veo|omni|nano\\s*banana|imagen)\\b|video\\s*·|\\d+\\s*(?:giây|s\\b|secs?|seconds?)|\\b(?:720p|1080p|4k)\\b|crop_/i.test(text);
            });
          const generate = [...document.querySelectorAll('button')].some((button) =>
            button.classList.contains('generate-icon-button')
            || (button.classList.contains('prompt-warning-button') && button.getBoundingClientRect().width > 0)
            || /không đủ tín dụng|insufficient credits?|not enough credits?/i.test(button.getAttribute('aria-label') || '')
            || [...button.querySelectorAll('i.google-symbols, .google-symbols, .material-icons, .material-symbols-outlined')]
              .some((icon) => (icon.textContent || '').trim() === 'arrow_forward'));
          return {
            onProject: true,
            uiReady: Boolean(editor && composerChip && generate),
            remaining: [],
          };
        }
        const roots = { startImage: swap.previousElementSibling, endImage: swap.nextElementSibling };
        return {
          onProject: true,
          uiReady: true,
          remaining: fields.filter((field) => roots[field]?.querySelector('img, video, [data-media-id]')),
        };
      })(${JSON.stringify(fields)}, ${JSON.stringify(expectedProjectId)})`,
      returnByValue: true,
    }) as { result?: { value?: { onProject?: boolean; uiReady?: boolean; remaining?: string[] } } };
    if (!verification.result?.value?.onProject) {
      throw bridgeError('PROJECT_MISMATCH', 'Flow navigated away from the expected project.', false);
    }
    if (!verification.result?.value?.uiReady) {
      throw bridgeError('UI_NOT_READY', 'Flow frame controls are not ready after clearing media.', true);
    }
    const remaining = verification.result.value.remaining ?? [];
    if (remaining.length > 0) {
      throw bridgeError('PREFLIGHT_FAILED', `Could not clear stale Flow frame bindings: ${remaining.join(', ')}.`, true);
    }
  } finally {
    await releaseFlowDebuggerSession(target, debuggerOwned);
  }
}

// Google Flow renders a "mobile" tile layout when the browser viewport is
// narrow. In that layout the per-tile action bar (.hover-overlay) is forced to
// display:none, so the "more_vert" menu that exposes "Animate / Tạo ảnh động"
// can never be revealed by a hover — which breaks the I2V start-frame binding.
// Widen the Flow window past the desktop breakpoint before any tile interaction
// so the hotbar renders. This is a real UI precondition, not a bypass.
async function ensureDesktopViewport(_tab: chrome.tabs.Tab): Promise<void> {
  // Không làm thay đổi kích thước hay un-minimize cửa sổ Flow làm ảnh hưởng tới người dùng
  return;
}

async function bindRealtimeStartImage(
  tab: chrome.tabs.Tab,
  mediaId: string,
): Promise<{ ok: true; mediaId: string }> {
  if (tab.id === undefined || !mediaId) {
    throw bridgeError('INVALID_VALUE', 'Start Frame requires an exact mediaId.', false);
  }
  clearModelProof();
  await ensureDesktopViewport(tab);
  const expectedProjectId = projectIdFromUrl(tab.url ?? '') ?? '';
  if (expectedProjectId && ((tab.url ?? '').includes('/edit/') || (tab.url ?? '').includes('/scene/'))) {
    const readyTab = await ensureFlowProjectComposerReady(tab, expectedProjectId);
    if (readyTab.id !== tab.id) throw bridgeError('PROJECT_MISMATCH', 'Flow tab changed during start frame binding.', false);
    tab.url = readyTab.url;
  }
  // Không giật active: true sang tab Flow
  await timeoutable(chrome.tabs.sendMessage(tab.id, {
    type: 'FLOWGRAPH_SYNC_SUPPRESS_ECHO',
    field: 'startImage',
    value: { mediaId },
  }), 2_000).catch(() => undefined);
  const target: chrome.debugger.Debuggee = { tabId: tab.id };
  let debuggerOwned = false;
  const evaluate = async <T>(expression: string): Promise<T> => {
    const response = await debuggerSendCommand(target, 'Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    }) as { result?: { value?: T }; exceptionDetails?: { text?: string } };
    if (response.exceptionDetails) throw bridgeError('UI_NOT_READY', response.exceptionDetails.text ?? 'Flow DOM evaluation failed.', true);
    return response.result?.value as T;
  };
  const clickAt = (x: number, y: number) => cdpClickAt(target, x, y, randomClickHoldMs());
  let expectedAsbFp = '';
  // Extra fingerprints proven by the frame picker (Flow's fresh /asb/ token for the
  // exact-UUID row). Verified identities only; never guessed.
  let pickerVerifiedFps: string[] = [];
  const buildBoundExpr = (fp: string) => {
    const fps = verifiedFrameFps(expectedProjectId, mediaId, [fp, ...pickerVerifiedFps]);
    return `Boolean(((${FLOW_FRAME_BINDING_SRC})(${JSON.stringify(mediaId)}, ${JSON.stringify(expectedProjectId)}, 'start', ${JSON.stringify(fps)}))?.ok)`;
  };
  let boundExpression = buildBoundExpr(expectedAsbFp);
  const isBound = () => evaluate<boolean>(boundExpression);

  try {
    let reused = false;
    try {
      const session = await acquireFlowDebuggerSession(target);
      debuggerOwned = session.owned;
      reused = session.reused;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw bridgeError('UI_NOT_READY', `Cannot attach debugger to bind start frame: ${message}`, true);
    }
    if (!reused) await ensureInputReachable(target);
    if (await evaluate<boolean>(boundExpression)) return { ok: true, mediaId };
    // Close any stray overlay pane/menu/backdrop left open by an earlier attempt.
    for (let esc = 0; esc < 4; esc += 1) {
      const hasPane = await evaluate<boolean>(`Boolean([...document.querySelectorAll('.cdk-overlay-pane, .cdk-overlay-backdrop, [role="menu"][data-state="open"], .mat-mdc-menu-panel')].some((el) => el.getBoundingClientRect().width > 0))`).catch(() => false);
      if (!hasPane) break;
      await debuggerSendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => undefined);
      await debuggerSendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 160));
    }

    let cachedRpcEntries: ProviderProjectMediaEntry[] | undefined;
    const bindViaStartSlotDialog = async (): Promise<boolean> => {
      const res = await bindFrameSlotViaPicker({
        target,
        tab,
        expectedProjectId,
        slot: 'start',
        mediaId,
        cachedRpcEntries,
        clearStaleEndOnModeSwitch: true,
      });
      if (res.asbFps?.length) pickerVerifiedFps = res.asbFps;
      if (res.asbFp && res.asbFp !== expectedAsbFp) expectedAsbFp = res.asbFp;
      boundExpression = buildBoundExpr(expectedAsbFp);
      return res.ok;
    };

    // Fast probe: if the exact tile is already mounted and decoded, go straight to
    // the tile menu. Otherwise check Zzl0ze RPC once — an older virtualized tile
    // already indexed in this project can bind via the Start Frame slot picker
    // immediately without waiting 20s for a scrolled-out grid tile.
    let tileReady = Boolean((await evaluate<{ ready?: boolean }>(
      `(${FLOW_EXACT_TILE_READY_SRC})(${JSON.stringify(mediaId)})`,
    ))?.ready);
    if (!tileReady && expectedProjectId) {
      try {
        const rpcRes = await timeoutable(runFlowBatchPageRpc({
          tabId: tab.id,
          rpcId: FLOW_BATCH_RPC.PROJECT_MEDIA,
          fReq: buildFlowProjectMediaRequest(expectedProjectId),
          maxText: 12_000_000,
        }), 6_000);
        const rpcPayload = firstFlowBatchPayload(rpcRes.text, FLOW_BATCH_RPC.PROJECT_MEDIA);
        cachedRpcEntries = extractProviderProjectMediaIndex(rpcPayload, expectedProjectId);
        const rpcMatch = cachedRpcEntries.find((entry) => entry.mediaId.toLowerCase() === mediaId.toLowerCase());
        const rpcFp = asbFingerprint(rpcMatch?.thumbnailUrl || rpcMatch?.previewUrl || '') ?? '';
        if (rpcFp) {
          expectedAsbFp = rpcFp;
          boundExpression = buildBoundExpr(expectedAsbFp);
          if (await isBound()) return { ok: true, mediaId };
        }
        if (rpcMatch) {
          // Asset already exists in project; try the hardened Start Frame picker
          // directly (virtualized off-screen gallery tiles won't appear at scrollTop=0).
          if (await bindViaStartSlotDialog() && await pollUntil(isBound, { timeoutMs: START_FRAME_BIND_VERIFY_TIMEOUT_MS })) {
            return { ok: true, mediaId };
          }
        }
      } catch {
        // Best-effort RPC probe; fall through to bounded grid wait.
      }
    }

    // A just-generated output needs a moment before its grid tile is rendered
    // and decoded. Wait for the exact tile (bounded) instead of failing fast.
    if (!tileReady) {
      tileReady = await pollUntil(async () => Boolean((await evaluate<{ ready?: boolean }>(
        `(${FLOW_EXACT_TILE_READY_SRC})(${JSON.stringify(mediaId)})`,
      ))?.ready), { timeoutMs: cachedRpcEntries ? 3_000 : START_FRAME_TILE_READY_TIMEOUT_MS, intervalMs: 400 });
    }
    if (!tileReady) {
      if (await bindViaStartSlotDialog() && await pollUntil(isBound, { timeoutMs: START_FRAME_BIND_VERIFY_TIMEOUT_MS })) {
        return { ok: true, mediaId };
      }
      throw bridgeError('MEDIA_FAILED', `Exact source media ${mediaId} did not appear in the Flow grid.`, true);
    }

    const tile = await evaluate<{ ok: boolean; x?: number; y?: number; reason?: string }>(
      `(${FLOW_SCROLL_TILE_CLEAR_OF_COMPOSER_SRC})(${JSON.stringify(mediaId)})`,
    );
    if (!tile.ok || tile.x === undefined || tile.y === undefined) {
      if (await bindViaStartSlotDialog() && await pollUntil(isBound, { timeoutMs: START_FRAME_BIND_VERIFY_TIMEOUT_MS })) {
        return { ok: true, mediaId };
      }
      throw bridgeError('MEDIA_FAILED', `Exact source media ${mediaId} was not found in Flow (${tile.reason ?? 'unknown'}).`, true);
    }
    await pumpHiddenVirtualScrollFrame(target);
    await debuggerSendCommand(target, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: tile.x, y: tile.y });
    await new Promise((resolve) => setTimeout(resolve, 450));

    const more = await evaluate<{ ok: boolean; x?: number; y?: number; openedDirectly?: boolean; reason?: string }>(
      `(${FLOW_FIND_TILE_MORE_BUTTON_SRC})(${JSON.stringify(mediaId)}, false)`,
    );
    if (!more.ok) {
      if (await bindViaStartSlotDialog() && await pollUntil(() => evaluate<boolean>(boundExpression), { timeoutMs: START_FRAME_BIND_VERIFY_TIMEOUT_MS })) {
        return { ok: true, mediaId };
      }
      throw bridgeError('MEDIA_FAILED', `Exact source media ${mediaId} menu was not available (${more.reason ?? 'unknown'}).`, true);
    }
    if (!more.openedDirectly && more.x !== undefined && more.y !== undefined) {
      await clickAt(more.x, more.y);
    }
    await new Promise((resolve) => setTimeout(resolve, 550));

    let animate = await evaluate<{ ok: boolean; x?: number; y?: number; clickedDirectly?: boolean }>(
      `(${FLOW_FIND_ANIMATE_MENU_ITEM_SRC})(false)`,
    );
    if (!animate.ok && !more.openedDirectly) {
      // If .hover-overlay faded before pointer click landed, force semantic click on more_vert once.
      const directMore = await evaluate<{ ok: boolean; openedDirectly?: boolean }>(
        `(${FLOW_FIND_TILE_MORE_BUTTON_SRC})(${JSON.stringify(mediaId)}, true)`,
      );
      if (directMore.ok) {
        await new Promise((resolve) => setTimeout(resolve, 450));
        animate = await evaluate<{ ok: boolean; x?: number; y?: number; clickedDirectly?: boolean }>(
          `(${FLOW_FIND_ANIMATE_MENU_ITEM_SRC})(false)`,
        );
      }
    }
    for (let retry = 0; retry < 6 && !animate.ok; retry++) {
      await new Promise((r) => setTimeout(r, 200));
      animate = await evaluate<{ ok: boolean; x?: number; y?: number; clickedDirectly?: boolean }>(
        `(${FLOW_FIND_ANIMATE_MENU_ITEM_SRC})(false)`,
      );
    }
    if (!animate.ok) {
      if (await bindViaStartSlotDialog() && await pollUntil(() => evaluate<boolean>(boundExpression), { timeoutMs: START_FRAME_BIND_VERIFY_TIMEOUT_MS })) {
        return { ok: true, mediaId };
      }
      throw bridgeError('MEDIA_FAILED', `Flow Animate action was not found for ${mediaId}.`, true);
    }
    if (!animate.clickedDirectly && animate.x !== undefined && animate.y !== undefined) {
      await clickAt(animate.x, animate.y);
      await new Promise((resolve) => setTimeout(resolve, 250));
      // If Angular Material menu animation swallowed the pointer click and the item is
      // still mounted in the open menu, click it semantically in DOM.
      await evaluate<{ ok?: boolean }>(`(${FLOW_FIND_ANIMATE_MENU_ITEM_SRC})(true)`).catch(() => undefined);
    }
    if (await pollUntil(() => evaluate<boolean>(boundExpression), { timeoutMs: 4_500 })) {
      return { ok: true, mediaId };
    }
    // Tile Animate menu did not bind the Start slot (e.g. slot-empty after menu dismiss
    // or hidden overlay). Recover cleanly through the hardened Start Frame slot picker.
    if (await bindViaStartSlotDialog() && await pollUntil(isBound, { timeoutMs: START_FRAME_BIND_VERIFY_TIMEOUT_MS })) {
      return { ok: true, mediaId };
    }
    if (!(await evaluate<boolean>(boundExpression))) {
      throw bridgeError('MEDIA_FAILED', `Flow did not bind ${mediaId} as the composer Start Frame.`, true);
    }
    return { ok: true, mediaId };
  } finally {
    await releaseFlowDebuggerSession(target, debuggerOwned);
  }
}

async function bindRealtimeEndImage(
  tab: chrome.tabs.Tab,
  mediaId: string,
): Promise<{ ok: true; mediaId: string }> {
  if (tab.id === undefined || !mediaId) {
    throw bridgeError('INVALID_VALUE', 'End Frame requires an exact mediaId.', false);
  }
  await ensureDesktopViewport(tab);
  const expectedProjectId = projectIdFromUrl(tab.url ?? '') ?? '';
  if (expectedProjectId && ((tab.url ?? '').includes('/edit/') || (tab.url ?? '').includes('/scene/'))) {
    const readyTab = await ensureFlowProjectComposerReady(tab, expectedProjectId);
    if (readyTab.id !== tab.id) throw bridgeError('PROJECT_MISMATCH', 'Flow tab changed during end frame binding.', false);
    tab.url = readyTab.url;
  }
  // Không giật active: true sang tab Flow
  await timeoutable(chrome.tabs.sendMessage(tab.id, {
    type: 'FLOWGRAPH_SYNC_SUPPRESS_ECHO',
    field: 'endImage',
    value: { mediaId },
  }), 2_000).catch(() => undefined);
  const target: chrome.debugger.Debuggee = { tabId: tab.id };
  let debuggerOwned = false;
  const evaluate = async <T>(expression: string): Promise<T> => {
    const response = await debuggerSendCommand(target, 'Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    }) as { result?: { value?: T }; exceptionDetails?: { text?: string } };
    if (response.exceptionDetails) {
      throw bridgeError('UI_NOT_READY', response.exceptionDetails.text ?? 'Flow DOM evaluation failed.', true);
    }
    return response.result?.value as T;
  };
  const endBoundExpression = `Boolean(((${FLOW_FRAME_BINDING_SRC})(${JSON.stringify(mediaId)}, ${JSON.stringify(expectedProjectId)}, 'end', ${JSON.stringify(verifiedFrameFps(expectedProjectId, mediaId))}))?.ok)`;

  try {
    let reused = false;
    try {
      const session = await acquireFlowDebuggerSession(target);
      debuggerOwned = session.owned;
      reused = session.reused;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw bridgeError('UI_NOT_READY', `Cannot attach debugger to bind end frame: ${message}`, true);
    }
    if (!reused) await ensureInputReachable(target);
    if (await evaluate<boolean>(endBoundExpression)) return { ok: true, mediaId };

    const result = await bindFrameSlotViaPicker({
      target,
      tab,
      expectedProjectId,
      slot: 'end',
      mediaId,
    });
    if (!result.ok) {
      throw bridgeError(
        'MEDIA_FAILED',
        `Flow did not bind ${mediaId} as the End Frame (${result.reason ?? 'unknown'}).`,
        true,
      );
    }
    return { ok: true, mediaId };
  } finally {
    await releaseFlowDebuggerSession(target, debuggerOwned);
  }
}

async function bindFrameSlotViaPicker(options: {
  target: chrome.debugger.Debuggee;
  tab: chrome.tabs.Tab;
  expectedProjectId: string;
  slot: 'start' | 'end';
  mediaId: string;
  requestId?: string;
  cachedRpcEntries?: ProviderProjectMediaEntry[];
  clearStaleEndOnModeSwitch?: boolean;
}): Promise<{ ok: boolean; reason?: string; asbFp?: string; asbFps?: string[] }> {
  const {
    target,
    tab,
    expectedProjectId,
    slot,
    mediaId,
    requestId,
    clearStaleEndOnModeSwitch = false,
  } = options;
  if (!expectedProjectId || !mediaId) {
    return { ok: false, reason: 'missing-project-or-media-id' };
  }
  const normalizedId = mediaId.trim().toLowerCase();
  const evaluate = async <T>(expression: string): Promise<T> => {
    const response = await debuggerSendCommand(target, 'Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    }) as { result?: { value?: T }; exceptionDetails?: { text?: string } };
    if (response.exceptionDetails) {
      throw bridgeError('UI_NOT_READY', response.exceptionDetails.text ?? 'Flow DOM evaluation failed.', true);
    }
    return response.result?.value as T;
  };
  const sleep = async (ms: number) => {
    if (requestId !== undefined) {
      await waitWhileNotAborted(ms, requestId);
    } else {
      await new Promise((resolve) => setTimeout(resolve, ms));
    }
  };
  const clickAt = (x: number, y: number) => cdpClickAt(target, x, y, 70, requestId);
  const closeOverlays = async () => {
    for (let esc = 0; esc < 4; esc += 1) {
      const hasPane = await evaluate<boolean>(`Boolean([...document.querySelectorAll('.cdk-overlay-pane, .cdk-overlay-backdrop, .mobile-overlay, [role="menu"][data-state="open"], .mat-mdc-menu-panel')].some((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      }))`).catch(() => false);
      if (!hasPane) break;
      await debuggerSendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => undefined);
      await debuggerSendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => undefined);
      await sleep(160);
    }
  };

  let galleryRecoveryUsed = false;
  const ensureProjectGalleryRoute = async (): Promise<void> => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const currentPath = String(await evaluate<string>('location.pathname').catch(() => ''));
      if (!currentPath) {
        await sleep(250);
        continue;
      }
      if (!currentPath.includes('/project/' + expectedProjectId)) {
        throw bridgeError('PROJECT_MISMATCH', 'Flow project changed during frame binding.', false);
      }
      if (!currentPath.includes('/edit/') && !currentPath.includes('/scene/')) return;
      if (!galleryRecoveryUsed) {
        galleryRecoveryUsed = true;
        await debuggerSendCommand(target, 'Page.navigate', { url: flowProjectUrlForTab(tab.url ?? '', expectedProjectId) });
        await ensureInputReachable(target);
        const deadline = Date.now() + 15_000;
        while (Date.now() < deadline) {
          await sleep(300);
          const ready = await evaluate<boolean>(
            `location.pathname.includes('/project/' + ${JSON.stringify(expectedProjectId)}) && !location.pathname.includes('/edit/') && !location.pathname.includes('/scene/') && Boolean(document.querySelector('[data-slate-editor="true"][contenteditable="true"], .ProseMirror[contenteditable="true"], [role="textbox"][contenteditable="true"]'))`,
          ).catch(() => false);
          if (ready) return;
        }
      }
      throw bridgeError('UI_NOT_READY', 'Frame binding requires project gallery, not media editor.', true);
    }
  };

  let cachedRpcMediaIndex: ProviderProjectMediaEntry[] | null = options.cachedRpcEntries ?? null;
  const lookupProjectMediaViaRpc = async (forceRefresh = false): Promise<{ found: boolean; title: string; thumbnail: string } | null> => {
    if (tab.id === undefined) return null;
    if (!cachedRpcMediaIndex || forceRefresh) {
      try {
        const response = await timeoutable(runFlowBatchPageRpc({
          tabId: tab.id,
          rpcId: FLOW_BATCH_RPC.PROJECT_MEDIA,
          fReq: buildFlowProjectMediaRequest(expectedProjectId),
          maxText: 12_000_000,
        }), 8_000);
        const rpcPayload = firstFlowBatchPayload(response.text, FLOW_BATCH_RPC.PROJECT_MEDIA);
        cachedRpcMediaIndex = extractProviderProjectMediaIndex(rpcPayload, expectedProjectId);
      } catch {
        return null;
      }
    }
    const match = cachedRpcMediaIndex.find((entry) => entry.mediaId.toLowerCase() === normalizedId);
    if (!match) return null;
    return {
      found: true,
      title: String(match.prompt || '').trim(),
      thumbnail: match.thumbnailUrl || match.previewUrl || '',
    };
  };

  const readGalleryTile = () => evaluate<{ found: boolean; title: string; thumbnail: string } | null>(`((targetId) => {
    const attrMatches = (el) => {
      if (!el) return false;
      for (const key of ['data-media-id', 'data-asset-id', 'data-id']) {
        if (String(el.getAttribute?.(key) || '').toLowerCase() === targetId) return true;
      }
      return false;
    };
    const img = [...document.querySelectorAll('flow-image-tile img[data-media-id], flow-image-tile img, flow-tile-container img')]
      .find((x) => {
        if (attrMatches(x)) return true;
        const tileEl = x.closest('flow-image-tile, flow-tile-container');
        if (attrMatches(tileEl)) return true;
        const src = String(x.getAttribute('src') || x.currentSrc || x.src || '').toLowerCase();
        return Boolean(targetId && src.includes(targetId));
      });
    if (!img) return null;
    const tile = img.closest('flow-image-tile, flow-tile-container');
    const title = tile?.querySelector('button.footer-left[aria-label]')?.getAttribute('aria-label')
      || tile?.querySelector('button.footer-left')?.textContent?.trim()
      || (tile?.innerText || '').split('\\n').filter(Boolean).slice(1).join(' ').trim();
    const thumbnail = img.getAttribute('src') || img.currentSrc || img.src || '';
    return { found: true, title: String(title || '').trim(), thumbnail };
  })(${JSON.stringify(normalizedId)})`);

  await ensureProjectGalleryRoute();
  await closeOverlays();

  const resolveGalleryMeta = async (forceRpc = false): Promise<{ title: string; thumbnail: string }> => {
    const domTile = await readGalleryTile().catch(() => null);
    if (domTile?.found && asbFingerprint(domTile.thumbnail)) {
      return { title: domTile.title, thumbnail: domTile.thumbnail };
    }
    const rpcTile = await lookupProjectMediaViaRpc(forceRpc);
    if (rpcTile?.found && asbFingerprint(rpcTile.thumbnail)) {
      return { title: domTile?.title || rpcTile.title, thumbnail: rpcTile.thumbnail };
    }
    if (!forceRpc) {
      const rpcFresh = await lookupProjectMediaViaRpc(true);
      if (rpcFresh?.found && asbFingerprint(rpcFresh.thumbnail)) {
        return { title: domTile?.title || rpcFresh.title, thumbnail: rpcFresh.thumbnail };
      }
    }
    return {
      title: domTile?.title || rpcTile?.title || '',
      thumbnail: domTile?.thumbnail || rpcTile?.thumbnail || '',
    };
  };

  let gallery = await resolveGalleryMeta(false);
  let currentFp = asbFingerprint(gallery.thumbnail) ?? '';
  if (!currentFp) {
    // Freshly generated/uploaded images in the current session may only expose
    // flow-content.google/image/<uuid> in DOM without /asb/. Reload the project
    // route once so Flow hydrates /asb/ thumbnails (matching bindRealtimeReferenceMedia).
    cachedRpcMediaIndex = null;
    await debuggerSendCommand(target, 'Page.navigate', { url: flowProjectUrlForTab(tab.url ?? '', expectedProjectId) });
    await ensureInputReachable(target);
    const reloadDeadline = Date.now() + 15_000;
    let reloadTick = 0;
    while (Date.now() < reloadDeadline) {
      await sleep(350);
      reloadTick += 1;
      const domReady = await evaluate<boolean>(`((targetId) => {
        const hasComposer = Boolean(document.querySelector('[data-slate-editor="true"][contenteditable="true"], .ProseMirror[contenteditable="true"], [role="textbox"][contenteditable="true"]'));
        if (!hasComposer) return false;
        const img = [...document.querySelectorAll('flow-image-tile img, flow-tile-container img')].find((x) => {
          const a = String(x.getAttribute('data-media-id') || '').toLowerCase();
          const pa = String(x.closest('flow-image-tile, flow-tile-container')?.getAttribute('data-media-id') || '').toLowerCase();
          return a === targetId || pa === targetId;
        });
        const src = img?.getAttribute('src') || img?.currentSrc || '';
        return Boolean(img && /\\/asb\\/[A-Za-z0-9_-]{20,}/.test(src));
      })(${JSON.stringify(normalizedId)})`).catch(() => false);
      if (domReady) break;
      if (reloadTick % 4 === 0) {
        const rpcCheck = await lookupProjectMediaViaRpc(true);
        if (rpcCheck?.found && asbFingerprint(rpcCheck.thumbnail)) break;
      }
    }
    cachedRpcMediaIndex = null;
    gallery = await resolveGalleryMeta(true);
    currentFp = asbFingerprint(gallery.thumbnail) ?? '';
  }

  // Flow re-serves the exact asset under a FRESH /asb/ token in the picker detail
  // preview and the bound frame chip (≠ gallery tile token, live 2026-12-06). The
  // confirm helper reports that token only while the exact-UUID row is active and
  // the preview is provably not stale; it is then an extra verified fingerprint.
  let pickerFp = '';
  let staleDetailFps: string[] = [];
  let rpcFallbackFp = '';
  const verifiedFps = () => verifiedFrameFps(expectedProjectId, mediaId, [currentFp, pickerFp, rpcFallbackFp]);
  const verifyBound = () => evaluate<{ ok?: boolean; reason?: string }>(
    `(${FLOW_FRAME_BINDING_SRC})(${JSON.stringify(mediaId)}, ${JSON.stringify(expectedProjectId)}, ${JSON.stringify(slot)}, ${JSON.stringify(verifiedFps())})`,
  );

  // 1. Ensure VIDEO_FRAMES ("Khung hình" / "Frames") mode is active so swap_horiz
  //    and both Start/End `.frame-trigger` slots exist inside flow-prompt-box.
  const inspectSlot = (which: 'start' | 'end') => evaluate<{
    hasSwap: boolean;
    hasMedia: boolean;
    x?: number;
    y?: number;
    clickable?: boolean;
  }>(`((which) => {
    const promptBox = document.querySelector('flow-prompt-box') || document;
    const swap = [...promptBox.querySelectorAll('button')].find((button) =>
      [...button.querySelectorAll('i.google-symbols, .google-symbols, i.material-icons, mat-icon, span')]
        .some((icon) => (icon.textContent || '').trim() === 'swap_horiz'));
    if (!swap) return { hasSwap: false, hasMedia: false };
    const slotRoot = which === 'end' ? swap.nextElementSibling : swap.previousElementSibling;
    if (!slotRoot) return { hasSwap: true, hasMedia: false, clickable: false };
    const hasMedia = Boolean(slotRoot.querySelector('img, video, [data-media-id]'));
    const btn = slotRoot.querySelector('button.empty-chip') || slotRoot.querySelector('button') || slotRoot;
    const rect = btn?.getBoundingClientRect();
    return {
      hasSwap: true,
      hasMedia,
      clickable: Boolean(btn && rect && rect.width > 0 && rect.height > 0),
      x: rect && rect.width > 0 ? rect.left + rect.width / 2 : undefined,
      y: rect && rect.height > 0 ? rect.top + rect.height / 2 : undefined,
    };
  })(${JSON.stringify(which)})`);

  let slotState = await inspectSlot(slot);
  let switchedToFramesMode = false;
  if (!slotState.hasSwap) {
    switchedToFramesMode = true;
    const settingsBtn = await evaluate<{ x: number; y: number; expanded: boolean } | null>(`(() => {
      const b = [...document.querySelectorAll('button.settings-trigger-button, button[data-testid="flow-settings"]')].find((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.disabled;
      });
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, expanded: b.getAttribute('aria-expanded') === 'true' };
    })()`);
    if (settingsBtn) {
      if (!settingsBtn.expanded) {
        await clickAt(settingsBtn.x, settingsBtn.y);
        await sleep(350);
      }
      // If composer is still in IMAGE modality (e.g. after a page reload), switch to VIDEO first.
      const videoToggle = await evaluate<{ x: number; y: number; active: boolean } | null>(`(() => {
        const panes = [...document.querySelectorAll('.cdk-overlay-pane,[role="dialog"],[role="menu"],.mobile-overlay')].filter((p) => p.getBoundingClientRect().width > 0);
        const btns = panes.flatMap((p) => [...p.querySelectorAll('flow-toggles button[role="radio"], button[role="radio"], button[role="tab"], button')]);
        const match = btns.find((b) => {
          const r = b.getBoundingClientRect();
          if (!r.width || !r.height || b.disabled) return false;
          const label = (b.querySelector('.toggle-text')?.textContent || b.innerText || '').replace(/\\s+/g, ' ').trim().replace(/^videocam\\s+/i, '');
          return /^video$/i.test(label);
        });
        if (!match) return null;
        const r = match.getBoundingClientRect();
        const active = match.getAttribute('aria-checked') === 'true' || match.getAttribute('aria-selected') === 'true'
          || match.getAttribute('aria-pressed') === 'true' || match.classList.contains('active')
          || match.classList.contains('selected') || Boolean(match.closest('mat-button-toggle')?.classList.contains('mat-button-toggle-checked'));
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, active };
      })()`);
      if (videoToggle && !videoToggle.active) {
        await clickAt(videoToggle.x, videoToggle.y);
        await sleep(350);
      }
      const framesToggle = await evaluate<{ x: number; y: number; active: boolean } | null>(`(() => {
        const panes = [...document.querySelectorAll('.cdk-overlay-pane,[role="dialog"],[role="menu"],.mobile-overlay')].filter((p) => p.getBoundingClientRect().width > 0);
        const btns = panes.flatMap((p) => [...p.querySelectorAll('flow-toggles button[role="radio"], button[role="radio"], button[role="tab"], button')]);
        const match = btns.find((b) => {
          const r = b.getBoundingClientRect();
          if (!r.width || !r.height || b.disabled) return false;
          const raw = (b.querySelector('.toggle-text')?.textContent || b.getAttribute('aria-label') || b.innerText || '').replace(/\\s+/g, ' ').trim();
          const label = raw.replace(/^(?:crop_free|photo_library|view_carousel)\\s+/i, '').trim();
          return /^(?:Khung hình|Frames)$/i.test(label);
        });
        if (!match) return null;
        const r = match.getBoundingClientRect();
        const active = match.getAttribute('aria-checked') === 'true' || match.getAttribute('aria-selected') === 'true'
          || match.getAttribute('aria-pressed') === 'true' || match.classList.contains('active')
          || match.classList.contains('selected') || Boolean(match.closest('mat-button-toggle')?.classList.contains('mat-button-toggle-checked'));
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, active };
      })()`);
      if (framesToggle && !framesToggle.active) {
        await clickAt(framesToggle.x, framesToggle.y);
        await sleep(300);
        // Semantic fallback in case pointer click missed inside animated Settings pane.
        await evaluate(`(() => {
          const panes = [...document.querySelectorAll('.cdk-overlay-pane,[role="dialog"],[role="menu"],.mobile-overlay')].filter((p) => p.getBoundingClientRect().width > 0);
          const match = panes.flatMap((p) => [...p.querySelectorAll('flow-toggles button[role="radio"], button[role="radio"], button[role="tab"], button')]).find((b) => {
            const raw = (b.querySelector('.toggle-text')?.textContent || b.getAttribute('aria-label') || b.innerText || '').replace(/\\s+/g, ' ').trim();
            const label = raw.replace(/^(?:crop_free|photo_library|view_carousel)\\s+/i, '').trim();
            return /^(?:Khung hình|Frames)$/i.test(label);
          });
          if (!match) return;
          const active = match.getAttribute('aria-checked') === 'true' || match.getAttribute('aria-selected') === 'true' || match.getAttribute('aria-pressed') === 'true';
          if (!active) match.click();
        })()`).catch(() => undefined);
        await sleep(250);
      }
      await closeOverlays();
      for (let wait = 0; wait < 14; wait += 1) {
        slotState = await inspectSlot(slot);
        if (slotState.hasSwap) break;
        await sleep(250);
      }
    }
  }
  if (!slotState.hasSwap) {
    return { ok: false, reason: 'frames-mode-not-ready', asbFp: currentFp };
  }

  // Switching from VIDEO_REFERENCES ("Thành phần") to VIDEO_FRAMES ("Khung hình")
  // causes Flow's _.k8b to auto-promote reference #1 into FIRST_FRAME and reference #2
  // into LAST_FRAME. Clear any promoted End frame on I2V Start binding, and clear any
  // wrong media sitting in the target slot (clicking a filled chip removes it instead
  // of opening the picker!).
  const clearFilledSlot = async (which: 'start' | 'end') => {
    const cleared = await evaluate<boolean>(`((which) => {
      const promptBox = document.querySelector('flow-prompt-box') || document;
      const swap = [...promptBox.querySelectorAll('button')].find((button) =>
        [...button.querySelectorAll('i.google-symbols, .google-symbols, i.material-icons, mat-icon, span')]
          .some((icon) => (icon.textContent || '').trim() === 'swap_horiz'));
      const root = which === 'end' ? swap?.nextElementSibling : swap?.previousElementSibling;
      if (!root?.querySelector('img, video, [data-media-id]')) return false;
      const btn = root.matches?.('button') ? root : root.querySelector('button');
      if (!btn) return false;
      btn.click();
      return true;
    })(${JSON.stringify(which)})`).catch(() => false);
    if (!cleared) return;
    for (let w = 0; w < 14; w += 1) {
      await sleep(160);
      const st = await inspectSlot(which);
      if (!st.hasMedia) break;
    }
  };

  if (switchedToFramesMode && clearStaleEndOnModeSwitch && slot === 'start') {
    await clearFilledSlot('end');
  }
  if ((await verifyBound())?.ok) {
    return { ok: true, asbFp: currentFp };
  }
  slotState = await inspectSlot(slot);
  if (slotState.hasMedia) {
    await clearFilledSlot(slot);
    slotState = await inspectSlot(slot);
  }
  if (!slotState.clickable || slotState.x === undefined || slotState.y === undefined) {
    return { ok: false, reason: `${slot}-slot-not-clickable`, asbFp: currentFp };
  }

  // 2. Open the exact frame slot's `<flow-add-menu-popover-content>` picker.
  const pickerProbe = `(() => {
    ${FLOW_FRAME_PICKER_RESOLVER_JS}
    const root = findPickerRoot();
    if (!root) return null;
    const inputs = [...root.querySelectorAll(${JSON.stringify(FLOW_ASSET_PICKER_SEARCH_SELECTOR)})].filter(visible);
    const rows = findPickerRows(root).map((row) => {
      const imgs = [...row.querySelectorAll('img')];
      const urls = imgs.flatMap((i) => [i.currentSrc, i.src, i.getAttribute('data-src')]).filter(Boolean);
      const ids = [row.getAttribute('data-media-id'), ...imgs.map((i) => i.getAttribute('data-media-id'))].filter(Boolean);
      return { urls, ids };
    });
    return { search: inputs.length === 1, rows };
  })()`;
  type FramePickerState = { search: boolean; rows: Array<{ urls: string[]; ids: string[] }> };

  const clickSlotTriggerDom = () => evaluate<boolean>(`((which) => {
    const promptBox = document.querySelector('flow-prompt-box') || document;
    const swap = [...promptBox.querySelectorAll('button')].find((button) =>
      [...button.querySelectorAll('i.google-symbols, .google-symbols, i.material-icons, mat-icon, span')]
        .some((icon) => (icon.textContent || '').trim() === 'swap_horiz'));
    const root = which === 'end' ? swap?.nextElementSibling : swap?.previousElementSibling;
    const btn = root?.querySelector('button.empty-chip') || root?.querySelector('button') || root;
    if (!btn) return false;
    btn.click();
    return true;
  })(${JSON.stringify(slot)})`).catch(() => false);

  await clickAt(slotState.x, slotState.y);
  let picker: FramePickerState | null = null;
  for (let ready = 0; ready < 24; ready += 1) {
    await sleep(200);
    picker = await evaluate<FramePickerState | null>(pickerProbe).catch(() => null);
    if (picker && (picker.rows.length > 0 || picker.search)) break;
    if (ready === 3 && !picker) {
      await clickSlotTriggerDom();
    } else if (ready === 8 && !picker) {
      const refreshed = await inspectSlot(slot);
      if (refreshed.clickable && refreshed.x !== undefined && refreshed.y !== undefined) {
        await clickAt(refreshed.x, refreshed.y).catch(() => undefined);
      }
    }
  }
  if (!picker) {
    return { ok: false, reason: 'frame-picker-not-mounted', asbFp: currentFp };
  }

  const resetPickerSearchAndScroll = async () => {
    const moved = await evaluate<boolean>(`(() => {
      ${FLOW_FRAME_PICKER_RESOLVER_JS}
      const root = findPickerRoot();
      if (!root) return false;
      const inputs = [...root.querySelectorAll(${JSON.stringify(FLOW_ASSET_PICKER_SEARCH_SELECTOR)})].filter((x) => x instanceof HTMLInputElement && visible(x));
      for (const input of inputs) {
        if (input.value) {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '');
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
      let scrolled = false;
      const scrollers = [...root.querySelectorAll('cdk-virtual-scroll-viewport,.cdk-virtual-scroll-viewport,[class*="scroll"]'), root]
        .filter((el) => el && el.scrollHeight > el.clientHeight + 8);
      for (const scroller of scrollers) {
        if (scroller.scrollTop > 0) {
          scroller.scrollTop = 0;
          scroller.dispatchEvent(new Event('scroll'));
          scrolled = true;
        }
      }
      return scrolled;
    })()`).catch(() => false);
    if (moved) await pumpHiddenVirtualScrollFrame(target);
  };

  const sanitizeSearchQuery = (rawTitle: string): string => {
    const cleaned = rawTitle.replace(/\s+/g, ' ').trim();
    if (!cleaned || /^(?:view details|xem chi tiết|chi tiết|details|info|thông tin)$/i.test(cleaned)) return '';
    return cleaned.slice(0, 48).trim();
  };

  let matched = false;
  let searched = false;
  let clearedAfterSearch = false;
  try {
    await resetPickerSearchAndScroll();
    for (let attempt = 0; attempt < 48; attempt += 1) {
      throwIfGenerationAborted(requestId);
      const onProject = await evaluate<boolean>(`location.pathname.includes('/project/' + ${JSON.stringify(expectedProjectId)}) && !location.pathname.includes('/edit/')`).catch(() => false);
      if (!onProject) {
        throw bridgeError('PROJECT_MISMATCH', 'Project changed during frame picker selection.', false);
      }
      if (!currentFp && attempt > 0 && attempt % 4 === 0) {
        const refreshed = await resolveGalleryMeta(true);
        if (refreshed.thumbnail) gallery.thumbnail = refreshed.thumbnail;
        if (!gallery.title && refreshed.title) gallery.title = refreshed.title;
        currentFp = asbFingerprint(gallery.thumbnail) ?? '';
      }
      const selection = await evaluate<{ state: 'selected' | 'missing' | 'ambiguous'; search: boolean; wasActive?: boolean; priorDetailFps?: string[] }>(
        `(${FLOW_FRAME_PICKER_SELECT_EXACT_SRC})(${JSON.stringify(normalizedId)}, ${JSON.stringify(currentFp)}, ${JSON.stringify(expectedProjectId)})`,
      );
      if (selection.state === 'ambiguous') {
        throw bridgeError('MEDIA_FAILED', 'Multiple identical assets in Flow frame picker.', false);
      }
      if (selection.state === 'selected') {
        // The preview shown before we switched rows belongs to another asset.
        staleDetailFps = selection.wasActive ? [] : (selection.priorDetailFps ?? []).filter((fp) => typeof fp === 'string');
        matched = true;
        break;
      }
      picker = await evaluate<FramePickerState | null>(pickerProbe).catch(() => null);
      const searchQuery = sanitizeSearchQuery(gallery.title);
      if (!searched && attempt >= 3 && picker?.search && searchQuery) {
        searched = await evaluate<boolean>(`((title) => {
          ${FLOW_FRAME_PICKER_RESOLVER_JS}
          const root = findPickerRoot();
          if (!root) return false;
          const inputs = [...root.querySelectorAll(${JSON.stringify(FLOW_ASSET_PICKER_SEARCH_SELECTOR)})].filter((x) => x instanceof HTMLInputElement && visible(x));
          if (inputs.length !== 1) return false;
          const input = inputs[0];
          input.focus();
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, title);
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        })(${JSON.stringify(searchQuery)})`).catch(() => false);
      } else if (searched && !clearedAfterSearch && ((picker && picker.rows.length === 0) || attempt >= 10)) {
        clearedAfterSearch = true;
        await resetPickerSearchAndScroll();
      } else if ((!searchQuery || searched) && attempt >= 4 && attempt % 3 === 1) {
        const scrolled = await evaluate<boolean>(`(() => {
          ${FLOW_FRAME_PICKER_RESOLVER_JS}
          const root = findPickerRoot();
          if (!root) return false;
          const candidates = [...root.querySelectorAll('cdk-virtual-scroll-viewport,.cdk-virtual-scroll-viewport,[class*="scroll"]'), root];
          const scroller = candidates.find((el) => el && el.scrollHeight > el.clientHeight + 8) || candidates[0];
          if (!scroller) return false;
          const before = scroller.scrollTop || 0;
          const step = Math.max(260, Math.floor((scroller.clientHeight || 320) * 0.7));
          scroller.scrollTop = before + step;
          if (scroller.scrollTop <= before && before > 0) scroller.scrollTop = 0;
          if (scroller.scrollTop !== before) {
            scroller.dispatchEvent(new Event('scroll'));
            return true;
          }
          return false;
        })()`).catch(() => false);
        if (scrolled) await pumpHiddenVirtualScrollFrame(target);
      }
      await sleep(280);
    }

    if (!matched) {
      return {
        ok: false,
        reason: `exact-frame-missing-from-picker(hasFp=${currentFp ? 1 : 0},rows=${picker?.rows.length ?? 0},searched=${searched ? 1 : 0})`,
        asbFp: currentFp,
      };
    }

    // Commit: wait for Angular to update the active row / detail preview to our
    // exact target before clicking `detail-add-to-prompt-btn` ("Thêm vào câu lệnh"
    // / "Add to prompt") — Flow opens with row 0 already active and confirm already
    // enabled, so an unverified 0ms click can submit row 0 or drop silently. If DOM
    // `.click()` leaves the picker open, fall back to a real CDP pointer click on
    // the exact verified confirm button; on narrow/mobile pickers without a confirm
    // button, re-click the exact unique row once if single-click did not commit.
    let confirmAttempts = 0;
    let lastConfirmSettle = -10;
    let pendingReclicks = 0;
    let secondClickSent = false;
    let lastReadyFp = '';
    const staleArg = JSON.stringify(staleDetailFps);
    for (let settle = 0; settle < 28; settle += 1) {
      throwIfGenerationAborted(requestId);
      if ((await verifyBound())?.ok) break;
      const confirmState = await evaluate<{
        state: 'closed' | 'no-confirm-button' | 'selection-pending' | 'ready' | 'confirmed';
        x?: number;
        y?: number;
        detailFp?: string;
      }>(
        `(${FLOW_FRAME_PICKER_CONFIRM_EXACT_SRC})(${JSON.stringify(normalizedId)}, ${JSON.stringify(currentFp)}, ${JSON.stringify(expectedProjectId)}, false, ${staleArg})`,
      ).catch(() => ({ state: 'closed' as const }));
      if (confirmState.state === 'selection-pending') {
        lastReadyFp = '';
        if (pendingReclicks < 2 && (settle === 2 || settle === 6)) {
          pendingReclicks += 1;
          await evaluate<{ state?: string }>(
            `(${FLOW_FRAME_PICKER_SELECT_EXACT_SRC})(${JSON.stringify(normalizedId)}, ${JSON.stringify(currentFp)}, ${JSON.stringify(expectedProjectId)})`,
          ).catch(() => undefined);
          await pumpHiddenVirtualScrollFrame(target);
        }
        await sleep(200);
        continue;
      }
      if (confirmState.state === 'ready' && confirmAttempts < 3 && settle - lastConfirmSettle >= 3) {
        const reportedFp = (confirmState as { detailFp?: unknown }).detailFp;
        const freshFp = typeof reportedFp === 'string' && reportedFp !== currentFp ? reportedFp : '';
        if (freshFp && !pickerFp) {
          // Fresh-token identity must be stable across two consecutive reads
          // before we commit, so a mid-transition preview is never recorded.
          if (freshFp !== lastReadyFp) {
            lastReadyFp = freshFp;
            await sleep(200);
            continue;
          }
          pickerFp = freshFp;
          rememberVerifiedFrameFps(expectedProjectId, mediaId, [freshFp]);
        }
        confirmAttempts += 1;
        lastConfirmSettle = settle;
        if (confirmAttempts === 2 && confirmState.x !== undefined && confirmState.y !== undefined) {
          await clickAt(confirmState.x, confirmState.y).catch(() => undefined);
        } else {
          await evaluate<{ state?: string }>(
            `(${FLOW_FRAME_PICKER_CONFIRM_EXACT_SRC})(${JSON.stringify(normalizedId)}, ${JSON.stringify(currentFp)}, ${JSON.stringify(expectedProjectId)}, true, ${staleArg})`,
          ).catch(() => undefined);
        }
        if (confirmAttempts >= 2) await pumpHiddenVirtualScrollFrame(target);
        await sleep(250);
        continue;
      }
      if (confirmState.state === 'no-confirm-button' && !secondClickSent && settle === 5) {
        secondClickSent = true;
        await evaluate<{ state?: string }>(
          `(${FLOW_FRAME_PICKER_SELECT_EXACT_SRC})(${JSON.stringify(normalizedId)}, ${JSON.stringify(currentFp)}, ${JSON.stringify(expectedProjectId)})`,
        ).catch(() => undefined);
      }
      await sleep(200);
    }
  } finally {
    await closeOverlays();
  }

  let finalCheck: { ok?: boolean; reason?: string } | undefined;
  await pollUntil(async () => {
    throwIfGenerationAborted(requestId);
    finalCheck = await verifyBound();
    return Boolean(finalCheck?.ok);
  }, { timeoutMs: Math.min(6_000, START_FRAME_BIND_VERIFY_TIMEOUT_MS), intervalMs: 250 });

  // The slot holds an /asb/ token no mounted tile claims and that differs from the
  // gallery token. PROJECT_MEDIA RPC is an authoritative mediaId -> thumbnail map;
  // if it names exactly this token for the requested mediaId, that is proof too.
  if (!finalCheck?.ok && finalCheck?.reason === 'source-tile-missing') {
    const rpcTile = await lookupProjectMediaViaRpc(true).catch(() => null);
    const rpcFp = rpcTile?.found ? asbFingerprint(rpcTile.thumbnail) ?? '' : '';
    if (rpcFp && !verifiedFps().includes(rpcFp)) {
      rpcFallbackFp = rpcFp;
      finalCheck = await verifyBound();
      if (finalCheck?.ok) rememberVerifiedFrameFps(expectedProjectId, mediaId, [rpcFp]);
    }
  }

  if (finalCheck?.ok && pickerFp) {
    console.info('[FlowGraph] frame slot verified via picker-proven fresh /asb/ token', JSON.stringify({ slot, mediaId }));
  }

  return {
    ok: Boolean(finalCheck?.ok),
    reason: finalCheck?.reason,
    asbFp: currentFp,
    asbFps: verifiedFps(),
  };
}

async function bindRealtimeVideoInput(
  tab: chrome.tabs.Tab,
  mediaId: string,
  mode?: string,
): Promise<{ ok: true; mediaId: string }> {
  if (tab.id === undefined || !mediaId) {
    throw bridgeError('INVALID_VALUE', 'Extend/Edit Video requires an exact mediaId.', false);
  }
  clearModelProof();
  const projectUrl = (tab.url ?? '').replace(/\/(?:edit|scene)\/[0-9a-zA-Z_-]+.*$/, '');
  await ensureDesktopViewport(tab);
  // Không cướp active: true
  const target: chrome.debugger.Debuggee = { tabId: tab.id };
  let debuggerOwned = false;
  const evaluate = async <T>(expression: string): Promise<T> => {
    const response = await debuggerSendCommand(target, 'Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    }) as { result?: { value?: T }; exceptionDetails?: { text?: string } };
    if (response.exceptionDetails) throw bridgeError('UI_NOT_READY', response.exceptionDetails.text ?? 'Flow DOM evaluation failed.', true);
    return response.result?.value as T;
  };
  const clickAt = (x: number, y: number) => cdpClickAt(target, x, y, randomClickHoldMs());

  try {
    let reused = false;
    try {
      const session = await acquireFlowDebuggerSession(target);
      debuggerOwned = session.owned;
      reused = session.reused;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw bridgeError('UI_NOT_READY', `Cannot attach debugger to bind video input: ${message}`, true);
    }
    if (!reused) await ensureInputReachable(target);
    if (mode === 'Extend Forward') await debuggerSendCommand(target, 'Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => undefined);

    // Navigate directly to the video's editor URL: /edit/<mediaId>
    // This allows exact, deterministic binding of the requested mediaId even if the
    // gallery tile doesn't embed the UUID in its DOM.
    const editUrl = `${projectUrl}/edit/${mediaId}`;
    const alreadyThere = String(await evaluate<string>('location.href').catch(() => '')).includes(`/edit/${mediaId}`);
    if (!alreadyThere) {
      await debuggerSendCommand(target, 'Page.navigate', { url: editUrl }).catch(() => {});
      if (mode === 'Extend Forward') await debuggerSendCommand(target, 'Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => undefined);
    }
    // Wait for the editor to actually mount (instead of a fixed 3s sleep).
    const isExtendMode = mode === 'Extend Forward';
    const maxEditorWait = isExtendMode ? 16 : 60;
    for (let wait = 0; wait < maxEditorWait; wait += 1) {
      const ready = await evaluate<boolean>(`(() => document.readyState === 'complete'
        && (location.href.includes(${JSON.stringify(`/edit/${mediaId}`)}) || location.href.includes('/scene/'))
        && (!!document.querySelector('button.settings-trigger-button')
          || Array.from(document.querySelectorAll('button')).some((b) => {
            const aria = (b.getAttribute('aria-label') || '').trim();
            return aria === 'Add clip' || aria === 'Thêm đoạn video' || (b.innerText || '').trim() === 'add_2';
          })))()`).catch(() => false);
      if (ready) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }

    let cachedAsbPrefix = '';
    const rightClickAt = async (x: number, y: number): Promise<void> => {
      await debuggerSendCommand(target, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }).catch(() => undefined);
      await debuggerSendCommand(target, 'Input.dispatchMouseEvent', {
        type: 'mousePressed', x, y, button: 'right', buttons: 2, clickCount: 1,
      }).catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 70));
      await debuggerSendCommand(target, 'Input.dispatchMouseEvent', {
        type: 'mouseReleased', x, y, button: 'right', buttons: 0, clickCount: 1,
      }).catch(() => undefined);
    };
    const isSceneAddClipReady = () => evaluate<boolean>(`location.href.includes('/scene/') && [...document.querySelectorAll('button')].some((b) => /^(Thêm đoạn video|Add clip)$/i.test((b.getAttribute('aria-label') || '').trim()))`).catch(() => false);
    const openSceneViaGalleryForVideo = async (): Promise<{ ok: boolean; diag: string }> => {
      // Read the exact /asb/ fingerprint while still on /edit/<mediaId> because gallery
      // <flow-video-tile> cards no longer carry data-media-id in the DOM.
      let targetAsbPrefix = cachedAsbPrefix;
      for (let w = 0; w < 36 && !targetAsbPrefix; w += 1) {
        const rawSrc = await evaluate<string>(`(() => {
          const media = document.querySelector('flow-editor-history-step-video img, flow-video-editor video, flow-editor-history-step-video video');
          return media?.getAttribute('src') || media?.currentSrc || media?.src || '';
        })()`).catch(() => '');
        const fp = asbFingerprint(String(rawSrc || ''));
        if (fp) {
          // Gallery thumbnails and full video posters share the first ~32 token characters.
          targetAsbPrefix = fp.slice(0, 32);
          cachedAsbPrefix = targetAsbPrefix;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      if (!targetAsbPrefix) {
        console.warn('[FlowGraph] extend openScene: no-asb', JSON.stringify({ mediaId }));
        return { ok: false, diag: 'no-asb' };
      }
      await debuggerSendCommand(target, 'Page.navigate', { url: projectUrl }).catch(() => {});
      await debuggerSendCommand(target, 'Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => undefined);
      let tileCenter: { cx: number; cy: number } | null = null;
      for (let wait = 0; wait < 40; wait += 1) {
        tileCenter = await evaluate<{ cx: number; cy: number } | null>(`((id, fpPrefix, clickVideoTab) => {
          if (document.readyState !== 'complete') return null;
          const byAttr = document.querySelector('[data-media-id="' + id + '"]');
          const byAsb = fpPrefix
            ? [...document.querySelectorAll('flow-video-tile')].find((tile) => {
                const srcs = [...tile.querySelectorAll('img, video')].map((m) => m.getAttribute('src') || m.currentSrc || m.src || '');
                return srcs.some((s) => s.includes('/asb/' + fpPrefix));
              })
            : null;
          const el = byAttr || byAsb;
          if (el) {
            const tile = el.closest('flow-video-tile, flow-tile-container') || el;
            tile.scrollIntoView({ block: 'center', inline: 'center' });
            const r = tile.getBoundingClientRect();
            return r.width > 0 && r.height > 0 ? { cx: r.left + r.width / 2, cy: r.top + r.height / 2 } : { cx: 300, cy: 300 };
          }
          if (clickVideoTab) {
            const videoTab = [...document.querySelectorAll('button')].find((b) => /videocam\\s+Video|\\bVideo$/i.test((b.innerText || '').replace(/\\s+/g, ' ').trim()));
            videoTab?.click();
          }
          return null;
        })(${JSON.stringify(mediaId)}, ${JSON.stringify(targetAsbPrefix)}, ${wait === 8})`).catch(() => null);
        if (tileCenter) break;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      if (!tileCenter) {
        console.warn('[FlowGraph] extend openScene: tile not matched', JSON.stringify({ mediaId, hasAsb: Boolean(targetAsbPrefix) }));
        return { ok: false, diag: 'no-gallery-tile' };
      }
      await debuggerSendCommand(target, 'Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: Math.round(tileCenter.cx),
        y: Math.round(tileCenter.cy),
      }).catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 300));
      const readAddScenePt = () => evaluate<{ x: number; y: number } | null>(`(() => {
        const clean = (v) => (v || '').replace(/\\s+/g, ' ').trim();
        const item = [...document.querySelectorAll('[role="menu"] [role="menuitem"], .cdk-overlay-pane [role="menuitem"], .cdk-overlay-pane button')]
          .find((b) => /Thêm vào cảnh|Add to scene/i.test(clean(b.innerText)));
        if (!item) return null;
        const r = item.getBoundingClientRect();
        return r.width > 0 && r.height > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
      })()`).catch(() => null);
      const morePt = await evaluate<{ x: number; y: number } | null>(`((id, fpPrefix) => {
        const byAttr = document.querySelector('[data-media-id="' + id + '"]');
        const byAsb = fpPrefix
          ? [...document.querySelectorAll('flow-video-tile')].find((tile) => {
              const srcs = [...tile.querySelectorAll('img, video')].map((m) => m.getAttribute('src') || m.currentSrc || m.src || '');
              return srcs.some((s) => s.includes('/asb/' + fpPrefix));
            })
          : null;
        const el = byAttr || byAsb;
        const tile = el?.closest('flow-video-tile, flow-tile-container') || el?.parentElement;
        const btn = tile?.querySelector('button[aria-label*="Tuỳ chọn" i], button[aria-label*="Tùy chọn" i], button[aria-label*="More" i], button.mat-mdc-menu-trigger');
        if (!btn) return null;
        btn.click();
        const r = btn.getBoundingClientRect();
        return r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
      })(${JSON.stringify(mediaId)}, ${JSON.stringify(targetAsbPrefix)})`).catch(() => null);
      let addScenePt: { x: number; y: number } | null = null;
      if (morePt) {
        await new Promise((resolve) => setTimeout(resolve, 450));
        addScenePt = await readAddScenePt();
        if (!addScenePt) {
          await clickAt(morePt.x, morePt.y).catch(() => undefined);
          await new Promise((resolve) => setTimeout(resolve, 500));
          addScenePt = await readAddScenePt();
        }
      }
      if (!addScenePt) {
        // Live Flow gallery video tiles also open the exact same mat-menu on right-click,
        // even when hover fails to mount the "..." trigger button.
        await rightClickAt(Math.round(tileCenter.cx), Math.round(tileCenter.cy));
        await new Promise((resolve) => setTimeout(resolve, 500));
        addScenePt = await readAddScenePt();
      }
      if (!addScenePt) return { ok: false, diag: morePt ? 'no-add-scene-item' : 'no-more-btn' };
      const readNewScenePt = () => evaluate<{ x: number; y: number } | null>(`(() => {
        const clean = (v) => (v || '').replace(/\\s+/g, ' ').trim();
        const sub = [...document.querySelectorAll('[role="menu"] [role="menuitem"], .cdk-overlay-pane [role="menuitem"], .cdk-overlay-pane button')]
          .find((b) => /Cảnh mới|New scene/i.test(clean(b.innerText)));
        if (!sub) return null;
        const r = sub.getBoundingClientRect();
        return r.width > 0 && r.height > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
      })()`).catch(() => null);
      // Angular Material nested mat-menu triggers open reliably on hover + mouseenter;
      // try hover first, then CDP pointer click, then DOM click without dismissing prematurely.
      let newScenePt: { x: number; y: number } | null = null;
      for (let subAttempt = 0; subAttempt < 3 && !newScenePt; subAttempt += 1) {
        const freshAdd = await readAddScenePt();
        const pt = freshAdd ?? addScenePt;
        await debuggerSendCommand(target, 'Input.dispatchMouseEvent', {
          type: 'mouseMoved',
          x: Math.round(pt.x),
          y: Math.round(pt.y),
        }).catch(() => undefined);
        if (subAttempt === 0) {
          await evaluate<boolean>(`(() => {
            const clean = (v) => (v || '').replace(/\\s+/g, ' ').trim();
            const item = [...document.querySelectorAll('[role="menu"] [role="menuitem"], .cdk-overlay-pane [role="menuitem"], .cdk-overlay-pane button')]
              .find((b) => /Thêm vào cảnh|Add to scene/i.test(clean(b.innerText)));
            if (!item) return false;
            item.dispatchEvent(new MouseEvent('pointerenter', { bubbles: true }));
            item.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
            item.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
            return true;
          })()`).catch(() => false);
          await new Promise((resolve) => setTimeout(resolve, 450));
        } else if (subAttempt === 1) {
          await clickAt(pt.x, pt.y).catch(() => undefined);
          await new Promise((resolve) => setTimeout(resolve, 550));
        } else {
          await evaluate<boolean>(`(() => {
            const clean = (v) => (v || '').replace(/\\s+/g, ' ').trim();
            const item = [...document.querySelectorAll('[role="menu"] [role="menuitem"], .cdk-overlay-pane [role="menuitem"], .cdk-overlay-pane button')]
              .find((b) => /Thêm vào cảnh|Add to scene/i.test(clean(b.innerText)));
            item?.click();
            return Boolean(item);
          })()`).catch(() => false);
          await new Promise((resolve) => setTimeout(resolve, 550));
        }
        newScenePt = await readNewScenePt();
      }
      if (!newScenePt) {
        return { ok: false, diag: 'no-new-scene-item' };
      }
      await clickAt(newScenePt.x, newScenePt.y).catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 250));
      if (await readNewScenePt()) {
        await evaluate<boolean>(`(() => {
          const clean = (v) => (v || '').replace(/\\s+/g, ' ').trim();
          const sub = [...document.querySelectorAll('[role="menu"] [role="menuitem"], .cdk-overlay-pane [role="menuitem"], .cdk-overlay-pane button')]
            .find((b) => /Cảnh mới|New scene/i.test(clean(b.innerText)));
          sub?.click();
          return Boolean(sub);
        })()`).catch(() => false);
      }
      // After clicking "Cảnh mới", Flow displays a toast with "Chuyển sang Trình dựng cảnh"
      // ("Go to SceneBuilder") that jumps directly to the exact newly created /scene/<sceneId>.
      let clickedToast = false;
      for (let wait = 0; wait < 24; wait += 1) {
        if (await isSceneAddClipReady()) return { ok: true, diag: clickedToast ? 'scene-ready-toast' : 'scene-ready' };
        if (!clickedToast) {
          const toastPt = await evaluate<{ x: number; y: number; text: string } | null>(SCENE_BUILDER_TOAST_BUTTON_EXPRESSION).catch(() => null);
          if (toastPt) {
            clickedToast = true;
            await evaluate<boolean>(`(() => {
              const clean = (v) => (v || '').replace(/\\s+/g, ' ').trim();
              const btn = [...document.querySelectorAll('button, a[role="button"]')]
                .find((b) => /Chuyển sang Trình dựng cảnh|Mở trong Trình dựng cảnh|Go to Scene\\s*Builder|Open in Scene\\s*Builder|Go to scene/i.test(clean(b.innerText || b.getAttribute('aria-label') || '')));
              btn?.click();
              return Boolean(btn);
            })()`).catch(() => false);
            await new Promise((resolve) => setTimeout(resolve, 350));
            const enteredScene = await evaluate<boolean>("location.href.includes('/scene/')").catch(() => false);
            if (!enteredScene) {
              await clickAt(toastPt.x, toastPt.y).catch(() => undefined);
            }
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      if (clickedToast) {
        for (let wait = 0; wait < 40; wait += 1) {
          if (await isSceneAddClipReady()) return { ok: true, diag: 'scene-ready-toast' };
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
      }
      // Fallback if toast already dismissed: switch to "Cảnh" rail tab once and open the newest scene tile.
      await debuggerSendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => undefined);
      await debuggerSendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => undefined);
      const sceneTabInfo = await evaluate<{ x: number; y: number; clicked: boolean } | null>(`(() => {
        const clean = (v) => (v || '').replace(/\\s+/g, ' ').trim();
        const sceneTab = [...document.querySelectorAll('button')].find((b) => /movie\\s+Cảnh|\\bCảnh$|\\bScenes$/i.test(clean(b.innerText)));
        if (!sceneTab) return null;
        sceneTab.click();
        const r = sceneTab.getBoundingClientRect();
        return r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2, clicked: true } : null;
      })()`).catch(() => null);
      await new Promise((resolve) => setTimeout(resolve, 900));
      const findSceneTilePt = () => evaluate<{ x: number; y: number } | null>(`(() => {
        const direct = document.querySelector('flow-scene-tile');
        const byCard = direct || [...document.querySelectorAll('[role="group"], flow-tile-container, [aria-label*="Scene" i], [aria-label*="Cảnh" i]')].find((el) => {
          if (el.closest('nav, [role="navigation"], [role="menu"], .cdk-overlay-pane')) return false;
          const r = el.getBoundingClientRect();
          if (r.width < 120 || r.height < 80) return false;
          const label = ((el.getAttribute('aria-label') || '') + ' ' + (el.innerText || '')).replace(/\\s+/g, ' ').trim();
          return /Untitled Scene|Lướt dòng thời gian|Scene\\s+\\d/i.test(label) || Boolean(el.querySelector('[role="slider"], input[type="range"]'));
        });
        if (!byCard) return null;
        byCard.click();
        const r = byCard.getBoundingClientRect();
        return r.width > 0 && r.height > 0 ? { x: r.left + Math.min(80, r.width / 2), y: r.top + Math.min(80, r.height / 2) } : null;
      })()`).catch(() => null);
      let tilePt: { x: number; y: number } | null = null;
      for (let wait = 0; wait < 16 && !tilePt; wait += 1) {
        if (wait === 4 && sceneTabInfo) {
          await clickAt(sceneTabInfo.x, sceneTabInfo.y).catch(() => undefined);
        }
        tilePt = await findSceneTilePt();
        if (!tilePt) await new Promise((resolve) => setTimeout(resolve, 250));
      }
      if (!tilePt) return { ok: false, diag: 'scene-timeout' };
      for (let wait = 0; wait < 48; wait += 1) {
        if (await isSceneAddClipReady()) return { ok: true, diag: 'scene-ready-tab' };
        if (wait === 6 || wait === 16) {
          const alreadyInScene = await evaluate<boolean>("location.href.includes('/scene/')").catch(() => false);
          if (!alreadyInScene) {
            await clickAt(tilePt.x, tilePt.y).catch(() => undefined);
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      return { ok: false, diag: 'scene-timeout' };
    };

    // In /edit/<mediaId> editor, the video is ALREADY the active canvas media!
    // Flow's menus animate on requestAnimationFrame, which a hidden/minimised
    // Chrome window never runs; focus emulation keeps the page "visible".
    if (isExtendMode) await debuggerSendCommand(target, 'Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => undefined);
    if (isExtendMode) {
      // Engage Flow's real Extend mode with DOM clicks (see flowExtendMode.ts):
      // timeline "Thêm đoạn video" -> menu item "Mở rộng (Veo …)" / "Kéo dài" ->
      // composer chip "Thoát khỏi chế độ mở rộng". Self-heals via SceneBuilder
      // gallery path when /edit/<mediaId> no longer renders the timeline add button.
      let engage: { ok: boolean; stage: string; chip: string; itemRect?: { x: number; y: number } | null } = { ok: false, stage: 'not-run', chip: '' };
      let gallerySceneAttempts = 0;
      let sceneDiag = '';
      for (let attempt = 0; attempt < EXTEND_ENGAGE_ATTEMPTS && !engage.ok; attempt += 1) {
        if (attempt > 0) {
          await debuggerSendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => undefined);
          await debuggerSendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => undefined);
          const onSceneNow = await evaluate<boolean>(`location.href.includes('/scene/')`).catch(() => false);
          if (engage.stage === 'no-add-button' && gallerySceneAttempts < 2 && !onSceneNow) {
            gallerySceneAttempts += 1;
            if (!cachedAsbPrefix && !(await evaluate<boolean>(`location.href.includes(${JSON.stringify(`/edit/${mediaId}`)})`).catch(() => false))) {
              await debuggerSendCommand(target, 'Page.navigate', { url: editUrl }).catch(() => undefined);
              await new Promise((resolve) => setTimeout(resolve, 800));
            }
            const sceneRes = await openSceneViaGalleryForVideo().catch((e) => ({ ok: false, diag: String(e) }));
            sceneDiag = sceneRes.diag;
          } else if (engage.stage === 'no-add-button' && !onSceneNow) {
            await debuggerSendCommand(target, 'Page.navigate', { url: editUrl }).catch(() => undefined);
            for (let wait = 0; wait < 20; wait += 1) {
              const ready = await evaluate<boolean>(`document.readyState === 'complete' && (location.href.includes(${JSON.stringify(`/edit/${mediaId}`)}) || location.href.includes('/scene/'))`).catch(() => false);
              if (ready) break;
              await new Promise((resolve) => setTimeout(resolve, 250));
            }
          }
          await new Promise((resolve) => setTimeout(resolve, 600));
        }
        engage = await evaluate<{ ok: boolean; stage: string; chip: string; itemRect?: { x: number; y: number } | null }>(EXTEND_ENGAGE_EXPRESSION)
          .catch((error) => ({ ok: false, stage: `eval:${error instanceof Error ? error.message : String(error)}`, chip: '', itemRect: null }));
        if (!engage.ok && engage.stage === 'no-add-button' && gallerySceneAttempts < 2) {
          gallerySceneAttempts += 1;
          const sceneRes = await openSceneViaGalleryForVideo().catch((e) => ({ ok: false, diag: String(e) }));
          sceneDiag = sceneRes.diag;
          if (sceneRes.ok) {
            engage = await evaluate<{ ok: boolean; stage: string; chip: string; itemRect?: { x: number; y: number } | null }>(EXTEND_ENGAGE_EXPRESSION)
              .catch((error) => ({ ok: false, stage: `eval:${error instanceof Error ? error.message : String(error)}`, chip: '', itemRect: null }));
          }
        }
        if (!engage.ok && engage.stage === 'chip-not-visible' && engage.itemRect) {
          // Angular Material submenu triggers on "Kéo dài" may ignore synthetic DOM .click() and require a real pointer click.
          await clickAt(engage.itemRect.x, engage.itemRect.y).catch(() => undefined);
          for (let wait = 0; wait < 12; wait += 1) {
            await new Promise((resolve) => setTimeout(resolve, 160));
            const chip = String((await evaluate<string>(EXTEND_CHIP_TEXT_EXPRESSION).catch(() => '')) ?? '');
            if (chip) {
              engage = { ok: true, stage: 'cdp-click-engaged', chip };
              break;
            }
          }
        }
        console.info('[FlowGraph] extend engage', JSON.stringify({ attempt, ok: engage.ok, stage: engage.stage, chip: engage.chip, sceneDiag }));
      }
      if (!engage.ok) {
        const stageWithDiag = sceneDiag ? `${engage.stage}:${sceneDiag}` : engage.stage;
        throw bridgeError(
          'MEDIA_FAILED',
          `EXTEND_MODE_NOT_ENGAGED: Flow editor did not switch to Extend ("Mở rộng") mode after ${EXTEND_ENGAGE_ATTEMPTS} attempts (${stageWithDiag}), so nothing was submitted (refusing to send the prompt through the edit composer).`,
          false,
        );
      }
    }
    // Flow now redirects /edit/<mediaId> to /project/<id>/scene/<sceneId>. That
    // scene editor is the Extend surface; requiring the old /edit/ URL made a
    // finished extension look like a failure.
    const hereUrl = await evaluate<string>('location.href');
    const projectId = projectIdFromUrl(projectUrl);
    const onScene = Boolean(projectId && hereUrl?.includes(`/project/${projectId}/scene/`));
    if (!hereUrl || (!hereUrl.includes(`/edit/${mediaId}`) && !onScene)) {
      throw bridgeError('MEDIA_FAILED', `Flow did not navigate to editor for video ${mediaId} (current: ${hereUrl}).`, true);
    }
    await ensureFlowContentScript(tab.id).catch(() => undefined);

    return { ok: true, mediaId };
  } finally {
    await releaseFlowDebuggerSession(target, debuggerOwned);
  }
}

async function bindRealtimeReferenceMedia(
  tab: chrome.tabs.Tab,
  values: Array<{ mediaId: string }>,
): Promise<{ ok: true; mediaIds: string[] }> {
  if (tab.id === undefined) {
    throw bridgeError('NO_FLOW_TAB', 'No Google Flow tab is open.', false);
  }
  clearModelProof();
  const expectedProjectId = projectIdFromUrl(tab.url ?? '');
  const mediaIds = [...new Set(values.map((value) => value.mediaId.trim().toLowerCase()).filter(Boolean))];
  if (mediaIds.some((id) => chipReferenceIdentity('', id) !== id)) {
    throw bridgeError('INVALID_VALUE', 'Reference Media requires valid exact UUIDs.', false);
  }
  if (!expectedProjectId) {
    throw bridgeError('PROJECT_MISMATCH', 'Reference Media requires an exact Flow project.', false);
  }
  if (mediaIds.length === 0) {
    throw bridgeError('INVALID_VALUE', 'Reference Media requires at least one exact mediaId.', false);
  }
  // A media editor is not the project gallery composer, even when it exposes
  // a contenteditable and an add button. Restore and await the project root.
  const readyTab = await ensureFlowProjectComposerReady(tab, expectedProjectId);
  if (readyTab.id !== tab.id) throw bridgeError('PROJECT_MISMATCH','Flow tab changed during reference binding.',false);
  tab.url = readyTab.url;
  // Giữ nguyên tab hiện tại, không cướp active: true
  await timeoutable(chrome.tabs.sendMessage(tab.id, {
    type: 'FLOWGRAPH_SYNC_SUPPRESS_ECHO',
    field: 'referenceMedia',
    value: mediaIds.map((mediaId) => ({ mediaId })),
  }), 2_000).catch(() => undefined);
  // Current Flow exposes Reference/Ingredients through the composer add-menu.
  // Older builds first switched Settings -> Components, but that mode no longer
  // exists in the live Settings surface. Keep echo suppression, then bind the
  // exact media directly through button.add-menu-trigger below.
  await timeoutable(chrome.tabs.sendMessage(tab.id, {
    type: 'FLOWGRAPH_SYNC_SUPPRESS_ECHO',
    field: 'referenceMedia',
    value: mediaIds.map((mediaId) => ({ mediaId })),
  }), 2_000).catch(() => undefined);

  const target: chrome.debugger.Debuggee = { tabId: tab.id };
  let debuggerOwned = false;
  const evaluate = async <T>(expression: string): Promise<T> => {
    const response = await debuggerSendCommand(target, 'Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    }) as { result?: { value?: T }; exceptionDetails?: { text?: string } };
    if (response.exceptionDetails) {
      throw bridgeError('UI_NOT_READY', response.exceptionDetails.text ?? 'Flow DOM evaluation failed.', true);
    }
    return response.result?.value as T;
  };
  const clickAt = (point: { x: number; y: number }): Promise<void> => cdpClickAt(target, point.x, point.y, randomClickHoldMs());
  let cachedRpcMediaIndex: ProviderProjectMediaEntry[] | null = null;
  const lookupProjectMediaViaRpc = async (id: string, forceRefresh = false): Promise<{ found: boolean; title: string; thumbnail: string } | null> => {
    if (tab.id === undefined) return null;
    if (!cachedRpcMediaIndex || forceRefresh) {
      try {
        const response = await timeoutable(runFlowBatchPageRpc({
          tabId: tab.id,
          rpcId: FLOW_BATCH_RPC.PROJECT_MEDIA,
          fReq: buildFlowProjectMediaRequest(expectedProjectId),
          maxText: 12_000_000,
        }), 8_000);
        const rpcPayload = firstFlowBatchPayload(response.text, FLOW_BATCH_RPC.PROJECT_MEDIA);
        cachedRpcMediaIndex = extractProviderProjectMediaIndex(rpcPayload, expectedProjectId);
      } catch {
        return null;
      }
    }
    const match = cachedRpcMediaIndex.find((entry) => entry.mediaId.toLowerCase() === id.toLowerCase());
    if (!match) return null;
    return {
      found: true,
      title: String(match.prompt || '').trim(),
      thumbnail: match.thumbnailUrl || match.previewUrl || '',
    };
  };
  const recordUnambiguousAsbFp = (id: string, rawUrlOrFp: string | undefined): void => {
    const value = (rawUrlOrFp ?? '').trim();
    const fp = asbFingerprint(value) ?? (isAsbFingerprint(value) ? value : undefined);
    if (!fp) return;
    const targetLower = id.toLowerCase();
    const ownedByOtherInRpc = (cachedRpcMediaIndex ?? []).some((entry) => {
      if (entry.mediaId.toLowerCase() === targetLower) return false;
      return asbFingerprint(entry.thumbnailUrl || entry.previewUrl || '') === fp;
    });
    if (ownedByOtherInRpc) return;
    rememberVerifiedFrameFps(expectedProjectId, id, [fp]);
  };
  const readBoundReferenceIds = async (): Promise<string[]> => {
    const buildPairs = () => buildReferenceAsbPairs({
      rpcEntries: cachedRpcMediaIndex ?? [],
      verifiedByMediaId: mediaIds.map((id) => ({
        mediaId: id,
        fps: verifiedFrameFps(expectedProjectId, id),
      })),
    });
    let ids = (await evaluate<string[]>(`(${FLOW_READ_REFERENCE_CHIP_IDS_SRC})(${JSON.stringify(buildPairs())})`)) ?? [];
    if (ids.includes('__unverified__') && cachedRpcMediaIndex === null) {
      await lookupProjectMediaViaRpc(mediaIds[0], true);
      if (cachedRpcMediaIndex !== null) {
        ids = (await evaluate<string[]>(`(${FLOW_READ_REFERENCE_CHIP_IDS_SRC})(${JSON.stringify(buildPairs())})`)) ?? [];
      }
    }
    return ids;
  };

  try {
    let reused = false;
    try {
      const session = await acquireFlowDebuggerSession(target);
      debuggerOwned = session.owned;
      reused = session.reused;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw bridgeError('UI_NOT_READY', `Cannot attach debugger to sync reference media: ${message}`, true);
    }
    if (!reused) await ensureInputReachable(target);
    // Idempotency: an exact bound set is already valid. Do not destroy it.
    if (JSON.stringify(await readBoundReferenceIds()) === JSON.stringify(mediaIds)) {
      return { ok: true, mediaIds };
    }

    let galleryRecoveryUsed = false;
    const ensureProjectGalleryRoute = async (recoveryBudgetMs = 15_000): Promise<void> => {
      for (let probeAttempt = 0; probeAttempt < 3; probeAttempt += 1) {
        let path: string | undefined;
        let evalErr: unknown;
        try {
          path = await evaluate<string>('location.pathname');
        } catch (error) {
          evalErr = error;
        }
        if (evalErr !== undefined) {
          if (probeAttempt < 2) {
            await new Promise((resolve) => setTimeout(resolve, 250));
            continue;
          }
          throw evalErr;
        }
        const currentPath = String(path ?? '');
        if (!currentPath.includes('/project/' + expectedProjectId)) {
          throw bridgeError('PROJECT_MISMATCH', 'Flow project changed during reference binding.', false);
        }
        if (!currentPath.includes('/edit/')) return;
        if (!galleryRecoveryUsed) {
          galleryRecoveryUsed = true;
          const projectUrl = flowProjectUrlForTab(tab.url ?? '', expectedProjectId);
          await debuggerSendCommand(target, 'Page.navigate', { url: projectUrl });
          const deadline = Date.now() + recoveryBudgetMs;
          while (Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, 300));
            const ready = await evaluate<boolean>(
              `location.pathname.includes('/project/' + ${JSON.stringify(expectedProjectId)}) && !location.pathname.includes('/edit/') && Boolean(document.querySelector('[data-slate-editor="true"][contenteditable="true"], .ProseMirror[contenteditable="true"], [role="textbox"][contenteditable="true"]'))`,
            ).catch(() => false);
            if (ready) return;
          }
        }
        throw bridgeError('UI_NOT_READY', 'Reference binding requires project gallery, not media editor.', true);
      }
    };
    await ensureProjectGalleryRoute();

    const clearComponentChips = async () => {
      // Remove existing component chips one at a time. Re-query after each React
      // update so stale nodes cannot remove an adjacent frame slot.
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const removed = await evaluate<{ onProject: boolean; onEditor: boolean; removed: boolean }>(`((projectId) => {
          if (!location.pathname.includes('/project/' + projectId)) {
            return { onProject: false, onEditor: false, removed: false };
          }
          if (location.pathname.includes('/edit/')) {
            return { onProject: true, onEditor: true, removed: false };
          }
          const editor = document.querySelector('[data-slate-editor="true"][contenteditable="true"]')
            || document.querySelector('.ProseMirror[contenteditable="true"]')
            || document.querySelector('[role="textbox"][contenteditable="true"]');
          if (!editor) return { onProject: true, removed: false };
          const editorRect = editor.getBoundingClientRect();
          const swap = [...document.querySelectorAll('button')].find((button) =>
            [...button.querySelectorAll('i.google-symbols, .google-symbols, i.material-icons')]
              .some((icon) => (icon.textContent || '').trim() === 'swap_horiz'));
          const frameRoots = [swap?.previousElementSibling, swap?.nextElementSibling].filter(Boolean);
          const button = [...document.querySelectorAll('button')]
            .find((candidate) => {
              if (frameRoots.some((root) => root.contains(candidate))) return false;
              const hasCancel = [...candidate.querySelectorAll('i.google-symbols, .google-symbols')]
                .some((icon) => (icon.textContent || '').trim() === 'cancel');
              const hasMedia = Boolean(candidate.querySelector('img, video, [data-media-id]'));
              const rect = candidate.getBoundingClientRect();
              return hasCancel && hasMedia && rect.width > 0 && rect.height > 0
                && rect.width <= 90 && rect.height <= 90
                && rect.bottom >= editorRect.top - 220 && rect.top <= editorRect.bottom + 80;
            });
          if (!button) return { onProject: true, onEditor: false, removed: false };
          button.click();
          return { onProject: true, onEditor: false, removed: true };
        })(${JSON.stringify(expectedProjectId)})`);
        if (!removed.onProject) {
          throw bridgeError('PROJECT_MISMATCH', 'Flow navigated away while clearing Reference Media.', false);
        }
        if (removed.onEditor) {
          await ensureProjectGalleryRoute();
          continue;
        }
        if (!removed.removed) break;
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
      if ((await readBoundReferenceIds()).length > 0) {
        throw bridgeError('PREFLIGHT_FAILED', 'Could not clear existing Flow Reference Media.', true);
      }
    };
    await clearComponentChips();

    // Freshly generated/uploaded images in the current session expose
    // flow-content.google/image/<uuid> in the gallery instead of /asb/<token>.
    // Reloading the project route once makes Flow hydrate /asb/ thumbnails on
    // every gallery tile so picker items match fail-closed via asbFingerprint.

    const readGalleryTile = (id: string) => evaluate<{ found: boolean; title: string; thumbnail: string } | null>(`((id) => {
      const targetId = String(id || '').toLowerCase();
      const attrMatches = (el) => {
        if (!el) return false;
        for (const key of ['data-media-id', 'data-asset-id', 'data-id']) {
          if (String(el.getAttribute?.(key) || '').toLowerCase() === targetId) return true;
        }
        return false;
      };
      const img = [...document.querySelectorAll('flow-image-tile img[data-media-id], flow-image-tile img, flow-tile-container img')]
        .find((x) => {
          if (attrMatches(x)) return true;
          const tileEl = x.closest('flow-image-tile, flow-tile-container');
          if (attrMatches(tileEl)) return true;
          const src = String(x.getAttribute('src') || x.currentSrc || x.src || '').toLowerCase();
          return Boolean(targetId && src.includes(targetId));
        });
      if (!img) return null;
      const tile = img.closest('flow-image-tile, flow-tile-container');
      const title = tile?.querySelector('button.footer-left[aria-label]')?.getAttribute('aria-label')
        || tile?.querySelector('button.footer-left')?.textContent?.trim()
        || (tile?.innerText || '').split('\\n').filter(Boolean).slice(1).join(' ').trim();
      const thumbnail = img.getAttribute('src') || img.currentSrc || img.src || '';
      return { found: true, title: String(title || '').trim(), thumbnail };
    })(${JSON.stringify(id)})`);

    const waitGalleryTile = async (id: string, forceRpcRefresh = false) => {
      for (let i = 0; i < 4; i++) {
        await ensureProjectGalleryRoute();
        const tile = await readGalleryTile(id).catch(() => null);
        if (tile?.found && tile.thumbnail) {
          if (asbFingerprint(tile.thumbnail)) return tile;
          const viaRpcAsb = await lookupProjectMediaViaRpc(id, forceRpcRefresh || i === 3);
          if (viaRpcAsb?.found && asbFingerprint(viaRpcAsb.thumbnail)) return viaRpcAsb;
          if (i === 3) return tile;
        }
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      // Virtualized Flow galleries unmount off-screen tiles (older character/hero refs)
      // and uploaded images may have no prompt title. Resolve exact project provenance
      // + /asb/ fingerprint directly from Zzl0ze (PROJECT_MEDIA) RPC.
      const viaRpc = await lookupProjectMediaViaRpc(id, forceRpcRefresh);
      if (viaRpc?.found && asbFingerprint(viaRpc.thumbnail)) return viaRpc;
      const viaRpcFresh = await lookupProjectMediaViaRpc(id, true);
      if (viaRpcFresh?.found) return viaRpcFresh;
      return viaRpc;
    };
    let needsGalleryReload = false;
    for (const id of mediaIds) {
      const tile = await waitGalleryTile(id);
      if (!tile?.found || !asbFingerprint(tile.thumbnail)) {
        needsGalleryReload = true;
        break;
      }
    }
    if (needsGalleryReload) {
      cachedRpcMediaIndex = null;
      await debuggerSendCommand(target, 'Page.navigate', { url: flowProjectUrlForTab(tab.url ?? '', expectedProjectId) });
      const reloadDeadline = Date.now() + 15_000;
      let reloadTick = 0;
      while (Date.now() < reloadDeadline) {
        await new Promise((resolve) => setTimeout(resolve, 350));
        reloadTick += 1;
        const readyNow = await evaluate<boolean>(`((ids) => {
          const hasComposer = Boolean(document.querySelector('[data-slate-editor="true"][contenteditable="true"], .ProseMirror[contenteditable="true"], [role="textbox"][contenteditable="true"]'));
          if (!hasComposer) return false;
          return ids.every((id) => {
            const low = String(id || '').toLowerCase();
            const img = [...document.querySelectorAll('flow-image-tile img, flow-tile-container img')].find((x) => {
              const a = String(x.getAttribute('data-media-id') || '').toLowerCase();
              const pa = String(x.closest('flow-image-tile, flow-tile-container')?.getAttribute('data-media-id') || '').toLowerCase();
              return a === low || pa === low;
            });
            const src = img?.getAttribute('src') || img?.currentSrc || '';
            return Boolean(img && /\\/asb\\/[A-Za-z0-9_-]{20,}/.test(src));
          });
        })(${JSON.stringify(mediaIds)})`).catch(() => false);
        if (readyNow) break;
        // Virtualized galleries may not mount older off-screen tiles after reload;
        // check Zzl0ze RPC periodically once composer is mounted.
        if (reloadTick % 4 === 0) {
          cachedRpcMediaIndex = null;
          let allViaRpc = true;
          for (const id of mediaIds) {
            const rpcEntry = await lookupProjectMediaViaRpc(id, false);
            if (!rpcEntry?.found || !asbFingerprint(rpcEntry.thumbnail)) {
              allViaRpc = false;
              break;
            }
          }
          if (allViaRpc) break;
        }
      }
      cachedRpcMediaIndex = null;
    }
    // Wait for hydrated composer controls after project navigation. Prefer the
    // actual Ingredients entry point; Settings is only a fallback for Frames.
    const referenceAddExpression = `(() => {
      const buttons = [...document.querySelectorAll('button')].filter(b => {
        const r=b.getBoundingClientRect(); const style=getComputedStyle(b);
        return r.width>0 && r.height>0 && style.visibility!=='hidden' && !b.disabled;
      });
      const matches=buttons.filter(b=>b.matches('.add-menu-trigger,[data-testid="add-ingredients"]') ||
        /^(Add ingredients to the prompt box|Thêm thành phần vào ô nhập câu lệnh)$/i.test(b.getAttribute('aria-label')||''));
      if(matches.length!==1)return null;
      const r=matches[0].getBoundingClientRect();
      return {x:r.x+r.width/2,y:r.y+r.height/2};
    })()`;
    const waitControl = async <T>(expression:string, attempts=40):Promise<T|null>=>{
      for(let i=0;i<attempts;i++){
        const onProject=await evaluate<boolean>(`location.pathname.includes('/project/'+${JSON.stringify(expectedProjectId)})`).catch(()=>false);
        if(!onProject)throw bridgeError('PROJECT_MISMATCH','Flow project changed during reference binding.',false);
        const value=await evaluate<T|null>(expression).catch(()=>null);
        if(value)return value;
        await new Promise(resolve=>setTimeout(resolve,280));
      }
      return null;
    };
    // Flow can hide the composer behind its agent side panel or a stale overlay; close those
    // first so the Ingredients/Settings controls become visible (same settle used by model sync).
    const unblockComposerExpression = `(() => {
      const backBtn = document.querySelector('flow-agent-panel button[aria-label="Quay lại"], flow-agent-panel button[aria-label="Back"]');
      if (backBtn && backBtn.getBoundingClientRect().width > 0) backBtn.click();
      const closeBtn = [...document.querySelectorAll('flow-agent-panel button')].find((b) => /right_panel_close/i.test(b.innerText || '') || /^(đóng|close)$/i.test((b.getAttribute('aria-label') || '').trim()));
      if (closeBtn && closeBtn.getBoundingClientRect().width > 0) closeBtn.click();
      return true;
    })()`;
    await evaluate<boolean>(unblockComposerExpression).catch(() => false);
    const settingsExpression=`(() => {
        const ed=document.querySelector('[data-slate-editor="true"][contenteditable="true"],.ProseMirror[contenteditable="true"],[role="textbox"][contenteditable="true"]');
        if(!ed)return null;
        const buttons=[...document.querySelectorAll('button')].filter(b=>{
          const r=b.getBoundingClientRect();
          return r.width>8&&r.height>8&&!b.disabled&&getComputedStyle(b).visibility!=='hidden'&&
            (b.matches('.settings-trigger-button,[data-testid="flow-settings"]')||/^(Settings trigger|Settings|Cài đặt|Điều kiện kích hoạt cài đặt)$/i.test(b.getAttribute('aria-label')||''));
        });
        if(!buttons.length)return null;
        // Several Settings buttons can exist (agent panel, hidden editors); use the one nearest the composer.
        const er=ed.getBoundingClientRect(),ex=er.x+er.width/2,ey=er.y+er.height/2;
        const b=buttons.length===1?buttons[0]:buttons.map(x=>{const r=x.getBoundingClientRect();return {x,d:Math.hypot(r.x+r.width/2-ex,r.y+r.height/2-ey)}}).sort((a,c)=>a.d-c.d)[0].x;
        const r=b.getBoundingClientRect();
        return {x:r.x+r.width/2,y:r.y+r.height/2,expanded:b.getAttribute('aria-expanded')==='true'};
      })()`;
    let referenceAddReady=await waitControl<{x:number;y:number}>(referenceAddExpression);
    let settings: {x:number;y:number;expanded:boolean}|null = null;
    if (!referenceAddReady) {
      settings=await waitControl<{x:number;y:number;expanded:boolean}>(settingsExpression);
      if(!settings){
        // Bounded self-heal: dismiss stray overlays, reload the project page once and wait
        // for the composer to hydrate before giving up. No generation is submitted here.
        for(let esc=0;esc<2;esc++){
          await debuggerSendCommand(target,'Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27}).catch(()=>undefined);
          await debuggerSendCommand(target,'Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27}).catch(()=>undefined);
        }
        cachedRpcMediaIndex = null;
        await debuggerSendCommand(target, 'Page.navigate', { url: flowProjectUrlForTab(tab.url ?? '', expectedProjectId) }).catch(() => undefined);
        const hydrateDeadline = Date.now() + 25_000;
        while (Date.now() < hydrateDeadline) {
          await new Promise((resolve) => setTimeout(resolve, 400));
          const hydrated = await evaluate<boolean>(`document.readyState==='complete'&&Boolean(document.querySelector('[data-slate-editor="true"][contenteditable="true"],.ProseMirror[contenteditable="true"],[role="textbox"][contenteditable="true"]'))`).catch(() => false);
          if (hydrated) break;
        }
        await evaluate<boolean>(unblockComposerExpression).catch(() => false);
        referenceAddReady=await waitControl<{x:number;y:number}>(referenceAddExpression);
        if(!referenceAddReady)settings=await waitControl<{x:number;y:number;expanded:boolean}>(settingsExpression);
      }
    }
    if (!referenceAddReady) {
      if(!settings)throw bridgeError('UI_NOT_READY','Flow Settings cannot enable Components mode: composer controls did not hydrate.',true);
      const componentsExpression=`(() => {
        const panes=[...document.querySelectorAll('.cdk-overlay-pane,[role="dialog"],[role="menu"],.mobile-overlay')].filter(p=>p.getBoundingClientRect().width>0);
        const controls=[...new Set(panes.flatMap(p=>[...p.querySelectorAll('button,[role="switch"],[role="radio"],[role="tab"],[role="checkbox"]')]))];
        const matches=controls.filter(b=>{
          const r=b.getBoundingClientRect();
          const raw=(b.getAttribute('aria-label')||b.innerText||'').replace(/\\s+/g,' ').trim();
          const label=raw.replace(/^(?:chrome_extension|extension|widgets|category|view_module|crop_free)\\s+/i,'').trim();
          return r.width&&r.height&&!b.disabled&&b.getAttribute('aria-disabled')!=='true'&&
            (/^(Thành phần|Components|Ingredients)$/i.test(label)||b.matches('[data-testid="components-mode"]'));
        });
        if(matches.length!==1)return null;
        const b=matches[0],r=b.getBoundingClientRect(),toggle=b.closest('mat-button-toggle');
        return {x:r.x+r.width/2,y:r.y+r.height/2,active:b.getAttribute('aria-checked')==='true'||b.getAttribute('aria-selected')==='true'||b.getAttribute('aria-pressed')==='true'||b.matches('.active,.selected,:checked')||Boolean(b.querySelector('input:checked'))||Boolean(toggle?.classList.contains('mat-button-toggle-checked'))};
      })()`;
      // Avoid toggling an already open popover or active mode.
      let components=await evaluate<{x:number;y:number;active:boolean}|null>(componentsExpression);
      if(!components&&!settings.expanded){
        await evaluate(`(() => {document.querySelector('[data-slate-editor="true"][contenteditable="true"],.ProseMirror[contenteditable="true"],[role="textbox"][contenteditable="true"]')?.focus({preventScroll:true});return true})()`);
        await clickAt(settings);
      }
      components=components??await waitControl<{x:number;y:number;active:boolean}>(componentsExpression,24);
      if(!components)throw bridgeError('UI_NOT_READY','Flow Components mode option was not visible.',true);
      if(!components.active)await clickAt(components);
      for(let esc=0;esc<4;esc++){
        const hasPane=await evaluate<boolean>(`Boolean([...document.querySelectorAll('.cdk-overlay-pane,.mobile-overlay')].some(p=>p.getBoundingClientRect().width>0))`).catch(()=>false);
        if(!hasPane)break;
        await debuggerSendCommand(target,'Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
        await debuggerSendCommand(target,'Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
        await new Promise(resolve=>setTimeout(resolve,180));
      }
      referenceAddReady=await waitControl<{x:number;y:number}>(referenceAddExpression);
      if(!referenceAddReady)throw bridgeError('UI_NOT_READY','Flow did not activate Components picker.',true);
      // Switching from Frames may promote the existing Start Frame into a chip.
      // Reconcile it below instead of silently accepting a different reference.

      const promotedRefs = await readBoundReferenceIds();
      if (JSON.stringify(promotedRefs) === JSON.stringify(mediaIds)) {
        return { ok: true, mediaIds };
      }
      if (promotedRefs.length > 0) {
        await clearComponentChips();
      }
    }

    for (const [index, mediaId] of mediaIds.entries()) {
      // Allow any picker close transition from the previous reference chip to settle
      // before probing for the next asset so index >= 1 never clicks a dying overlay.
      if (index > 0) {
        await pumpHiddenVirtualScrollFrame(target).catch(() => undefined);
        await new Promise((resolve) => setTimeout(resolve, 240));
      }
      // Best-effort gallery/RPC metadata (prompt title + /asb/ fingerprint) for fast
      // picker lookup. Even if the tile is scrolled out of the virtualized gallery,
      // the Components picker below still matches fail-closed by exact data-media-id
      // or /image/<uuid> and verifies the bound chip identity after selection.
      const galleryTile = await waitGalleryTile(mediaId, needsGalleryReload);
      recordUnambiguousAsbFp(mediaId, galleryTile?.thumbnail);
      const gallery = {
        title: galleryTile?.title || '',
        thumbnail: galleryTile?.thumbnail || '',
      };

      // Fast-path: attach directly from the live All media gallery grid via the exact
      // tile's `⋮` (more_vert) -> "Add to prompt" / "Thêm vào câu lệnh" menu, scrolling
      // the virtualized grid down (and wrapping once from top) when older images have
      // drifted below the fold. Falls back cleanly to the `+` picker if unavailable.
      const tryBindReferenceFromGalleryTile = async (): Promise<boolean> => {
        const expectedPrefix = JSON.stringify(mediaIds.slice(0, index + 1));
        const tileFp = asbFingerprint(gallery.thumbnail) ?? verifiedFrameFps(expectedProjectId, mediaId)[0] ?? '';
        const dismissOverlays = async () => {
          for (let esc = 0; esc < 3; esc += 1) {
            const openCount = await evaluate<number>(
              `[...document.querySelectorAll('.cdk-overlay-pane, [role="menu"][data-state="open"], .mat-mdc-menu-panel')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2; }).length`,
            ).catch(() => 0);
            if (!openCount) break;
            await debuggerSendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => undefined);
            await debuggerSendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => undefined);
            await new Promise((resolve) => setTimeout(resolve, 140));
          }
        };
        await dismissOverlays();

        const locateTile = () => evaluate<{ ok?: boolean; reason?: string; x?: number; y?: number }>(
          `(${FLOW_SCROLL_TILE_CLEAR_OF_COMPOSER_SRC})(${JSON.stringify(mediaId)}, ${JSON.stringify(tileFp)})`,
        ).catch(() => undefined);

        let mediaCenter = await locateTile();
        if (!mediaCenter?.ok) {
          for (let step = 0; step < 14 && !mediaCenter?.ok; step += 1) {
            const scrolled = await evaluate<{ ok?: boolean; moved?: boolean; atBottom?: boolean }>(
              `(${FLOW_SCROLL_GALLERY_STEP_SRC})('down')`,
            ).catch(() => undefined);
            await pumpHiddenVirtualScrollFrame(target).catch(() => undefined);
            await new Promise((resolve) => setTimeout(resolve, 160));
            mediaCenter = await locateTile();
            if (mediaCenter?.ok || !scrolled?.moved || scrolled?.atBottom) break;
          }
        }
        if (!mediaCenter?.ok) {
          const resetTop = await evaluate<{ ok?: boolean; moved?: boolean }>(
            `(${FLOW_SCROLL_GALLERY_STEP_SRC})('top')`,
          ).catch(() => undefined);
          if (resetTop?.moved) {
            await pumpHiddenVirtualScrollFrame(target).catch(() => undefined);
            await new Promise((resolve) => setTimeout(resolve, 160));
            mediaCenter = await locateTile();
            for (let step = 0; step < 6 && !mediaCenter?.ok; step += 1) {
              const scrolled = await evaluate<{ ok?: boolean; moved?: boolean; atBottom?: boolean }>(
                `(${FLOW_SCROLL_GALLERY_STEP_SRC})('down')`,
              ).catch(() => undefined);
              await pumpHiddenVirtualScrollFrame(target).catch(() => undefined);
              await new Promise((resolve) => setTimeout(resolve, 160));
              mediaCenter = await locateTile();
              if (mediaCenter?.ok || !scrolled?.moved || scrolled?.atBottom) break;
            }
          }
        }
        if (!mediaCenter?.ok || mediaCenter.x === undefined || mediaCenter.y === undefined) {
          return false;
        }

        const mountedTile = await readGalleryTile(mediaId).catch(() => null);
        if (mountedTile?.thumbnail) {
          gallery.thumbnail = mountedTile.thumbnail;
          recordUnambiguousAsbFp(mediaId, mountedTile.thumbnail);
        }
        const liveFp = asbFingerprint(gallery.thumbnail) ?? tileFp;

        await pumpHiddenVirtualScrollFrame(target).catch(() => undefined);
        await debuggerSendCommand(target, 'Input.dispatchMouseEvent', {
          type: 'mouseMoved', x: mediaCenter.x, y: mediaCenter.y,
        }).catch(() => undefined);
        await new Promise((resolve) => setTimeout(resolve, 260));

        const moreVert = await evaluate<{ ok?: boolean; x?: number; y?: number; openedDirectly?: boolean }>(
          `(${FLOW_FIND_TILE_MORE_BUTTON_SRC})(${JSON.stringify(mediaId)}, false, ${JSON.stringify(liveFp)})`,
        ).catch(() => undefined);
        if (!moreVert?.ok) return false;
        if (!moreVert.openedDirectly && moreVert.x !== undefined && moreVert.y !== undefined) {
          await clickAt({ x: moreVert.x, y: moreVert.y });
        }

        let addItem: { ok?: boolean; x?: number; y?: number; clickedDirectly?: boolean } | undefined;
        for (let tick = 0; tick < 8; tick += 1) {
          await new Promise((resolve) => setTimeout(resolve, tick === 0 ? 220 : 140));
          if (tick === 2) await pumpHiddenVirtualScrollFrame(target).catch(() => undefined);
          addItem = await evaluate<{ ok?: boolean; x?: number; y?: number; clickedDirectly?: boolean }>(
            `(${FLOW_FIND_ADD_TO_PROMPT_MENU_ITEM_SRC})(false)`,
          ).catch(() => undefined);
          if (addItem?.ok) break;
          if (tick === 2 && !moreVert.openedDirectly) {
            await evaluate<{ ok?: boolean }>(
              `(${FLOW_FIND_TILE_MORE_BUTTON_SRC})(${JSON.stringify(mediaId)}, true, ${JSON.stringify(liveFp)})`,
            ).catch(() => undefined);
          }
        }
        if (!addItem?.ok) {
          await dismissOverlays();
          return false;
        }
        if (!addItem.clickedDirectly && addItem.x !== undefined && addItem.y !== undefined) {
          await clickAt({ x: addItem.x, y: addItem.y });
          await new Promise((resolve) => setTimeout(resolve, 180));
          await evaluate<{ ok?: boolean }>(
            `(${FLOW_FIND_ADD_TO_PROMPT_MENU_ITEM_SRC})(true)`,
          ).catch(() => undefined);
        }

        let refreshedRpc = false;
        let lastFastApplied: string[] = [];
        for (let wait = 0; wait < 16; wait += 1) {
          if (wait === 2 || wait === 7) await pumpHiddenVirtualScrollFrame(target).catch(() => undefined);
          const onEditNow = await evaluate<boolean>(`location.pathname.includes('/edit/')`).catch(() => false);
          if (onEditNow) {
            await ensureProjectGalleryRoute();
            return false;
          }
          lastFastApplied = await readBoundReferenceIds();
          if (JSON.stringify(lastFastApplied) === expectedPrefix) {
            await dismissOverlays();
            return true;
          }
          if (lastFastApplied.includes('__unverified__') && !refreshedRpc) {
            refreshedRpc = true;
            await lookupProjectMediaViaRpc(mediaId, true);
            lastFastApplied = await readBoundReferenceIds();
            if (JSON.stringify(lastFastApplied) === expectedPrefix) {
              await dismissOverlays();
              return true;
            }
          }
          await new Promise((resolve) => setTimeout(resolve, 180));
        }

        await dismissOverlays();
        if (lastFastApplied.length > index && JSON.stringify(lastFastApplied) !== expectedPrefix) {
          for (let rem = lastFastApplied.length - 1; rem >= index; rem -= 1) {
            await evaluate<boolean>(`((slotIdx) => {
              const chips = [...document.querySelectorAll('flow-image-ingredient-chip button.chip-container, button.chip-container[aria-label="Ingredient"], button.chip-container[aria-label="Thành phần"], button.chip-container[aria-label="Thành phần tạo hình ảnh"]')]
                .filter((b) => !b.closest('.cdk-overlay-pane, .mobile-overlay, .frame-trigger') && b.getBoundingClientRect().width > 0);
              const targetChip = chips[slotIdx];
              if (!targetChip) return false;
              const cancelIcon = [...targetChip.querySelectorAll('i.google-symbols, .google-symbols')].find((i) => (i.textContent || '').trim() === 'cancel');
              const removeBtn = cancelIcon?.closest('button') || targetChip;
              removeBtn.click();
              return true;
            })(${rem})`).catch(() => false);
            await new Promise((resolve) => setTimeout(resolve, 220));
          }
        }
        return false;
      };

      if (await tryBindReferenceFromGalleryTile()) {
        continue;
      }

      const pickerRootSelector = '.cdk-overlay-pane flow-add-menu-popover-content, .mobile-overlay[aria-label="Add assets to the project"]';
      const searchSelector = 'input.search-input,input[aria-label*="Search" i],input[placeholder*="Search" i],input[placeholder*="assets" i],input[placeholder*="Tìm kiếm" i],input[type="search"],input[role="searchbox"],.search-input input';
      const resolvePickerRootJs = `
        const isExiting=e=>{
          let cur=e;
          for(let d=0;d<8&&cur&&cur!==document.body;d+=1){
            const cls=String(cur.className||'');
            if(cls.includes('exit-animation')||cls.includes('ng-animating-leave'))return true;
            const st=getComputedStyle(cur);
            if(st.pointerEvents==='none'||parseFloat(st.opacity||'1')<=0.05)return true;
            cur=cur.parentElement;
          }
          return false;
        };
        const visible=e=>{if(!e||!e.isConnected)return false;const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(e).visibility!=='hidden'&&!isExiting(e)};
        const findPickerRoot=()=>{
          const primary=[...document.querySelectorAll(${JSON.stringify(pickerRootSelector)})].filter(visible);
          if(primary.length)return primary.find(p=>!primary.some(other=>other!==p&&p.contains(other)))||primary[0];
          const panes=[...document.querySelectorAll('.cdk-overlay-pane,[role="dialog"],[role="menu"],[popover]')].filter(p=>visible(p)&&p.getBoundingClientRect().width>=240);
          const byPane=panes.find(p=>
            p.querySelector('flow-add-menu-asset-item')
            || [...p.querySelectorAll(${JSON.stringify(searchSelector)})].some(visible)
            || [...p.querySelectorAll('button')].some(b=>visible(b)&&/^(Thêm vào câu lệnh|Add to prompt)$/i.test((b.innerText||'').trim()))
          );
          if(byPane)return byPane;
          // Fallback independent of wrapper class/role: anchor on the picker's confirm button
          // ("Thêm vào câu lệnh" / "Add to prompt") or its "Tìm kiếm thành phần" input and walk
          // up to the floating overlay container that holds both the search box and thumbnail rows.
          const confirmBtn=[...document.querySelectorAll('button')].find(b=>visible(b)&&/^(Thêm vào câu lệnh|Add to prompt)$/i.test((b.innerText||'').trim()));
          const pickerInput=[...document.querySelectorAll('input')].find(i=>visible(i)&&/tìm kiếm thành phần|search ingredients|search assets/i.test((i.placeholder||'')+' '+(i.getAttribute('aria-label')||'')));
          const anchor=confirmBtn||pickerInput;
          if(!anchor)return null;
          let cur=anchor.parentElement, best=null;
          for(let d=0;d<12&&cur&&cur!==document.body;d+=1){
            const r=cur.getBoundingClientRect();
            if(r.width>=window.innerWidth*0.96&&r.height>=window.innerHeight*0.96)break;
            if(r.width>=240&&r.height>=180&&(cur.querySelectorAll('img').length>0||cur.querySelector('input'))){
              best=cur;
              if((!confirmBtn||cur.contains(confirmBtn))&&(!pickerInput||cur.contains(pickerInput))&&cur.querySelectorAll('img').length>=2)return cur;
            }
            cur=cur.parentElement;
          }
          return best;
        };
        const findPickerRows=(root)=>{
          const native=[...root.querySelectorAll('flow-add-menu-asset-item')];
          if(native.length)return native;
          return [...root.querySelectorAll('[role="option"],[role="listitem"],li,button,div[tabindex]')].filter(el=>{
            const imgs=[...el.querySelectorAll('img')];
            if(imgs.length!==1)return false;
            const r=el.getBoundingClientRect();
            return r.width>0&&r.height>0&&r.height<=140&&!el.querySelector('video');
          });
        };
      `;
      const pickerProbe = `(() => {
        ${resolvePickerRootJs}
        const root=findPickerRoot();
        if(!root)return null;
        const inputs=[...root.querySelectorAll(${JSON.stringify(searchSelector)})].filter(visible);
        const rows=findPickerRows(root).map(row=>{
          const imgs=[...row.querySelectorAll('img')];
          const urls=imgs.flatMap(i=>[i.currentSrc,i.src,i.getAttribute('data-src')]).filter(Boolean);
          const ids=[row.getAttribute('data-media-id'),...imgs.map(i=>i.getAttribute('data-media-id'))].filter(Boolean);
          return {urls,ids};
        });
        return {search:inputs.length===1,rows};
      })()`;
      type PickerState={search:boolean;rows:Array<{urls:string[];ids:string[]}>};
      const expected = JSON.stringify(mediaIds.slice(0, index + 1));
      let directCommit = false;
      let confirmClicked = false;
      let lastApplied: string[] = [];
      let lastClickMode = 'none';
      let lastConfirmState = 'init';

      // Bounded 2-attempt self-heal per reference asset: if a background-tab click
      // landed on a closing overlay or was swallowed without opening "Add to prompt"
      // or committing the chip, dismiss stale overlays, recover gallery route if needed,
      // re-open the picker, and retry once.
      for (let bindAttempt = 0; bindAttempt < 2 && !directCommit && !confirmClicked; bindAttempt += 1) {
        if (bindAttempt > 0) {
          for (let esc = 0; esc < 3; esc += 1) {
            await debuggerSendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => undefined);
            await debuggerSendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => undefined);
            await new Promise((resolve) => setTimeout(resolve, 160));
          }
          await ensureProjectGalleryRoute();
          await pumpHiddenVirtualScrollFrame(target).catch(() => undefined);
          await new Promise((resolve) => setTimeout(resolve, 240));
          if (JSON.stringify(await readBoundReferenceIds()) === expected) {
            directCommit = true;
            break;
          }
        }
        let picker=await evaluate<PickerState|null>(pickerProbe);
        // Bounded self-heal: right after a previous generation Flow can briefly keep a
        // stale overlay/tooltip open or ignore the first click while the composer re-hydrates.
        // Close stray overlays with a real Escape and reopen (max 3 opens) before failing.
        for(let openAttempt=0;openAttempt<3&&!picker;openAttempt++){
          if(openAttempt>0){
            for(let esc=0;esc<2;esc++){
              await debuggerSendCommand(target,'Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27}).catch(()=>undefined);
              await debuggerSendCommand(target,'Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27}).catch(()=>undefined);
              await new Promise(resolve=>setTimeout(resolve,180));
            }
            await new Promise(resolve=>setTimeout(resolve,600*openAttempt));
          }
          const trigger=await waitControl<{x:number;y:number}>(referenceAddExpression);
          if(!trigger)throw bridgeError('UI_NOT_READY','Flow Components add button is missing.',true);
          // Prefer a real CDP pointer click over synthetic DOM .click() so the
          // Flow page only receives trusted pointer events when the trigger has geometry.
          await clickAt(trigger);
          for(let ready=0;ready<30;ready++){
            await new Promise(resolve=>setTimeout(resolve,200));
            if(ready===2||ready===6)await pumpHiddenVirtualScrollFrame(target).catch(()=>undefined);
            picker=await evaluate<PickerState|null>(pickerProbe);
            if(picker&&(picker.rows.length||picker.search))break;
            if(ready===4&&!picker){
              await evaluate<boolean>(`(() => {
                const buttons=[...document.querySelectorAll('button.add-menu-trigger,button[aria-label="Add ingredients to the prompt box"],button[aria-label="Thêm thành phần vào ô nhập câu lệnh"]')].filter(b=>{const r=b.getBoundingClientRect();return r.width&&r.height&&!b.disabled});
                if(buttons.length!==1||location.pathname.includes('/edit/'))return false;
                const b=buttons[0];if(b.getAttribute('aria-expanded')!=='true')b.click();return true;
              })()`).catch(()=>false);
            }
          }
        }
        if(!picker)throw bridgeError('UI_NOT_READY','Flow Components picker did not mount.',true);
        const resetPickerSearchAndScroll = async () => {
          await evaluate(`(() => {
            ${resolvePickerRootJs}
            const root=findPickerRoot();
            if(!root)return;
            const inputs=[...root.querySelectorAll(${JSON.stringify(searchSelector)})].filter(x=>x instanceof HTMLInputElement&&visible(x));
            for(const input of inputs){
              if(input.value){
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'');
                input.dispatchEvent(new Event('input',{bubbles:true}));
                input.dispatchEvent(new Event('change',{bubbles:true}));
              }
            }
            const scrollers=[...root.querySelectorAll('cdk-virtual-scroll-viewport,.cdk-virtual-scroll-viewport,[class*="scroll"]'),root]
              .filter(el=>el&&el.scrollHeight>el.clientHeight+8);
            for(const scroller of scrollers)scroller.scrollTop=0;
          })()`).catch(()=>undefined);
        };
        await resetPickerSearchAndScroll();
        const sanitizeSearchQuery = (rawTitle: string): string => {
          const cleaned = rawTitle.replace(/\s+/g, ' ').trim();
          if (!cleaned || /^(?:view details|xem chi tiết|chi tiết|details|info|thông tin)$/i.test(cleaned)) return '';
          return cleaned.slice(0, 48).trim();
        };
        let matched=false, searched=false, clearedAfterSearch=false;
        let staleDetailFps: string[] = [];
        for(let attempt=0;attempt<48;attempt++){
          const onProject=await evaluate<boolean>(`location.pathname.includes('/project/'+${JSON.stringify(expectedProjectId)})&&!location.pathname.includes('/edit/')`);
          if(!onProject)throw bridgeError('PROJECT_MISMATCH','Project changed during picker selection.',false);
          // Re-check gallery DOM + Zzl0ze if a freshly generated/uploaded image had not hydrated its /asb/ fingerprint yet.
          if (!asbFingerprint(gallery.thumbnail) && attempt > 0 && attempt % 4 === 0) {
            const refreshedTile = (await readGalleryTile(mediaId).catch(() => null))
              ?? (await lookupProjectMediaViaRpc(mediaId, true));
            if (refreshedTile?.thumbnail) {
              gallery.thumbnail = refreshedTile.thumbnail;
              recordUnambiguousAsbFp(mediaId, refreshedTile.thumbnail);
            }
            if (!gallery.title && refreshedTile?.title) gallery.title = refreshedTile.title;
          }
          // Resolve the exact asset, scroll it cleanly inside the picker viewport,
          // record pre-selection stale detail preview tokens (row 0), and click ONLY
          // the outer selectable `button.asset-item` (`row.closest('button') || row`) —
          // NEVER a descendant action button inside the row (which can open /edit/).
          const selection=await evaluate<{state:'selected'|'clickPoint'|'missing'|'ambiguous';search:boolean;x?:number;y?:number;matchedFp?:string;wasActive?:boolean;priorDetailFps?:string[]}>(`((id,fp,projectId)=>{
            if(!location.pathname.includes('/project/'+projectId)||location.pathname.includes('/edit/'))return {state:'missing',search:false};
            ${resolvePickerRootJs}
            const root=findPickerRoot();
            if(!root)return {state:'missing',search:false};
            const search=[...root.querySelectorAll(${JSON.stringify(searchSelector)})].filter(visible).length===1;
            const fingerprint=u=>u?.match(/\\/asb\\/([A-Za-z0-9_-]{20,})(?:[=?&#/]|$)/)?.[1];
            const uuid=u=>(u?.match(/\\/(?:image|media)\\/([0-9a-f-]{36})(?:[/?#]|$)/i)?.[1]||u?.match(/getMediaUrlRedirect\\?name=([0-9a-f-]{36})/i)?.[1])?.toLowerCase();
            const exact=findPickerRows(root).filter(row=>{
              const imgs=[...row.querySelectorAll('img')];
              const idEls=[row,row.closest?.('button'),...row.querySelectorAll('[data-media-id],[data-asset-id],[data-id]'),...imgs].filter(Boolean);
              const ids=idEls.flatMap(e=>['data-media-id','data-asset-id','data-id'].map(k=>e.getAttribute?.(k)?.toLowerCase())).filter(Boolean);
              const bgUrls=[row,...row.querySelectorAll('.asset-thumbnail,[style*="background"]')].map(e=>getComputedStyle(e).backgroundImage||'').filter(v=>v&&v!=='none');
              const urls=[...imgs.flatMap(i=>[i.currentSrc,i.src,i.getAttribute('src'),i.getAttribute('data-src')]),...bgUrls].filter(Boolean);
              return ids.includes(id)||urls.some(u=>uuid(u)===id||(fp&&fingerprint(u)===fp));
            });
            if(exact.length>1)return {state:'ambiguous',search};
            if(exact.length!==1)return {state:'missing',search};
            const row=exact[0],thumb=row.querySelector('.asset-thumbnail,img');
            if(!row.isConnected||!thumb||!visible(thumb))return {state:'missing',search};
            row.scrollIntoView?.({block:'center',inline:'center'});
            const clickTarget=row.closest?.('button')||row;
            const wasActive=Boolean(clickTarget.classList?.contains('asset-item-active')||clickTarget.getAttribute?.('aria-selected')==='true');
            const priorDetailFps=[...root.querySelectorAll('img')]
              .filter(img=>!img.closest('flow-add-menu-asset-item'))
              .flatMap(img=>[img.currentSrc,img.src,img.getAttribute('src')])
              .map(fingerprint)
              .filter(Boolean)
              .filter((v,i,a)=>a.indexOf(v)===i);
            const rowUrls=[...row.querySelectorAll('img')].flatMap(i=>[i.currentSrc,i.src,i.getAttribute('src'),i.getAttribute('data-src')]).filter(Boolean);
            const matchedFp=rowUrls.map(fingerprint).find(Boolean);
            const rect=thumb.getBoundingClientRect();
            const rr=root.getBoundingClientRect();
            if(rect.width>8&&rect.height>8){
              const x=rect.left+rect.width/2,y=rect.top+rect.height/2;
              const inRoot=x>=rr.left+1&&x<=rr.right-1&&y>=rr.top+1&&y<=rr.bottom-1&&x>=2&&y>=2&&x<=window.innerWidth-2&&y<=window.innerHeight-2;
              const hit=inRoot?document.elementFromPoint(x,y):null;
              const hitBtn=hit?.closest?.('button')||null;
              const safeHit=Boolean(hit&&(hit===clickTarget||clickTarget.contains(hit))&&(!hitBtn||hitBtn===clickTarget));
              if(safeHit)return {state:'clickPoint',search,x,y,matchedFp,wasActive,priorDetailFps};
            }
            if(clickTarget!==row){clickTarget.click();return {state:'selected',search,matchedFp,wasActive,priorDetailFps};}
            row.click();return {state:'selected',search};
          })(${JSON.stringify(mediaId.toLowerCase())},${JSON.stringify(asbFingerprint(gallery.thumbnail))},${JSON.stringify(expectedProjectId)})`);
          if(selection.state==='ambiguous')throw bridgeError('MEDIA_FAILED','Multiple identical assets in Flow picker.',false);
          if(selection.matchedFp)recordUnambiguousAsbFp(mediaId, selection.matchedFp);
          if(selection.state==='clickPoint'&&selection.x!==undefined&&selection.y!==undefined){
            staleDetailFps = selection.wasActive ? [] : (selection.priorDetailFps ?? []);
            lastClickMode = `cdp-b${bindAttempt}`;
            await clickAt({x:selection.x,y:selection.y});
            matched=true;break;
          }
          if(selection.state==='selected'){
            staleDetailFps = selection.wasActive ? [] : (selection.priorDetailFps ?? []);
            lastClickMode = `dom-b${bindAttempt}`;
            matched=true;break;
          }
          picker=await evaluate<PickerState|null>(pickerProbe);
          const searchQuery = sanitizeSearchQuery(gallery.title);
          if(!searched&&attempt>=3&&picker?.search&&searchQuery){
            searched=await evaluate<boolean>(`((title)=>{
              ${resolvePickerRootJs}
              const root=findPickerRoot();
              if(!root)return false;
              const inputs=[...root.querySelectorAll(${JSON.stringify(searchSelector)})].filter(x=>x instanceof HTMLInputElement&&visible(x));
              if(inputs.length!==1)return false;
              const input=inputs[0];input.focus();
              Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,title);
              input.dispatchEvent(new Event('input',{bubbles:true}));
              input.dispatchEvent(new Event('change',{bubbles:true}));return true;
            })(${JSON.stringify(searchQuery)})`);
          } else if (searched && !clearedAfterSearch && ((picker && picker.rows.length === 0) || attempt >= 10)) {
            // Search query over-filtered the picker (common when Flow indexes filename rather than prompt);
            // clear filter and reset scroll to scan the full virtualized asset list.
            clearedAfterSearch = true;
            await resetPickerSearchAndScroll();
          } else if ((!searchQuery || searched) && attempt >= 4 && attempt % 3 === 1) {
            // Scroll the real vertical virtualized picker viewport (wrapping to top once bottom is reached)
            // so both older assets below and fresh assets above enter DOM.
            await evaluate(`(() => {
              ${resolvePickerRootJs}
              const root=findPickerRoot();
              if(!root)return;
              const candidates=[...root.querySelectorAll('cdk-virtual-scroll-viewport,.cdk-virtual-scroll-viewport,[class*="scroll"]'),root];
              const scroller=candidates.find(el=>el&&el.scrollHeight>el.clientHeight+8)||candidates[0];
              if(!scroller)return;
              const before=scroller.scrollTop||0;
              const step=Math.max(260,Math.floor((scroller.clientHeight||320)*0.7));
              scroller.scrollTop=before+step;
              if(scroller.scrollTop<=before&&before>0)scroller.scrollTop=0;
            })()`).catch(()=>undefined);
          }
          await new Promise(resolve=>setTimeout(resolve,280));
        }
        if(!matched)throw bridgeError('MEDIA_FAILED',`Exact Reference Media thumbnail missing from picker (id=${mediaId.slice(0,8)}, hasFp=${asbFingerprint(gallery.thumbnail)?1:0}, rows=${picker?.rows.length??0}, searched=${searched?1:0}).`,true);

        // Verified commit: Flow opens the asset picker with row 0 already active and
        // `detail-add-to-prompt-btn` ("Add to prompt" / "Thêm vào câu lệnh") already
        // enabled. Never click confirm until FLOW_FRAME_PICKER_CONFIRM_EXACT_SRC proves
        // Angular switched selection/detail preview to our exact target mediaId, or
        // direct-commit already populated the exact reference chip.
        const currentFp = asbFingerprint(gallery.thumbnail) ?? verifiedFrameFps(expectedProjectId, mediaId)[0] ?? '';
        const normalizedMediaId = mediaId.toLowerCase();
        const staleArg = JSON.stringify(staleDetailFps);
        const settleTicks = bindAttempt === 0 ? 22 : 28;
        let refreshedRpcForUnverified = false;
        let pendingReclicks = 0;
        let confirmAttempts = 0;
        let lastConfirmSettle = -10;
        let lastReadyFp = '';
        for (let settle = 0; settle < settleTicks; settle += 1) {
          if (settle === 2 || settle === 6 || settle === 12) await pumpHiddenVirtualScrollFrame(target).catch(() => undefined);
          lastApplied = await readBoundReferenceIds();
          if (JSON.stringify(lastApplied) === expected) { directCommit = true; break; }
          if (lastApplied.includes('__unverified__') && !refreshedRpcForUnverified) {
            refreshedRpcForUnverified = true;
            await lookupProjectMediaViaRpc(mediaId, true);
            lastApplied = await readBoundReferenceIds();
            if (JSON.stringify(lastApplied) === expected) { directCommit = true; break; }
          }
          const onEditNow = await evaluate<boolean>(`location.pathname.includes('/edit/')`).catch(() => false);
          if (onEditNow) {
            lastConfirmState = 'navigated-to-edit';
            break;
          }
          const confirmState = await evaluate<{
            state: 'closed' | 'no-confirm-button' | 'selection-pending' | 'ready' | 'confirmed';
            x?: number;
            y?: number;
            detailFp?: string;
          }>(
            `(${FLOW_FRAME_PICKER_CONFIRM_EXACT_SRC})(${JSON.stringify(normalizedMediaId)}, ${JSON.stringify(currentFp)}, ${JSON.stringify(expectedProjectId)}, false, ${staleArg})`,
          ).catch(() => ({ state: 'closed' as const }));
          lastConfirmState = confirmState.state;
          if (confirmState.state === 'selection-pending') {
            lastReadyFp = '';
            if (pendingReclicks < 2 && (settle === 3 || settle === 8)) {
              pendingReclicks += 1;
              await evaluate<{ state?: string }>(
                `(${FLOW_FRAME_PICKER_SELECT_EXACT_SRC})(${JSON.stringify(normalizedMediaId)}, ${JSON.stringify(currentFp)}, ${JSON.stringify(expectedProjectId)})`,
              ).catch(() => undefined);
              await pumpHiddenVirtualScrollFrame(target).catch(() => undefined);
            }
            await new Promise((resolve) => setTimeout(resolve, 200));
            continue;
          }
          if (confirmState.state === 'ready' && confirmAttempts < 3 && settle - lastConfirmSettle >= 3) {
            const reportedFp = typeof confirmState.detailFp === 'string' ? confirmState.detailFp : '';
            const freshFp = reportedFp && reportedFp !== currentFp ? reportedFp : '';
            if (freshFp) {
              if (freshFp !== lastReadyFp) {
                lastReadyFp = freshFp;
                await new Promise((resolve) => setTimeout(resolve, 200));
                continue;
              }
              recordUnambiguousAsbFp(mediaId, freshFp);
            } else if (reportedFp) {
              recordUnambiguousAsbFp(mediaId, reportedFp);
            }
            confirmAttempts += 1;
            lastConfirmSettle = settle;
            confirmClicked = true;
            // Prefer atomic DOM click inside FLOW_FRAME_PICKER_CONFIRM_EXACT_SRC so we
            // never click through to gallery tiles behind the overlay; fall back to CDP
            // pointer click only on a second attempt if Flow ignored the synthetic click.
            if (confirmAttempts === 2 && confirmState.x !== undefined && confirmState.y !== undefined) {
              await clickAt({ x: confirmState.x, y: confirmState.y }).catch(() => undefined);
            } else {
              await evaluate<{ state?: string }>(
                `(${FLOW_FRAME_PICKER_CONFIRM_EXACT_SRC})(${JSON.stringify(normalizedMediaId)}, ${JSON.stringify(currentFp)}, ${JSON.stringify(expectedProjectId)}, true, ${staleArg})`,
              ).catch(() => undefined);
            }
            if (confirmAttempts >= 2) await pumpHiddenVirtualScrollFrame(target).catch(() => undefined);
            await new Promise((resolve) => setTimeout(resolve, 250));
            continue;
          }
          if (confirmState.state === 'closed' && confirmClicked) break;
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
        // Check if confirmClicked succeeded before deciding whether to retry on bindAttempt=1.
        if (confirmClicked && !directCommit) {
          let postConfirmOk = false;
          for (let waitChip = 0; waitChip < 15; waitChip += 1) {
            if (waitChip === 2 || waitChip === 7) await pumpHiddenVirtualScrollFrame(target).catch(() => undefined);
            lastApplied = await readBoundReferenceIds();
            if (JSON.stringify(lastApplied) === expected) { postConfirmOk = true; directCommit = true; break; }
            await new Promise((resolve) => setTimeout(resolve, 200));
          }
          if (!postConfirmOk && bindAttempt === 0) {
            confirmClicked = false;
          }
        }
      }
      if (!directCommit && !confirmClicked) {
        const pickerStillOpen = Boolean(await evaluate<PickerState|null>(pickerProbe).catch(() => null));
        const appliedTag = lastApplied.map((x) => (x.startsWith('__') ? x : x.slice(0, 8))).join(',');
        throw bridgeError(
          'UI_NOT_READY',
          `Flow Add to prompt unavailable and no exact media chip was committed (ref=${index + 1}/${mediaIds.length}, applied=[${appliedTag}], pickerOpen=${pickerStillOpen ? 1 : 0}, click=${lastClickMode}, confirm=${lastConfirmState}).`,
          true,
        );
      }
      let confirmed = directCommit;
      for (let attempt = 0; attempt < 30 && !confirmed; attempt += 1) {
        if (attempt === 2 || attempt === 8) await pumpHiddenVirtualScrollFrame(target).catch(() => undefined);
        lastApplied = await readBoundReferenceIds();
        if (JSON.stringify(lastApplied) === expected) { confirmed = true; break; }
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      if (!confirmed) {
        const onEdit = await evaluate<boolean>(`location.pathname.includes('/edit/')`).catch(() => false);
        const appliedTag = lastApplied.map((x) => (x.startsWith('__') ? x : x.slice(0, 8))).join(',');
        const expectedTag = mediaIds.slice(0, index + 1).map((x) => x.slice(0, 8)).join(',');
        throw bridgeError(
          'MEDIA_FAILED',
          `Flow did not commit the exact media ID in its reference chip (ref=${index + 1}/${mediaIds.length}, applied=[${appliedTag}], expected=[${expectedTag}], onEdit=${onEdit ? 1 : 0}, confirm=${lastConfirmState}).`,
          true,
        );
      }
    }

    // Never verify while the asset picker is still visible: picker media can look
    // like a bound composer reference and produce a false-positive receipt.
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const overlays = await evaluate<number>(`[...document.querySelectorAll('.cdk-overlay-pane, .mobile-overlay[aria-label="Add assets to the project"]')].filter((pane) => {
        const rect = pane.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      }).length`).catch(() => 0);
      if (!overlays) break;
      await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
        type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
      }).catch(() => undefined);
      await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
        type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
      }).catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 180));
    }
    const applied = await readBoundReferenceIds();
    if (JSON.stringify(applied) !== JSON.stringify(mediaIds)) {
      throw bridgeError(
        'MEDIA_FAILED',
        `Flow Reference Media order mismatch (requested ${mediaIds.join(', ')}, applied ${applied.join(', ')}).`,
        true,
      );
    }
    return { ok: true, mediaIds: applied };
  } finally {
    await releaseFlowDebuggerSession(target, debuggerOwned);
  }
}

async function bindRealtimeMode(
  tab: chrome.tabs.Tab,
  mode: unknown,
): Promise<{ ok: true; value: 'IMAGE' | 'VIDEO' }> {
  const requested = mode === 'IMAGE' || mode === 'VIDEO' ? mode : null;
  if (tab.id === undefined || !requested) {
    throw bridgeError('INVALID_VALUE', 'Mode must be IMAGE or VIDEO.', false);
  }
  await ensureDesktopViewport(tab);
  const target: chrome.debugger.Debuggee = { tabId: tab.id };
  let debuggerOwned = false;
  const evaluate = async <T>(expression: string): Promise<T> => {
    const response = await debuggerSendCommand(target, 'Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    }) as { result?: { value?: T }; exceptionDetails?: { text?: string } };
    if (response.exceptionDetails) {
      throw bridgeError('UI_NOT_READY', response.exceptionDetails.text ?? 'Flow DOM evaluation failed.', true);
    }
    return response.result?.value as T;
  };
  const clickAt = (x: number, y: number) => cdpClickAt(target, x, y, randomClickHoldMs());
  const readChip = () => evaluate<string>(`(() => {
    const button = [...document.querySelectorAll('button.settings-trigger-button')].find((b) => {
      const r = b.getBoundingClientRect();
      return r.width > 8 && r.height > 8;
    });
    return button ? (button.innerText || '').replace(/\\s+/g, ' ').trim() : '';
  })()`);
  const ensureClassicComposerExposed = async () => {
    if (await readChip()) return;
    await evaluate<void>(`(() => {
      const backBtn = document.querySelector('flow-agent-panel button[aria-label="Quay lại"], flow-agent-panel button[aria-label="Back"]');
      if (backBtn && backBtn.getBoundingClientRect().width > 0) backBtn.click();
      const closeBtn = [...document.querySelectorAll('flow-agent-panel button')].find((b) =>
        /right_panel_close/i.test(b.innerText || '') || /^(đóng|close)$/i.test((b.getAttribute('aria-label') || '').trim()),
      );
      if (closeBtn && closeBtn.getBoundingClientRect().width > 0) closeBtn.click();
      const agentSwitch = [...document.querySelectorAll('button.switch, button[aria-label*="Tác nhân"], button[aria-label*="Flow Agent" i]')].find((b) =>
        (b.classList.contains('checked') || b.getAttribute('aria-checked') === 'true') && b.getBoundingClientRect().width > 0,
      );
      if (agentSwitch) agentSwitch.click();
    })()`).catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 450));
  };
  const closeOverlays = async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const count = await evaluate<number>(`document.querySelectorAll('.cdk-overlay-pane, [role="menu"][data-state="open"]').length`).catch(() => 0);
      if (!count) return;
      await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
        type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
      }).catch(() => undefined);
      await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
        type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
      }).catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 140));
    }
  };
  const modeMatches = (chip: string) => canSubmitGenerateWithComposerMode({
    kind: requested === 'VIDEO' ? 't2v' : 't2i',
    liveChipText: chip,
  });

  // Fast isolated-world check when no debugger session is already open: avoids
  // attaching chrome.debugger or calling focus/lifecycle emulation for no-op syncs.
  if (!isFlowDebuggerSessionOwned(tab.id) && typeof chrome !== 'undefined' && chrome.scripting?.executeScript) {
    const quickChip = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const button = [...document.querySelectorAll<HTMLElement>('button.settings-trigger-button')].find((b) => {
          const r = b.getBoundingClientRect();
          return r.width > 8 && r.height > 8;
        });
        return button ? (button.innerText || '').replace(/\s+/g, ' ').trim() : '';
      },
    }).then((res) => String(res?.[0]?.result ?? '')).catch(() => '');
    if (quickChip && modeMatches(quickChip)) {
      return { ok: true, value: requested };
    }
  }

  try {
    let reused = false;
    try {
      const session = await acquireFlowDebuggerSession(target);
      debuggerOwned = session.owned;
      reused = session.reused;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw bridgeError('UI_NOT_READY', `Cannot attach debugger to switch mode: ${message}`, true);
    }
    if (!reused) await ensureInputReachable(target);
    if (!reused && tab.id !== undefined) await dismissFlowOnboardingPopup(tab.id);
    await closeOverlays();
    await ensureClassicComposerExposed();

    let chip = await readChip();
    if (modeMatches(chip)) return { ok: true, value: requested };

    // Only invalidate the cached model proof when we actually need to switch mode.
    clearModelProof();

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await ensureClassicComposerExposed();
      const trigger = await evaluate<{ ok: boolean; x?: number; y?: number }>(`(() => {
        const button = [...document.querySelectorAll('button.settings-trigger-button')].find((b) => {
          const r = b.getBoundingClientRect();
          return r.width > 8 && r.height > 8;
        });
        if (!button) return { ok: false };
        button.scrollIntoView({ block: 'center', inline: 'center' });
        const r = button.getBoundingClientRect();
        return r.width > 8 && r.height > 8
          ? { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2 }
          : { ok: false };
      })()`);
      if (!trigger.ok || trigger.x === undefined || trigger.y === undefined) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        continue;
      }
      await clickAt(trigger.x, trigger.y);
      await new Promise((resolve) => setTimeout(resolve, 350));

      // Target only the actual Angular Material Mode radio group (localized EN/VI).
      const targetMode = await evaluate<{ ok: boolean; x?: number; y?: number; options?: string[] }>(`(() => {
        const group = document.querySelector('flow-toggles[aria-label="Mode"], flow-toggles[aria-label="Chế độ"]')
          || [...document.querySelectorAll('flow-toggles')].find((g) =>
            [...g.querySelectorAll('button[role="radio"]')].some((c) => /^(video|image|hình ảnh)$/i.test((c.querySelector('.toggle-text')?.textContent || '').trim())),
          );
        const controls = group ? [...group.querySelectorAll('button[role="radio"]')] : [];
        const label = (control) => (control.querySelector('.toggle-text')?.textContent || '').trim().toLowerCase();
        const wanted = controls.find((control) => label(control) === (${requested === 'VIDEO'} ? 'video' : 'image') ||
          label(control) === (${requested === 'VIDEO'} ? 'video' : 'hình ảnh'));
        if (!wanted) return { ok: false, options: controls.map(label) };
        wanted.scrollIntoView({ block: 'center', inline: 'center' });
        const r = wanted.getBoundingClientRect();
        return r.width > 8 && r.height > 8
          ? { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2 }
          : { ok: false };
      })()`);
      if (!targetMode.ok || targetMode.x === undefined || targetMode.y === undefined) {
        await closeOverlays();
        await new Promise((resolve) => setTimeout(resolve, 250));
        continue;
      }
      await clickAt(targetMode.x, targetMode.y);
      // Wait for Angular to commit the selected radio before dismissing settings.
      for (let verify = 0; verify < 12; verify += 1) {
        const checked = await evaluate<boolean>(`(() => {
          const group = document.querySelector('flow-toggles[aria-label="Mode"], flow-toggles[aria-label="Chế độ"]')
            || [...document.querySelectorAll('flow-toggles')].find((g) =>
              [...g.querySelectorAll('button[role="radio"]')].some((c) => /^(video|image|hình ảnh)$/i.test((c.querySelector('.toggle-text')?.textContent || '').trim())),
            );
          const selected = group?.querySelector('button[role="radio"][aria-checked="true"] .toggle-text');
          const value = (selected?.textContent || '').trim().toLowerCase();
          return value === (${requested === 'VIDEO'} ? 'video' : 'image') ||
            value === (${requested === 'VIDEO'} ? 'video' : 'hình ảnh');
        })()`).catch(() => false);
        chip = await readChip();
        if (checked && modeMatches(chip)) break;
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      await closeOverlays();

      // A transient chip change is not enough. Require the requested modality
      // to survive several post-close reads before returning a successful receipt.
      let stableReads = 0;
      for (let tick = 0; tick < 6; tick += 1) {
        chip = await readChip();
        stableReads = modeMatches(chip) ? stableReads + 1 : 0;
        if (stableReads >= 2) return { ok: true, value: requested };
        await new Promise((resolve) => setTimeout(resolve, 220));
      }
    }

    // A mode change can finish just after the last retry loop while Angular is
    // remounting the composer. Do not throw from a stale retry boundary when the
    // final live chip has already switched; require two consecutive final reads
    // before accepting the delayed commit.
    let finalStableReads = 0;
    for (let tick = 0; tick < 4; tick += 1) {
      chip = await readChip();
      finalStableReads = modeMatches(chip) ? finalStableReads + 1 : 0;
      if (finalStableReads >= 2) return { ok: true, value: requested };
      if (tick < 3) await new Promise((resolve) => setTimeout(resolve, 180));
    }
    throw bridgeError(
      'UI_NOT_READY',
      `Flow composer did not commit ${requested} mode (chip: ${chip || 'none'}).`,
      true,
    );
  } finally {
    await releaseFlowDebuggerSession(target, debuggerOwned);
  }
}

async function bindRealtimeDuration(
  tab: chrome.tabs.Tab,
  value: unknown,
): Promise<{ ok: true; value: number }> {
  const requested = Number(value);
  if (tab.id === undefined || !Number.isFinite(requested) || requested <= 0) {
    throw bridgeError('INVALID_VALUE', 'Duration must be a positive number of seconds.', false);
  }
  await ensureDesktopViewport(tab);
  const target: chrome.debugger.Debuggee = { tabId: tab.id };
  let debuggerOwned = false;
  const evaluate = async <T>(expression: string): Promise<T> => {
    const response = await debuggerSendCommand(target, 'Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    }) as { result?: { value?: T }; exceptionDetails?: { text?: string } };
    if (response.exceptionDetails) {
      throw bridgeError('UI_NOT_READY', response.exceptionDetails.text ?? 'Flow DOM evaluation failed.', true);
    }
    return response.result?.value as T;
  };
  const clickAt = (x: number, y: number) => cdpClickAt(target, x, y, randomClickHoldMs());
  const closeOverlays = async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const count = await evaluate<number>(`document.querySelectorAll('.cdk-overlay-pane').length`).catch(() => 0);
      if (!count) return;
      await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
        type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
      }).catch(() => undefined);
      await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
        type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
      }).catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 140));
    }
  };
  const readDuration = () => evaluate<number | null>(`(() => {
    const button = document.querySelector('button.settings-trigger-button');
    const text = (button?.innerText || '').replace(/\\s+/g, ' ').trim().toLowerCase();
    const match = text.match(/(?:^|\\s|·)(\\d+)\\s*(?:s|sec|seconds?|giây|giay)(?:\\s|$|·)/i);
    return match ? Number(match[1]) : null;
  })()`);

  // Fast isolated-world check when no debugger session is already open.
  if (!isFlowDebuggerSessionOwned(tab.id) && typeof chrome !== 'undefined' && chrome.scripting?.executeScript) {
    const quickDuration = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const button = document.querySelector<HTMLElement>('button.settings-trigger-button');
        const text = (button?.innerText || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const match = text.match(/(?:^|\s|·)(\d+)\s*(?:s|sec|seconds?|giây|giay)(?:\s|$|·)/i);
        return match ? Number(match[1]) : null;
      },
    }).then((res) => (typeof res?.[0]?.result === 'number' ? res[0].result : null)).catch(() => null);
    if (quickDuration === requested) return { ok: true, value: requested };
  }

  try {
    let reused = false;
    try {
      const session = await acquireFlowDebuggerSession(target);
      debuggerOwned = session.owned;
      reused = session.reused;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw bridgeError('UI_NOT_READY', `Cannot attach debugger to set duration: ${message}`, true);
    }
    if (!reused) await ensureInputReachable(target);
    if (!reused && tab.id !== undefined) await dismissFlowOnboardingPopup(tab.id);
    await closeOverlays();
    if (await readDuration() === requested) return { ok: true, value: requested };

    let lastAvailable: number[] = [];
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const trigger = await evaluate<{ ok: boolean; x?: number; y?: number }>(`(() => {
        const button = document.querySelector('button.settings-trigger-button');
        if (!button) return { ok: false };
        button.scrollIntoView({ block: 'center', inline: 'center' });
        const r = button.getBoundingClientRect();
        return r.width > 8 && r.height > 8
          ? { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2 }
          : { ok: false };
      })()`);
      if (!trigger.ok || trigger.x === undefined || trigger.y === undefined) {
        await new Promise((resolve) => setTimeout(resolve, 220));
        continue;
      }
      await clickAt(trigger.x, trigger.y);
      await new Promise((resolve) => setTimeout(resolve, 350));

      const sliderApplied = await evaluate<{ handled: boolean; outOfRange?: boolean; minSec?: number; maxSec?: number }>(`(() => {
        const panes = [...document.querySelectorAll('.cdk-overlay-pane')].filter((pane) => {
          const r = pane.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        const pane = panes.find((p) => p.querySelector('mat-slider input[type="range"], input[type="range"]'));
        const inp = pane?.querySelector('mat-slider input[type="range"], input[type="range"]');
        if (!pane || !inp) return { handled: false };
        const text = (pane.innerText || '').replace(/\\s+/g, ' ');
        const secMatch = text.match(/(?:Độ dài|Duration|Length)\\s*(\\d+)\\s*(?:s|sec|seconds?|giây|giay)/i);
        const currentSec = secMatch ? Number(secMatch[1]) : NaN;
        const min = Number(inp.min || 0);
        const max = Number(inp.max || 0);
        const currentVal = Number(inp.value);
        if (!Number.isFinite(currentSec) || !Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(currentVal)) {
          return { handled: false };
        }
        const minSec = currentSec - (currentVal - min);
        const maxSec = currentSec + (max - currentVal);
        const targetVal = currentVal + (${requested} - currentSec);
        if (targetVal < min || targetVal > max) {
          return { handled: true, outOfRange: true, minSec, maxSec };
        }
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        if (setter) setter.call(inp, String(targetVal));
        else inp.value = String(targetVal);
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        inp.dispatchEvent(new Event('change', { bubbles: true }));
        return { handled: true, minSec, maxSec };
      })()`);

      if (sliderApplied.handled) {
        if (sliderApplied.outOfRange) {
          await closeOverlays();
          throw bridgeError(
            'INVALID_VALUE',
            `Flow duration slider supports ${sliderApplied.minSec ?? '?'}s–${sliderApplied.maxSec ?? '?'}s, cannot set ${requested}s.`,
            false,
          );
        }
        await new Promise((resolve) => setTimeout(resolve, 400));
        await closeOverlays();
        let stableReads = 0;
        for (let tick = 0; tick < 6; tick += 1) {
          const applied = await readDuration();
          stableReads = applied === requested ? stableReads + 1 : 0;
          if (stableReads >= 2) return { ok: true, value: requested };
          await new Promise((resolve) => setTimeout(resolve, 180));
        }
        continue;
      }

      const targetDuration = await evaluate<{ ok: boolean; hasPane: boolean; x?: number; y?: number; available: number[] }>(`(() => {
        const parse = (value) => {
          const text = (value || '').replace(/\\s+/g, ' ').trim().toLowerCase();
          const match = text.match(/^(\\d+)\\s*(?:s|sec|seconds?|giây|giay)$/i);
          return match ? Number(match[1]) : null;
        };
        const panes = [...document.querySelectorAll('.cdk-overlay-pane')].filter((pane) => {
          const r = pane.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        const controls = panes.flatMap((pane) => [...pane.querySelectorAll('button[role="radio"], .mat-button-toggle-button, button')]);
        const durationControls = controls.map((control) => ({ control, seconds: parse(control.innerText || control.textContent || '') }))
          .filter((entry) => entry.seconds !== null);
        const available = [...new Set(durationControls.map((entry) => entry.seconds))];
        const wanted = durationControls.find((entry) => entry.seconds === ${requested});
        if (!wanted) return { ok: false, hasPane: panes.length > 0, available };
        const r = wanted.control.getBoundingClientRect();
        return r.width > 8 && r.height > 8
          ? { ok: true, hasPane: true, x: r.left + r.width / 2, y: r.top + r.height / 2, available }
          : { ok: false, hasPane: panes.length > 0, available };
      })()`);
      lastAvailable = targetDuration.available || [];
      if (!targetDuration.ok || targetDuration.x === undefined || targetDuration.y === undefined) {
        await closeOverlays();
        if (lastAvailable.length > 0 && !lastAvailable.includes(requested)) {
          throw bridgeError('INVALID_VALUE', `Flow does not expose ${requested}s for the selected model/mode.`, false);
        }
        if (targetDuration.hasPane && lastAvailable.length === 0) {
          throw bridgeError('NO_UI_COUNTERPART', 'Flow duration control is not available for the selected model/mode.', false);
        }
        await new Promise((resolve) => setTimeout(resolve, 220));
        continue;
      }
      await clickAt(targetDuration.x, targetDuration.y);
      await new Promise((resolve) => setTimeout(resolve, 450));
      await closeOverlays();

      let stableReads = 0;
      for (let tick = 0; tick < 6; tick += 1) {
        const applied = await readDuration();
        stableReads = applied === requested ? stableReads + 1 : 0;
        if (stableReads >= 2) return { ok: true, value: requested };
        await new Promise((resolve) => setTimeout(resolve, 180));
      }
    }
    const applied = await readDuration();
    throw bridgeError('UI_NOT_READY', `Flow duration did not commit ${requested}s (read back ${applied ?? 'none'}).`, true);
  } finally {
    await releaseFlowDebuggerSession(target, debuggerOwned);
  }
}

async function bindRealtimeAspectRatio(
  tab: chrome.tabs.Tab,
  value: unknown,
): Promise<{ ok: true; value: string }> {
  const requested = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (tab.id === undefined || !/^\d{1,2}:\d{1,2}$/.test(requested)) {
    throw bridgeError('INVALID_VALUE', 'Aspect ratio must use NN:NN format.', false);
  }
  await ensureDesktopViewport(tab);
  const target: chrome.debugger.Debuggee = { tabId: tab.id };
  let debuggerOwned = false;
  const evaluate = async <T>(expression: string): Promise<T> => {
    const response = await debuggerSendCommand(target, 'Runtime.evaluate', {
      expression,
      returnByValue: true,
    }) as { result?: { value?: T }; exceptionDetails?: { text?: string } };
    if (response.exceptionDetails) {
      throw bridgeError('UI_NOT_READY', response.exceptionDetails.text ?? 'Flow aspectRatio read failed.', true);
    }
    return response.result?.value as T;
  };
  const clickAt = (x: number, y: number) => cdpClickAt(target, x, y, randomClickHoldMs());
  const closeOverlays = async () => {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const count = await evaluate<number>(
        `[...document.querySelectorAll('.cdk-overlay-pane, [role="menu"][data-state="open"]')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2; }).length`,
      ).catch(() => 0);
      if (!count) break;
      await debuggerSendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => undefined);
      await debuggerSendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  };
  const readChipRatio = () => evaluate<string | null>(`(() => {
    const allBtns = [...document.querySelectorAll('button.settings-trigger-button')];
    const button = allBtns.find((b) => { const r = b.getBoundingClientRect(); return r.width > 8 && r.height > 8; }) || allBtns[0];
    if (!button) return null;
    const icon = [...button.querySelectorAll('i.google-symbols, .google-symbols, mat-icon')]
      .map((el) => (el.textContent || '').trim().toLowerCase())
      .find((t) => /^crop_(?:\\d+_\\d+|square|landscape|portrait|free)$/.test(t));
    if (icon === 'crop_16_9') return '16:9';
    if (icon === 'crop_9_16') return '9:16';
    if (icon === 'crop_square') return '1:1';
    if (icon && /^crop_\\d+_\\d+$/.test(icon)) return icon.replace(/^crop_/, '').replace('_', ':');
    const text = (button.innerText || '').replace(/\\s+/g, ' ').trim();
    const match = text.match(/\\b(\\d{1,2}:\\d{1,2})\\b/);
    return match ? match[1] : null;
  })()`);
  const readNestedTriggerRatio = () => evaluate<string | null>(`(() => {
    const norm = (s) => (s || '').normalize('NFC').replace(/\\s+/g, ' ').trim();
    const isRatioTrigger = (el) => {
      const popup = el.getAttribute('aria-haspopup');
      if (!popup || popup === 'false') return false;
      const aria = norm(el.getAttribute('aria-label'));
      const title = norm(el.getAttribute('title'));
      const text = norm(el.innerText || el.textContent);
      if (/t[ỷỉ]\\s*lệ(?:\\s*khung\\s*hình)?|aspect\\s*ratio/i.test(aria + ' ' + title)) return true;
      if (/banana|veo|omni|imagen|mô hình|model/i.test(aria + ' ' + text)) return false;
      const hasCropIcon = [...el.querySelectorAll('i.google-symbols, .google-symbols, mat-icon')]
        .some((i) => /^crop_/.test(norm(i.textContent).toLowerCase()));
      return hasCropIcon || /(?:^|[^\\d])(\\d{1,2}:\\d{1,2})(?!\\d)/.test(text);
    };
    const triggers = [...document.querySelectorAll('.cdk-overlay-pane [aria-haspopup], [role="menu"][data-state="open"] [aria-haspopup]')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 8 && r.height > 8 && isRatioTrigger(el);
      });
    for (const el of triggers) {
      const aria = norm(el.getAttribute('aria-label')).match(/(?:^|[^\\d])(\\d{1,2}:\\d{1,2})(?!\\d)/)?.[1];
      if (aria) return aria;
      const txt = norm(el.innerText || el.textContent).match(/(?:^|[^\\d])(\\d{1,2}:\\d{1,2})(?!\\d)/)?.[1];
      if (txt) return txt;
    }
    return null;
  })()`).catch(() => null);

  let lastStage = 'init';
  let lastChip: string | null = null;
  let lastTrigger: string | null = null;

  try {
    let reused = false;
    try {
      const session = await acquireFlowDebuggerSession(target);
      debuggerOwned = session.owned;
      reused = session.reused;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw bridgeError('UI_NOT_READY', `Cannot attach debugger to set aspectRatio: ${message}`, true);
    }
    if (!reused) await ensureInputReachable(target);
    if (!reused && tab.id !== undefined) await dismissFlowOnboardingPopup(tab.id);
    await closeOverlays();
    lastChip = await readChipRatio();
    if (lastChip === requested) return { ok: true, value: requested };

    for (let attempt = 0; attempt < 3; attempt += 1) {
      let trigger: { ok: boolean; x?: number; y?: number } = { ok: false };
      for (let waitBtn = 0; waitBtn < 10; waitBtn += 1) {
        trigger = await evaluate<{ ok: boolean; x?: number; y?: number }>(`(() => {
          const allBtns = [...document.querySelectorAll('button.settings-trigger-button')];
          const button = allBtns.find((b) => { const br = b.getBoundingClientRect(); return br.width > 8 && br.height > 8; }) || allBtns[0];
          if (!button) return { ok: false };
          button.scrollIntoView({ block: 'center', inline: 'center' });
          const r = button.getBoundingClientRect();
          return r.width > 8 && r.height > 8 ? { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2 } : { ok: false };
        })()`);
        if (trigger.ok && trigger.x !== undefined && trigger.y !== undefined) break;
        await pumpHiddenVirtualScrollFrame(target).catch(() => undefined);
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      if (!trigger.ok || trigger.x === undefined || trigger.y === undefined) {
        lastStage = 'settings-trigger-missing';
        await new Promise((resolve) => setTimeout(resolve, 220));
        continue;
      }
      await clickAt(trigger.x, trigger.y);

      type InspectResult = {
        kind: 'nested' | 'legacy' | 'already' | 'missing' | 'no_counterpart';
        x?: number;
        y?: number;
        current?: string | null;
      };
      let inspect: InspectResult = { kind: 'missing' };
      for (let waitMenu = 0; waitMenu < 8; waitMenu += 1) {
        await new Promise((resolve) => setTimeout(resolve, waitMenu === 0 ? 280 : 160));
        if (waitMenu === 2) await pumpHiddenVirtualScrollFrame(target).catch(() => undefined);
        inspect = await evaluate<InspectResult>(`((req) => {
          const norm = (s) => (s || '').normalize('NFC').replace(/\\s+/g, ' ').trim();
          const panes = [...document.querySelectorAll('.cdk-overlay-pane, [role="menu"][data-state="open"]')].filter((p) => {
            if (String(p.className || '').includes('exit-animation')) return false;
            const r = p.getBoundingClientRect();
            return r.width > 8 && r.height > 8;
          });
          const menu = panes.find((p) => /video|hình ảnh|image|nano banana|omni|veo|tỷ lệ|aspect|ngang|dọc|landscape|portrait/i.test(norm(p.innerText)));
          if (!menu) return { kind: 'missing' };

          const nested = [...menu.querySelectorAll('[aria-haspopup]')].find((el) => {
            const popup = el.getAttribute('aria-haspopup');
            if (!popup || popup === 'false') return false;
            const aria = norm(el.getAttribute('aria-label'));
            const title = norm(el.getAttribute('title'));
            const text = norm(el.innerText || el.textContent);
            if (/t[ỷỉ]\\s*lệ(?:\\s*khung\\s*hình)?|aspect\\s*ratio/i.test(aria + ' ' + title)) return true;
            if (/banana|veo|omni|imagen|mô hình|model/i.test(aria + ' ' + text)) return false;
            const hasCropIcon = [...el.querySelectorAll('i.google-symbols, .google-symbols, mat-icon')]
              .some((i) => /^crop_/.test(norm(i.textContent).toLowerCase()));
            return hasCropIcon || /(?:^|[^\\d])(\\d{1,2}:\\d{1,2})(?!\\d)/.test(text);
          });
          if (nested) {
            const ariaRatio = norm(nested.getAttribute('aria-label')).match(/(?:^|[^\\d])(\\d{1,2}:\\d{1,2})(?!\\d)/)?.[1];
            const textRatio = norm(nested.innerText || nested.textContent).match(/(?:^|[^\\d])(\\d{1,2}:\\d{1,2})(?!\\d)/)?.[1];
            const current = ariaRatio || textRatio || null;
            if (current === req) return { kind: 'already', current };
            nested.scrollIntoView({ block: 'center', inline: 'center' });
            const r = nested.getBoundingClientRect();
            return r.width > 8 && r.height > 8 ? { kind: 'nested', x: r.left + r.width / 2, y: r.top + r.height / 2, current } : { kind: 'missing', current };
          }

          const isChecked = (el) => {
            const cls = String(el.className || '').toLowerCase();
            return el.getAttribute('aria-checked') === 'true'
              || el.getAttribute('aria-pressed') === 'true'
              || cls.includes('mat-button-toggle-checked')
              || cls.includes('selected')
              || cls.includes('active')
              || Boolean(el.closest('.mat-button-toggle-checked'));
          };
          const btns = [...menu.querySelectorAll('button.mat-button-toggle-button, [role="radio"], button')].filter((b) => {
            const popup = b.getAttribute('aria-haspopup');
            return (!popup || popup === 'false') && b.getBoundingClientRect().width > 8 && b.getBoundingClientRect().height > 8;
          });
          const ratioOfBtn = (b) => {
            const icon = [...b.querySelectorAll('i.google-symbols, .google-symbols, mat-icon')]
              .map((i) => norm(i.textContent).toLowerCase())
              .find((t) => /^crop_/.test(t));
            if (icon === 'crop_16_9' || icon === 'crop_landscape') return '16:9';
            if (icon === 'crop_9_16' || icon === 'crop_portrait') return '9:16';
            if (icon === 'crop_square') return '1:1';
            if (icon && /^crop_\\d+_\\d+$/.test(icon)) return icon.replace(/^crop_/, '').replace('_', ':');
            const txt = norm(b.innerText).toLowerCase();
            const m = txt.match(/\\b(\\d{1,2}:\\d{1,2})\\b/);
            if (m) return m[1];
            if (/\\b(?:ngang|landscape)\\b/.test(txt)) return '16:9';
            if (/\\b(?:dọc|doc|portrait)\\b/.test(txt)) return '9:16';
            return null;
          };
          const ratioBtns = btns.map((b) => ({ b, ratio: ratioOfBtn(b) })).filter((entry) => Boolean(entry.ratio));
          if (!ratioBtns.length) return { kind: 'no_counterpart' };
          const match = ratioBtns.find((entry) => entry.ratio === req);
          if (!match) return { kind: 'missing' };
          if (isChecked(match.b)) return { kind: 'already', current: match.ratio };
          match.b.scrollIntoView({ block: 'center', inline: 'center' });
          const r = match.b.getBoundingClientRect();
          return { kind: 'legacy', x: r.left + r.width / 2, y: r.top + r.height / 2 };
        })(${JSON.stringify(requested)})`);
        if (inspect.kind !== 'missing') break;
      }

      lastStage = `inspect:${inspect.kind}`;
      if (inspect.current) lastTrigger = inspect.current;

      if (inspect.kind === 'already') {
        await closeOverlays();
        return { ok: true, value: requested };
      }
      if (inspect.kind === 'no_counterpart') {
        await closeOverlays();
        throw bridgeError('NO_UI_COUNTERPART', `Flow aspectRatio control "${requested}" not found.`, false);
      }
      if (inspect.kind === 'missing' || inspect.x === undefined || inspect.y === undefined) {
        await closeOverlays();
        await new Promise((resolve) => setTimeout(resolve, 220));
        continue;
      }

      if (inspect.kind === 'nested') {
        await clickAt(inspect.x, inspect.y);
        type NestedItemProbe = {
          ok: boolean;
          notFound?: boolean;
          hitOk?: boolean;
          domClicked?: boolean;
          x?: number;
          y?: number;
        };
        let itemPos: NestedItemProbe = { ok: false };
        for (let wait = 0; wait < 14; wait += 1) {
          await new Promise((resolve) => setTimeout(resolve, 120));
          if (wait === 2 || wait === 6) await pumpHiddenVirtualScrollFrame(target).catch(() => undefined);
          itemPos = await evaluate<NestedItemProbe>(`((req) => {
            const norm = (s) => (s || '').normalize('NFC').replace(/\\s+/g, ' ').trim();
            const valOf = (it) => {
              const label = it.querySelector('.label');
              const t = norm(label?.textContent || it.innerText || it.textContent);
              const ratioMatch = t.match(/(?:^|[^\\d])(\\d{1,2}:\\d{1,2})(?!\\d)/);
              if (ratioMatch) return ratioMatch[1];
              const icon = [...it.querySelectorAll('i.google-symbols, .google-symbols, mat-icon')]
                .map((i) => norm(i.textContent).toLowerCase())
                .find((c) => /^crop_/.test(c));
              if (icon === 'crop_16_9') return '16:9';
              if (icon === 'crop_9_16') return '9:16';
              if (icon === 'crop_square') return '1:1';
              if (icon && /^crop_\\d+_\\d+$/.test(icon)) return icon.replace(/^crop_/, '').replace('_', ':');
              return null;
            };
            const panels = [...document.querySelectorAll('.aspect-ratio-menu-panel, [role="menu"]')]
              .filter((p) => !String(p.className || '').includes('exit-animation') && p.getBoundingClientRect().width > 8);
            let activePanel = null;
            let items = [];
            for (const p of panels.reverse()) {
              const candidates = [...p.querySelectorAll('[role="menuitemradio"], [role="menuitem"], [role="option"]')]
                .filter((it) => Boolean(valOf(it)));
              if (candidates.length > 0) {
                activePanel = p;
                items = candidates;
                break;
              }
            }
            if (!items.length || !activePanel) return { ok: false };
            const found = items.find((it) => valOf(it) === req);
            if (!found) return { ok: false, notFound: true };
            // 9:16 is the 10th of 14 items in .aspect-ratio-menu-panel; scroll it into
            // the visible menu container before measuring coordinates for CDP click.
            found.scrollIntoView({ block: 'center', inline: 'center' });
            const r = found.getBoundingClientRect();
            const pr = activePanel.getBoundingClientRect();
            if (r.width <= 8 || r.height <= 8) return { ok: false };
            const x = Math.round(r.left + r.width / 2);
            const y = Math.round(r.top + r.height / 2);
            const inViewport = x >= 2 && y >= 2 && x <= window.innerWidth - 2 && y <= window.innerHeight - 2;
            const inPanel = y >= pr.top + 1 && y <= pr.bottom - 1 && x >= pr.left + 1 && x <= pr.right - 1;
            const hit = inViewport ? document.elementFromPoint(x, y) : null;
            const hitOk = Boolean(inViewport && inPanel && hit && (hit === found || found.contains(hit)));
            return { ok: true, hitOk, x, y };
          })(${JSON.stringify(requested)})`);
          if (itemPos.ok || itemPos.notFound) break;
          // If the first CDP click on the nested trigger was swallowed in a background tab,
          // re-trigger the unexpanded nested menu button once.
          if (wait === 5 && !itemPos.ok) {
            await evaluate<void>(`(() => {
              const norm = (s) => (s || '').normalize('NFC').replace(/\\s+/g, ' ').trim();
              const trigger = [...document.querySelectorAll('.cdk-overlay-pane [aria-haspopup]')].find((el) => {
                const popup = el.getAttribute('aria-haspopup');
                if (!popup || popup === 'false') return false;
                return /t[ỷỉ]\\s*lệ(?:\\s*khung\\s*hình)?|aspect\\s*ratio/i.test(norm(el.getAttribute('aria-label')) + ' ' + norm(el.getAttribute('title')));
              });
              if (trigger && trigger.getAttribute('aria-expanded') !== 'true') trigger.click();
            })()`).catch(() => undefined);
          }
        }
        if (itemPos.notFound) {
          await closeOverlays();
          throw bridgeError('INVALID_VALUE', `Flow aspectRatio control "${requested}" not found.`, false);
        }
        if (!itemPos.ok || itemPos.x === undefined || itemPos.y === undefined) {
          lastStage = 'nested-submenu-missing';
          await closeOverlays();
          continue;
        }
        if (itemPos.hitOk) {
          lastStage = 'nested-cdp-click';
          await clickAt(itemPos.x, itemPos.y);
        } else {
          // If the menu item remains clipped outside the visible scroll/viewport box,
          // click the exact menuitemradio directly and still verify commit fail-closed below.
          lastStage = 'nested-dom-click';
          await evaluate<boolean>(`((req) => {
            const norm = (s) => (s || '').normalize('NFC').replace(/\\s+/g, ' ').trim();
            const valOf = (it) => {
              const label = it.querySelector('.label');
              const t = norm(label?.textContent || it.innerText || it.textContent);
              return t.match(/(?:^|[^\\d])(\\d{1,2}:\\d{1,2})(?!\\d)/)?.[1] ?? null;
            };
            const panels = [...document.querySelectorAll('.aspect-ratio-menu-panel, [role="menu"]')]
              .filter((p) => !String(p.className || '').includes('exit-animation') && p.getBoundingClientRect().width > 8);
            for (const p of panels.reverse()) {
              const found = [...p.querySelectorAll('[role="menuitemradio"], [role="menuitem"], [role="option"]')].find((it) => valOf(it) === req);
              if (found) {
                found.scrollIntoView({ block: 'center', inline: 'center' });
                found.click();
                return true;
              }
            }
            return false;
          })(${JSON.stringify(requested)})`).catch(() => false);
        }

        // Poll for Angular commit before dismissing overlays (matches content-script timing).
        let committed = false;
        for (let tick = 0; tick < 8; tick += 1) {
          await new Promise((resolve) => setTimeout(resolve, 160));
          if (tick === 2) await pumpHiddenVirtualScrollFrame(target).catch(() => undefined);
          const fromTrigger = await readNestedTriggerRatio();
          const fromChip = await readChipRatio();
          if (fromTrigger) lastTrigger = fromTrigger;
          if (fromChip) lastChip = fromChip;
          const triggerConflicts = Boolean(fromTrigger && fromTrigger !== requested);
          const chipConflicts = Boolean(fromChip && fromChip !== requested);
          if (!triggerConflicts && !chipConflicts && (fromTrigger === requested || fromChip === requested)) {
            committed = true;
            break;
          }
        }
        await closeOverlays();
        if (committed) return { ok: true, value: requested };
        for (let tick = 0; tick < 4; tick += 1) {
          lastChip = await readChipRatio();
          if (lastChip === requested) return { ok: true, value: requested };
          await new Promise((resolve) => setTimeout(resolve, 180));
        }
        continue;
      }

      // Legacy toggle button click via CDP
      lastStage = 'legacy-cdp-click';
      await clickAt(inspect.x, inspect.y);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await closeOverlays();
      for (let tick = 0; tick < 5; tick += 1) {
        lastChip = await readChipRatio();
        if (lastChip === requested) return { ok: true, value: requested };
        await new Promise((resolve) => setTimeout(resolve, 180));
      }
    }
    throw bridgeError(
      'UI_NOT_READY',
      `Flow aspectRatio did not commit ${requested} (stage=${lastStage}, chip=${lastChip ?? 'none'}, trigger=${lastTrigger ?? 'none'}).`,
      true,
    );
  } finally {
    await releaseFlowDebuggerSession(target, debuggerOwned);
  }
}

async function bindRealtimeBatch(
  tab: chrome.tabs.Tab,
  value: unknown,
): Promise<{ ok: true; value: string }> {
  const requested = String(value ?? '').replace(/^x/i, '').trim();
  if (tab.id === undefined || !/^[1-4]$/.test(requested)) {
    throw bridgeError('INVALID_VALUE', 'Batch must be 1, 2, 3, or 4.', false);
  }
  await ensureDesktopViewport(tab);
  const target: chrome.debugger.Debuggee = { tabId: tab.id };
  let debuggerOwned = false;
  const evaluate = async <T>(expression: string): Promise<T> => {
    const response = await debuggerSendCommand(target, 'Runtime.evaluate', {
      expression,
      returnByValue: true,
    }) as { result?: { value?: T }; exceptionDetails?: { text?: string } };
    if (response.exceptionDetails) {
      throw bridgeError('UI_NOT_READY', response.exceptionDetails.text ?? 'Flow batch read failed.', true);
    }
    return response.result?.value as T;
  };
  const clickAt = (x: number, y: number) => cdpClickAt(target, x, y, randomClickHoldMs());
  const closeOverlays = async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const count = await evaluate<number>(`document.querySelectorAll('.cdk-overlay-pane').length`).catch(() => 0);
      if (!count) break;
      await debuggerSendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => undefined);
      await debuggerSendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 140));
    }
  };
  const readChipBatch = () => evaluate<string | null>(`(() => {
    const button = document.querySelector('button.settings-trigger-button');
    const text = (button?.innerText || '').replace(/\\s+/g, ' ').trim();
    return text.match(/x([1-4])/i)?.[1] ?? null;
  })()`);

  try {
    let reused = false;
    try {
      const session = await acquireFlowDebuggerSession(target);
      debuggerOwned = session.owned;
      reused = session.reused;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw bridgeError('UI_NOT_READY', `Cannot attach debugger to set batch: ${message}`, true);
    }
    if (!reused) await ensureInputReachable(target);
    if (!reused && tab.id !== undefined) await dismissFlowOnboardingPopup(tab.id);
    await closeOverlays();
    if (await readChipBatch() === requested) return { ok: true, value: requested };

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const trigger = await evaluate<{ ok: boolean; x?: number; y?: number }>(`(() => {
        const button = document.querySelector('button.settings-trigger-button');
        if (!button) return { ok: false };
        button.scrollIntoView({ block: 'center', inline: 'center' });
        const r = button.getBoundingClientRect();
        return r.width > 8 && r.height > 8 ? { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2 } : { ok: false };
      })()`);
      if (!trigger.ok || trigger.x === undefined || trigger.y === undefined) {
        await new Promise((resolve) => setTimeout(resolve, 220));
        continue;
      }
      await clickAt(trigger.x, trigger.y);
      await new Promise((resolve) => setTimeout(resolve, 350));

      const targetBtn = await evaluate<{ kind: 'click' | 'already' | 'missing' | 'no_counterpart'; x?: number; y?: number }>(`((req) => {
        const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim().toLowerCase();
        const panes = [...document.querySelectorAll('.cdk-overlay-pane')].filter((p) => p.getBoundingClientRect().width > 8);
        const btns = panes.flatMap((p) => [...p.querySelectorAll('button.mat-button-toggle-button, [role="radio"], button')])
          .filter((b) => b.getBoundingClientRect().width > 8 && b.getBoundingClientRect().height > 8);
        const batchBtns = btns.filter((b) => /^x[1-4]$/.test(norm(b.innerText)));
        if (!batchBtns.length) return { kind: 'no_counterpart' };
        const match = batchBtns.find((b) => norm(b.innerText) === 'x' + req);
        if (!match) return { kind: 'missing' };
        const checked = match.getAttribute('aria-pressed') === 'true'
          || match.getAttribute('aria-checked') === 'true'
          || match.classList.contains('mat-button-toggle-checked')
          || Boolean(match.closest('.mat-button-toggle-checked'));
        if (checked) return { kind: 'already' };
        const r = match.getBoundingClientRect();
        return { kind: 'click', x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })(${JSON.stringify(requested)})`);

      if (targetBtn.kind === 'already') {
        await closeOverlays();
        return { ok: true, value: requested };
      }
      if (targetBtn.kind === 'no_counterpart') {
        await closeOverlays();
        throw bridgeError('NO_UI_COUNTERPART', `Flow batch control "x${requested}" not found.`, false);
      }
      if (targetBtn.kind !== 'click' || targetBtn.x === undefined || targetBtn.y === undefined) {
        await closeOverlays();
        continue;
      }
      await clickAt(targetBtn.x, targetBtn.y);
      await new Promise((resolve) => setTimeout(resolve, 260));
      const confirmed = await evaluate<boolean>(`((req) => {
        const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim().toLowerCase();
        const panes = [...document.querySelectorAll('.cdk-overlay-pane')].filter((p) => p.getBoundingClientRect().width > 8);
        const match = panes.flatMap((p) => [...p.querySelectorAll('button.mat-button-toggle-button, [role="radio"], button')])
          .find((b) => norm(b.innerText) === 'x' + req);
        if (!match) return false;
        return match.getAttribute('aria-pressed') === 'true'
          || match.getAttribute('aria-checked') === 'true'
          || match.classList.contains('mat-button-toggle-checked')
          || Boolean(match.closest('.mat-button-toggle-checked'));
      })(${JSON.stringify(requested)})`).catch(() => false);
      await closeOverlays();
      if (confirmed || await readChipBatch() === requested) return { ok: true, value: requested };
    }
    throw bridgeError('UI_NOT_READY', `Flow batch did not commit x${requested}.`, true);
  } finally {
    await releaseFlowDebuggerSession(target, debuggerOwned);
  }
}

async function bindRealtimeModelCached(
  tab: chrome.tabs.Tab,
  modelLabel: string,
  opts: { kind?: string } = {},
): Promise<{ ok: true; model: string }> {
  // Skip a Settings round-trip when this exact model was proven on this tab and
  // URL moments ago (preflight -> pre-submit check). Mode switches clear it.
  const requested = modelLabel.trim();
  const urlOf = async () => (tab.id === undefined ? '' : ((await chrome.tabs.get(tab.id).catch(() => undefined))?.url ?? ''));
  if (tab.id !== undefined && requested && hasFreshModelProof(tab.id, requested, await urlOf())) {
    return { ok: true, model: requested };
  }
  const result = await bindRealtimeModel(tab, modelLabel, opts);
  if (tab.id !== undefined) rememberModelProof({ tabId: tab.id, model: requested, url: await urlOf(), at: Date.now() });
  return result;
}

async function bindRealtimeModel(
  tab: chrome.tabs.Tab,
  modelLabel: string,
  opts: { kind?: string } = {},
): Promise<{ ok: true; model: string; substituted?: boolean }> {
  const requested = modelLabel.trim();
  if (tab.id === undefined || !requested) {
    throw bridgeError('INVALID_VALUE', 'Model requires an exact label.', false);
  }
  await ensureDesktopViewport(tab);
  const target: chrome.debugger.Debuggee = { tabId: tab.id };
  let debuggerOwned = false;
  const evaluate = async <T>(expression: string): Promise<T> => {
    const response = await debuggerSendCommand(target, 'Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    }) as { result?: { value?: T }; exceptionDetails?: { text?: string } };
    if (response.exceptionDetails) {
      throw bridgeError('UI_NOT_READY', response.exceptionDetails.text ?? 'Flow DOM evaluation failed.', true);
    }
    return response.result?.value as T;
  };
  const clickAt = (x: number, y: number) => cdpClickAt(target, x, y, randomClickHoldMs());
  const chipText = () => evaluate<string>(`(() => {
    const clean = (value) => (value || '')
      .replace(/arrow_drop_down/gi, ' ')
      .replace(/volume_up/gi, ' ')
      .replace(/\\s+/g, ' ')
      .trim();
    // Model identity is authoritative only on the parent Settings pane. A model
    // submenu lists every option at once, so distinguish the two by the number of
    // model entries: the Settings pane exposes exactly ONE model trigger
    // (aria-haspopup=menu), while the submenu shows many selectable options.
    // NOTE: Flow's Settings pane no longer always renders a standalone
    // "Hình ảnh/Video" mode button (the composer modality now comes from aspect
    // ratio / resolution / duration chips), so requiring a mode button here made
    // chipText() silently return '' and every model switch fail with "chip: none".
    const panes = [...document.querySelectorAll('.cdk-overlay-pane, [role="menu"][data-state="open"]')];
    const settingsPane = panes.find((root) => {
      const buttons = [...root.querySelectorAll('button')];
      const modelButtons = buttons.filter((button) => button.getAttribute('aria-haspopup') === 'menu'
        && /banana|veo|omni|imagen/i.test(clean(button.innerText)));
      // Exactly one model trigger => a Settings pane, not the model submenu.
      if (modelButtons.length !== 1) return false;
      // Guard against misreading the open model submenu, which lists options as
      // plain menuitems rather than a single aria-haspopup trigger.
      const optionCount = [...root.querySelectorAll('[role="menuitem"], [role="option"]')]
        .map((el) => clean(el.innerText))
        .filter((text) => /banana|veo|omni|imagen/i.test(text)).length;
      return optionCount < 2;
    });
    const btn = settingsPane && [...settingsPane.querySelectorAll('button')]
      .find((button) => button.getAttribute('aria-haspopup') === 'menu'
        && /banana|veo|omni|imagen/i.test(clean(button.innerText)));
    return btn ? clean(btn.innerText) : '';
  })()`);
  const closeModelMenu = async () => {
    // Flow can leave stacked overlays behind after media-picker / upload / consent
    // interactions. Four Escapes were not enough in live UI and caused the next
    // Settings click to hit a backdrop while chipText() returned empty. Drain all
    // visible overlays before attempting a model switch.
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const count = await evaluate<number>(`[...document.querySelectorAll('.cdk-overlay-pane, [role="menu"][data-state="open"]')].filter((x)=>{const r=x.getBoundingClientRect();return r.width>2&&r.height>2}).length`).catch(() => 0);
      if (!count) break;
      await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
        type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
      }).catch(() => undefined);
      await debuggerSendCommand(target, 'Input.dispatchKeyEvent', {
        type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
      }).catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 160));
    }
  };
  const listModelOptions = () => evaluate<Array<{ text: string; x: number; y: number }>>(`(() => {
    const clean = (value) => (value || '')
      .replace(/arrow_drop_down/gi, ' ')
      .replace(/volume_up/gi, ' ')
      .replace(/\\s+/g, ' ')
      .trim();
    const panes = [...document.querySelectorAll('.cdk-overlay-pane, [role="menu"][data-state="open"], [role="listbox"]')];
    const modelPane = panes.find((root) => {
      const texts = [...root.querySelectorAll('[role="menuitem"], [role="option"], button')].map((el) => clean(el.innerText));
      return texts.filter((text) => /banana|veo|omni|imagen/i.test(text)).length >= 2
        && !texts.some((text) => /^x[1-4]$/i.test(text));
    });
    const nodes = modelPane ? [...modelPane.querySelectorAll('[role="menuitem"], [role="option"], button')] : [];
    return nodes
      .filter((el) => !el.hasAttribute('disabled') && el.getAttribute('aria-disabled') !== 'true')
      .map((el) => {
        const r = el.getBoundingClientRect();
        return {
          text: clean(el.innerText),
          x: r.left + r.width / 2,
          y: r.top + r.height / 2,
          w: r.width,
          h: r.height,
        };
      })
      .filter((o) => o.w > 8 && o.h > 8 && o.text && /banana|veo|omni|imagen/i.test(o.text) && !/\b(?:upgrade|nâng cấp)\b/i.test(o.text));
  })()`);
  try {
    let reused = false;
    try {
      const session = await acquireFlowDebuggerSession(target);
      debuggerOwned = session.owned;
      reused = session.reused;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw bridgeError('UI_NOT_READY', `Cannot attach debugger to switch model: ${message}`, true);
    }
    // Model changes are realtime Studio sync. Keep Google Flow fully in the
    // background; never activate/foreground its tab just to mirror a combobox.
    if (!reused) await ensureInputReachable(target);
    if (!reused && tab.id !== undefined) await dismissFlowOnboardingPopup(tab.id);
    // The Extend/Edit flow navigates the Flow tab to /edit/<mediaId> via
    // bindRealtimeVideoInput right before submit. If that navigation is still in
    // flight, document.readyState is not 'complete' and button.settings-trigger-button
    // has not mounted yet, so every switch attempt opened nothing and the function
    // failed with "chip: none". Wait for the page to settle AND the Settings trigger
    // to exist before touching overlays.
    {
      let triggerReady = false;
      for (let wait = 0; wait < 40; wait += 1) {
        triggerReady = Boolean(await evaluate<boolean>(
          `(() => {
            if (!(document.readyState === 'complete')) return false;
            const visible = () => [...document.querySelectorAll('button.settings-trigger-button')].some((b) => { const r = b.getBoundingClientRect(); return r.width > 8 && r.height > 8; });
            if (visible()) return true;
            const backBtn = document.querySelector('flow-agent-panel button[aria-label="Quay lại"], flow-agent-panel button[aria-label="Back"]');
            if (backBtn && backBtn.getBoundingClientRect().width > 0) backBtn.click();
            const closeBtn = [...document.querySelectorAll('flow-agent-panel button')].find((b) => /right_panel_close/i.test(b.innerText || '') || /^(đóng|close)$/i.test((b.getAttribute('aria-label') || '').trim()));
            if (closeBtn && closeBtn.getBoundingClientRect().width > 0) closeBtn.click();
            const agentSwitch = [...document.querySelectorAll('button.switch, button[aria-label*="Tác nhân"], button[aria-label*="Flow Agent" i]')].find((b) => (b.classList.contains('checked') || b.getAttribute('aria-checked') === 'true') && b.getBoundingClientRect().width > 0);
            if (agentSwitch) agentSwitch.click();
            return visible() || !!document.querySelector('button.settings-trigger-button');
          })()`,
        ).catch(() => false));
        if (triggerReady) break;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      if (!triggerReady) {
        throw bridgeError(
          'UI_NOT_READY',
          `Flow composer Settings trigger did not mount before model switch "${requested}" (page not ready). Likely mid-navigation (e.g. Extend /edit editor still loading).`,
          true,
        );
      }
    }
    await closeModelMenu();
    let chip = '';
    let lastObservedChip = '';
    const rememberChip = (value: string) => {
      chip = value;
      if (value) lastObservedChip = value;
      return value;
    };
    // Model labels seen in Flow's model submenu (Extend Lite-only & retiring Banana Pro detection).
    const seenOptions = new Set<string>();
    for (let switchAttempt = 0; switchAttempt < 3; switchAttempt += 1) {
    rememberChip(await chipText());
    if (composerChipMatchesRequestedModel(chip, requested)) {
      return { ok: true, model: requested };
    }
    // Reset stale overlays only after checking whether a delayed commit already won.
    if (switchAttempt > 0) {
      await closeModelMenu();
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    let opened = false;
    for (let attempt = 0; attempt < 3 && !opened; attempt += 1) {
      rememberChip(await chipText());
      if (composerChipMatchesRequestedModel(chip, requested)) {
        return { ok: true, model: requested };
      }
      const trigger = await evaluate<{ exists: boolean; hasGeom: boolean; x?: number; y?: number }>(`(() => {
        const allBtns = [...document.querySelectorAll('button.settings-trigger-button')];
        const btn = allBtns.find((b) => { const br = b.getBoundingClientRect(); return br.width > 8 && br.height > 8; }) || allBtns[0];
        if (!btn) return { exists: false, hasGeom: false };
        btn.scrollIntoView({ block: 'center', inline: 'center' });
        const r = btn.getBoundingClientRect();
        return (r.width && r.height)
          ? { exists: true, hasGeom: true, x: r.left + r.width / 2, y: r.top + r.height / 2 }
          : { exists: true, hasGeom: false };
      })()`);
      if (!trigger.exists) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        continue;
      }
      // Prefer a real CDP pointer click when the Settings trigger has live
      // geometry; fall back to DOM .click() only on zero-size /edit/ layouts.
      if (trigger.hasGeom && trigger.x !== undefined && trigger.y !== undefined) {
        await clickAt(trigger.x, trigger.y);
      } else {
        await evaluate<boolean>(`(()=>{const all=[...document.querySelectorAll('button.settings-trigger-button')];const b=all.find((x)=>{const r=x.getBoundingClientRect();return r.width>8&&r.height>8})||all[0];if(!b)return false;b.click();return true})()`);
      }
      // Let Angular finish the Settings overlay open animation before measuring.
      await new Promise((resolve) => setTimeout(resolve, 500));
      // Settings pane is open once it exposes a single model trigger. Mirror the
      // relaxed detection used by chipText(): include both .cdk-overlay-pane and [role="menu"][data-state="open"].
      opened = Boolean(await evaluate<boolean>(`(()=>{const clean=(v)=>(v||'').replace(/\\s+/g,' ').trim();return [...document.querySelectorAll('.cdk-overlay-pane, [role="menu"][data-state="open"]')].some((root)=>{const modelBtns=[...root.querySelectorAll('button')].filter((b)=>b.getAttribute('aria-haspopup')==='menu'&&/banana|veo|omni|imagen/i.test(clean(b.innerText)));if(modelBtns.length!==1)return false;const opts=[...root.querySelectorAll('[role="menuitem"],[role="option"]')].map((el)=>clean(el.innerText)).filter((t)=>/banana|veo|omni|imagen/i.test(t)).length;return opts<2})})()`));
    }
    if (!opened) {
      continue;
    }
    const wantsImage = /banana|imagen/i.test(requested) || opts.kind === 't2i';
    const wantsVideo = !wantsImage && (/veo|omni/i.test(requested) || ['t2v','i2v','reference','interpolation','extend'].includes(String(opts.kind || '')));
    if (wantsImage || wantsVideo) {
      const targetRadio = await evaluate<{ ok: boolean; x?: number; y?: number }>(`(() => {
        const panes = [...document.querySelectorAll('.cdk-overlay-pane, [role="menu"][data-state="open"]')].filter(p => p.getBoundingClientRect().width > 0);
        const radios = panes.flatMap(p => [...p.querySelectorAll('button[role="radio"],[role="tab"]')]);
        const re = ${wantsVideo ? '/\\bVideo\\b/i' : '/\\b(Image|Hình ảnh|Ảnh)\\b/i'};
        const targetBtn = radios.find(b => re.test((b.innerText || b.getAttribute('aria-label') || '').trim()) && b.getBoundingClientRect().width > 0 && !b.disabled);
        if (!targetBtn) return { ok: false };
        const active = targetBtn.getAttribute('aria-checked') === 'true' || targetBtn.getAttribute('aria-selected') === 'true' || targetBtn.classList.contains('active');
        if (active) return { ok: false };
        const r = targetBtn.getBoundingClientRect();
        return r.width > 8 && r.height > 8 ? { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2 } : { ok: false };
      })()`).catch((): { ok: boolean; x?: number; y?: number } => ({ ok: false }));
      if (targetRadio.ok && targetRadio.x !== undefined && targetRadio.y !== undefined) {
        await clickAt(targetRadio.x, targetRadio.y);
        await new Promise((resolve) => setTimeout(resolve, 450));
      }
    }
    rememberChip(await chipText());
    if (composerChipMatchesRequestedModel(chip, requested)) {
      await closeModelMenu();
      return { ok: true, model: requested };
    }
    let options = await listModelOptions();
    for (const option of options) seenOptions.add(option.text);
    let item = options.find((option) => flowModelOptionMatchesRequested(option.text, requested) && !/arrow_drop_down/i.test(option.text));
    if (!item) {
      const group = await evaluate<{ ok: boolean; x?: number; y?: number }>(`(() => {
        const clean = (value) => (value || '').replace(/\\s+/g, ' ').trim();
        const roots = [...document.querySelectorAll('.cdk-overlay-pane, [role="menu"], [role="listbox"]')];
        const btn = roots
          .flatMap((root) => [...root.querySelectorAll('button')])
          .find((b) => {
            const aria = (b.getAttribute('aria-label') || '').toLowerCase();
            const text = clean(b.innerText);
            return b.getAttribute('aria-haspopup') === 'menu'
              && (aria.includes('mô hình') || aria.includes('model') || /banana|veo|omni|imagen/i.test(text));
          });
        if (!btn) return { ok: false };
        btn.scrollIntoView({ block: 'center', inline: 'center' });
        const r = btn.getBoundingClientRect();
        return r.width && r.height ? { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2 } : { ok: false };
      })()`);
      if (!group.ok || group.x === undefined || group.y === undefined) {
        continue;
      }
      await clickAt(group.x, group.y);
      // Wait for the model submenu open animation; mid-animation geometry is scaled.
      await new Promise((resolve) => setTimeout(resolve, 400));
      options = await listModelOptions();
      for (const option of options) seenOptions.add(option.text);
      item = options.find((option) => flowModelOptionMatchesRequested(option.text, requested) && !/arrow_drop_down/i.test(option.text));
    }
    if (!item) {
      continue;
    }
    await clickAt(item.x, item.y);
    await new Promise((resolve) => setTimeout(resolve, 400));
    // Selecting a submenu item keeps the parent Settings overlay alive. Verify
    // the actual model trigger there BEFORE closing it; the main composer chip
    // does not contain the model name and cannot prove a commit.
    for (let tick = 0; tick < 8; tick += 1) {
      rememberChip(await chipText());
      if (composerChipMatchesRequestedModel(chip, requested)) {
        await closeModelMenu();
        return { ok: true, model: requested };
      }
      if (tick < 7) await new Promise((resolve) => setTimeout(resolve, 250));
    }
    await closeModelMenu();
    await new Promise((resolve) => setTimeout(resolve, 200));
    }
    // No exact model proof was observed in the real Settings model trigger.
    const effectiveChip = chip || lastObservedChip || '';
    if (opts.kind === 'extend') {
      // Flow's Extend editor may only offer Veo 3.1 - Lite (live 2026-10-31).
      const extendChip = effectiveChip || await chipText().catch(() => '');
      const verdict = resolveExtendModelCommit({ requested, chip: extendChip, options: [...seenOptions] });
      await closeModelMenu().catch(() => undefined);
      if (verdict.ok) {
        console.info(`[FlowGraph Sync] Extend model "${requested}" not offered by Flow; using committed "${verdict.model}".`);
        return { ok: true, model: verdict.model, substituted: verdict.substituted };
      }
      throw bridgeError('INVALID_MODEL', verdict.message, true);
    }
    // Nano Banana Pro is Ultra-only and scheduled for retirement (2026-12-22).
    // When an account does not offer/commit Nano Banana Pro, substitute Nano Banana 2 cleanly.
    if (flowModelOptionMatchesRequested('Nano Banana Pro', requested)) {
      const proOffered = [...seenOptions].some((opt) => flowModelOptionMatchesRequested(opt, 'Nano Banana Pro') && !/\bultra\b/i.test(opt));
      if (!proOffered && composerChipMatchesRequestedModel(effectiveChip, 'Nano Banana 2')) {
        await closeModelMenu().catch(() => undefined);
        return { ok: true, model: 'Nano Banana 2', substituted: true };
      }
      if (!proOffered && [...seenOptions].some((opt) => flowModelOptionMatchesRequested(opt, 'Nano Banana 2'))) {
        await releaseFlowDebuggerSession(target, debuggerOwned);
        debuggerOwned = false;
        const fallback = await bindRealtimeModel(tab, 'Nano Banana 2', opts);
        return { ok: true, model: fallback.model, substituted: true };
      }
    }
    throw bridgeError(
      'INVALID_MODEL',
      `Flow model did not commit "${requested}" (chip: ${effectiveChip || 'none'}).`,
      true,
    );
  } finally {
    await releaseFlowDebuggerSession(target, debuggerOwned);
  }
}

async function forwardSyncWrite(request: BridgeRequest): Promise<BridgeResponse<unknown>> {
  const payload = (request.payload ?? {}) as Record<string, unknown>;
  const requestedProjectId = typeof payload.projectId === 'string' ? payload.projectId : undefined;
  if (!requestedProjectId) {
    return makeError(request.requestId, 'PROJECT_REQUIRED', 'Realtime sync requires an explicit projectId.', false);
  }
  const tab = await findFlowTab(requestedProjectId);
  if (!tab?.id) return makeError(request.requestId, 'NO_FLOW_TAB', 'No Google Flow tab is open.', false);
  await ensureFlowContentScript(tab.id);
  const tabProjectId = projectIdFromUrl(tab.url ?? '');
  if (!tabProjectId || tabProjectId !== requestedProjectId) {
    return makeError(
      request.requestId,
      'PROJECT_MISMATCH',
      `Flow tab project ${tabProjectId ?? 'none'} does not match sync project ${requestedProjectId}.`,
      false,
    );
  }
  if ((tab.url ?? '').includes('/edit/') || (tab.url ?? '').includes('/scene/')) {
    return makeError(
      request.requestId,
      'UI_NOT_READY',
      'Flow tab is currently on an editor/scene sub-view without a project composer.',
      false,
    );
  }
  if (request.type === 'FLOWGRAPH_SYNC_SET_MODE') {
    try {
      const releaseUi = await generationUiMutex.acquire();
      try {
        return makeResponse(request.requestId, await bindRealtimeMode(tab, payload.value));
      } finally {
        releaseUi();
      }
    } catch (error) {
      const normalized = normalizeError(error);
      return makeError(request.requestId, normalized.code, normalized.message, normalized.retryable, normalized.reason);
    }
  }
  if (request.type === 'FLOWGRAPH_SYNC_SET_MODEL') {
    try {
      const releaseUi = await generationUiMutex.acquire();
      try {
        return makeResponse(request.requestId, await bindRealtimeModel(tab, String(payload.value ?? '')));
      } finally {
        releaseUi();
      }
    } catch (error) {
      const normalized = normalizeError(error);
      return makeError(request.requestId, normalized.code, normalized.message, normalized.retryable, normalized.reason);
    }
  }
  if (request.type === 'FLOWGRAPH_SYNC_SET_DURATION') {
    try {
      const releaseUi = await generationUiMutex.acquire();
      try {
        return makeResponse(request.requestId, await bindRealtimeDuration(tab, payload.value));
      } finally {
        releaseUi();
      }
    } catch (error) {
      const normalized = normalizeError(error);
      return makeError(request.requestId, normalized.code, normalized.message, normalized.retryable, normalized.reason);
    }
  }
  // SYNC_FOREGROUND_TYPES đã được làm rỗng, không cướp active: true
  if (SYNC_FOREGROUND_TYPES.has(request.type) && !tab.active) {
    // Không cướp active: true
  }
  if (request.type === 'FLOWGRAPH_SYNC_START_FRAME') {
    const mediaId = typeof (payload.value as { mediaId?: unknown } | undefined)?.mediaId === 'string'
      ? String((payload.value as { mediaId: string }).mediaId)
      : '';
    try {
      const releaseUi = await generationUiMutex.acquire();
      try {
        return makeResponse(request.requestId, await bindRealtimeStartImage(tab, mediaId));
      } finally {
        releaseUi();
      }
    } catch (error) {
      const normalized = normalizeError(error);
      return makeError(request.requestId, normalized.code, normalized.message, normalized.retryable, normalized.reason);
    }
  }
  if (request.type === 'FLOWGRAPH_SYNC_END_FRAME') {
    const mediaId = typeof (payload.value as { mediaId?: unknown } | undefined)?.mediaId === 'string'
      ? String((payload.value as { mediaId: string }).mediaId)
      : '';
    try {
      const releaseUi = await generationUiMutex.acquire();
      try {
        return makeResponse(request.requestId, await bindRealtimeEndImage(tab, mediaId));
      } finally {
        releaseUi();
      }
    } catch (error) {
      const normalized = normalizeError(error);
      return makeError(request.requestId, normalized.code, normalized.message, normalized.retryable, normalized.reason);
    }
  }
  if (request.type === 'FLOWGRAPH_SYNC_REFERENCE_MEDIA') {
    const values = Array.isArray(payload.value)
      ? payload.value.filter((value): value is { mediaId: string } =>
          typeof value === 'object'
          && value !== null
          && typeof (value as { mediaId?: unknown }).mediaId === 'string')
      : [];
    try {
      const releaseUi = await generationUiMutex.acquire();
      try {
        return makeResponse(request.requestId, await bindRealtimeReferenceMedia(tab, values));
      } finally {
        releaseUi();
      }
    } catch (error) {
      const normalized = normalizeError(error);
      return makeError(request.requestId, normalized.code, normalized.message, normalized.retryable, normalized.reason);
    }
  }
  if (request.type === 'FLOWGRAPH_SYNC_BIND_MEDIA') {
    return makeError(
      request.requestId,
      'NO_UI_COUNTERPART',
      `${request.type} has no verified standalone Google Flow UI adapter yet.`,
      false,
    );
  }
  const forwarded: BridgeRequest = {
    ...request,
    requestId: `sw:${request.requestId ?? crypto.randomUUID()}`,
    payload: { ...payload, tabId: tab.id },
  };
  const releaseUi = await generationUiMutex.acquire();
  try {
    const reply = await timeoutable(
      chrome.tabs.sendMessage(tab.id, forwarded),
      SYNC_WRITE_TIMEOUT_MS,
    ).catch((err) => {
      return { ok: false, code: 'SYNC_TIMEOUT', message: err?.message || 'Sync write timed out.' };
    }) as { ok?: boolean; code?: string; message?: string } | undefined;
    return reply?.ok
      ? makeResponse(request.requestId, reply)
      : makeResponse(request.requestId, { ok: false, code: reply?.code ?? 'UI_NOT_READY', message: reply?.message ?? 'Sync write not ready' });
  } finally {
    releaseUi();
  }
}

// ---------------------------------------------------------------------------
// Entrypoints
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Note on polling: the worker exposes FLOWGRAPH_MEDIA_STATUS as a single
// request that polls the provider to terminal state (SUCCESSFUL/FAILED/CANCELED)
// or timeout (UNKNOWN). The caller drives the UI from that result. Providers do
// not offer a long-lived subscription, so MV3 worker wakes on request arrival.
// ---------------------------------------------------------------------------

chrome.runtime.onInstalled.addListener(() => {
  console.info('FlowGraph Extension installed');
});

const ONE_WAY_BROADCAST_TYPES = new Set<string>([
  'FLOWGRAPH_EVENT',
  'FLOWGRAPH_GENERATE_PROGRESS',
  'FLOWGRAPH_FOCUS_TELEMETRY',
]);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender?.id && chrome.runtime?.id && sender.id !== chrome.runtime.id) {
    return false;
  }
  let responded = false;
  const safeSendResponse = (response: unknown): void => {
    if (responded) return;
    responded = true;
    try {
      sendResponse(response);
    } catch {
      // Sender tab/page closed before the async response completed.
    }
  };
  const untrustedTab = isUntrustedTabSender(sender, chrome.runtime?.id);
  const isTrustedFlowOrigin = (candidate?: string): boolean => {
    if (!candidate || !isFlowUrl(candidate)) return false;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'https:') return false;
      const h = parsed.hostname.toLowerCase();
      return h === 'flow.google.com'
        || h === 'www.flow.google.com'
        || (h === 'labs.google' && parsed.pathname.startsWith('/fx'));
    } catch {
      return false;
    }
  };
  const isTopFrame = sender?.frameId === undefined || sender.frameId === 0;
  const isTrustedFlowTabSender =
    isTopFrame
    && Boolean(sender?.tab)
    && isTrustedFlowOrigin(sender.url ?? sender.tab?.url)
    && (!sender.url || isTrustedFlowOrigin(sender.url));
  if (isSyncRelayMessage(message)) {
    const request = message;
    if (SYNC_WRITE_TYPES.has(request.type)) {
      if (untrustedTab) {
        safeSendResponse(makeError(
          request.requestId ?? 'untrusted',
          'FORBIDDEN',
          'Privileged FlowGraph sync writes are restricted to extension pages.',
          false,
        ));
        return false;
      }
      void withProviderFocusTelemetry(
        focusTelemetryAction(request.type),
        request.requestId,
        sender,
        () => forwardSyncWrite(request),
      )
        .then(safeSendResponse)
        .catch((err) => {
          safeSendResponse(makeError(
            request.requestId ?? 'sync',
            'SYNC_FAILED',
            err instanceof Error ? err.message : String(err),
            true,
          ));
        });
      return true;
    }
    if (!SYNC_RELAY_TYPES.has(request.type)) return false;
    const trustedRelaySender = !untrustedTab || isTrustedFlowTabSender;
    if (!trustedRelaySender) return false;
    const notification = message as unknown as { payload?: unknown };
    void chrome.runtime
      .sendMessage({ type: request.type, requestId: `sw:sync:${request.requestId ?? 'notification'}`, payload: notification.payload })
      .catch(() => {
        // No Studio is currently listening; next sync state will catch up.
      });
    return false;
  }
  if (message?.type === 'FLOWGRAPH_CONTENT_ONBOARDING_DETECTED') {
    const tabId = sender?.tab?.id;
    if (!isTrustedFlowTabSender || typeof tabId !== 'number') {
      return false;
    }
    void dismissFlowOnboardingPopup(tabId)
      .then((dismissed) => safeSendResponse({ ok: true, dismissed }))
      .catch(() => safeSendResponse({ ok: false }));
    return true;
  }
  const request = message as BridgeRequest;
  if (request?.type && ONE_WAY_BROADCAST_TYPES.has(request.type)) {
    return false;
  }
  if (request?.type?.startsWith('FLOWGRAPH_')) {
    if (untrustedTab) {
      safeSendResponse(makeError(
        request.requestId ?? 'untrusted',
        'FORBIDDEN',
        'Privileged FlowGraph bridge requests are restricted to extension pages.',
        false,
      ));
      return false;
    }
    const task = () => handleRequest(request);
    void (FOCUS_TELEMETRY_REQUEST_TYPES.has(request.type)
      ? withProviderFocusTelemetry(focusTelemetryAction(request.type), request.requestId, sender, task)
      : task())
      .then(safeSendResponse)
      .catch((err) => {
        safeSendResponse(makeError(
          request.requestId ?? 'bridge',
          'BRIDGE_ERROR',
          err instanceof Error ? err.message : String(err),
          true,
        ));
      });
    return true;
  }
  return false;
});

// Live tab-state reactivity: Sidepanel/Studio get Flow gate updates (swSession.broadcastCurrentFlow).
chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (!changeInfo.url && changeInfo.status !== 'complete') return;
  const url = tab?.url ?? changeInfo.url ?? '';
  if (changeInfo.status === 'complete' && typeof _tabId === 'number' && isFlowGoogleOrigin(url)) {
    void dismissFlowOnboardingPopup(_tabId);
  }
  if (isFlowUrl(url) || changeInfo.status === 'complete') void broadcastCurrentFlow();
});

chrome.tabs.onActivated.addListener(() => {
  void broadcastCurrentFlow();
});
