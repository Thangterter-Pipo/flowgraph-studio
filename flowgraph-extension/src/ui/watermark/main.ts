import { removeGeminiImageWatermark, type ImageWatermarkRemovalResult } from '../../runtime/image/imageWatermarkEngine';
import { inpaintMaskedRegionPatchMatch } from '../../runtime/image/patchMatchInpaint';
import {
  removeVideoWatermarkFromBlob,
  type VideoDenoiseMode,
  type VideoRoiRect,
  type VideoWatermarkMode,
  type VideoWatermarkRemovalResult,
} from '../../runtime/video/videoWatermarkEngine';
import { applyStoredTheme, THEME_SETTINGS_STORAGE_KEY } from '../themeSystem';
import './watermark.css';

applyStoredTheme();
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === THEME_SETTINGS_STORAGE_KEY) {
      applyStoredTheme();
    }
  });
}

const byId = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error('Missing watermark control: ' + id);
  return el as T;
};

const fileInput = byId<HTMLInputElement>('fileInput');
const processButton = byId<HTMLButtonElement>('processImage');
const useResultButton = byId<HTMLButtonElement>('useResultAsInput');
const toggleZoomButton = byId<HTMLButtonElement>('toggleZoom');
const saveButton = byId<HTMLButtonElement>('saveImage');
const modeAutoButton = byId<HTMLButtonElement>('modeAuto');
const modeBrushButton = byId<HTMLButtonElement>('modeBrush');
const brushToolbar = byId<HTMLElement>('brushToolbar');
const brushSizeInput = byId<HTMLInputElement>('brushSize');
const brushSizeValue = byId<HTMLElement>('brushSizeValue');
const undoMaskButton = byId<HTMLButtonElement>('undoMask');
const clearMaskButton = byId<HTMLButtonElement>('clearMask');
const dropZone = byId<HTMLElement>('dropZone');
const beforeFigure = byId<HTMLElement>('beforeFigure');
const afterFigure = byId<HTMLElement>('afterFigure');
const beforeImg = byId<HTMLImageElement>('before');
const afterImg = byId<HTMLImageElement>('after');
const beforeCaption = byId<HTMLElement>('beforeCaption');
const afterCaption = byId<HTMLElement>('afterCaption');
const brushCanvas = byId<HTMLCanvasElement>('brushCanvas');
const metricsBar = byId<HTMLElement>('metricsBar');
const statusEl = byId<HTMLParagraphElement>('status');
const imageTab = byId<HTMLButtonElement>('imageTab');
const videoTab = byId<HTMLButtonElement>('videoTab');
const imageSection = byId<HTMLElement>('imageSection');
const videoSection = byId<HTMLElement>('videoSection');

type EditMode = 'auto' | 'brush';

interface BrushStroke {
  radius: number;
  points: Array<{ x: number; y: number }>;
}

let mode: EditMode = 'auto';
let sourceFileName = 'image';
let sourceImageData: ImageData | null = null;
let resultImageData: ImageData | null = null;
let beforeUrl = '';
let afterUrl = '';
let beforeZoomUrl = '';
let afterZoomUrl = '';
let zoomActive = false;
let lastDetectionCenter: { x: number; y: number } | null = null;
let strokes: BrushStroke[] = [];
let activeStroke: BrushStroke | null = null;
let isBusy = false;

function revokeUrl(url: string): string {
  if (url) URL.revokeObjectURL(url);
  return '';
}

function setTabs(video: boolean): void {
  imageSection.hidden = video;
  videoSection.hidden = !video;
  imageTab.classList.toggle('active', !video);
  videoTab.classList.toggle('active', video);
  imageTab.setAttribute('aria-selected', String(!video));
  videoTab.setAttribute('aria-selected', String(video));
}

imageTab.addEventListener('click', () => setTabs(false));
videoTab.addEventListener('click', () => setTabs(true));
if (new URLSearchParams(location.search).get('type') === 'video') setTabs(true);

function setMetrics(pills: string[]): void {
  metricsBar.replaceChildren();
  if (pills.length === 0) {
    metricsBar.hidden = true;
    return;
  }
  for (const text of pills) {
    const span = document.createElement('span');
    span.className = 'wm-metric-pill';
    span.textContent = text;
    metricsBar.appendChild(span);
  }
  metricsBar.hidden = false;
}

function hasMaskPixels(): boolean {
  return strokes.length > 0;
}

