// @vitest-environment happy-dom
// Regression: in long multi-shot workflows ("Tam Cam 4.0 Part 2", 60 nodes / 20 video shots),
// once ~14 generated video tiles accumulate at the top of Flow's virtualized gallery, older
// character `flow-image-tile` elements (`ba_lao`, `tam`) unmount from the gallery DOM.
// Ingredient chip verification (`FLOW_READ_REFERENCE_CHIP_IDS_SRC`) must merge `Zzl0ze` RPC
// and picker-verified `/asb/` fingerprints alongside mounted DOM tiles while staying strictly
// fail-closed on wrong order, wrong assets, ambiguous fingerprints, frames, and overlays.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FLOW_READ_REFERENCE_CHIP_IDS_SRC,
  buildReferenceAsbPairs,
} from '../../src/background/referenceMediaIdentity';
import {
  clearVerifiedFrameFps,
  rememberVerifiedFrameFps,
  verifiedFrameFps,
} from '../../src/background/flowFrameFingerprints';
import { referenceMediaExactlyBound } from '../../src/shared/generationPreflight';
import { FlowGraphAgentToolRunner, type ToolExecutionContext } from '../../src/agent/FlowGraphAgentTools';
import { node, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';

const PROJECT_ID = '43580a0b-0208-41c4-b166-c9eb9e58ee2f';
const TAM_ID = 'aaaaaaaa-0000-4000-8000-000000000001';
const VUA_ID = 'bbbbbbbb-0000-4000-8000-000000000002';
const BA_LAO_ID = 'cccccccc-0000-4000-8000-000000000003';
const CAM_ID = 'dddddddd-0000-4000-8000-000000000004';
const VIDEO_ID = 'eeeeeeee-0000-4000-8000-000000000099';

const TAM_FP = 'ATamVirtualizedGalleryAsbToken001';
const VUA_FP = 'AVuaMountedGalleryAsbToken000002';
const BA_LAO_FP = 'ABaLaoVirtualizedGalleryAsbToken3';
const CAM_FP = 'ACamUnexpectedAssetAsbToken000004';
const FRAME_FP = 'AStartFrameSlotAsbTokenDoNotRead5';
const PICKER_FP = 'APickerOverlayRowAsbTokenIgnore06';
const SHARED_FP = 'ASharedAmbiguousAsbTokenFailClose';

const readReferenceChipIds = new Function(`return (${FLOW_READ_REFERENCE_CHIP_IDS_SRC});`)() as (
  knownAsbPairs?: Array<[string, string]>,
) => string[];

const asb = (fp: string, size = 's1600-rw') => `https://flow.google.com/asb/${fp}=${size}`;

function mockRect(el: Element, rect: { x: number; y: number; w: number; h: number }) {
  el.getBoundingClientRect = () => ({
    x: rect.x,
    y: rect.y,
    left: rect.x,
    top: rect.y,
    right: rect.x + rect.w,
    bottom: rect.y + rect.h,
    width: rect.w,
    height: rect.h,
    toJSON() {},
  }) as DOMRect;
}

function mountVirtualizedScene(options: {
  mountedTiles?: Array<{ id: string; fp: string }>;
  chips: Array<{ fp: string; busy?: boolean; label?: string }>;
  includeFrameSlots?: boolean;
  includeOpenPickerOverlay?: boolean;
}) {
  const tilesHtml = (options.mountedTiles ?? [])
    .map(
      (t) =>
        `<flow-image-tile><img data-media-id="${t.id}" src="${asb(t.fp, 's512')}" /></flow-image-tile>`,
    )
    .join('');
  const chipsHtml = options.chips
    .map(
      (c, i) => `
      <flow-image-ingredient-chip>
        <button id="chip-${i}" class="chip-container" aria-label="${c.label ?? 'Thành phần'}" ${c.busy ? 'aria-busy="true"' : ''}>
          <div class="chip-image-wrapper"><img class="chip-image" src="${asb(c.fp)}" /></div>
        </button>
      </flow-image-ingredient-chip>`,
    )
    .join('');
  const frameSlotsHtml = options.includeFrameSlots
    ? `<div class="frames-wrapper">
        <div class="frame-trigger">
          <flow-image-ingredient-chip>
            <button id="frame-start-chip" class="chip-container" aria-label="Ingredient">
              <img src="${asb(FRAME_FP)}" />
            </button>
          </flow-image-ingredient-chip>
        </div>
        <button type="button"><i class="google-symbols">swap_horiz</i></button>
        <div class="frame-trigger"></div>
      </div>`
    : '';
  const overlayHtml = options.includeOpenPickerOverlay
    ? `<div class="cdk-overlay-pane">
        <flow-add-menu-popover-content>
          <flow-image-ingredient-chip>
            <button id="overlay-chip" class="chip-container" aria-label="Thành phần">
              <img src="${asb(PICKER_FP)}" />
            </button>
          </flow-image-ingredient-chip>
        </flow-add-menu-popover-content>
      </div>`
    : '';

  document.body.innerHTML = `
    <div id="gallery">
      <flow-video-tile><video data-media-id="${VIDEO_ID}" src="https://flow.google.com/video/${VIDEO_ID}"></video></flow-video-tile>
      ${tilesHtml}
    </div>
    <flow-base-prompt-box>
      <div class="ingredient-bar">${chipsHtml}</div>
      ${frameSlotsHtml}
      <div class="ProseMirror" contenteditable="true" id="promptEditor"></div>
    </flow-base-prompt-box>
    ${overlayHtml}
  `;

  const editor = document.getElementById('promptEditor');
  if (editor) mockRect(editor, { x: 200, y: 760, w: 600, h: 60 });
  document.querySelectorAll('button.chip-container').forEach((btn, idx) => {
    mockRect(btn, { x: 210 + idx * 54, y: 710, w: 44, h: 44 });
  });
}

beforeEach(() => {
  (window as unknown as { happyDOM: { setURL: (u: string) => void } }).happyDOM.setURL(
    `https://flow.google.com/project/${PROJECT_ID}`,
  );
  document.body.innerHTML = '';
  clearVerifiedFrameFps();
});

describe('Reference Media Virtualized Gallery & Fail-Closed Chip Verification', () => {
  it('resolves unmounted gallery tiles via Zzl0ze RPC + verifiedFrameFps in exact chip order', () => {
    mountVirtualizedScene({
      // Only Vua remains mounted; Tam and Ba Lao scrolled out of the virtualized viewport.
      mountedTiles: [{ id: VUA_ID, fp: VUA_FP }],
      chips: [{ fp: TAM_FP }, { fp: VUA_FP }, { fp: BA_LAO_FP }],
    });

    // Without RPC / verified pairs, unmounted chips degrade to __unverified__ (reproducing the bug).
    const domOnly = readReferenceChipIds([]);
    expect(domOnly).toEqual(['__unverified__', VUA_ID, '__unverified__']);
    expect(referenceMediaExactlyBound([TAM_ID, VUA_ID, BA_LAO_ID], domOnly)).toBe(false);

    // With Zzl0ze RPC entries (tam + vua + ba_lao) and/or cached verified fps: resolves 3/3 cleanly.
    rememberVerifiedFrameFps(PROJECT_ID, TAM_ID, [TAM_FP]);
    const pairs = buildReferenceAsbPairs({
      rpcEntries: [
        { mediaId: VUA_ID, thumbnailUrl: asb(VUA_FP) },
        { mediaId: BA_LAO_ID, thumbnailUrl: asb(BA_LAO_FP) },
      ],
      verifiedByMediaId: [
        { mediaId: TAM_ID, fps: verifiedFrameFps(PROJECT_ID, TAM_ID) },
      ],
    });
    const resolved = readReferenceChipIds(pairs);
    expect(resolved).toEqual([TAM_ID, VUA_ID, BA_LAO_ID]);
    expect(referenceMediaExactlyBound([TAM_ID, VUA_ID, BA_LAO_ID], resolved)).toBe(true);
  });

  it('fails closed on wrong order, wrong bound asset, extra unverified chip, and shared ambiguous /asb/ tokens', () => {
    const rpcEntries = [
      { mediaId: TAM_ID, thumbnailUrl: asb(TAM_FP) },
      { mediaId: VUA_ID, thumbnailUrl: asb(VUA_FP) },
      { mediaId: BA_LAO_ID, thumbnailUrl: asb(BA_LAO_FP) },
      { mediaId: CAM_ID, thumbnailUrl: asb(CAM_FP) },
    ];
    const pairs = buildReferenceAsbPairs({ rpcEntries });

    // Wrong order
    mountVirtualizedScene({ chips: [{ fp: VUA_FP }, { fp: TAM_FP }, { fp: BA_LAO_FP }] });
    expect(referenceMediaExactlyBound([TAM_ID, VUA_ID, BA_LAO_ID], readReferenceChipIds(pairs))).toBe(false);

    // Wrong asset bound (CAM instead of BA_LAO)
    mountVirtualizedScene({ chips: [{ fp: TAM_FP }, { fp: VUA_FP }, { fp: CAM_FP }] });
    const wrongAssetApplied = readReferenceChipIds(pairs);
    expect(wrongAssetApplied).toEqual([TAM_ID, VUA_ID, CAM_ID]);
    expect(referenceMediaExactlyBound([TAM_ID, VUA_ID, BA_LAO_ID], wrongAssetApplied)).toBe(false);

    // Extra trailing unknown chip
    mountVirtualizedScene({ chips: [{ fp: TAM_FP }, { fp: VUA_FP }, { fp: 'AUnknownExtraChipAsbToken999' }] });
    const extraApplied = readReferenceChipIds(pairs);
    expect(extraApplied).toEqual([TAM_ID, VUA_ID, '__unverified__']);
    expect(referenceMediaExactlyBound([TAM_ID, VUA_ID], extraApplied)).toBe(false);

    // Ambiguous /asb/ fingerprint claimed by two distinct UUIDs must fail closed to __unverified__
    const ambiguousPairs = buildReferenceAsbPairs({
      rpcEntries: [
        { mediaId: TAM_ID, thumbnailUrl: asb(SHARED_FP) },
        { mediaId: CAM_ID, thumbnailUrl: asb(SHARED_FP) },
      ],
    });
    expect(ambiguousPairs).toEqual([[SHARED_FP, '__ambiguous__']]);
    mountVirtualizedScene({ chips: [{ fp: SHARED_FP }] });
    expect(readReferenceChipIds(ambiguousPairs)).toEqual(['__unverified__']);
  });

  it('excludes Start/End frame slots and open overlay pickers while reporting aria-busy chips as __pending__', () => {
    mountVirtualizedScene({
      chips: [
        { fp: TAM_FP, busy: true },
        { fp: VUA_FP, label: 'Ingredient' },
      ],
      includeFrameSlots: true,
      includeOpenPickerOverlay: true,
    });
    const pairs = buildReferenceAsbPairs({
      rpcEntries: [
        { mediaId: TAM_ID, thumbnailUrl: asb(TAM_FP) },
        { mediaId: VUA_ID, thumbnailUrl: asb(VUA_FP) },
        { mediaId: BA_LAO_ID, thumbnailUrl: asb(FRAME_FP) },
        { mediaId: CAM_ID, thumbnailUrl: asb(PICKER_FP) },
      ],
    });
    expect(readReferenceChipIds(pairs)).toEqual(['__pending__', VUA_ID]);
  });

  it('exposes sanitized errorCode, errorMessage, errorRetryable, and diagnosticId in get_current_graph and get_run_status', async () => {
    const failedNode = node('208', 'reference', 1520, 8920, {
      status: 'failed',
      title: 'shot_30',
      errorCode: 'MEDIA_FAILED',
      errorMessage: 'Flow Reference Media was not verified at https://flow-content.google/image/abc?Expires=123&Signature=secretToken',
      errorRetryable: false,
      diagnosticId: 'fg-media-failed-xyz',
    });
    const okNode = node('182', 'reference', 1520, 4000, { status: 'success', title: 'shot_17' });

    const ctx: ToolExecutionContext = {
      getNodes: () => [okNode, failedNode],
      setNodes: vi.fn(),
      getEdges: () => [] as FlowEdge[],
      setEdges: vi.fn(),
      getActiveProject: () => ({ projectId: PROJECT_ID }),
      onRequestApproval: vi.fn().mockResolvedValue(false),
      getRunStatus: () => 'error',
      getRunFeedback: () => '',
    };
    const runner = new FlowGraphAgentToolRunner(ctx);

    const graphRes = await runner.executeTool('get_current_graph', {}) as {
      nodes: Array<{ id: string; errorCode?: string; errorMessage?: string; errorRetryable?: boolean; diagnosticId?: string }>;
    };
    const n208 = graphRes.nodes.find((n) => n.id === '208');
    expect(n208).toMatchObject({
      id: '208',
      errorCode: 'MEDIA_FAILED',
      errorRetryable: false,
      diagnosticId: 'fg-media-failed-xyz',
    });
    expect(n208?.errorMessage).toContain('https://flow-content.google/image/abc');
    expect(n208?.errorMessage).not.toContain('Signature=secretToken');
    expect(n208?.errorMessage).not.toContain('Expires=123');

    const statusRes = await runner.executeTool('get_run_status', {}) as {
      status: string;
      stats: { total: number; success: number; error: number };
      failedNodes?: Array<{ id: string; errorCode?: string; errorMessage?: string; diagnosticId?: string }>;
    };
    expect(statusRes.status).toBe('error');
    expect(statusRes.stats).toEqual({ total: 2, idle: 0, running: 0, success: 1, error: 1 });
    expect(statusRes.failedNodes).toHaveLength(1);
    expect(statusRes.failedNodes?.[0]).toMatchObject({
      id: '208',
      errorCode: 'MEDIA_FAILED',
      diagnosticId: 'fg-media-failed-xyz',
    });
    expect(statusRes.failedNodes?.[0]?.errorMessage).not.toContain('Signature=');
  });
});
