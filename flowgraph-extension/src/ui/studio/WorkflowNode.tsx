import { readCachedProviderMediaUrl, cacheProviderMediaFromUrl, saveCachedProviderVideoDataUrl } from '../../runtime/assets/ProviderMediaCache';
import React, { useState } from 'react';
import { Handle, Position, useUpdateNodeInternals, type NodeProps } from '@xyflow/react';
import {
  AlertCircle,
  Box,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Crop,
  Database,
  Download,
  ExternalLink,
  Loader2,
  Maximize2,
  Play,
  SkipForward,
  Sparkles,
  Square,
  Copy,
} from 'lucide-react';
import type { FlowNode, FlowNodeData } from './model';
import { capabilityFor } from './capabilities';
import {
  modelFamilyOptions,
  durationOptions,
  aspectRatioOptions,
  videoResolutionOptions,
} from './flowModelRegistry';
import { portsForKind, portTypeClass } from './ports';
import { CompatibleNodesMenu } from './nodes/base/CompatibleNodesMenu';
import { CustomCombobox } from './nodes/base/CustomCombobox';
import { SafeImage } from './media/SafeImage';
import { SafeVideoPlayer } from './media/SafeVideoPlayer';
import { claimVideoPlayback } from './media/videoPlaybackCoordinator';
import { createEphemeralBlobUrl, createTrackedBlobUrl } from './media/tempBlobRegistry';
import { isSafeMediaDisplayUrl } from '../../shared/security';
import { isImeComposing } from './canvasKeyboard';