function syncControls(): void {
  const hasSource = sourceImageData !== null;
  const hasResult = resultImageData !== null;
  brushToolbar.hidden = mode !== 'brush';
  brushCanvas.hidden = !hasSource || mode !== 'brush' || zoomActive;

  modeAutoButton.classList.toggle('active', mode === 'auto');
  modeBrushButton.classList.toggle('active', mode === 'brush');
  modeAutoButton.setAttribute('aria-pressed', String(mode === 'auto'));
  modeBrushButton.setAttribute('aria-pressed', String(mode === 'brush'));

  processButton.textContent = mode === 'auto' ? 'Xóa watermark tự động' : 'Xóa vùng đã tô';
  processButton.disabled = isBusy || !hasSource || (mode === 'brush' && !hasMaskPixels());
  useResultButton.disabled = isBusy || !hasResult;
  saveButton.disabled = isBusy || !hasResult;
  toggleZoomButton.disabled = isBusy || !hasSource;
  toggleZoomButton.setAttribute('aria-pressed', String(zoomActive));
  toggleZoomButton.textContent = zoomActive ? 'Xem toàn ảnh' : 'Soi góc 3×';
  undoMaskButton.disabled = isBusy || strokes.length === 0;
  clearMaskButton.disabled = isBusy || strokes.length === 0;
}

function setMode(nextMode: EditMode): void {
  mode = nextMode;
  if (mode === 'brush' && zoomActive) {
    zoomActive = false;
    void refreshDisplayedImages();
  }
  redrawBrushOverlay();
  syncControls();
}

modeAutoButton.addEventListener('click', () => setMode('auto'));
modeBrushButton.addEventListener('click', () => setMode('brush'));

brushSizeInput.addEventListener('input', () => {
  brushSizeValue.textContent = `${brushSizeInput.value} px`;
});

function imageDataToPngBlob(data: ImageData): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = data.width;
  canvas.height = data.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('Canvas 2D không khả dụng.'));
  ctx.putImageData(data, 0, 0);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Không thể xuất PNG.'))), 'image/png');
  });
}

function createCornerZoomBlob(data: ImageData, center: { x: number; y: number } | null): Promise<Blob> {
  const cropSize = Math.min(120, data.width, data.height);
  const cx = center ? Math.round(center.x) : Math.max(0, data.width - Math.round(cropSize * 0.5));
  const cy = center ? Math.round(center.y) : Math.max(0, data.height - Math.round(cropSize * 0.5));
  const sx = Math.max(0, Math.min(data.width - cropSize, cx - Math.floor(cropSize / 2)));
  const sy = Math.max(0, Math.min(data.height - cropSize, cy - Math.floor(cropSize / 2)));

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = data.width;
  srcCanvas.height = data.height;
  const srcCtx = srcCanvas.getContext('2d');
  if (!srcCtx) return Promise.reject(new Error('Canvas 2D không khả dụng.'));
  srcCtx.putImageData(data, 0, 0);

  const scale = 3;
  const zoomCanvas = document.createElement('canvas');
  zoomCanvas.width = cropSize * scale;
  zoomCanvas.height = cropSize * scale;
  const zoomCtx = zoomCanvas.getContext('2d');
  if (!zoomCtx) return Promise.reject(new Error('Canvas 2D không khả dụng.'));
  zoomCtx.imageSmoothingEnabled = false;
  zoomCtx.drawImage(srcCanvas, sx, sy, cropSize, cropSize, 0, 0, zoomCanvas.width, zoomCanvas.height);

  return new Promise<Blob>((resolve, reject) => {
    zoomCanvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Không thể tạo ảnh zoom.'))), 'image/png');
  });
}

async function refreshDisplayedImages(): Promise<void> {
  if (!sourceImageData) {
    beforeImg.hidden = true;
    afterImg.hidden = true;
    beforeFigure.classList.add('is-empty');
    afterFigure.classList.add('is-empty');
    return;
  }

  if (zoomActive) {
    beforeZoomUrl = revokeUrl(beforeZoomUrl);
    beforeZoomUrl = URL.createObjectURL(await createCornerZoomBlob(sourceImageData, lastDetectionCenter));
    beforeImg.src = beforeZoomUrl;
    beforeImg.hidden = false;
    beforeFigure.classList.remove('is-empty');
    beforeCaption.textContent = 'Ảnh gốc (Soi góc 3×)';

    if (resultImageData) {
      afterZoomUrl = revokeUrl(afterZoomUrl);
      afterZoomUrl = URL.createObjectURL(await createCornerZoomBlob(resultImageData, lastDetectionCenter));
      afterImg.src = afterZoomUrl;
      afterImg.hidden = false;
      afterFigure.classList.remove('is-empty');
      afterCaption.textContent = 'Kết quả (Soi góc 3×)';
    }
  } else {
    beforeImg.src = beforeUrl;
    beforeImg.hidden = false;
    beforeFigure.classList.remove('is-empty');
    beforeCaption.textContent = `Ảnh gốc (${sourceImageData.width}×${sourceImageData.height})`;

    if (resultImageData && afterUrl) {
      afterImg.src = afterUrl;
      afterImg.hidden = false;
      afterFigure.classList.remove('is-empty');
      afterCaption.textContent = `Kết quả (${resultImageData.width}×${resultImageData.height})`;
    }
  }
  syncControls();
}

