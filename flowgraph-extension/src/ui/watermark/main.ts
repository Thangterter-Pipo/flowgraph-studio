import { removeWatermarkFromImageData } from '@pilio/gemini-watermark-remover/image-data';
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
const saveButton = byId<HTMLButtonElement>('saveImage');
const before = byId<HTMLImageElement>('before');
const after = byId<HTMLImageElement>('after');
const status = byId<HTMLParagraphElement>('status');
const imageTab = byId<HTMLButtonElement>('imageTab');
const videoTab = byId<HTMLButtonElement>('videoTab');
const imageSection = byId<HTMLElement>('imageSection');
const videoSection = byId<HTMLElement>('videoSection');

let file: File | null = null;
let beforeUrl = '';
let afterUrl = '';
function setTabs(video: boolean) {
  imageSection.hidden = video;
  videoSection.hidden = !video;
  imageTab.classList.toggle('active', !video);
  videoTab.classList.toggle('active', video);
}
imageTab.addEventListener('click', () => setTabs(false));
videoTab.addEventListener('click', () => setTabs(true));
if (new URLSearchParams(location.search).get('type') === 'video') setTabs(true);
fileInput.addEventListener('change', () => {
  file = fileInput.files?.[0] ?? null;
  if (beforeUrl) URL.revokeObjectURL(beforeUrl);
  if (afterUrl) URL.revokeObjectURL(afterUrl);
  beforeUrl = ''; afterUrl = '';
  before.removeAttribute('src'); after.removeAttribute('src');
  before.hidden = true; after.hidden = true;
  before.parentElement?.classList.add('is-empty');
  after.parentElement?.classList.add('is-empty');
  saveButton.disabled = true;
  if (!file) { processButton.disabled = true; return; }
  if (!/^image\/(png|jpeg|webp|avif)$/.test(file.type) || file.size > 40 * 1024 * 1024) {
    processButton.disabled = true;
    status.textContent = 'Chỉ nhận PNG/JPEG/WebP/AVIF tối đa 40 MB.';
    return;
  }
  beforeUrl = URL.createObjectURL(file);
  before.src = beforeUrl;
  before.hidden = false;
  before.parentElement?.classList.remove('is-empty');
  processButton.disabled = false;
  status.textContent = 'Ảnh đã chọn: ' + file.name;
});
processButton.addEventListener('click', async () => {
  if (!file) return;
  processButton.disabled = true;
  status.textContent = 'Đang phát hiện và xử lý watermark trên thiết bị…';
  try {
    const bitmap = await createImageBitmap(file);
    try {
      if (bitmap.width * bitmap.height > 36_000_000) throw Error('Ảnh vượt giới hạn 36 megapixel.');
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width; canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw Error('Canvas 2D không khả dụng.');
      ctx.drawImage(bitmap, 0, 0);
      const input = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      const result = await removeWatermarkFromImageData(input, { adaptiveMode: 'auto' });
      if (!result.meta.applied) {
        status.textContent = 'Không xác nhận được watermark tương thích: ' + (result.meta.skipReason || 'không thay đổi ảnh');
        return;
      }
      ctx.putImageData(new ImageData(new Uint8ClampedArray(result.imageData.data), bitmap.width, bitmap.height), 0, 0);
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(Error('PNG encoding failed')), 'image/png'));
      if (afterUrl) URL.revokeObjectURL(afterUrl);
      afterUrl = URL.createObjectURL(blob);
      after.src = afterUrl;
      after.hidden = false;
      after.parentElement?.classList.remove('is-empty');
      saveButton.disabled = false;
      status.textContent = 'Đã xử lý: ' + String(result.meta.decisionTier || 'validated') + '. So sánh ảnh trước khi lưu.';
    } finally { bitmap.close(); }
  } catch (error) {
    status.textContent = 'Không thể xử lý ảnh: ' + (error instanceof Error ? error.message : String(error));
  } finally { processButton.disabled = false; }
});
saveButton.addEventListener('click', () => {
  if (!file || !afterUrl) return;
  const name = file.name.replace(/\.[^.]+$/, '');
  const link = document.createElement('a');
  link.href = afterUrl;
  link.download = name + '-watermark-clean.png';
  link.click();
});
window.addEventListener('pagehide', () => {
  if (beforeUrl) URL.revokeObjectURL(beforeUrl);
  if (afterUrl) URL.revokeObjectURL(afterUrl);
});