import { getPresentationSpec, isVideoPresentationNode } from './nodePresentationSpec';
import {
  VIDEO_DURATION_OPTIONS,
  VIDEO_UPSCALE_RESOLUTIONS,
  formatPlayerTimestamp,
  gatewayModelOptions,
} from './nodeUiContracts';
import {
  PROVIDER_MEDIA_CTA,
  UPLOAD_BROWSE_COPY,
  UPLOAD_DROP_COPY,
  UPLOAD_READY_COPY,
  classifyLocalFile,
  isProviderInputKind,
  mediaNodeSettingsRows,
  shouldShowProviderSuccessBadge,
  shortMediaId,
  validateManualProviderMediaFields,
  type VerifiedGraphMedia,
} from './mediaInputUi';
import { isLocalMediaKey } from '../../runtime/mediaProvenance';
import { isImageArtifact, acquireImageArtifactUrl } from '../../runtime/image/ImageArtifactStore';
import { isStitchArtifact, acquireStitchArtifactUrl } from '../../runtime/stitch/StitchArtifactStore';
import { RealGoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { playVerified, recoverExactVideoShared, shouldRecoverVideoSource } from './videoPlaybackRecovery';
import { friendlyError, type ErrorAction } from './errorCopy';
import { downloadFileName, saveMediaToDisk } from './mediaDownload';
import { parseConfigFromPrompt } from './promptConfigParser';

function NodeIcon({ kind, size = 13 }: { kind: string; size?: number }) {
  const spec = getPresentationSpec(kind);
  const IconComp = spec.icon;
  return <IconComp size={size} />;
}

export function inferredResult(data: FlowNodeData): any {
  if ((data.result as any)?.text) return data.result;
  // Stable provider identity/type survives signed-URL stripping on reload.
  if (data.result?.mediaId || data.result?.previewUrl) {
    const r = data.result;
    const withProj = (!r.projectId && data.config?.projectId) ? { ...r, projectId: data.config.projectId } : r;
    return withProj;
  }
  const previewUrl = data.config.resultUrl ?? data.config.previewUrl ?? data.config.outputUrl;
  const mediaId = data.result?.mediaId ?? data.config.mediaId;
  const explicitType = data.config.resultType?.toLowerCase();
  if (data.result?.mediaId || data.config.mediaId) {
    return {
      type: explicitType === 'video' || data.preview === 'video' || isVideoPresentationNode(data.kind) ? 'video' : 'image',
      previewUrl: data.result?.previewUrl || previewUrl || '',
      mediaId: data.result?.mediaId ?? data.config.mediaId,
      mimeType: data.result?.mimeType ?? data.config.mimeType,
      fileName: data.result?.fileName ?? data.config.fileName,
      projectId: data.result?.projectId ?? data.config?.projectId,
    };
  }
  if (!previewUrl) return undefined;
  return {
    type: explicitType === 'video' || data.preview === 'video' || isVideoPresentationNode(data.kind) ? 'video' : 'image',
    previewUrl,
    mediaId,
    mimeType: data.config.mimeType,
    fileName: data.config.fileName,
    projectId: data.config.projectId,
  };
}

function compactModel(value?: string) {
  if (!value) return undefined;
  return value
    .replace('🍌 ', '')
    .replace('SERVICE_TIER_', '')
    .replace(' (NARWHAL)', '')
    .replace(' (Landscape)', '')
    .replace(' (Portrait)', '')
    .replace('Veo 3.1 - Lite', 'Veo Lite')
    .replace('Veo 3.1 – Lite', 'Veo Lite')
    .replace('Veo 3.1 - Fast', 'Veo Fast')
    .replace('Veo 3.1 – Fast', 'Veo Fast')
    .replace('Veo 3.1 - Quality', 'Veo Quality')
    .replace('Veo 3.1 – Quality', 'Veo Quality')
    .replace('Veo 3.1 - ', 'Veo ')
    .replace('Veo 3.1 – ', 'Veo ')
    .replace('Omni 1.1 Flash', 'Omni')
    .replace('Omni Flash', 'Omni')
    .replace('Nano Banana 2 Lite', 'Banana Lite')
    .replace('Nano Banana Pro', 'Banana Pro')
    .replace('Nano Banana 2', 'Banana 2');
}

function shortAspect(value?: string) {
  if (!value) return undefined;
  return value.match(/\d+:\d+/)?.[0] ?? value;
}

const PROMPT_DRAFT_COMMIT_DEBOUNCE_MS = 260;

const ELLIPSIS_TRUNCATE_STYLE: React.CSSProperties = {
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const TABULAR_NUMS_STYLE: React.CSSProperties = {
  fontVariantNumeric: 'tabular-nums',
};

const TABULAR_ELLIPSIS_STYLE: React.CSSProperties = {
  ...ELLIPSIS_TRUNCATE_STYLE,
  ...TABULAR_NUMS_STYLE,
};

type NodeVisualState = 'running' | 'success' | 'cache' | 'queued' | 'skipped' | 'error';

const NODE_STATUS_META: Record<NodeVisualState, { label: string; title: string; badgeClass: string }> = {
  running: { label: 'Đang tạo', title: 'Đang tạo media', badgeClass: 'running status-running' },
  success: { label: 'Hoàn tất', title: 'Đã hoàn tất', badgeClass: 'completed status-success' },
  cache: { label: 'Cache', title: 'Dùng kết quả từ Cache', badgeClass: 'cache status-cache' },
  queued: { label: 'Đang chờ', title: 'Đang chờ tới lượt', badgeClass: 'queued status-queued' },
  skipped: { label: 'Bỏ qua', title: 'Đã bỏ qua bước này', badgeClass: 'skipped status-skipped' },
  error: { label: 'Lỗi', title: 'Gặp lỗi khi chạy', badgeClass: 'failed status-error' },
};

const DEFAULT_VIDEO_MODELS = ['Omni 1.2 Flash', 'Veo 3.1 - Lite'];
const DEFAULT_IMAGE_MODELS = ['🍌 Nano Banana Pro', '🍌 Nano Banana 2', '🍌 Nano Banana 2 Lite'];
const DEFAULT_VIDEO_RATIOS = ['16:9', '9:16'];
const DEFAULT_IMAGE_RATIOS = ['16:9', '4:3', '1:1', '3:4', '9:16'];
const DEFAULT_VIDEO_RESOLUTIONS = ['720p', '360p'];
const AVAILABLE_BATCH_OPTIONS = ['1', '2', '3', '4'].map((b) => ({ value: b, label: `x${b}` }));
const IMAGE_INDEX_OPTIONS = [0, 1, 2, 3].map((index) => ({ value: String(index), label: `Ảnh ${index + 1}` }));
const GEMINI_STYLE_OPTIONS = [
  { value: 'AUTO', label: 'Tự động' },
  { value: 'CINEMATIC', label: 'Điện ảnh' },
  { value: 'ANIME', label: 'Anime / Manga' },
  { value: 'PHOTOREALISTIC', label: 'Ảnh chụp thật' },
];
const CONCAT_FPS_OPTIONS = [24, 25, 30, 60].map(fps => ({ value: String(fps), label: fps + ' FPS' }));
const CONCAT_TRANSITION_OPTIONS = [
  { value: 'crossfade', label: 'Mờ chồng (0.5s)' },
  { value: 'crossfade_1s', label: 'Mờ chồng (1.0s)' },
  { value: 'cut', label: 'Cắt thẳng' },
];
const STORYBOARD_GRID_OPTIONS = [
  { value: '3x3', label: 'Cửu cung (3x3 · 9 cảnh)' },
  { value: '2x2', label: 'Lưới 4 ô (2x2 · 4 cảnh)' },
];
const CLEAN_BORDERS_OPTIONS = [
  { value: 'true', label: 'Bật khử viền' },
  { value: 'false', label: 'Giữ nguyên viền' },
];
const VIDEO_UPSCALE_OPTIONS = VIDEO_UPSCALE_RESOLUTIONS.map((value) => ({
  value,
  label: value === '4K' ? '4K UHD (Ultra)' : value === '1080p' ? '1080p FHD' : value === '720p' ? '720p (Bản gốc)' : '270p GIF',
}));
const IMAGE_UPSCALE_OPTIONS = [
  { value: '1K', label: '1K (Bản gốc)' },
  { value: '2K', label: 'Nâng cấp 2K' },
  { value: '4K', label: 'Nâng cấp 4K (Ultra)' },
];

// Preview/playback is best-effort and never an error (user decision 2026-10-31):
// a missing or expired preview stays in a quiet neutral state (timestamp only),
// never an error overlay, and never blocks a node or the downstream chain.
const PLAYBACK_NOT_VERIFIED = '';
const PLAYBACK_UNAVAILABLE = '';
const PLAYBACK_RECOVERING = '';
const PLAYBACK_REFRESHING = '';
const PLAYBACK_READY = '';
const PLAYBACK_CHECKING = '';
const PLAYBACK_FAILED = '';
const PLAYBACK_RECOVERED_FAILED = '';
const PLAYBACK_PLAY_FAILED = '';

function WorkflowNodeImpl({ id, data, selected }: NodeProps<FlowNode>) {
  const result = React.useMemo(() => inferredResult(data), [data]);
  const mediaMetaSummary = React.useMemo(() => {
    if (!['uploadImage', 'imageInput', 'videoInput', 'mediaInput'].includes(data.kind)) return '';
    return mediaNodeSettingsRows({ kind: data.kind, status: data.status, config: data.config, result })
      .map((row) => `${row.label}: ${row.value}`)
      .join(' · ');
  }, [data.kind, data.status, data.config, result]);
  const expectedBatchCount = data.kind === 't2i' ? Number(data.config.batchCount ?? '1') : 1;
  const rawBatchImages = (data.runReceipt as { outputs?: { images?: unknown } } | undefined)?.outputs?.images;
  const batchImages = data.kind === 't2i' && data.status === 'success' && expectedBatchCount > 1
    && Array.isArray(rawBatchImages) && rawBatchImages.length === expectedBatchCount
    ? (rawBatchImages as Array<{ type?: string; value?: { mediaId?: string; projectId?: string; type?: string } }>)
      .filter((item) => item?.type === 'image' && item.value?.type === 'IMAGE'
        && typeof item.value.mediaId === 'string' && typeof item.value.projectId === 'string')
    : [];
  const batchProjectIds = new Set(batchImages.map((item) => item.value?.projectId));
  const batchMediaIds = new Set(batchImages.map((item) => item.value?.mediaId));
  const hasValidBatchImages = batchImages.length === expectedBatchCount
    && batchProjectIds.size === 1 && batchMediaIds.size === expectedBatchCount;
  const spec = getPresentationSpec(data.kind);
  const archetype = spec.archetype;
  const isVideoNode = isVideoPresentationNode(data.kind);
  const isPrompt = archetype === 'prompt';
  const isGemini = archetype === 'gemini';
  const isCharacter = archetype === 'character-card';
  const isDownload = archetype === 'download';
  const isLogicOrUtility = archetype === 'logic' || archetype === 'utility';

  // Trạng thái Thu Gọn / Mở Rộng Node Siêu Tối Giản
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [showErrorDetail, setShowErrorDetail] = useState(false);
  const [isEditingPrompt, setIsEditingPrompt] = useState(false);
  const [promptDraft, setPromptDraft] = useState<string>(data.config.prompt ?? '');
  const promptDraftRef = React.useRef<string>(data.config.prompt ?? '');
  const lastCommittedPromptRef = React.useRef<string>(data.config.prompt ?? '');
  const promptCommitTimerRef = React.useRef<number | null>(null);
  const promptInputRef = React.useRef<HTMLTextAreaElement>(null);

  React.useEffect(() => {
    const incoming = data.config.prompt ?? '';
    if (!isEditingPrompt) {
      setPromptDraft(incoming);
      promptDraftRef.current = incoming;
      lastCommittedPromptRef.current = incoming;
    }
  }, [data.config.prompt, isEditingPrompt]);

  const commitPromptDraft = React.useCallback((nextPrompt: string) => {
    if (promptCommitTimerRef.current !== null) {
      window.clearTimeout(promptCommitTimerRef.current);
      promptCommitTimerRef.current = null;
    }
    if (nextPrompt === lastCommittedPromptRef.current) return;
    lastCommittedPromptRef.current = nextPrompt;
    const parsed = parseConfigFromPrompt(nextPrompt);
    const updates: Record<string, string> = { prompt: nextPrompt };
    if (parsed.aspectRatio) updates.aspectRatio = parsed.aspectRatio;
    if (parsed.duration) updates.duration = parsed.duration;
    if (parsed.resolution) updates.resolution = parsed.resolution;
    if (parsed.batchCount) updates.batchCount = parsed.batchCount;
    if (parsed.modelKeyword) updates.model = parsed.modelKeyword;
    window.dispatchEvent(new CustomEvent('flowgraph:update-config-batch', {
      detail: { nodeId: id, updates },
    }));
    window.dispatchEvent(new CustomEvent('flowgraph:prompt-parsed-config', {
      detail: { sourceNodeId: id, parsed },
    }));
  }, [id]);

  React.useEffect(() => {
    return () => {
      if (promptCommitTimerRef.current !== null) {
        window.clearTimeout(promptCommitTimerRef.current);
        promptCommitTimerRef.current = null;
        commitPromptDraft(promptDraftRef.current);
      }
    };
  }, [commitPromptDraft]);
  const [activeComboboxId, setActiveComboboxId] = useState<string | null>(null);
  const setGlobalComboboxId = React.useCallback((next: string | null) => {
    window.dispatchEvent(new CustomEvent('flowgraph:combobox-open', { detail: { id: next } }));
    setActiveComboboxId(next);
  }, []);
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);
  const [verifiedMedia, setVerifiedMedia] = useState<VerifiedGraphMedia[]>([]);
  const [manualMediaId, setManualMediaId] = useState('');
  const [manualProjectId, setManualProjectId] = useState('');
  const [manualMediaError, setManualMediaError] = useState('');
  const [manualMediaType, setManualMediaType] = useState<'IMAGE' | 'VIDEO'>(data.kind === 'videoInput' ? 'VIDEO' : 'IMAGE');
  const submitManualProviderMedia = () => {
    const fields = validateManualProviderMediaFields(manualMediaId, manualProjectId);
    if (!fields.ok) {
      setManualMediaError(fields.message);
      return;
    }
    setManualMediaError('');
    window.dispatchEvent(new CustomEvent('flowgraph:bind-provider-media', {
      detail: {
        nodeId: id,
        kind: data.kind,
        mediaId: fields.mediaId,
        mediaType: data.kind === 'videoInput' ? 'VIDEO' : data.kind === 'mediaInput' ? manualMediaType : 'IMAGE',
        projectId: fields.projectId,
      },
    }));
  };
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const nodeRootRef = React.useRef<HTMLDivElement | null>(null);
  const updateNodeInternals = useUpdateNodeInternals();
  const isUploadImage = data.kind === 'uploadImage' || data.kind === 'imageInput';
  const isProviderInput = isProviderInputKind(data.kind);
  const stagedLocal = Boolean(result?.mediaId && isLocalMediaKey(result.mediaId));

  React.useEffect(() => {
    const handleToggle = (e: Event) => {
      const customEvent = e as CustomEvent<{ nodeId: string; open?: boolean }>;
      if (customEvent.detail?.nodeId === id) {
        setGlobalComboboxId(customEvent.detail.open ? `${id}-model` : null);
      }
    };
    window.addEventListener('flowgraph:toggle-settings', handleToggle);
    return () => window.removeEventListener('flowgraph:toggle-settings', handleToggle);
  }, [id, setGlobalComboboxId]);

  React.useEffect(() => {
    const handleGlobalCombobox = (e: Event) => {
      const nextId = (e as CustomEvent<{ id: string | null }>).detail?.id ?? null;
      if (nextId === null || !nextId.startsWith(`${id}-`)) {
        setActiveComboboxId(null);
      } else {
        setActiveComboboxId(nextId);
      }
    };
    window.addEventListener('flowgraph:combobox-open', handleGlobalCombobox);
    return () => window.removeEventListener('flowgraph:combobox-open', handleGlobalCombobox);
  }, [id]);

  React.useEffect(() => {
    const onVerified = (e: Event) => {
      const detail = (e as CustomEvent<{ nodeId: string; items: VerifiedGraphMedia[] }>).detail;
      if (detail?.nodeId === id) setVerifiedMedia(detail.items ?? []);
    };
    const onBindResult = (e: Event) => {
      const detail = (e as CustomEvent<{ nodeId: string; ok: boolean; message?: string }>).detail;
      if (detail?.nodeId !== id) return;
      if (detail.ok) {
        setManualMediaError('');
        setMediaPickerOpen(false);
      } else {
        setManualMediaError(detail.message || 'Không thể liên kết media.');
      }
    };
    window.addEventListener('flowgraph:verified-media', onVerified);
    window.addEventListener('flowgraph:provider-media-bind-result', onBindResult);
    return () => {
      window.removeEventListener('flowgraph:verified-media', onVerified);
      window.removeEventListener('flowgraph:provider-media-bind-result', onBindResult);
    };
  }, [id]);

  // React Flow caches handle geometry. Any node reflow (ratio, collapse, media/footer
  // changes) must invalidate that cache or edges remain attached to stale coordinates.
  React.useLayoutEffect(() => {
    const root = nodeRootRef.current;
    if (!root) return;
    let frame = 0;
    const refresh = () => {
      updateNodeInternals(id);
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => updateNodeInternals(id));
    };
    refresh();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(refresh) : null;
    observer?.observe(root);
    return () => {
      observer?.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [id, updateNodeInternals]);

  const availableModels = React.useMemo(() => {
    const models = modelFamilyOptions(data.kind, data.config);
    if (models.length) return models;
    return isVideoNode ? DEFAULT_VIDEO_MODELS : DEFAULT_IMAGE_MODELS;
  }, [data.kind, data.config, isVideoNode]);

  const availableRatios = React.useMemo(() => {
    const registryRatios = aspectRatioOptions(data.kind, data.config)
      .map((ratio) => shortAspect(ratio) ?? ratio)
      .filter((ratio, index, all) => all.indexOf(ratio) === index);
    if (registryRatios.length) return registryRatios;
    return isVideoNode ? DEFAULT_VIDEO_RATIOS : DEFAULT_IMAGE_RATIOS;
  }, [data.kind, data.config, isVideoNode]);

  const availableDurations = React.useMemo(() => {
    const registryDurations = durationOptions(data.kind, data.config);
    return registryDurations.length ? registryDurations : [...VIDEO_DURATION_OPTIONS];
  }, [data.kind, data.config]);

  const availableResolutions = React.useMemo(() => {
    const registryResolutions = videoResolutionOptions(data.kind, data.config);
    return registryResolutions.length ? registryResolutions : DEFAULT_VIDEO_RESOLUTIONS;
  }, [data.kind, data.config]);

  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackClock, setPlaybackClock] = useState({ current: 0, duration: 0 });
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const [recoveredVideoSource, setRecoveredVideoSource] = useState<{
    identity: string;
    url: string;
    generation: number;
  } | null>(null);
  const [playbackMessage, setPlaybackMessage] = useState(PLAYBACK_NOT_VERIFIED);
  const [recoveryStatus, setRecoveryStatus] = useState<'idle' | 'recovering' | 'recovered' | 'failed'>('idle');
  const recoveryGeneration = React.useRef(0);
  const playAttemptGeneration = React.useRef(0);
  const currentPlaybackIdentity = React.useRef('');
  const currentPlaybackSourceToken = React.useRef('');
  const lastTimeRef = React.useRef(0);
  const recoveryStatusRef = React.useRef<'idle' | 'recovering' | 'recovered' | 'failed'>('idle');
  const isMountedRef = React.useRef(true);
  const stitchLeaseRef = React.useRef<{ release: () => void } | null>(null);
  const leasedImageUrlRef = React.useRef('');
  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      stitchLeaseRef.current?.release();
      stitchLeaseRef.current = null;
    };
  }, []);
  React.useEffect(() => {
    const mediaId = result?.mediaId || '';
    const projectId = result?.projectId || data.config.projectId || '';
    leasedImageUrlRef.current = '';
    if (!isImageArtifact(mediaId) || !projectId) return;
    let active = true;
    let currentLease: { url: string; release: () => void } | null = null;
    void acquireImageArtifactUrl(mediaId, projectId, `workflow-node:${id}`)
      .then((lease) => {
        if (!active || !isMountedRef.current) {
          lease.release();
          return;
        }
        currentLease = lease;
        leasedImageUrlRef.current = lease.url;
      })
      .catch(() => {
        if (active) leasedImageUrlRef.current = '';
      });
    return () => {
      active = false;
      leasedImageUrlRef.current = '';
      currentLease?.release();
    };
  }, [id, result?.mediaId, result?.projectId, data.config.projectId]);
  React.useEffect(() => { recoveryStatusRef.current = recoveryStatus; }, [recoveryStatus]);
  const playbackIdentity = `${result?.projectId || ''}:${result?.mediaId || ''}:${result?.previewUrl || ''}`;
  const recoveredVideoUrl = recoveredVideoSource?.identity === playbackIdentity ? recoveredVideoSource.url : '';
  const playbackSourceGeneration = recoveredVideoSource?.identity === playbackIdentity
    ? recoveredVideoSource.generation
    : 0;
  const playbackSourceToken = `${playbackIdentity}:${playbackSourceGeneration}:${recoveredVideoUrl ? 'recovered' : 'initial'}`;
  currentPlaybackSourceToken.current = playbackSourceToken;
  React.useEffect(() => {
    stitchLeaseRef.current?.release();
    stitchLeaseRef.current = null;
    currentPlaybackIdentity.current = playbackIdentity;
    setRecoveredVideoSource(null);
    setIsPlaying(false);
    setPlaybackClock({ current: 0, duration: 0 });
    setPlaybackMessage(PLAYBACK_NOT_VERIFIED);
    setRecoveryStatus('idle');
    recoveryStatusRef.current = 'idle';
    recoveryGeneration.current = 0;
    playAttemptGeneration.current += 1;
    lastTimeRef.current = 0;
    return () => {
      stitchLeaseRef.current?.release();
      stitchLeaseRef.current = null;
    };
  }, [playbackIdentity]);
  const [activePortMenu, setActivePortMenu] = useState<{ side: 'in' | 'out'; portId: string } | null>(null);
  const [portMenuPos, setPortMenuPos] = useState<{ x: number; y: number } | null>(null);
  const portPointerDownRef = React.useRef<{ x: number; y: number } | null>(null);
  const openPortMenu = (side: 'in' | 'out', portId: string, rect: DOMRect) => {
    setPortMenuPos({
      x: side === 'in' ? rect.left : rect.right,
      y: rect.top + rect.height / 2,
    });
    setActivePortMenu((prev) =>
      prev && prev.side === side && prev.portId === portId ? null : { side, portId },
    );
  };
  React.useEffect(() => {
    currentPlaybackSourceToken.current = playbackSourceToken;
    lastTimeRef.current = 0;
    setPlaybackClock({ current: 0, duration: 0 });
    playAttemptGeneration.current += 1;
  }, [playbackSourceToken]);
  const recoverPlayback = async (refresh = false) => {
    setIsPlaying(false);
    playAttemptGeneration.current += 1;
    const status = recoveryStatusRef.current;
    if ((status !== 'idle' && status !== 'failed') || !result?.mediaId || !result?.projectId) {
      setPlaybackMessage(PLAYBACK_UNAVAILABLE);
      return;
    }
    const gen = ++recoveryGeneration.current;
    const identity = playbackIdentity;
    const currentSource = recoveredVideoUrl || result.previewUrl || '';
    recoveryStatusRef.current = 'recovering';
    setRecoveryStatus('recovering');
    setPlaybackMessage(refresh ? PLAYBACK_REFRESHING : PLAYBACK_RECOVERING);
    try {
      if (isStitchArtifact(result.mediaId)) {
        const lease = await acquireStitchArtifactUrl(result.mediaId, result.projectId, `workflow-node:${id}`);
        if (!isMountedRef.current || recoveryGeneration.current !== gen || currentPlaybackIdentity.current !== identity) {
          lease.release();
          return;
        }
        stitchLeaseRef.current?.release();
        stitchLeaseRef.current = lease;
        setRecoveredVideoSource({ identity, url: lease.url, generation: gen });
        recoveryStatusRef.current = 'recovered';
        setRecoveryStatus('recovered');
        setPlaybackMessage(PLAYBACK_READY);
        return;
      }
      const cachedVideo = await readCachedProviderMediaUrl(result.projectId, result.mediaId);
      if (cachedVideo) {
        if (recoveryGeneration.current !== gen || currentPlaybackIdentity.current !== identity) return;
        setRecoveredVideoSource({ identity, url: cachedVideo, generation: gen });
        recoveryStatusRef.current = 'recovered';
        setRecoveryStatus('recovered');
        setPlaybackMessage(PLAYBACK_READY);
        return;
      }
      const adapter = new RealGoogleFlowAdapter();
      // Mount-time recovery stays strictly passive (IDB cache / read-only DOM /
      // batch status) so mounting many completed video cards cannot flood the
      // Flow tab's serial editor queue or starve Stitch. Explicit user clicks
      // ("Xem video") pass refresh=true to drive Flow's exact-video download UI.
      const requestStatus = (payload: Parameters<typeof adapter.waitForMedia>[0]) => adapter.waitForMedia(payload);
      const url = await recoverExactVideoShared(result.mediaId, result.projectId, requestStatus, refresh);
      if (recoveryGeneration.current !== gen || currentPlaybackIdentity.current !== identity) return;
      if (!refresh && url === currentSource) throw new Error('Unchanged source');
      if (url.startsWith('data:video/mp4;base64,')) {
        void saveCachedProviderVideoDataUrl(result.projectId, result.mediaId, url);
      } else {
        cacheProviderMediaFromUrl(result.projectId, result.mediaId, url);
      }
      setRecoveredVideoSource({ identity, url, generation: gen });
      recoveryStatusRef.current = 'recovered';
      setRecoveryStatus('recovered');
      setPlaybackMessage(PLAYBACK_READY);
    } catch (error) {
      if (recoveryGeneration.current === gen && currentPlaybackIdentity.current === identity) {
        // Log deferred preview recovery as info with serialized telemetry so Chrome's
        // extension error console does not emit a false "[object Object]" warning badge.
        console.info('[FlowGraph] Video preview recovery', JSON.stringify({
          nodeId: id,
          mediaId: result?.mediaId,
          code: typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : 'UNKNOWN',
          reason: error instanceof Error ? error.message.slice(0, 180).replace(/https?:\/\/\S+/g, '[url]') : 'unknown',
        }));
        recoveryStatusRef.current = 'failed';
        setRecoveryStatus('failed');
        setPlaybackMessage(PLAYBACK_FAILED);
      }
    }
  };
  React.useEffect(() => {
    const isLocalStitchVideo = data.kind === 'videoInput' && isStitchArtifact(result?.mediaId);
    if (
      (!isLocalStitchVideo && result?.type !== 'video')
      || !result?.mediaId
      || !result?.projectId
      || recoveredVideoUrl
      || recoveryStatusRef.current !== 'idle'
      || (!isLocalStitchVideo && !shouldRecoverVideoSource(result.previewUrl))
      || (isLocalStitchVideo && Boolean(result.previewUrl))
    ) return;
    // A provider generation may return a verified Media ID but no playable URL,
    // or a handed-off local stitch-idb videoInput may need its IndexedDB blob URL
    // rehydrated after reload. Keep mount-time recovery strictly passive.
    void recoverPlayback(false);
  }, [playbackIdentity, recoveredVideoUrl, data.kind, result?.type, result?.mediaId, result?.projectId, result?.previewUrl]);

  // Committed clock handler: only verifies the currently mounted source after
  // real timeline progress. Metadata/canplay and stale-source events never count.
  const handleClock = (current: number, duration: number, sourceToken: string) => {
    if (sourceToken !== currentPlaybackSourceToken.current) return;
    const prev = lastTimeRef.current;
    setPlaybackClock({ current, duration });
    const video = videoRef.current;
    if (video && !video.paused && current > prev + 0.05 && current > 0) {
      setIsPlaying(true);
      setPlaybackMessage('');
      if (recoveryStatusRef.current === 'failed') {
        recoveryStatusRef.current = 'idle';
        setRecoveryStatus('idle');
      }
    }
    lastTimeRef.current = Math.max(lastTimeRef.current, current);
  };

  const visibleInputs = React.useMemo(
    () =>
      portsForKind(data.kind).inputs
        .filter((port) => port.connectable !== false)
        // UX rule: Prompt is always the lowest input port when a node has multiple inputs.
        .sort((a, b) => Number(a.id === 'prompt') - Number(b.id === 'prompt')),
    [data.kind],
  );
  const visibleOutputs = React.useMemo(
    () =>
      portsForKind(data.kind).outputs.filter((port) => {
        if (port.connectable === false) return false;
        if (data.kind === 't2i') {
          const batch = Number(String(data.config.batchCount ?? '1').trim().replace(/^x/i, ''));
          const isMulti = Number.isInteger(batch) && batch > 1 && batch <= 4;
          if (port.id === 'image' && isMulti) return false;
          if (port.id === 'images' && !isMulti) return false;
        }
        if (data.kind === 'storyboardSplit' && data.config.gridFormat === '2x2' && /^shot[5-9]$/.test(port.id)) {
          return false;
        }
        return true;
      }),
    [data.kind, data.config.batchCount, data.config.gridFormat],
  );

  React.useLayoutEffect(() => {
    updateNodeInternals(id);
  }, [id, isCollapsed, visibleInputs.length, visibleOutputs.length, data.config.batchCount, data.config.gridFormat, updateNodeInternals]);

  const nodeVisualState: NodeVisualState | null =
    data.status === 'running'
      ? 'running'
      : data.status === 'failed'
        ? 'error'
        : data.status === 'queued'
          ? 'queued'
          : data.status === 'skipped'
            ? 'skipped'
            : data.cacheHit === true
              && (data.status === 'success' || shouldShowProviderSuccessBadge({ status: data.status, mediaId: result?.mediaId }))
              ? 'cache'
              : shouldShowProviderSuccessBadge({ status: data.status, mediaId: result?.mediaId })
                ? 'success'
                : null;
  const nodeStatusMeta = NODE_STATUS_META;
  const configuredPreviewAspect = (shortAspect(data.config.aspectRatio) || '16:9').replace(':', ' / ');
  const [detectedAspect, setDetectedAspect] = React.useState<string | null>(null);
  React.useEffect(() => {
    setDetectedAspect(null);
  }, [result?.mediaId, result?.previewUrl]);
  const previewAspect = detectedAspect || configuredPreviewAspect;
  // While a media node is actively generating (badge shows "Đang tạo") the body
  // used to still read "Chưa có video", which looks like a failure. Show a
  // progress-aware copy instead — video takes minutes on Flow, so set expectations.
  const isGeneratingMedia = data.status === 'running'
    && !result?.mediaId
    && (spec.isMediaHolder || isVideoNode)
    && !['videoInput', 'mediaInput', 'download'].includes(data.kind);
  const hasConfiguredMedia = Boolean(data.config.mediaId || result?.mediaId);
  const emptyMediaCopy = result?.type === 'video' && result?.mediaId
    ? 'Video đã tạo'
    : data.kind === 'videoInput'
      ? (hasConfiguredMedia ? 'Đã chọn video' : 'Chưa chọn video')
      : data.kind === 'imageInput'
        ? (hasConfiguredMedia ? 'Đã chọn ảnh' : 'Chưa chọn ảnh')
        : ['download', 'mediaInput'].includes(data.kind)
          ? (hasConfiguredMedia ? 'Đã chọn media' : 'Chưa có media')
          : isGeneratingMedia
            ? isVideoNode
              ? 'Đang tạo video… (có thể mất vài phút)'
              : 'Đang tạo ảnh…'
            : isVideoNode
              ? 'Chưa có video'
              : 'Chưa có ảnh';
  const portTop = (index: number, count: number): string => {
    if (count <= 1) return '50%';
    if (isCollapsed) {
      const step = 64 / (count - 1);
      return `${18 + index * step}%`;
    }
    if (count === 2) return index === 0 ? '33%' : '67%';
    if (count === 3) return ['25%', '50%', '75%'][index] ?? '50%';
    if (count === 4) return ['20%', '40%', '60%', '80%'][index] ?? '50%';
    // Cho các node có mật độ cổng cao (như Storyboard Cửu Cung 9 shots):
    // bắt đầu từ 19% (dưới hẳn thanh header ~44px) đến 91% để Shot 1–9 phân bổ đều dọc thân card,
    // không đè lên header, badge Đang tạo hay góc bo dưới.
    const step = 72 / (count - 1);
    return `${19 + index * step}%`;
  };

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    const video = videoRef.current;
    if (video && (recoveredVideoUrl || result?.previewUrl)) {
      if (isPlaying) {
        playAttemptGeneration.current += 1;
        video.pause();
        setIsPlaying(false);
      } else {
        claimVideoPlayback(video);
        const identity = playbackIdentity;
        const sourceToken = playbackSourceToken;
        const attempt = ++playAttemptGeneration.current;
        setPlaybackMessage(PLAYBACK_CHECKING);
        void playVerified(video).then((playing) => {
          if (
            currentPlaybackIdentity.current !== identity
            || currentPlaybackSourceToken.current !== sourceToken
            || playAttemptGeneration.current !== attempt
          ) return;
          if (playing || (!video.paused && video.currentTime > 0)) {
            setIsPlaying(true);
            setPlaybackMessage('');
          } else {
            setIsPlaying(false);
            setPlaybackMessage(PLAYBACK_PLAY_FAILED);
          }
        });
      }
    } else {
      playAttemptGeneration.current += 1;
      setIsPlaying(false);
    }
  };

  const dispatchUpdate = (key: string, value: string) => {
    window.dispatchEvent(new CustomEvent('flowgraph:update-config', { detail: { nodeId: id, key, value } }));
  };

  // Save through chrome.downloads only: a cross-origin <a download> made Chrome
  // navigate the Studio tab to the mp4 (live 2026-10-31 09:11) and saved nothing.
  const handleDownloadClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    void (async () => {
      const mediaId = result?.mediaId || '';
      // DownloadExecutor now preserves projectId. Older persisted workflows may
      // lack it, so use the active FlowGraph project only for an exact-ID lookup.
      const storedActiveProject = (() => {
        try {
          return JSON.parse(localStorage.getItem('flowgraph.activeProject') || 'null') as {
            projectId?: string;
            projectName?: string;
          } | null;
        } catch {
          return null;
        }
      })();
      const activeProject = storedActiveProject?.projectId || '';
      const projectName = storedActiveProject?.projectName || '';
      const projectId = result?.projectId || data.config.projectId || activeProject;
      let url = recoveredVideoUrl || leasedImageUrlRef.current || result?.previewUrl || '';
      let ephemeralDownloadLease: { url: string; release: () => void } | null = null;
      try {
        if (!url && isImageArtifact(mediaId) && projectId) {
          try {
            ephemeralDownloadLease = await acquireImageArtifactUrl(mediaId, projectId, `workflow-node-dl:${id}`);
            url = ephemeralDownloadLease.url;
          } catch { /* leave download unavailable when exact local image is missing */ }
        }
        if (!url && isStitchArtifact(mediaId) && projectId) {
          try {
            ephemeralDownloadLease = await acquireStitchArtifactUrl(mediaId, projectId, `workflow-node-dl:${id}`);
            url = ephemeralDownloadLease.url;
          } catch { /* leave download unavailable when exact local stitch video is missing */ }
        }
        if (!url && result?.type === 'image' && mediaId && projectId && !isImageArtifact(mediaId)) {
          try {
            const response = await new RealGoogleFlowAdapter().waitForMedia({ mediaId, projectId, mediaType: 'IMAGE' });
            const image = response.media;
            if (response.status === 'SUCCESSFUL' && image && image.mediaId === mediaId
              && image.projectId === projectId && image.type === 'IMAGE'
              && typeof image.previewUrl === 'string' && /^https:\/\//i.test(image.previewUrl)) {
              url = image.previewUrl;
            }
          } catch { /* The provider status endpoint may be unavailable after UI generation. */ }
        }
        if (!url && result?.type === 'image' && mediaId) {
          // The exact node's ImagePreview may already hold verified image bytes
          // as an extension-owned blob URL, even when provider metadata is stale.
          const img = nodeRootRef.current?.querySelector('img');
          const displayed = img?.complete && img.naturalWidth > 0 ? img.currentSrc || img.src : '';
          if (/^(?:blob:|https:\/\/)/i.test(displayed)) url = displayed;
        }
        const needsFresh = !isStitchArtifact(mediaId) && (!url || url.startsWith('blob:') || mediaId.startsWith('stitch-'));
        if (needsFresh && mediaId && projectId && result?.type !== 'image') {
          try {
            const adapter = new RealGoogleFlowAdapter();
            url = await recoverExactVideoShared(mediaId, projectId, (payload) => adapter.waitForMedia(payload), false);
          } catch { /* keep whatever source we had */ }
        }
        const configName = typeof data.config.fileName === 'string' ? data.config.fileName.trim() : '';
        const filename = downloadFileName({
          base: result?.fileName || configName || `flowgraph-${result?.type || 'media'}`,
          type: result?.type,
          mimeType: result?.mimeType,
          mediaId,
        });
        const category = data.kind === 'videoConcat'
          ? 'master'
          : result?.type === 'image'
            ? 'keyframes'
            : 'scenes';
        const saved = await saveMediaToDisk({
          url,
          filename,
          projectId: projectId || undefined,
          projectName: projectName || undefined,
          category,
        });
        console.info('[FlowGraph] download', JSON.stringify(saved.ok ? { ok: true, file: saved.filename } : { ok: false, reason: saved.error }));
      } finally {
        ephemeralDownloadLease?.release();
      }
    })();
  };
  const handleOpenClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const targetUrl = recoveredVideoUrl || result?.previewUrl;
    if (!targetUrl) return;

    // 1. If video element exists and is playable, prioritize fullscreen toggle for seamless view
    if (videoRef.current && typeof videoRef.current.requestFullscreen === 'function') {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => { });
        return;
      }
      videoRef.current.requestFullscreen().then(() => {
        if (videoRef.current?.paused) {
          claimVideoPlayback(videoRef.current);
          videoRef.current.play().catch(() => { });
        }
      }).catch(() => {
        openMediaInCleanTab(targetUrl);
      });
      return;
    }

    openMediaInCleanTab(targetUrl);
  };

  function openMediaInCleanTab(url: string) {
    if (!isSafeMediaDisplayUrl(url)) return;
    if (url.startsWith('data:')) {
      fetch(url)
        .then((res) => res.blob())
        .then((blob) => {
          const blobUrl = createEphemeralBlobUrl(blob);
          window.open(blobUrl, '_blank', 'noopener,noreferrer');
        })
        .catch(() => {
          if (isSafeMediaDisplayUrl(url)) window.open(url, '_blank', 'noopener,noreferrer');
        });
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }

  const runErrorAction = (action: ErrorAction) => {
    if (action.kind === 'FLOW_UI') {
      window.dispatchEvent(new CustomEvent('flowgraph:run-workflow', {
        detail: { mode: 'continue', transport: 'FLOW_UI', confirmed: true },
      }));
    } else if (action.kind === 'RETRY') {
      window.dispatchEvent(new CustomEvent('flowgraph:retry-node', { detail: { nodeId: id } }));
    } else if (action.kind === 'DOWNGRADE_1080P') {
      const targetKey = data.kind === 'videoUpscale' || data.kind === 'imageUpscale'
        ? 'targetResolution'
        : 'resolution';
      dispatchUpdate(targetKey, data.kind === 'imageUpscale' ? '2K' : '1080p');
    } else if (action.kind === 'REFRESH_FLOW' || action.kind === 'OPEN_FLOW') {
      window.open('https://flow.google.com/', '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div
      ref={nodeRootRef}
      data-node-status={nodeVisualState ?? 'idle'}
      className={`flow-card-stitch media-first-node archetype-${archetype} ${spec.isMediaHolder ? 'has-media-surface' : 'has-text-surface'} ${data.kind} ${data.tone} ${selected ? 'selected' : ''} ${nodeVisualState === 'running' ? 'running' : ''} ${nodeVisualState === 'success' ? 'completed' : ''} ${nodeVisualState === 'cache' ? 'cached' : ''} ${nodeVisualState === 'queued' ? 'queued' : ''} ${nodeVisualState === 'skipped' ? 'skipped' : ''} ${nodeVisualState === 'error' ? 'error' : ''} ${isCollapsed ? 'collapsed-node' : ''}`}
      style={{
        minHeight: data.kind === 'storyboardSplit' ? (data.config.gridFormat === '2x2' ? 300 : 416) : undefined,
        minWidth: data.kind === 'storyboardSplit' ? 336 : undefined,
      }}
    >
      {/* Wrapper bo góc đầu thẻ: cắt gọn thanh trạng thái (nhất là sọc running) theo bán kính 11px của viền thẻ */}
      <div className="flow-card-top-chrome">
        {/* Thanh chỉ báo trạng thái đầu thẻ — rõ nét ở mức zoom 45%–50% */}
        {nodeVisualState ? (
          <div className={`node-status-bar status-${nodeVisualState}`} aria-hidden="true" />
        ) : null}

        {/* 1. Header Siêu Tối Giản */}
        <div className="flow-card-header">
        <div className="card-header-left" style={{ flex: '1 1 auto', minWidth: 0, overflow: 'hidden' }}>
          <span className={`card-icon-wrap ${data.tone}`} aria-hidden="true" style={{ flexShrink: 0 }}>
            <NodeIcon kind={data.kind} size={13} />
          </span>
          {(() => {
            const cardTitle = data.kind === 'download'
              ? (result?.type === 'image' ? 'Xuất ảnh' : result?.type === 'video' ? 'Xuất video' : 'Xuất media')
              : (data.title || data.kind);
            return (
              <strong className="card-title" title={cardTitle} style={ELLIPSIS_TRUNCATE_STYLE}>
                {cardTitle}
              </strong>
            );
          })()}
          {data.kind === 'imageWatermarkRemove' && result?.watermarkStatus === 'unchanged' ? (
            <span className="node-experimental-badge" title={result.watermarkReason || 'Ảnh gốc không thay đổi'}>Giữ ảnh gốc</span>
          ) : null}
          {capabilityFor(data.kind).experimental ? (
            <span className="node-experimental-badge" title="Chưa xác minh hoàn chỉnh trên runtime thực tế">Thử nghiệm</span>
          ) : null}
        </div>

        <div className="card-header-right" style={{ flexShrink: 0 }}>
          {nodeVisualState ? (
            <span
              className={`badge-stitch ${nodeStatusMeta[nodeVisualState].badgeClass}`}
              title={nodeStatusMeta[nodeVisualState].title}
              aria-label={`Trạng thái: ${nodeStatusMeta[nodeVisualState].label}`}
            >
              {nodeVisualState === 'running' ? <Loader2 size={11} className="node-status-spin" aria-hidden="true" /> : null}
              {nodeVisualState === 'success' ? <CheckCircle2 size={11} aria-hidden="true" /> : null}
              {nodeVisualState === 'cache' ? <Database size={11} aria-hidden="true" /> : null}
              {nodeVisualState === 'queued' ? <Clock3 size={11} aria-hidden="true" /> : null}
              {nodeVisualState === 'skipped' ? <SkipForward size={11} aria-hidden="true" /> : null}
              {nodeVisualState === 'error' ? <AlertCircle size={11} aria-hidden="true" /> : null}
              <span className="badge-stitch-label">{nodeStatusMeta[nodeVisualState].label}</span>
            </span>
          ) : null}

          {/* Nút Thu gọn / Mở rộng Node */}
          <button
            type="button"
            className="node-collapse-btn nodrag nopan"
            onClick={(e) => {
              e.stopPropagation();
              setIsCollapsed((prev) => !prev);
            }}
            title={isCollapsed ? 'Mở rộng cấu hình' : 'Thu gọn node'}
            aria-label={isCollapsed ? 'Mở rộng cấu hình' : 'Thu gọn node'}
            aria-expanded={!isCollapsed}
          >
            <ChevronDown size={11} className={`collapse-arrow ${isCollapsed ? 'is-collapsed' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>
      </div>

      {/* Dedicated drag contact kept outside clipped top chrome so its hit target stays intact. */}
      <div className="node-drag-point" title="Kéo để di chuyển node" aria-label="Kéo để di chuyển node" />

      {/* Dòng lỗi thân thiện: hiện khi node thất bại (ẩn gọn khi thẻ ở chế độ thu gọn Compact). */}
      {!isCollapsed && data.status === 'failed' && (data.errorMessage || data.errorCode) ? (() => {
        const fe = friendlyError(data.errorMessage, data.errorCode);
        return (
          <div className="node-error-banner nodrag nopan" role="alert">
            <span className="node-error-text">{fe.message}</span>
            <div className="node-error-actions">
              {fe.action && fe.actionLabel ? (
                <button
                  type="button"
                  className="node-error-action nodrag nopan"
                  onClick={(e) => {
                    e.stopPropagation();
                    runErrorAction(fe.action!);
                  }}
                >
                  {fe.actionLabel}
                </button>
              ) : null}
              {fe.secondaryAction && fe.secondaryActionLabel ? (
                <button
                  type="button"
                  className="node-error-action is-secondary nodrag nopan"
                  onClick={(e) => {
                    e.stopPropagation();
                    runErrorAction(fe.secondaryAction!);
                  }}
                >
                  {fe.secondaryActionLabel}
                </button>
              ) : null}
              <button
                type="button"
                className="node-error-detail-toggle nodrag nopan"
                onClick={(e) => { e.stopPropagation(); setShowErrorDetail((v) => !v); }}
                aria-expanded={showErrorDetail}
              >
                {showErrorDetail ? 'Ẩn chi tiết' : 'Chi tiết'}
              </button>
            </div>
            {showErrorDetail ? (
              <pre className="node-error-raw">
                {fe.raw}
                {data.diagnosticId ? `\nMã chẩn đoán: ${data.diagnosticId}` : ''}
              </pre>
            ) : null}
          </div>
        );
      })() : null}

      {/* 2. Media or Prompt Body */}
      <div className="flow-card-body">
        {isPrompt ? (
          isEditingPrompt ? (
            <textarea
              ref={promptInputRef}
              aria-label="Nội dung prompt"
              className="prompt-textarea nodrag nopan"
              autoFocus
              rows={3}
              value={promptDraft}
              placeholder="Nhập nội dung mô tả prompt tại đây (hỗ trợ tự chỉnh cấu hình: 16:9, 9:16, 8s, 4K, x2, Veo Lite...)"
              onChange={(e) => {
                const newPrompt = e.target.value;
                setPromptDraft(newPrompt);
                promptDraftRef.current = newPrompt;
                if (promptCommitTimerRef.current !== null) {
                  window.clearTimeout(promptCommitTimerRef.current);
                }
                promptCommitTimerRef.current = window.setTimeout(() => {
                  commitPromptDraft(promptDraftRef.current);
                }, PROMPT_DRAFT_COMMIT_DEBOUNCE_MS);
              }}
              onBlur={() => {
                commitPromptDraft(promptDraftRef.current);
                setIsEditingPrompt(false);
              }}
              onKeyDown={(e) => {
                if (isImeComposing(e)) return;
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  commitPromptDraft(promptDraftRef.current);
                  setIsEditingPrompt(false);
                }
              }}
              onMouseDown={(e) => e.stopPropagation()}
              title="Nhập prompt sáng tạo (Bấm ra ngoài hoặc Esc để kết thúc nhập)"
            />
          ) : (
            <div
              className="prompt-display-view"
              role="button"
              tabIndex={0}
              aria-label="Chỉnh sửa nội dung prompt"
              onKeyDown={(e) => {
                if (isImeComposing(e)) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsEditingPrompt(true);
                }
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setIsEditingPrompt(true);
              }}
              onClick={(e) => {
                e.stopPropagation();
                setIsEditingPrompt(true);
              }}
              title="Click hoặc Double-click để chỉnh sửa prompt. Kéo thả để di chuyển node."
              style={{
                minHeight: '68px',
                maxHeight: '120px',
                overflowY: 'auto',
                padding: '8px 10px',
                fontSize: '12px',
                lineHeight: '1.45',
                borderRadius: '6px',
                border: '1px solid transparent',
                cursor: 'pointer',
                userSelect: 'none',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                overflowWrap: 'anywhere',
                transition: 'border-color 0.15s ease, background 0.15s ease',
              }}
            >
              {data.config.prompt?.trim() ? (
                <span>{data.config.prompt}</span>
              ) : (
                <span style={{ opacity: 0.45, fontStyle: 'italic' }}>
                  Nhấp vào đây để soạn thảo câu lệnh prompt...
                </span>
              )}
            </div>
          )
        ) : isGemini ? (
          /* Specialized UI cho Gemini Enhance: Text Box hiển thị prompt điện ảnh đã mở rộng (Read-only output) */
          <div className="gemini-enhance-body">
            <div className="gemini-text-header">
              <span className="gemini-badge">Prompt Điện Ảnh (8K)</span>
              {(data.result as any)?.text && (
                <button
                  type="button"
                  className="gemini-copy-btn nodrag nopan"
                  onClick={(e) => {
                    e.stopPropagation();
                    void navigator.clipboard?.writeText((data.result as any).text || '').catch(() => {});
                  }}
                  title="Sao chép prompt đã mở rộng"
                >
                  <Copy size={11} aria-hidden="true" /> Sao chép
                </button>
              )}
            </div>
            <div
              className="gemini-display-view"
              title="Kéo thả để di chuyển node. Bấm Sao chép để sao chép prompt đã mở rộng."
              style={{
                minHeight: '68px',
                maxHeight: '120px',
                overflowY: 'auto',
                padding: '8px 10px',
                fontSize: '12px',
                lineHeight: '1.45',
                borderRadius: '6px',
                border: '1px solid transparent',
                cursor: 'grab',
                userSelect: 'none',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                overflowWrap: 'anywhere',
                transition: 'border-color 0.15s ease, background 0.15s ease',
              }}
            >
              {(data.result as any)?.text ? (
                <span>{(data.result as any).text}</span>
              ) : data.config.prompt ? (
                <span>{data.config.prompt}</span>
              ) : (
                <span style={{ opacity: 0.45, fontStyle: 'italic' }}>
                  Đang đợi input prompt từ node trước để viết lại...
                </span>
              )}
            </div>
          </div>
        ) : isCharacter ? (
          /* Specialized UI cho Character: Hiển thị thuần túy hình ảnh Character DNA (ảnh chân dung đầu ra) */
          <div className="character-dna-visual-body nodrag nopan">
            <div className="character-dna-image-card">
              {result?.previewUrl || result?.mediaId ? (
                <SafeImage
                  src={result.previewUrl || ''}
                  mediaId={result.mediaId}
                  projectId={result.projectId || data.config.projectId}
                  alt={data.config.displayName || data.title || 'Character DNA'}
                  onAspectDetected={setDetectedAspect}
                />
              ) : (
                <div className="placeholder-art empty-media-well" aria-hidden="true">
                  <div className="empty-media-glyph" />
                  <span className="empty-media-copy">Chưa có ảnh</span>
                </div>
              )}
              {data.config.characterId ? (
                <div className="character-dna-overlay-info" style={{ minWidth: 0 }}>
                  <span className="character-dna-id-chip" title={data.config.characterId} style={TABULAR_ELLIPSIS_STYLE}>
                    {data.config.characterId}
                  </span>
                  {data.config.displayName ? (
                    <span className="character-dna-name-label" title={data.config.displayName} style={ELLIPSIS_TRUNCATE_STYLE}>
                      {data.config.displayName}
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        ) : isLogicOrUtility ? (
          /* Specialized UI cho Logic & Utility: Hoàn toàn không dùng Media Preview khung đen */
          <div className="logic-utility-node-body nodrag nopan">
            {data.kind === 'imageSelect' ? (
              <div className="inline-combobox-toolbar nodrag nopan" style={{ padding: '8px 10px' }}>
                <CustomCombobox
                  id={`${id}-image-index`}
                  activeId={activeComboboxId}
                  onToggle={setGlobalComboboxId}
                  wrapClass="res-wrap"
                  title="Chọn ảnh trong lô"
                  label="Thứ tự ảnh"
                  value={data.config.index ?? '0'}
                  options={IMAGE_INDEX_OPTIONS}
                  onChange={(value) => dispatchUpdate('index', value)}
                />
              </div>
            ) : data.kind === 'delay' ? (
              <div className="compact-delay-body" style={TABULAR_NUMS_STYLE}>
                <span className="delay-timer-icon" aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
                  <Clock3 size={14} />
                </span>
                <input
                  type="number"
                  aria-label="Thời gian chờ (giây)"
                  step="0.5"
                  min="0"
                  className="delay-input-box nodrag nopan"
                  style={{ minWidth: 0, ...TABULAR_NUMS_STYLE }}
                  value={data.config.delaySeconds ?? 2.0}
                  onChange={(e) => dispatchUpdate('delaySeconds', e.target.value)}
                  title="Thời gian chờ (giây)"
                />
                <span className="delay-unit" style={{ flexShrink: 0, ...TABULAR_NUMS_STYLE }}>s</span>
              </div>
            ) : data.kind === 'note' ? (
              <div className="compact-note-body">
                <textarea
                  aria-label="Nội dung ghi chú"
                  className="note-text-area nodrag nopan"
                  placeholder="Ghi chú công việc..."
                  value={data.config.note || ''}
                  onChange={(e) => dispatchUpdate('note', e.target.value)}
                />
              </div>
            ) : data.kind === 'condition' ? (
              <div className="compact-condition-body" style={{ minWidth: 0 }}>
                <span
                  className="condition-expr-label"
                  title={data.config.conditionExpression || 'inputs.value === true'}
                  style={{ display: 'block', maxWidth: '100%', ...TABULAR_ELLIPSIS_STYLE }}
                >
                  {data.config.conditionExpression || 'inputs.value === true'}
                </span>
                <div className="condition-status-chips">
                  <span className="chip-true">TRUE</span>
                  <span className="chip-false">FALSE</span>
                </div>
              </div>
            ) : data.kind === 'cancelGeneration' ? (
              <div className="compact-cancel-body">
                <button
                  type="button"
                  className="cancel-action-btn"
                  title="Hủy bỏ tác vụ sinh đang chạy"
                  onClick={() => {
                    try {
                      if (typeof (window as any).studioRuntime?.cancel === 'function') {
                        void (window as any).studioRuntime.cancel();
                      }
                      window.dispatchEvent(new CustomEvent('flowgraph:cancel-run'));
                    } catch { }
                  }}
                >
                  <span>Hủy tác vụ</span>
                </button>
              </div>
            ) : (
              <div className="compact-utility-body">
                <span className="utility-label">{data.title || data.kind}</span>
              </div>
            )}
          </div>
        ) : (
          <div
            className="media-preview-container"
            style={data.kind === 'storyboardSplit' ? undefined : { aspectRatio: previewAspect }}
            title={mediaMetaSummary || undefined}
          >
            {result?.type === 'video' || (isVideoNode && result?.type !== 'image') ? (
              <div className="video-player-preview">
                {recoveredVideoUrl || result?.previewUrl ? (
                  <SafeVideoPlayer
                    key={playbackSourceToken}
                    src={recoveredVideoUrl || result.previewUrl}
                    sourceToken={playbackSourceToken}
                    posterUrl={data.config?.thumbnailUrl || data.config?.posterUrl}
                    mediaId={result.mediaId}
                    isPlaying={isPlaying}
                    onEnded={() => {
                      playAttemptGeneration.current += 1;
                      setIsPlaying(false);
                    }}
                    onForcePause={() => {
                      playAttemptGeneration.current += 1;
                      setIsPlaying(false);
                    }}
                    onClock={handleClock}
                    videoRef={videoRef}
                    onAspectDetected={setDetectedAspect}
                    onError={(eventSourceToken) => {
                      if (eventSourceToken !== currentPlaybackSourceToken.current) return;
                      const status = recoveryStatusRef.current;
                      if (status === 'idle') {
                        void recoverPlayback(false);
                      } else if (status === 'recovered') {
                        playAttemptGeneration.current += 1;
                        setIsPlaying(false);
                        recoveryStatusRef.current = 'failed';
                        setRecoveryStatus('failed');
                        setPlaybackMessage(PLAYBACK_RECOVERED_FAILED);
                      }
                    }}
                    onCanPlay={(eventSourceToken) => {
                      if (eventSourceToken !== currentPlaybackSourceToken.current) return;
                      // canplay is readiness only. Positive verification requires timeline progress.
                    }}
                  />
                ) : (
                  <div className="placeholder-art empty-media-well" aria-hidden="true">
                    <div className="empty-media-glyph" />
                    <span className="empty-media-copy">{emptyMediaCopy}</span>
                  </div>
                )}
                {recoveredVideoUrl || result?.previewUrl ? (
                  <div className={`player-overlay ${isPlaying ? 'is-playing' : ''}`} onClick={togglePlay}>
                    {!isPlaying && (
                      <button type="button" className="play-button-glass" onClick={togglePlay} title="Phát video" aria-label="Phát video">
                        <Play size={18} fill="white" aria-hidden="true" />
                      </button>
                    )}
                    <div className="player-meta-bottom">
                      <span className="timestamp" role="status" style={TABULAR_NUMS_STYLE}>
                        {playbackMessage || formatPlayerTimestamp(playbackClock.current, playbackClock.duration)}
                      </span>
                      <button type="button" className="expand-icon nodrag nopan" onClick={handleOpenClick}
                        title="Toàn màn hình" aria-label="Mở video toàn màn hình">
                        <Maximize2 size={11} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ) : null}
                {result?.mediaId && result?.projectId && ((!recoveredVideoUrl && !result?.previewUrl) || recoveryStatus === 'failed') ? (
                  <div className="upload-ready-bar nodrag nopan">
                    <button
                      type="button"
                      className="upload-browse-btn"
                      disabled={recoveryStatus === 'recovering'}
                      onClick={(e) => { e.stopPropagation(); void recoverPlayback(true); }}
                    >
                      {recoveryStatus === 'recovering' ? 'Đang tải video…' : 'Xem video'}
                    </button>
                  </div>
                ) : null}
                {isProviderInput ? (
                  <div className="provider-media-hud nodrag nopan">
                    {data.config.mediaId && !isLocalMediaKey(data.config.mediaId) ? (
                      <div className="provider-media-meta" style={{ minWidth: 0, overflow: 'hidden' }}>
                        <span style={{ flexShrink: 0 }}>{String(data.config.mediaType || result?.type || '').toUpperCase() || 'MEDIA'}</span>
                        <span title={data.config.mediaId} style={TABULAR_ELLIPSIS_STYLE}>{shortMediaId(data.config.mediaId)}</span>
                        <span title={data.config.projectId} style={TABULAR_ELLIPSIS_STYLE}>{shortMediaId(data.config.projectId || '')}</span>
                      </div>
                    ) : null}
                    <button
                      type="button"
                      className="provider-media-cta"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMediaPickerOpen((open) => !open);
                        window.dispatchEvent(new CustomEvent('flowgraph:request-verified-media', {
                          detail: { nodeId: id, kind: data.kind },
                        }));
                      }}
                    >
                      {PROVIDER_MEDIA_CTA}
                    </button>
                    {mediaPickerOpen ? (
                      <div className="provider-media-picker" onMouseDown={(e) => e.stopPropagation()}>
                        {verifiedMedia.length === 0 ? (
                          <span className="provider-media-empty">Chưa có media Flow đã xác minh trên graph này.</span>
                        ) : verifiedMedia.map((item) => (
                          <button
                            key={`${item.sourceNodeId}-${item.mediaId}`}
                            type="button"
                            className="provider-media-item"
                            style={{ minWidth: 0, overflow: 'hidden', width: '100%' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              window.dispatchEvent(new CustomEvent('flowgraph:bind-provider-media', {
                                detail: {
                                  nodeId: id,
                                  kind: data.kind,
                                  mediaId: item.mediaId,
                                  mediaType: item.mediaType,
                                  projectId: item.projectId,
                                  previewUrl: item.previewUrl,
                                },
                              }));
                              setMediaPickerOpen(false);
                            }}
                          >
                            {item.previewUrl ? <img src={item.previewUrl} alt="" style={{ flexShrink: 0 }} /> : <span className="provider-media-thumb" style={{ flexShrink: 0 }} />}
                            <span style={{ flexShrink: 0 }}>{item.mediaType}</span>
                            <span title={item.mediaId} style={TABULAR_ELLIPSIS_STYLE}>{shortMediaId(item.mediaId)}</span>
                            <span title={item.projectId} style={TABULAR_ELLIPSIS_STYLE}>{shortMediaId(item.projectId)}</span>
                          </button>
                        ))}
                        <input
                          className="provider-media-field"
                          aria-label="Mã media"
                          placeholder="mediaId"
                          value={manualMediaId}
                          onChange={(e) => { setManualMediaId(e.target.value); setManualMediaError(''); }}
                        />
                        <input
                          className="provider-media-field"
                          aria-label="Mã dự án Google Flow"
                          placeholder="projectId"
                          value={manualProjectId}
                          onChange={(e) => { setManualProjectId(e.target.value); setManualMediaError(''); }}
                        />
                        <button
                          type="button"
                          className="provider-media-cta"
                          onClick={(e) => { e.stopPropagation(); submitManualProviderMedia(); }}
                        >
                          Liên kết media
                        </button>
                        {manualMediaError ? <p className="provider-media-bind-error" role="alert">{manualMediaError}</p> : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : (
              <div
                className="image-preview-wrap"
                onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }}
                onDrop={(e) => {
                  const files = Array.from(e.dataTransfer.files);
                  const video = files.find((f) => classifyLocalFile(f) === 'video');
                  const img = files.find((f) => classifyLocalFile(f) === 'image');
                  if (video && !img) {
                    e.preventDefault();
                    e.stopPropagation();
                    window.dispatchEvent(new CustomEvent('flowgraph:local-video-rejected', {
                      detail: { nodeId: id, fileName: video.name },
                    }));
                    return;
                  }
                  if (img) {
                    e.preventDefault();
                    e.stopPropagation();
                    const blobUrl = createTrackedBlobUrl(`node-drop:${id}`, img);
                    window.dispatchEvent(new CustomEvent('flowgraph:node-drop-media', {
                      detail: { nodeId: id, kind: data.kind, type: 'image', file: img, blobUrl },
                    }));
                  }
                }}
              >
                {hasValidBatchImages ? (
                  <div className="batch-image-result nodrag nopan" aria-label={`${batchImages.length} ảnh đã tạo`} style={{ minWidth: 0, ...TABULAR_NUMS_STYLE }}>
                    <strong>{batchImages.length} ảnh</strong>
                    {batchImages.map((item, index) => (
                      <div
                        key={`${item.value!.mediaId}-${index}`}
                        className="batch-image-result-item"
                        title={item.value!.mediaId!}
                        style={{ maxWidth: '100%', ...TABULAR_ELLIPSIS_STYLE }}
                      >
                        Image {index + 1} · {item.value!.mediaId!.slice(0, 8)}…
                      </div>
                    ))}
                    <span>Nối cổng Images với Select Image để chọn ảnh.</span>
                  </div>
                ) : data.kind === 'storyboardSplit' && result?.shotPreviews && result.shotPreviews.length > 1 ? (
                  <div className="storyboard-shot-grid-shell nodrag nopan">
                    <div
                      className="storyboard-shot-grid"
                      style={{
                        gridTemplateColumns: data.config.gridFormat === '2x2' ? 'repeat(2, 1fr)' : 'repeat(3, 1fr)',
                      }}
                    >
                      {(result.shotPreviews as Array<{ shotIndex: number; previewUrl: string; mediaId?: string }>).map((shot) => (
                        <div
                          key={shot.shotIndex}
                          className="storyboard-shot-tile"
                          title={`Shot ${shot.shotIndex}`}
                        >
                          <SafeImage
                            src={shot.previewUrl || ''}
                            mediaId={shot.mediaId}
                            projectId={result.projectId || data.config.projectId}
                            alt={`Shot ${shot.shotIndex}`}
                          />
                          <span className="storyboard-shot-badge">
                            #{shot.shotIndex}
                          </span>
                        </div>
                      ))}
                    </div>
                    <span className="storyboard-shot-grid-caption">
                      {result.shotPreviews.length} khung cảnh đã tách · lưới {data.config.gridFormat || '3x3'}
                    </span>
                  </div>
                ) : result?.previewUrl || result?.mediaId ? (
                  <SafeImage
                    src={result.previewUrl || ''}
                    mediaId={result.mediaId}
                    projectId={result.projectId || data.config.projectId}
                    alt="Ảnh xem trước"
                    onAspectDetected={setDetectedAspect}
                  />
                ) : (
                  <div className="placeholder-art empty-media-well">
                    {isUploadImage ? (
                      <div className="upload-drop-cta nodrag nopan">
                        <span className="empty-media-copy">{UPLOAD_DROP_COPY}</span>
                        <button
                          type="button"
                          className="upload-browse-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            fileInputRef.current?.click();
                          }}
                        >
                          {UPLOAD_BROWSE_COPY}
                        </button>
                      </div>
                    ) : (
                      <span className="empty-media-copy">{emptyMediaCopy}</span>
                    )}
                  </div>
                )}
                {isUploadImage && stagedLocal ? (
                  <div className="upload-ready-bar nodrag nopan" style={{ minWidth: 0, alignItems: 'center' }}>
                    <span
                      className="upload-ready-name"
                      title={data.config.fileName || result?.fileName || 'image'}
                      style={{ flex: '1 1 auto', ...ELLIPSIS_TRUNCATE_STYLE }}
                    >
                      {data.config.fileName || result?.fileName || 'image'}
                    </span>
                    <span className="upload-ready-status" style={{ flexShrink: 0, whiteSpace: 'nowrap' }}>{UPLOAD_READY_COPY}</span>
                  </div>
                ) : null}
                {isProviderInput ? (
                  <div className="provider-media-hud nodrag nopan">
                    {data.config.mediaId && !isLocalMediaKey(data.config.mediaId) ? (
                      <div className="provider-media-meta" style={{ minWidth: 0, overflow: 'hidden' }}>
                        <span style={{ flexShrink: 0 }}>{String(data.config.mediaType || result?.type || '').toUpperCase() || 'MEDIA'}</span>
                        <span title={data.config.mediaId} style={TABULAR_ELLIPSIS_STYLE}>{shortMediaId(data.config.mediaId)}</span>
                        <span title={data.config.projectId} style={TABULAR_ELLIPSIS_STYLE}>{shortMediaId(data.config.projectId || '')}</span>
                      </div>
                    ) : null}
                    <button
                      type="button"
                      className="provider-media-cta"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMediaPickerOpen((open) => !open);
                        window.dispatchEvent(new CustomEvent('flowgraph:request-verified-media', {
                          detail: { nodeId: id, kind: data.kind },
                        }));
                      }}
                    >
                      {PROVIDER_MEDIA_CTA}
                    </button>
                    {mediaPickerOpen ? (
                      <div className="provider-media-picker" onMouseDown={(e) => e.stopPropagation()}>
                        {verifiedMedia.length === 0 ? (
                          <span className="provider-media-empty">Chưa có media Flow đã xác minh trên graph này.</span>
                        ) : verifiedMedia.map((item) => (
                          <button
                            key={`${item.sourceNodeId}-${item.mediaId}`}
                            type="button"
                            className="provider-media-item"
                            style={{ minWidth: 0, overflow: 'hidden', width: '100%' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              window.dispatchEvent(new CustomEvent('flowgraph:bind-provider-media', {
                                detail: {
                                  nodeId: id,
                                  kind: data.kind,
                                  mediaId: item.mediaId,
                                  mediaType: item.mediaType,
                                  projectId: item.projectId,
                                  previewUrl: item.previewUrl,
                                },
                              }));
                              setMediaPickerOpen(false);
                            }}
                          >
                            {item.previewUrl ? <img src={item.previewUrl} alt="" style={{ flexShrink: 0 }} /> : <span className="provider-media-thumb" style={{ flexShrink: 0 }} />}
                            <span style={{ flexShrink: 0 }}>{item.mediaType}</span>
                            <span title={item.mediaId} style={TABULAR_ELLIPSIS_STYLE}>{shortMediaId(item.mediaId)}</span>
                            <span title={item.projectId} style={TABULAR_ELLIPSIS_STYLE}>{shortMediaId(item.projectId)}</span>
                          </button>
                        ))}
                        <input
                          className="provider-media-field"
                          aria-label="Mã media"
                          placeholder="mediaId"
                          value={manualMediaId}
                          onChange={(e) => { setManualMediaId(e.target.value); setManualMediaError(''); }}
                        />
                        <input
                          className="provider-media-field"
                          aria-label="Mã dự án Google Flow"
                          placeholder="projectId"
                          value={manualProjectId}
                          onChange={(e) => { setManualProjectId(e.target.value); setManualMediaError(''); }}
                        />
                        {data.kind === 'mediaInput' ? (
                          <div className="provider-media-meta">
                            <button type="button" className="provider-media-cta" aria-pressed={manualMediaType === 'IMAGE'} onClick={(e) => { e.stopPropagation(); setManualMediaType('IMAGE'); }}>IMAGE</button>
                            <button type="button" className="provider-media-cta" aria-pressed={manualMediaType === 'VIDEO'} onClick={(e) => { e.stopPropagation(); setManualMediaType('VIDEO'); }}>VIDEO</button>
                          </div>
                        ) : null}
                        <button
                          type="button"
                          className="provider-media-cta"
                          onClick={(e) => { e.stopPropagation(); submitManualProviderMedia(); }}
                        >
                          Liên kết media
                        </button>
                        {manualMediaError ? <p className="provider-media-bind-error" role="alert">{manualMediaError}</p> : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {isUploadImage ? (
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg"
                    className="upload-file-input"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      if (classifyLocalFile(file) !== 'image') {
                        window.dispatchEvent(new CustomEvent('flowgraph:local-file-rejected', {
                          detail: { nodeId: id, fileName: file.name, reason: 'not-image' },
                        }));
                        return;
                      }
                      const blobUrl = createTrackedBlobUrl(`node-drop:${id}`, file);
                      window.dispatchEvent(new CustomEvent('flowgraph:node-drop-media', {
                        detail: { nodeId: id, kind: data.kind, type: 'image', file, blobUrl },
                      }));
                    }}
                  />
                ) : null}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3. Footer: Tuyệt đối chỉ hiển thị controls phù hợp theo spec của archetype hoặc node Download */}
      {(isDownload || spec.controls.length > 0) && !isPrompt && !isCharacter && (
        <div className="flow-card-footer">
          {isDownload ? (
            <div className="download-actions-toolbar">
              <button type="button" className="btn-stitch-primary" onClick={handleDownloadClick}>
                <Download size={13} aria-hidden="true" /> Tải xuống
              </button>
              <button type="button" className="btn-stitch-secondary" onClick={handleOpenClick}>
                <ExternalLink size={12} aria-hidden="true" /> Mở
              </button>
            </div>
          ) : isGemini ? (
            /* Footer chuyên biệt cho Gemini */
            <div className="inline-combobox-toolbar nodrag nopan">
              <CustomCombobox
                id={`${id}-model`}
                activeId={activeComboboxId}
                onToggle={setGlobalComboboxId}
                wrapClass="model-wrap"
                title="Chọn Model AI Gateway"
                label="Model"
                icon={<Box size={11} className="model-icon" aria-hidden="true" />}
                value={data.config.model || 'cx/gpt-5.6-luna'}
                options={gatewayModelOptions(
                  typeof localStorage === 'undefined' ? null : localStorage.getItem('flowgraph.aiModels.v1'),
                )}
                onChange={(val) => dispatchUpdate('model', val)}
              />
              <CustomCombobox
                id={`${id}-style`}
                activeId={activeComboboxId}
                onToggle={setGlobalComboboxId}
                wrapClass="aspect-wrap"
                title="Phong cách AI"
                label="Phong cách"
                icon={<Sparkles size={10} aria-hidden="true" />}
                value={data.config.style || 'AUTO'}
                options={GEMINI_STYLE_OPTIONS}
                onChange={(val) => dispatchUpdate('style', val)}
              />
            </div>
          ) : data.kind === 'videoConcat' ? (
            /* Footer chuyên biệt cho Stitch / Timeline */
            <div className="inline-combobox-toolbar nodrag nopan">
              <CustomCombobox
                id={`${id}-transition`}
                activeId={activeComboboxId}
                onToggle={setGlobalComboboxId}
                wrapClass="res-wrap"
                title="Kiểu chuyển cảnh giữa các clip"
                label="Chuyển cảnh"
                icon={<Maximize2 size={10} aria-hidden="true" />}
                value={data.config.transition || 'crossfade'}
                options={CONCAT_TRANSITION_OPTIONS}
                onChange={(val) => dispatchUpdate('transition', val)}
              />
              <CustomCombobox
                id={id + '-fps'}
                activeId={activeComboboxId}
                onToggle={setGlobalComboboxId}
                wrapClass="res-wrap"
                title="Tốc độ khung hình xuất trong Chrome; 60 FPS lấy mẫu lại khung hình nguồn, không nội suy AI"
                label="FPS đầu ra"
                icon={<Maximize2 size={10} aria-hidden="true" />}
                value={String(data.config.fps || '30')}
                options={CONCAT_FPS_OPTIONS}
                onChange={(val) => dispatchUpdate('fps', val)}
              />
            </div>
          ) : data.kind === 'storyboardSplit' ? (
            /* Footer chuyên biệt cho Storyboard 9-Grid Splitter */
            <div className="inline-combobox-toolbar nodrag nopan">
              <CustomCombobox
                id={`${id}-grid`}
                activeId={activeComboboxId}
                onToggle={setGlobalComboboxId}
                wrapClass="res-wrap"
                title="Định dạng lưới cửu cung"
                label="Lưới"
                icon={<Crop size={10} aria-hidden="true" />}
                value={data.config.gridFormat || '3x3'}
                options={STORYBOARD_GRID_OPTIONS}
                onChange={(val) => dispatchUpdate('gridFormat', val)}
              />
              <CustomCombobox
                id={`${id}-clean`}
                activeId={activeComboboxId}
                onToggle={setGlobalComboboxId}
                wrapClass="res-wrap"
                title="Tự động lọc viền chia ô"
                label="Khử viền"
                icon={<Maximize2 size={10} aria-hidden="true" />}
                value={data.config.cleanBorders || 'true'}
                options={CLEAN_BORDERS_OPTIONS}
                onChange={(val) => dispatchUpdate('cleanBorders', val)}
              />
            </div>
          ) : data.kind === 'imageUpscale' || data.kind === 'videoUpscale' ? (
            /* Footer chuyên biệt cho Upscale */
            <div className="inline-combobox-toolbar nodrag nopan">
              <CustomCombobox
                id={`${id}-res`}
                activeId={activeComboboxId}
                onToggle={setGlobalComboboxId}
                wrapClass="res-wrap"
                title="Độ phân giải mục tiêu"
                label="Độ phân giải"
                icon={<Maximize2 size={10} aria-hidden="true" />}
                value={data.config.targetResolution || (data.kind === 'videoUpscale' ? '1080p' : '4K')}
                options={data.kind === 'videoUpscale' ? VIDEO_UPSCALE_OPTIONS : IMAGE_UPSCALE_OPTIONS}
                onChange={(val) => dispatchUpdate('targetResolution', val)}
              />
            </div>
          ) : (
            <div className="inline-combobox-toolbar nodrag nopan">
              {/* Chỉ render các combobox được khai báo rõ trong spec.controls */}
              {spec.controls.includes('model') && (
                <CustomCombobox
                  id={`${id}-model`}
                  activeId={activeComboboxId}
                  onToggle={setGlobalComboboxId}
                  wrapClass="model-wrap"
                  title="Chọn Model AI"
                  label="Model"
                  icon={<Box size={11} className="model-icon" aria-hidden="true" />}
                  value={data.config.model || (data.kind === 't2i' ? '🍌 Nano Banana 2' : 'Omni 1.2 Flash')}
                  options={availableModels.map((m) => ({ value: m, label: compactModel(m) ?? m }))}
                  onChange={(val) => dispatchUpdate('model', val)}
                />
              )}

              {spec.controls.includes('duration') && (
                <CustomCombobox
                  id={`${id}-duration`}
                  activeId={activeComboboxId}
                  onToggle={setGlobalComboboxId}
                  wrapClass="duration-wrap"
                  title="Thời lượng video"
                  label="Thời lượng"
                  icon={<Clock3 size={10} aria-hidden="true" />}
                  value={data.config.duration || '8 seconds'}
                  options={availableDurations.map((d) => ({ value: d, label: d.replace(' seconds', 's') }))}
                  onChange={(val) => dispatchUpdate('duration', val)}
                />
              )}

              {spec.controls.includes('resolution') && (
                <CustomCombobox
                  id={`${id}-resolution`}
                  activeId={activeComboboxId}
                  onToggle={setGlobalComboboxId}
                  wrapClass="res-wrap"
                  title="Độ phân giải"
                  label="Độ phân giải"
                  value={data.config.resolution || '720p'}
                  options={availableResolutions.map((res) => ({ value: res, label: res }))}
                  onChange={(val) => dispatchUpdate('resolution', val)}
                />
              )}

              {spec.controls.includes('aspectRatio') && (
                <CustomCombobox
                  id={`${id}-aspectRatio`}
                  activeId={activeComboboxId}
                  onToggle={setGlobalComboboxId}
                  wrapClass="aspect-wrap"
                  title="Tỷ lệ khung hình"
                  label="Tỷ lệ"
                  icon={<Square size={10} aria-hidden="true" />}
                  value={shortAspect(data.config.aspectRatio) || '16:9'}
                  options={availableRatios.map((r) => ({ value: r, label: r }))}
                  onChange={(val) => dispatchUpdate('aspectRatio', val)}
                />
              )}

              {spec.controls.includes('batch') && (
                <CustomCombobox
                  id={`${id}-batchCount`}
                  activeId={activeComboboxId}
                  onToggle={setGlobalComboboxId}
                  wrapClass="batch-wrap"
                  title="Số lượng tạo"
                  label="Số lượng"
                  value={data.config.batchCount || '1'}
                  options={AVAILABLE_BATCH_OPTIONS}
                  onChange={(val) => dispatchUpdate('batchCount', val)}
                />
              )}
            </div>
          )}
        </div>
      )}



      {/* Tách tọa độ từng cổng <Handle> rõ ràng theo danh sách đầu vào / đầu ra */}
      <div className="dynamic-port-strip">
        {visibleInputs.map((port, index) => {
          const top = portTop(index, visibleInputs.length);
          const isPortActive = activePortMenu?.side === 'in' && activePortMenu?.portId === port.id;
          const portTooltip = `Cổng vào: ${port.label} — ${port.note} (${port.type}) · Kéo để nối dây, nhấn để mở gợi ý`;
          return (
            <div
              key={`in-${port.id}`}
              className={`single-port-anchor in nodrag nopan ${visibleInputs.length > 1 ? 'is-multi-port' : ''}`}
              data-node-id={id}
              data-port-id={port.id}
              data-port-side="in"
              data-port-type={port.type}
              style={{ top }}
            >
              <Handle
                type="target"
                position={Position.Left}
                id={port.id}
                className={`stitch-port-handle in single-port-core ${portTypeClass(port.type)}`}
                title={portTooltip}
                onMouseDown={(e) => {
                  portPointerDownRef.current = { x: e.clientX, y: e.clientY };
                }}
                onClick={(e) => {
                  const down = portPointerDownRef.current;
                  portPointerDownRef.current = null;
                  if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
                  e.stopPropagation();
                  openPortMenu('in', port.id, e.currentTarget.getBoundingClientRect());
                }}
              />
              <button
                type="button"
                className={`single-port-button in nodrag nopan ${portTypeClass(port.type)} ${isPortActive ? 'active' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  openPortMenu('in', port.id, e.currentTarget.getBoundingClientRect());
                }}
                title={portTooltip}
                aria-label={`Cổng vào ${port.label} (${port.note})`}
              >
                <span className="single-port-center-dot in" />
              </button>
              <span className="single-port-pill-tag in" title={`${port.label}: ${port.note}`}>
                {port.label}
              </span>
            </div>
          );
        })}

        {visibleOutputs.map((port, index) => {
          const top = portTop(index, visibleOutputs.length);
          const isPortActive = activePortMenu?.side === 'out' && activePortMenu?.portId === port.id;
          const portTooltip = `Cổng ra: ${port.label} — ${port.note} (${port.type}) · Kéo để nối dây, nhấn để mở gợi ý`;
          return (
            <div
              key={`out-${port.id}`}
              className={`single-port-anchor out nodrag nopan ${visibleOutputs.length > 1 ? 'is-multi-port' : ''}`}
              data-node-id={id}
              data-port-id={port.id}
              data-port-side="out"
              data-port-type={port.type}
              style={{ top }}
            >
              <span className="single-port-pill-tag out" title={`${port.label}: ${port.note}`}>
                {port.label}
              </span>
              <button
                type="button"
                className={`single-port-button out nodrag nopan ${portTypeClass(port.type)} ${isPortActive ? 'active' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  openPortMenu('out', port.id, e.currentTarget.getBoundingClientRect());
                }}
                title={portTooltip}
                aria-label={`Cổng ra ${port.label} (${port.note})`}
              >
                <span className="single-port-center-dot out" />
              </button>
              <Handle
                type="source"
                position={Position.Right}
                id={port.id}
                className={`stitch-port-handle out single-port-core ${portTypeClass(port.type)}`}
                title={portTooltip}
                onMouseDown={(e) => {
                  portPointerDownRef.current = { x: e.clientX, y: e.clientY };
                }}
                onClick={(e) => {
                  const down = portPointerDownRef.current;
                  portPointerDownRef.current = null;
                  if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
                  e.stopPropagation();
                  openPortMenu('out', port.id, e.currentTarget.getBoundingClientRect());
                }}
              />
            </div>
          );
        })}
      </div>

      {/* Menu hiển thị các node tương thích khi click cổng (đóng khi click ra ngoài hoặc nhấn Esc) */}
      {activePortMenu && portMenuPos && (
        <CompatibleNodesMenu
          side={activePortMenu.side}
          portId={activePortMenu.portId}
          nodeId={id}
          nodeKind={data.kind}
          nodeTitle={data.title || data.kind}
          position={portMenuPos}
          onClose={() => setActivePortMenu(null)}
          onConnect={(source, sourceHandle, target, targetHandle) => {
            window.dispatchEvent(
              new CustomEvent('flowgraph:connect-nodes', {
                detail: { source, sourceHandle, target, targetHandle },
              }),
            );
          }}
          onDisconnect={(edgeId) => {
            window.dispatchEvent(
              new CustomEvent('flowgraph:disconnect-edge', {
                detail: { edgeId },
              }),
            );
          }}
        />
      )}
    </div>
  );
}

const WorkflowNode = React.memo(WorkflowNodeImpl);
export default WorkflowNode;
export { NodeIcon };