function redrawBrushOverlay(): void {
  if (!sourceImageData) return;
  if (brushCanvas.width !== sourceImageData.width || brushCanvas.height !== sourceImageData.height) {
    brushCanvas.width = sourceImageData.width;
    brushCanvas.height = sourceImageData.height;
  }
  const ctx = brushCanvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, brushCanvas.width, brushCanvas.height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(239, 68, 68, 0.58)';
  ctx.fillStyle = 'rgba(239, 68, 68, 0.58)';

  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    if (stroke.points.length === 1) {
      ctx.beginPath();
      ctx.arc(stroke.points[0].x, stroke.points[0].y, stroke.radius, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.lineWidth = stroke.radius * 2;
    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
    for (let i = 1; i < stroke.points.length; i++) {
      ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
    }
    ctx.stroke();
  }
}

function rasterizeMask(): Uint8Array {
  if (!sourceImageData) return new Uint8Array(0);
  const { width, height } = sourceImageData;
  const off = document.createElement('canvas');
  off.width = width;
  off.height = height;
  const ctx = off.getContext('2d', { willReadFrequently: true });
  if (!ctx) return new Uint8Array(width * height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';

  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    if (stroke.points.length === 1) {
      ctx.beginPath();
      ctx.arc(stroke.points[0].x, stroke.points[0].y, stroke.radius, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.lineWidth = stroke.radius * 2;
    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
    for (let i = 1; i < stroke.points.length; i++) {
      ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
    }
    ctx.stroke();
  }

  const rgba = ctx.getImageData(0, 0, width, height).data;
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) {
    mask[i] = rgba[i * 4 + 3] > 20 ? 255 : 0;
  }
  return mask;
}

function pointerToImageCoords(event: PointerEvent): { x: number; y: number } | null {
  if (!sourceImageData) return null;
  const rect = brushCanvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const x = ((event.clientX - rect.left) / rect.width) * sourceImageData.width;
  const y = ((event.clientY - rect.top) / rect.height) * sourceImageData.height;
  return {
    x: Math.max(0, Math.min(sourceImageData.width - 1, x)),
    y: Math.max(0, Math.min(sourceImageData.height - 1, y)),
  };
}

brushCanvas.addEventListener('pointerdown', (event) => {
  if (isBusy || mode !== 'brush' || !sourceImageData || event.button !== 0) return;
  const pt = pointerToImageCoords(event);
  if (!pt) return;
  brushCanvas.setPointerCapture(event.pointerId);
  const rect = brushCanvas.getBoundingClientRect();
  const displayScale = rect.width > 0 ? sourceImageData.width / rect.width : 1;
  const radius = Math.max(4, Math.round(Number(brushSizeInput.value) * 0.5 * displayScale));
  activeStroke = { radius, points: [pt] };
  strokes.push(activeStroke);
  redrawBrushOverlay();
  syncControls();
});

brushCanvas.addEventListener('pointermove', (event) => {
  if (!activeStroke) return;
  const pt = pointerToImageCoords(event);
  if (!pt) return;
  activeStroke.points.push(pt);
  redrawBrushOverlay();
});

function finishStroke(): void {
  if (!activeStroke) return;
  activeStroke = null;
  syncControls();
}

brushCanvas.addEventListener('pointerup', finishStroke);
brushCanvas.addEventListener('pointercancel', finishStroke);

undoMaskButton.addEventListener('click', () => {
  if (strokes.length === 0) return;
  strokes.pop();
  redrawBrushOverlay();
  syncControls();
});

clearMaskButton.addEventListener('click', () => {
  strokes = [];
  redrawBrushOverlay();
  syncControls();
});

window.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && mode === 'brush' && strokes.length > 0) {
    event.preventDefault();
    strokes.pop();
    redrawBrushOverlay();
    syncControls();
  }
});

