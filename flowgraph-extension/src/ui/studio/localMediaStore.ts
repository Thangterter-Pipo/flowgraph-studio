import { getMediaBlob, setMediaBlob, deleteMediaBlob } from './mediaStorage';

export interface LocalMediaItem {
  id: string;
  mediaId: string;
  name: string;
  fileName: string;
  type: 'IMAGE' | 'VIDEO' | 'AUDIO';
  mediaType: 'IMAGE' | 'VIDEO' | 'AUDIO';
  mimeType: string;
  size: number;
  createdAt: number;
  previewUrl?: string;
  width?: number;
  height?: number;
  duration?: number;
}

export const LOCAL_MEDIA_STORAGE_KEY = 'flowgraph.standaloneMediaLibrary.v2';

export function loadLocalMediaList(storage?: Pick<Storage, 'getItem'>): LocalMediaItem[] {
  try {
    const s = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!s) return [];
    const raw = s.getItem(LOCAL_MEDIA_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn('Failed to load local media library:', err);
    return [];
  }
}

export function saveLocalMediaList(items: LocalMediaItem[], storage?: Pick<Storage, 'setItem'>): void {
  try {
    const s = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!s) return;
    // Chỉ lưu metadata nhẹ vào localStorage, không lưu raw blob
    const lightweight = items.map((item) => ({
      ...item,
      previewUrl: item.previewUrl && item.previewUrl.length > 50000 ? undefined : item.previewUrl,
    }));
    s.setItem(LOCAL_MEDIA_STORAGE_KEY, JSON.stringify(lightweight));
  } catch (err) {
    console.warn('Failed to save local media library metadata:', err);
  }
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

export function classifyLocalFileType(file: { type?: string; name?: string }): 'IMAGE' | 'VIDEO' | 'AUDIO' {
  const type = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  if (type.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg|bmp)$/i.test(name)) return 'IMAGE';
  if (type.startsWith('video/') || /\.(mp4|webm|mov|mkv|avi)$/i.test(name)) return 'VIDEO';
  if (type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(name)) return 'AUDIO';
  return 'IMAGE';
}

/**
 * Thêm một tệp bất kỳ từ máy vào thư viện media độc lập.
 * Nhị phân được lưu vào IndexedDB vĩnh viễn, không phụ thuộc Google account.
 */
export async function addFileToLocalLibrary(file: File): Promise<LocalMediaItem> {
  const type = classifyLocalFileType(file);
  const id = `local-media-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không thể đọc file từ thiết bị'));
    reader.readAsDataURL(file);
  });

  // Lưu bản nhị phân đầy đủ vào IndexedDB
  await setMediaBlob(id, dataUrl);

  let previewUrl: string | undefined = undefined;
  if (type === 'IMAGE') {
    previewUrl = dataUrl;
  }

  const newItem: LocalMediaItem = {
    id,
    mediaId: id,
    name: file.name,
    fileName: file.name,
    type,
    mediaType: type,
    mimeType: file.type || (type === 'VIDEO' ? 'video/mp4' : 'image/png'),
    size: file.size,
    createdAt: Date.now(),
    previewUrl,
  };

  const currentList = loadLocalMediaList();
  const updatedList = [newItem, ...currentList.filter((x) => x.id !== id)];
  saveLocalMediaList(updatedList);

  return newItem;
}

/**
 * Xóa một mục media khỏi thư viện và dọn sạch IndexedDB.
 */
export async function removeFileFromLocalLibrary(id: string): Promise<void> {
  await deleteMediaBlob(id);
  const currentList = loadLocalMediaList();
  const updatedList = currentList.filter((item) => item.id !== id);
  saveLocalMediaList(updatedList);
}

/**
 * Lấy dataUrl của tệp media (từ IndexedDB hoặc previewUrl).
 */
export async function resolveLocalMediaUrl(id: string): Promise<string | null> {
  const fromDb = await getMediaBlob(id);
  if (fromDb) return fromDb;
  const list = loadLocalMediaList();
  const found = list.find((item) => item.id === id);
  return found?.previewUrl || null;
}
