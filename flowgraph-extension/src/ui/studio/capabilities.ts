export type CapabilityMaturity =
  | 'RUNTIME_VERIFIED'
  | 'RUNTIME_PARTIAL'
  | 'BUNDLE_VERIFIED'
  | 'LOCAL_UTILITY'
  | 'RUNTIME_LOCAL'
  | 'COMING_SOON';

export interface CapabilityMeta {
  maturity: CapabilityMaturity;
  label: string;
  experimental: boolean;
  summary: string;
  evidence?: string;
  added?: string;
}

export const capabilityRegistry: Record<string, CapabilityMeta> = {
  prompt: {
    maturity: 'LOCAL_UTILITY',
    label: 'LOCAL',
    experimental: false,
    summary: 'Local workflow prompt input.',
  },
  gemini: {
    maturity: 'LOCAL_UTILITY',
    label: 'AI',
    experimental: false,
    summary: 'Prompt enhancement through the Gemini adapter.',
  },
  uploadImage: {
    maturity: 'RUNTIME_VERIFIED',
    label: 'VERIFIED',
    experimental: false,
    summary: 'Google Flow image upload using imageBytes.',
    evidence: '§6.1 Image Upload',
  },
  t2i: {
    maturity: 'RUNTIME_VERIFIED',
    label: 'VERIFIED',
    experimental: false,
    summary: 'Text-to-Image via flowMedia:batchGenerateImages.',
    evidence: '§7.1 Text-to-Image',
  },
  t2v: {
    maturity: 'RUNTIME_VERIFIED',
    label: 'VERIFIED',
    experimental: false,
    summary: 'Text-to-Video via Flow UI VIDEO mode + poll. Includes Veo 3.1 Lite and Omni 1.2 Flash model profiles.',
    evidence: '§8.1 / §8.7 Text-to-Video (3 fresh live runs)',
  },
  i2v: {
    maturity: 'RUNTIME_VERIFIED',
    label: 'VERIFIED',
    experimental: false,
    summary: 'Image-to-Video with startImage.mediaId.',
    evidence: '§8.2 Image-to-Video',
  },
  interpolation: {
    maturity: 'RUNTIME_VERIFIED',
    label: 'VERIFIED',
    experimental: false,
    summary: 'Start + End frame interpolation using mediaId references.',
    evidence: '§8.3 Start + End Interpolation (Live Runs 1 & 2 verified 2026-09-05)',
  },
  reference: {
    maturity: 'RUNTIME_VERIFIED',
    label: 'VERIFIED',
    experimental: false,
    summary: 'Reference-image video generation with referenceImages[].mediaId.',
    evidence: '§8.4 Reference Images Video',
  },
  extend: {
    maturity: 'RUNTIME_VERIFIED',
    label: 'VERIFIED',
    experimental: false,
    summary: 'Extend/Edit Video with videoInput.mediaId.',
    evidence: '§8.5 Video Extension & Edit',
  },
  imageTransform: {
    maturity: 'RUNTIME_PARTIAL',
    label: 'EXPERIMENTAL',
    experimental: true,
    summary: 'Image transform/crop shape partially verified; successful end-to-end artifact path is not closed.',
    evidence: '§7.2 Image Transform',
  },
  imageWatermarkRemove: {
    maturity: 'RUNTIME_LOCAL', label: 'LOCAL', experimental: false,
    summary: 'Reverse-alpha restoration of Gemini visible watermark; verified local IMAGE IndexedDB artifact passes to Preview/Download without spending Flow credits.',
    evidence: 'Live Studio 2026-11-11 21:55 ICT: image-idb:c9f9ad66-c845-436f-88cf-5b688d35c7dc → image-idb:27007cc5-0b5e-4dbb-a749-ae88175fd550; PNG downloaded and complete.',
  },
  imageUpscale: {
    maturity: 'RUNTIME_PARTIAL',
    label: 'EXPERIMENTAL',
    experimental: true,
    summary: 'Image Upscale (2K/4K) executor wired with exact upstream IMAGE MediaRef; live attempted, blocked by provider security boundary (reCAPTCHA).',
    evidence: '§7.3 Image Upsample 2K/4K (FG-1205)',
  },
  videoWatermarkRemove: {
    maturity: 'RUNTIME_LOCAL', label: 'LOCAL', experimental: false,
    summary: 'Local FDnCNN visible watermark processing on real MP4 input; verified durable IndexedDB MP4 passes to Preview/Download while retaining 72 video frames and AAC audio.',
    evidence: 'Live Studio 2026-11-11 21:40 ICT: stitch-idb:718b521a-5062-45c9-bff7-f3a873b32303 → stitch-idb:c5944568-4ccc-4994-aea4-1f851332a148; downloaded MP4 1,770,416 bytes.',
  },
  videoUpscale: {
    maturity: 'RUNTIME_PARTIAL',
    label: 'EXPERIMENTAL',
    experimental: true,
    summary: 'Video Upscale (1080p/4K) executor wired with exact upstream VIDEO MediaRef; live attempted, blocked by provider security boundary (reCAPTCHA).',
    evidence: '§8.6 Video Upsample (FG-1205)',
  },
  videoLastFrame: {
    maturity: 'RUNTIME_VERIFIED',
    label: 'VERIFIED',
    experimental: false,
    summary: 'Decode the last displayed video frame and upload the resulting JPEG to the active Google Flow project; live canvas run verified on 2026-11-11.',
    evidence: 'Live Studio run 2026-11-11 18:34:59 ICT: video 3af9635f-1b5d-444e-af63-0fdcb811ed53 → image 7b36e631-c020-4473-84b0-a37801801d6b; Preview and Download received MediaRef.',
  },
  videoConcat: {
    maturity: 'RUNTIME_VERIFIED',
    label: 'VERIFIED',
    experimental: false,
    summary: 'Stitch / Timeline executor stitches multiple video clips into a single continuous video with transition control (crossfade / cut).',
    evidence: 'Client-side WebCodecs/Canvas2D Stitcher',
  },
  cancelGeneration: {
    maturity: 'RUNTIME_PARTIAL',
    label: 'EXPERIMENTAL',
    experimental: true,
    summary: 'cancelGeneration accepts mediaId but current runtime attempts return FAILED_PRECONDITION.',
    evidence: '§14 Cancel Generation',
  },
  likenessCheck: {
    maturity: 'RUNTIME_VERIFIED',
    label: 'VERIFIED',
    experimental: false,
    summary: 'Checks whether the current account is eligible for likeness features.',
    evidence: '§10.1 Likeness Eligibility',
  },
  likenessList: {
    maturity: 'RUNTIME_VERIFIED',
    label: 'VERIFIED',
    experimental: false,
    summary: 'Lists user likeness records with optional populated images.',
    evidence: '§10.2 List User Likenesses',
  },
  characterAssign: {
    maturity: 'RUNTIME_VERIFIED',
    label: 'VERIFIED',
    experimental: false,
    summary: 'Assigns project media to a Character image slot using flow:copyProjectMedia.',
    evidence: '§10.3 Assign Image to Character Slot',
  },
  characterCreate: {
    maturity: 'RUNTIME_LOCAL',
    label: 'LOCAL',
    experimental: false,
    summary: 'Local Character DNA entity creation and consistency template lock.',
    evidence: '§10.4 Character DNA Card, Face Ref + DNA Spec, 3-tier locked identity (Local runtime abstraction).',
  },
  creationAgent: {
    maturity: 'RUNTIME_PARTIAL',
    label: 'EXPERIMENTAL',
    experimental: true,
    summary: 'Creation Agent SSE endpoint is documented, but it is not required for the stable MVP execution path.',
    evidence: '§17 Creation Agent SSE',
  },
  download: {
    maturity: 'RUNTIME_VERIFIED',
    label: 'VERIFIED',
    experimental: false,
    summary: 'Chrome downloads bridge with verified artifact path.',
    evidence: '§11 Media Delivery & Downloads',
  },
  mediaInput: {
    maturity: 'RUNTIME_VERIFIED',
    label: 'VERIFIED',
    experimental: false,
    summary: 'Injects existing project media reference into workflow graph; live verified.',
    evidence: '§12.1 Media Input (FG-1206 Live 2026-09-05)',
  },
  imageInput: {
    maturity: 'RUNTIME_VERIFIED',
    label: 'VERIFIED',
    experimental: false,
    summary: 'Injects existing project image reference into workflow graph; live verified.',
    evidence: '§12.2 Image Input (FG-1206 Live 2026-09-05)',
  },
  videoInput: {
    maturity: 'RUNTIME_VERIFIED',
    label: 'VERIFIED',
    experimental: false,
    summary: 'Injects existing project video reference into workflow graph; live verified.',
    evidence: '§12.3 Video Input (FG-1206 Live 2026-09-05)',
  },
  audioInput: {
    maturity: 'COMING_SOON',
    label: 'COMING SOON',
    experimental: true,
    summary: 'Audio input placeholder only. No verified Flow audio ingest/executor contract is available yet.',
  },
  preview: {
    maturity: 'RUNTIME_VERIFIED',
    label: 'VERIFIED',
    experimental: false,
    summary: 'Inspects and passes through upstream media reference with preview metadata; live verified.',
    evidence: '§12.4 Preview (FG-1206 Live 2026-09-05)',
  },
  condition: {
    maturity: 'LOCAL_UTILITY',
    label: 'LOCAL',
    experimental: true,
    summary: 'Local workflow branching concept; not a Google Flow API.',
  },
  delay: {
    maturity: 'LOCAL_UTILITY',
    label: 'LOCAL',
    experimental: false,
    summary: 'Local workflow delay utility.',
  },
  note: {
    maturity: 'LOCAL_UTILITY',
    label: 'LOCAL',
    experimental: false,
    summary: 'Local workflow annotation node.',
  },
  storyboardSplit: {
    maturity: 'RUNTIME_LOCAL',
    label: 'LOCAL',
    experimental: false,
    summary: 'Phân tách ảnh lưới cửu cung (3x3 / 2x2 Storyboard Grid) thành từng Shot riêng biệt.',
  },
  sceneGroup: {
    maturity: 'RUNTIME_LOCAL',
    label: 'GROUP',
    experimental: false,
    summary: 'Group Container tổ chức và điều phối các cụm phân cảnh.',
  },
};