async function loadImageFromBlob(blob: Blob, name: string): Promise<void> {
  if (!/^image\/(png|jpeg|webp|avif)$/.test(blob.type || 'image/png') || blob.size > 40 * 1024 * 1024) {
    statusEl.textContent = 'Chỉ nhận PNG, JPEG, WebP hoặc AVIF tối đa 40 MB.';
    return;
  }
  const bitmap = await createImageBitmap(blob);
  try {
    if (bitmap.width * bitmap.height > 36_000_000) {
      statusEl.textContent = 'Ảnh vượt giới hạn 36 megapixel.';
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D không khả dụng.');
    ctx.drawImage(bitmap, 0, 0);
    sourceImageData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    resultImageData = null;
    strokes = [];
    lastDetectionCenter = null;
    zoomActive = false;
    sourceFileName = name.replace(/\.[^.]+$/, '') || 'image';

    beforeUrl = revokeUrl(beforeUrl);
    afterUrl = revokeUrl(afterUrl);
    beforeZoomUrl = revokeUrl(beforeZoomUrl);
    afterZoomUrl = revokeUrl(afterZoomUrl);

    beforeUrl = URL.createObjectURL(blob);
    afterImg.removeAttribute('src');
    afterImg.hidden = true;
    afterFigure.classList.add('is-empty');
    afterCaption.textContent = 'Kết quả';
    setMetrics([]);

    await refreshDisplayedImages();
    redrawBrushOverlay();
    statusEl.textContent = `Đã nạp ${name} (${bitmap.width}×${bitmap.height}). Chọn chế độ Tự động hoặc Tô cọ thủ công để xử lý.`;
  } finally {
    bitmap.close();
  }
}

fileInput.addEventListener('change', () => {
  const picked = fileInput.files?.[0];
  if (!picked) return;
  void loadImageFromBlob(picked, picked.name).catch((error) => {
    statusEl.textContent = 'Không thể đọc ảnh: ' + (error instanceof Error ? error.message : String(error));
  });
});

dropZone.addEventListener('dragover', (event) => {
  event.preventDefault();
  dropZone.classList.add('is-dragover');
});

dropZone.addEventListener('dragleave', () => {
  dropZone.classList.remove('is-dragover');
});

dropZone.addEventListener('drop', (event) => {
  event.preventDefault();
  dropZone.classList.remove('is-dragover');
  const dropped = event.dataTransfer?.files?.[0];
  if (!dropped) return;
  void loadImageFromBlob(dropped, dropped.name).catch((error) => {
    statusEl.textContent = 'Không thể đọc ảnh thả vào: ' + (error instanceof Error ? error.message : String(error));
  });
});

window.addEventListener('paste', (event) => {
  if (imageSection.hidden) return;
  const items = event.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const pasted = item.getAsFile();
      if (pasted) {
        event.preventDefault();
        void loadImageFromBlob(pasted, 'anh-dan-clipboard.png');
        return;
      }
    }
  }
});

function formatAutoMetrics(res: ImageWatermarkRemovalResult): string[] {
  const pills: string[] = [];
  const engineLabel =
    res.meta.engine === 'psf-subpixel-v2'
      ? 'PSF Subpixel v2'
      : res.meta.engine === 'psf-subpixel-legacy'
        ? 'PSF Subpixel Legacy'
        : res.meta.engine === 'pilio'
          ? 'Reverse Alpha chuẩn'
          : 'Không đổi';
  pills.push(`Bộ xử lý: ${engineLabel}`);
  if (res.meta.detection) {
    pills.push(`Kích thước sao: ${res.meta.detection.width}×${res.meta.detection.height} px`);
    pills.push(`Độ mờ α: ${res.meta.detection.maxAlpha}`);
    pills.push(`Khớp hình: ${Math.round(res.meta.detection.spatialNcc * 100)}%`);
  }
  pills.push(`Thời gian: ${res.meta.durationMs} ms`);
  return pills;
}

processButton.addEventListener('click', async () => {
  if (!sourceImageData || isBusy) return;
  isBusy = true;
  syncControls();

  try {
    if (mode === 'auto') {
      statusEl.textContent = 'Đang dò vị trí & khôi phục pixel bằng Reverse Alpha đa tỉ lệ…';
      await new Promise((r) => setTimeout(r, 16));
      const res = await removeGeminiImageWatermark(sourceImageData);
      setMetrics(formatAutoMetrics(res));
      if (!res.meta.applied) {
        statusEl.textContent =
          (res.meta.skipReason || 'Không phát hiện sao Gemini/Flow tự động.') +
          ' Bạn có thể chuyển sang "Tô cọ thủ công" để xóa logo hoặc chữ bất kỳ.';
        return;
      }
      resultImageData = new ImageData(new Uint8ClampedArray(res.imageData.data), res.imageData.width, res.imageData.height);
      if (res.meta.detection) {
        lastDetectionCenter = { x: res.meta.detection.centerX, y: res.meta.detection.centerY };
      } else {
        lastDetectionCenter = { x: sourceImageData.width - 56, y: sourceImageData.height - 56 };
      }
      const png = await imageDataToPngBlob(resultImageData);
      afterUrl = revokeUrl(afterUrl);
      afterUrl = URL.createObjectURL(png);
      await refreshDisplayedImages();
      statusEl.textContent = 'Đã xóa watermark tự động thành công. Bấm "Soi góc 3×" để kiểm tra chi tiết hoặc tải PNG.';
    } else {
      const mask = rasterizeMask();
      statusEl.textContent = 'Đang tái tạo vùng đã tô bằng PatchMatch ngoại tuyến…';
      await new Promise((r) => setTimeout(r, 16));
      const res = inpaintMaskedRegionPatchMatch(sourceImageData, mask);
      if (!res.meta.applied) {
        statusEl.textContent = 'Hãy tô lên vùng watermark trước khi bấm xóa.';
        return;
      }
      resultImageData = new ImageData(new Uint8ClampedArray(res.imageData.data), res.imageData.width, res.imageData.height);
      if (res.meta.roi) {
        lastDetectionCenter = {
          x: res.meta.roi.x + res.meta.roi.width * 0.5,
          y: res.meta.roi.y + res.meta.roi.height * 0.5,
        };
      }
      setMetrics([
        'Bộ xử lý: PatchMatch ngoại tuyến',
        `Vùng xóa: ${res.meta.maskedPixels} px`,
        `Thời gian: ${res.meta.durationMs} ms`,
      ]);
      const png = await imageDataToPngBlob(resultImageData);
      afterUrl = revokeUrl(afterUrl);
      afterUrl = URL.createObjectURL(png);
      await refreshDisplayedImages();
      statusEl.textContent = 'Đã xóa vùng watermark thủ công. Có thể bấm "Dùng kết quả sửa tiếp" để xử lý thêm vùng khác.';
    }
  } catch (error) {
    statusEl.textContent = 'Không thể xử lý ảnh: ' + (error instanceof Error ? error.message : String(error));
  } finally {
    isBusy = false;
    syncControls();
  }
});

useResultButton.addEventListener('click', async () => {
  if (!resultImageData || isBusy) return;
  const png = await imageDataToPngBlob(resultImageData);
  await loadImageFromBlob(png, `${sourceFileName}-step.png`);
  statusEl.textContent = 'Đã chuyển kết quả làm ảnh gốc mới. Bạn có thể tiếp tục xử lý thêm vùng khác.';
});

toggleZoomButton.addEventListener('click', () => {
  if (!sourceImageData || isBusy) return;
  zoomActive = !zoomActive;
  void refreshDisplayedImages();
});

saveButton.addEventListener('click', () => {
  if (!afterUrl) return;
  const link = document.createElement('a');
  link.href = afterUrl;
  link.download = `${sourceFileName}-watermark-clean.png`;
  link.click();
});

window.addEventListener('pagehide', () => {
  beforeUrl = revokeUrl(beforeUrl);
  afterUrl = revokeUrl(afterUrl);
  beforeZoomUrl = revokeUrl(beforeZoomUrl);
  afterZoomUrl = revokeUrl(afterZoomUrl);
  videoBeforeUrl = revokeUrl(videoBeforeUrl);
  videoAfterUrl = revokeUrl(videoAfterUrl);
  videoAbortController?.abort();
});

syncControls();

// ---------------------------------------------------------------------------
// Native Video Watermark Removal Controller (WebCodecs + Mediabunny + FDnCNN GPU)
// ---------------------------------------------------------------------------
const videoModeAutoBtn = byId<HTMLButtonElement>('videoModeAuto');
const videoModeManualBtn = byId<HTMLButtonElement>('videoModeManual');
const videoAiDenoiseToggle = byId<HTMLButtonElement>('videoAiDenoiseToggle');
const videoFileInput = byId<HTMLInputElement>('videoFileInput');
const processVideoBtn = byId<HTMLButtonElement>('processVideo');
const cancelVideoBtn = byId<HTMLButtonElement>('cancelVideo');
const toggleVideoSyncPlayBtn = byId<HTMLButtonElement>('toggleVideoSyncPlay');
const saveVideoBtn = byId<HTMLButtonElement>('saveVideo');
const videoManualBar = byId<HTMLElement>('videoManualBar');
const clearVideoRoiBtn = byId<HTMLButtonElement>('clearVideoRoi');
const videoRoiLabel = byId<HTMLElement>('videoRoiLabel');
const videoProgressWrap = byId<HTMLElement>('videoProgressWrap');
const videoProgressRole = byId<HTMLElement>('videoProgressRole');
const videoProgressFill = byId<HTMLElement>('videoProgressFill');
const videoProgressText = byId<HTMLElement>('videoProgressText');
const videoDropZone = byId<HTMLElement>('videoDropZone');
const videoBeforeFigure = byId<HTMLElement>('videoBeforeFigure');
const videoAfterFigure = byId<HTMLElement>('videoAfterFigure');
const videoBeforeEl = byId<HTMLVideoElement>('videoBefore');
const videoAfterEl = byId<HTMLVideoElement>('videoAfter');
const videoBeforeCaption = byId<HTMLElement>('videoBeforeCaption');
const videoAfterCaption = byId<HTMLElement>('videoAfterCaption');
const videoRoiCanvas = byId<HTMLCanvasElement>('videoRoiCanvas');
const videoMetricsBar = byId<HTMLElement>('videoMetricsBar');
const videoStatusEl = byId<HTMLParagraphElement>('videoStatus');

let videoMode: VideoWatermarkMode = 'auto';
let videoDenoiseMode: VideoDenoiseMode = 'fast';
let videoSourceBlob: Blob | null = null;
let videoSourceName = 'video';
let videoNaturalW = 0;
let videoNaturalH = 0;
let videoBeforeUrl = '';
let videoAfterUrl = '';
let videoManualRoi: VideoRoiRect | null = null;
let videoDragStart: { x: number; y: number } | null = null;
let videoBusy = false;
let videoAbortController: AbortController | null = null;

function setVideoMetrics(pills: string[]): void {
  videoMetricsBar.replaceChildren();
  if (pills.length === 0) {
    videoMetricsBar.hidden = true;
    return;
  }
  for (const text of pills) {
    const span = document.createElement('span');
    span.className = 'wm-metric-pill';
    span.textContent = text;
    videoMetricsBar.appendChild(span);
  }
  videoMetricsBar.hidden = false;
}