export function capabilityFor(kind: string): CapabilityMeta {
  return capabilityRegistry[kind] ?? {
    maturity: 'LOCAL_UTILITY',
    label: 'LOCAL',
    experimental: false,
    summary: 'Local workflow capability.',
  };
}

// FG-1603 capability matrix — what the current runtime actually EXECUTES.
// RUNTIME_VERIFIED = executor + real adapter path implemented and contract-tested;
// the execution itself must still be proven against a live Flow session (Milestone A).
export type RuntimeCapabilityClass = 'RUNTIME_VERIFIED' | 'RUNTIME_PARTIAL' | 'UI_ONLY' | 'COMING_SOON' | 'RUNTIME_LOCAL';

export interface RuntimeCapabilityRow {
  kind: string;
  runtime: RuntimeCapabilityClass;
  executor: boolean;
  adapter: boolean;
  note: string;
}

export const runtimeCapabilityMatrix: RuntimeCapabilityRow[] = [
  { kind: 'prompt', runtime: 'RUNTIME_VERIFIED', executor: true, adapter: false, note: 'Local text output.' },
  { kind: 't2i', runtime: 'RUNTIME_VERIFIED', executor: true, adapter: true, note: 'Real Flow UI generation (CDP text insert + trusted Generate click); live Runs 1-7.' },
  { kind: 'i2v', runtime: 'RUNTIME_VERIFIED', executor: true, adapter: true, note: 'Exact upstream IMAGE mediaId selected in the Flow gallery, then UI generate; live Runs 1-7.' },
  { kind: 'download', runtime: 'RUNTIME_VERIFIED', executor: true, adapter: true, note: 'Trusted tile click + Fetch-intercepted signed URL + chrome.downloads; live Runs 1-7 (mp4 on disk).' },
  { kind: 'mediaInput', runtime: 'RUNTIME_VERIFIED', executor: true, adapter: false, note: 'Injects existing project media reference into workflow graph; live verified.' },
  { kind: 'imageInput', runtime: 'RUNTIME_VERIFIED', executor: true, adapter: false, note: 'Injects existing project image reference into workflow graph; live verified.' },
  { kind: 'videoInput', runtime: 'RUNTIME_VERIFIED', executor: true, adapter: false, note: 'Injects existing project video reference into workflow graph; live verified.' },
  { kind: 'audioInput', runtime: 'COMING_SOON', executor: false, adapter: false, note: 'Disabled placeholder only. No verified audio input executor/provider contract.' },
  { kind: 'preview', runtime: 'RUNTIME_VERIFIED', executor: true, adapter: false, note: 'Inspects and passes through upstream media reference with preview metadata; live verified.' },
  { kind: 't2v', runtime: 'RUNTIME_VERIFIED', executor: true, adapter: true, note: 'Flow UI VIDEO mode + poll; 3 fresh live runs.' },
  { kind: 'extend', runtime: 'RUNTIME_VERIFIED', executor: true, adapter: true, note: 'Extend Forward and Edit Video executor + UI binding; live Runs 1 & 2 verified 2026-09-05.' },
  { kind: 'interpolation', runtime: 'RUNTIME_VERIFIED', executor: true, adapter: true, note: 'Start + End Frame interpolation executor + UI binding; live Runs 1 & 2 verified 2026-09-05.' },
  { kind: 'reference', runtime: 'RUNTIME_VERIFIED', executor: true, adapter: true, note: 'Ordered Reference Images video executor + UI binding; live Runs 1 & 2 verified 2026-09-05.' },
  { kind: 'videoWatermarkRemove', runtime: 'RUNTIME_LOCAL', executor: true, adapter: true, note: 'Local FDnCNN engine, durable MP4 IDB output; live canvas run and real MP4 download verified 2026-11-11.' },
  { kind: 'imageWatermarkRemove', runtime: 'RUNTIME_LOCAL', executor: true, adapter: true, note: 'Local reverse alpha restoration, durable PNG IDB output; live canvas run and PNG download verified 2026-11-11.' },
  { kind: 'videoUpscale', runtime: 'RUNTIME_PARTIAL', executor: true, adapter: true, note: 'Video upscale executor (1080p/4K) wired; live verification pending. RPC alias remains kind=upscale.' },
  { kind: 'videoLastFrame', runtime: 'RUNTIME_VERIFIED', executor: true, adapter: true, note: 'Browser final-frame extraction and Flow image upload; verified on live Studio canvas 2026-11-11 18:34:59 ICT with exact returned image MediaRef.' },
  { kind: 'videoConcat', runtime: 'RUNTIME_VERIFIED', executor: true, adapter: false, note: 'Client-side WebCodecs / Canvas 2D stitcher.' },
  { kind: 'uploadImage', runtime: 'RUNTIME_VERIFIED', executor: true, adapter: true, note: 'UploadImageExecutor uploads the dropped local image via flow/uploadImage and outputs a real MediaRef.' },
  { kind: 'imageTransform', runtime: 'RUNTIME_PARTIAL', executor: false, adapter: false, note: 'Provider shape partially verified (HTTP 400 on incomplete payload).' },
  { kind: 'imageUpscale', runtime: 'RUNTIME_PARTIAL', executor: true, adapter: true, note: 'Image upscale executor (2K/4K) wired; live verification pending.' },
  { kind: 'cancelGeneration', runtime: 'RUNTIME_PARTIAL', executor: false, adapter: true, note: 'cancelGeneration verified shape; FAILED_PRECONDITION on terminal media.' },
  { kind: 'gemini', runtime: 'RUNTIME_VERIFIED', executor: true, adapter: true, note: 'Gemini enhance connected to Gateway cx/gpt-5.6-luna.' },
  { kind: 'likenessCheck', runtime: 'UI_ONLY', executor: false, adapter: false, note: 'Eligibility API verified; no executor in V1.' },
  { kind: 'likenessList', runtime: 'UI_ONLY', executor: false, adapter: false, note: 'List API verified; no executor in V1.' },
  { kind: 'characterAssign', runtime: 'UI_ONLY', executor: false, adapter: false, note: 'copyProjectMedia verified; no executor in V1.' },
  { kind: 'characterCreate', runtime: 'RUNTIME_LOCAL', executor: true, adapter: false, note: 'Local Character DNA entity creation with template lock (local abstraction).' },
  { kind: 'creationAgent', runtime: 'UI_ONLY', executor: false, adapter: false, note: 'SSE endpoint documented; not in V1 path.' },
  { kind: 'condition', runtime: 'UI_ONLY', executor: false, adapter: false, note: 'Local branch concept (Phase 13).' },
  { kind: 'delay', runtime: 'UI_ONLY', executor: false, adapter: false, note: 'Local utility (Phase 13).' },
  { kind: 'note', runtime: 'UI_ONLY', executor: false, adapter: false, note: 'Local annotation.' },
  { kind: 'storyboardSplit', runtime: 'RUNTIME_LOCAL', executor: true, adapter: false, note: 'Tự động cắt lưới Storyboard 3x3 thành 9 shot images độc lập.' },
  { kind: 'sceneGroup', runtime: 'RUNTIME_LOCAL', executor: true, adapter: false, note: 'Group container tổ chức và quản lý phân cảnh.' },
];

export function runtimeClassFor(kind: string): RuntimeCapabilityClass {
  return runtimeCapabilityMatrix.find((row) => row.kind === kind)?.runtime ?? 'COMING_SOON';
}