function setVideoProgress(fraction: number | null, message?: string): void {
  if (fraction === null) {
    videoProgressWrap.hidden = true;
    return;
  }
  const pct = Math.max(0, Math.min(100, Math.round(fraction * 100)));
  videoProgressWrap.hidden = false;
  videoProgressFill.style.width = `${pct}%`;
  videoProgressText.textContent = `${pct}%`;
  videoProgressRole.setAttribute('aria-valuenow', String(pct));
  if (message) videoStatusEl.textContent = message;
}

function redrawVideoRoiOverlay(): void {
  if (!videoNaturalW || !videoNaturalH) return;
  videoRoiCanvas.width = videoNaturalW;
  videoRoiCanvas.height = videoNaturalH;
  const ctx = videoRoiCanvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, videoNaturalW, videoNaturalH);
  if (!videoManualRoi) return;
  const { x, y, width, height } = videoManualRoi;
  ctx.fillStyle = 'rgba(239, 68, 68, 0.28)';
  ctx.fillRect(x, y, width, height);
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = Math.max(2, Math.round(Math.max(videoNaturalW, videoNaturalH) / 480));
  ctx.strokeRect(x, y, width, height);
}

function syncVideoControls(): void {
  const hasSource = videoSourceBlob !== null && videoNaturalW > 0;
  const hasResult = Boolean(videoAfterUrl);

  videoModeAutoBtn.classList.toggle('active', videoMode === 'auto');
  videoModeManualBtn.classList.toggle('active', videoMode === 'manual');
  videoModeAutoBtn.setAttribute('aria-pressed', String(videoMode === 'auto'));
  videoModeManualBtn.setAttribute('aria-pressed', String(videoMode === 'manual'));

  const aiEnabled = videoDenoiseMode === 'ai-denoise';
  videoAiDenoiseToggle.setAttribute('aria-pressed', String(aiEnabled));
  videoAiDenoiseToggle.textContent = aiEnabled
    ? 'Siêu sạch AI (FDnCNN GPU): Bật'
    : 'Siêu sạch AI (FDnCNN GPU): Tắt';
  videoAiDenoiseToggle.disabled = videoBusy || videoMode === 'manual';

  videoManualBar.hidden = videoMode !== 'manual';
  videoRoiCanvas.hidden = !hasSource || videoMode !== 'manual';
  clearVideoRoiBtn.disabled = videoBusy || !videoManualRoi;
  videoRoiLabel.textContent = videoManualRoi
    ? `Vùng đã chọn: (${Math.round(videoManualRoi.x)}, ${Math.round(videoManualRoi.y)}) · ${Math.round(videoManualRoi.width)}×${Math.round(videoManualRoi.height)} px`
    : 'Kéo chuột trên khung video gốc để khoanh vùng watermark cần xóa (chữ đục, TikTok, Sora…).';

  processVideoBtn.textContent =
    videoMode === 'auto' ? 'Xóa watermark video' : 'Xóa vùng đã khoanh';
  processVideoBtn.disabled =
    videoBusy || !hasSource || (videoMode === 'manual' && !videoManualRoi);
  cancelVideoBtn.hidden = !videoBusy;
  cancelVideoBtn.disabled = !videoBusy;
  toggleVideoSyncPlayBtn.disabled = videoBusy || !hasSource || !hasResult;
  saveVideoBtn.disabled = videoBusy || !hasResult;
}

videoModeAutoBtn.addEventListener('click', () => {
  if (videoBusy) return;
  videoMode = 'auto';
  syncVideoControls();
});

videoModeManualBtn.addEventListener('click', () => {
  if (videoBusy) return;
  videoMode = 'manual';
  redrawVideoRoiOverlay();
  syncVideoControls();
});

videoAiDenoiseToggle.addEventListener('click', () => {
  if (videoBusy) return;
  videoDenoiseMode = videoDenoiseMode === 'fast' ? 'ai-denoise' : 'fast';
  syncVideoControls();
});

clearVideoRoiBtn.addEventListener('click', () => {
  videoManualRoi = null;
  redrawVideoRoiOverlay();
  syncVideoControls();
});

function videoPointerToCoords(event: PointerEvent): { x: number; y: number } {
  const rect = videoRoiCanvas.getBoundingClientRect();
  const scaleX = videoNaturalW / Math.max(1, rect.width);
  const scaleY = videoNaturalH / Math.max(1, rect.height);
  return {
    x: Math.max(0, Math.min(videoNaturalW, (event.clientX - rect.left) * scaleX)),
    y: Math.max(0, Math.min(videoNaturalH, (event.clientY - rect.top) * scaleY)),
  };
}

videoRoiCanvas.addEventListener('pointerdown', (event) => {
  if (videoBusy || videoMode !== 'manual' || !videoNaturalW) return;
  event.preventDefault();
  videoBeforeEl.pause();
  videoRoiCanvas.setPointerCapture(event.pointerId);
  videoDragStart = videoPointerToCoords(event);
  videoManualRoi = { x: videoDragStart.x, y: videoDragStart.y, width: 1, height: 1 };
  redrawVideoRoiOverlay();
});

videoRoiCanvas.addEventListener('pointermove', (event) => {
  if (!videoDragStart) return;
  const cur = videoPointerToCoords(event);
  const x = Math.min(videoDragStart.x, cur.x);
  const y = Math.min(videoDragStart.y, cur.y);
  const width = Math.max(1, Math.abs(cur.x - videoDragStart.x));
  const height = Math.max(1, Math.abs(cur.y - videoDragStart.y));
  videoManualRoi = { x, y, width, height };
  redrawVideoRoiOverlay();
});

function finishVideoRoiDrag(): void {
  if (!videoDragStart) return;
  videoDragStart = null;
  if (videoManualRoi && (videoManualRoi.width < 8 || videoManualRoi.height < 8)) {
    videoManualRoi = null;
  }
  redrawVideoRoiOverlay();
  syncVideoControls();
}

videoRoiCanvas.addEventListener('pointerup', finishVideoRoiDrag);
videoRoiCanvas.addEventListener('pointercancel', finishVideoRoiDrag);

async function loadVideoFromBlob(blob: Blob, fileName = 'video.mp4'): Promise<void> {
  if (blob.size > 250 * 1024 * 1024) {
    videoStatusEl.textContent = 'Video vượt quá giới hạn 250 MB.';
    return;
  }
  videoSourceBlob = blob;
  videoSourceName = fileName.replace(/\.[^.]+$/, '') || 'video';
  videoManualRoi = null;
  videoNaturalW = 0;
  videoNaturalH = 0;

  videoBeforeUrl = revokeUrl(videoBeforeUrl);
  videoAfterUrl = revokeUrl(videoAfterUrl);
  videoBeforeUrl = URL.createObjectURL(blob);

  videoAfterEl.hidden = true;
  videoAfterEl.removeAttribute('src');
  videoAfterEl.load();
  videoAfterFigure.classList.add('is-empty');
  videoAfterCaption.textContent = 'Kết quả sạch';
  setVideoMetrics([]);
  setVideoProgress(null);

  videoBeforeEl.src = videoBeforeUrl;
  videoBeforeEl.hidden = false;
  videoBeforeFigure.classList.remove('is-empty');

  await new Promise<void>((resolve, reject) => {
    const onMeta = () => {
      cleanup();
      resolve();
    };
    const onErr = () => {
      cleanup();
      reject(new Error('Trình duyệt không giải mã được tệp video này.'));
    };
    const cleanup = () => {
      videoBeforeEl.removeEventListener('loadedmetadata', onMeta);
      videoBeforeEl.removeEventListener('error', onErr);
    };
    videoBeforeEl.addEventListener('loadedmetadata', onMeta, { once: true });
    videoBeforeEl.addEventListener('error', onErr, { once: true });
  });

  videoNaturalW = videoBeforeEl.videoWidth;
  videoNaturalH = videoBeforeEl.videoHeight;
  const durStr = Number.isFinite(videoBeforeEl.duration)
    ? `${videoBeforeEl.duration.toFixed(1)}s`
    : '—';
  videoBeforeCaption.textContent = `Video gốc (${videoNaturalW}×${videoNaturalH} · ${durStr})`;
  redrawVideoRoiOverlay();
  videoStatusEl.textContent =
    `Đã tải "${fileName}" (${videoNaturalW}×${videoNaturalH}, ${durStr}). Bấm "Xóa watermark video" để xử lý cục bộ.`;
  syncVideoControls();
}

videoFileInput.addEventListener('change', () => {
  const file = videoFileInput.files?.[0];
  if (!file) return;
  void loadVideoFromBlob(file, file.name).catch((error) => {
    videoStatusEl.textContent = 'Không thể mở video: ' + (error instanceof Error ? error.message : String(error));
  });
});

videoDropZone.addEventListener('dragover', (event) => {
  event.preventDefault();
  videoDropZone.classList.add('is-dragover');
});

videoDropZone.addEventListener('dragleave', () => {
  videoDropZone.classList.remove('is-dragover');
});

videoDropZone.addEventListener('drop', (event) => {
  event.preventDefault();
  videoDropZone.classList.remove('is-dragover');
  const dropped = event.dataTransfer?.files?.[0];
  if (!dropped) return;
  void loadVideoFromBlob(dropped, dropped.name).catch((error) => {
    videoStatusEl.textContent = 'Không thể đọc video thả vào: ' + (error instanceof Error ? error.message : String(error));
  });
});

function formatVideoMetrics(res: VideoWatermarkRemovalResult): string[] {
  const { meta } = res;
  const backendLabel =
    meta.backend === 'webgpu-fdncnn'
      ? meta.gpuPrecision === 'f16'
        ? 'WebGPU FDnCNN AI (FP16)'
        : 'WebGPU FDnCNN AI (FP32)'
      : meta.backend === 'webgl2-fdncnn'
        ? 'WebGL2 FDnCNN AI'
        : meta.backend === 'fast-bilateral'
          ? 'Y/CbCr 4:2:0 + Bilateral'
          : meta.backend === 'static-image-psf'
            ? 'PSF Subpixel (cảnh tĩnh)'
            : meta.backend === 'manual-patchmatch'
              ? 'PatchMatch thủ công'
              : 'Không đổi';
  const kindLabel =
    meta.watermarkKind === 'veo-text'
      ? 'Chữ Veo'
      : meta.watermarkKind === 'gemini-sparkle'
        ? 'Sao Gemini'
        : meta.watermarkKind === 'static-alpha'
          ? 'Watermark tĩnh bán trong suốt'
          : meta.watermarkKind === 'manual-opaque'
            ? 'Vùng khoanh thủ công'
            : 'Không phát hiện';
  const pills = [
    `Bộ xử lý: ${backendLabel}`,
    `Loại: ${kindLabel}`,
  ];
  if (typeof meta.maxAlpha === 'number') {
    pills.push(`Độ mờ α: ${meta.maxAlpha.toFixed(2)}`);
  }
  if (typeof meta.cancelRatio === 'number') {
    pills.push(`Khử biên tĩnh: ${Math.round(meta.cancelRatio * 100)}%`);
  }
  pills.push(meta.audioPassthrough ? 'Âm thanh: Giữ nguyên gốc' : 'Âm thanh: Mã hóa lại AAC');
  pills.push(`Khung hình: ${meta.frameCount}`);
  pills.push(`Thời gian: ${(meta.durationMs / 1000).toFixed(1)}s`);
  return pills;
}

processVideoBtn.addEventListener('click', async () => {
  if (!videoSourceBlob || videoBusy) return;
  videoBusy = true;
  videoAbortController = new AbortController();
  setVideoProgress(0.02, 'Đang khởi tạo pipeline WebCodecs + Mediabunny...');
  syncVideoControls();

  try {
    const res = await removeVideoWatermarkFromBlob(videoSourceBlob, {
      mode: videoMode,
      denoiseMode: videoDenoiseMode,
      manualRoi: videoMode === 'manual' ? videoManualRoi ?? undefined : undefined,
      signal: videoAbortController.signal,
      onProgress: (p) => setVideoProgress(p.progress, p.message),
    });

    setVideoMetrics(formatVideoMetrics(res));
    if (!res.meta.applied) {
      setVideoProgress(null);
      videoStatusEl.textContent =
        (res.meta.skipReason || 'Không phát hiện watermark Veo/Gemini tự động.') +
        ' Bạn có thể chuyển sang "Khoanh vùng thủ công" để xóa logo đục bất kỳ.';
      return;
    }

    videoAfterUrl = revokeUrl(videoAfterUrl);
    videoAfterUrl = URL.createObjectURL(res.blob);
    videoAfterEl.src = videoAfterUrl;
    videoAfterEl.hidden = false;
    videoAfterFigure.classList.remove('is-empty');
    videoAfterCaption.textContent = `Kết quả sạch (${res.meta.width}×${res.meta.height} · MP4)`;
    setVideoProgress(1, `Hoàn tất xóa watermark video trong ${(res.meta.durationMs / 1000).toFixed(1)}s. Bấm "Phát đồng bộ" hoặc "Tải video MP4".`);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    setVideoProgress(null);
    videoStatusEl.textContent =
      msg === 'Cancelled' ? 'Đã hủy xử lý video.' : 'Không thể xử lý video: ' + msg;
  } finally {
    videoBusy = false;
    videoAbortController = null;
    syncVideoControls();
  }
});

cancelVideoBtn.addEventListener('click', () => {
  videoAbortController?.abort();
});

toggleVideoSyncPlayBtn.addEventListener('click', () => {
  if (!videoAfterUrl) return;
  if (videoBeforeEl.paused || videoAfterEl.paused) {
    videoBeforeEl.currentTime = Math.min(videoBeforeEl.currentTime, videoAfterEl.duration || videoBeforeEl.currentTime);
    videoAfterEl.currentTime = videoBeforeEl.currentTime;
    void videoBeforeEl.play();
    void videoAfterEl.play();
    toggleVideoSyncPlayBtn.textContent = 'Tạm dừng đồng bộ';
  } else {
    videoBeforeEl.pause();
    videoAfterEl.pause();
    toggleVideoSyncPlayBtn.textContent = 'Phát đồng bộ';
  }
});

saveVideoBtn.addEventListener('click', () => {
  if (!videoAfterUrl) return;
  const link = document.createElement('a');
  link.href = videoAfterUrl;
  link.download = `${videoSourceName}-watermark-clean.mp4`;
  link.click();
});

syncVideoControls();
