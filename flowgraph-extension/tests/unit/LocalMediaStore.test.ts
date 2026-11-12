import { describe, expect, it, beforeEach } from 'vitest';
import {
  formatBytes,
  classifyLocalFileType,
  loadLocalMediaList,
  saveLocalMediaList,
  type LocalMediaItem,
} from '../../src/ui/studio/localMediaStore';

describe('LocalMediaStore — Standalone Media Library Independent of Google', () => {
  it('formats byte sizes cleanly for UI readability', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1024)).toBe('1 KB');
    expect(formatBytes(1024 * 1024 * 3.5)).toBe('3.5 MB');
    expect(formatBytes(1024 * 1024 * 1024 * 1.2)).toBe('1.2 GB');
  });

  it('correctly classifies image, video, and audio files without Google dependencies', () => {
    expect(classifyLocalFileType({ name: 'shot01.png', type: 'image/png' })).toBe('IMAGE');
    expect(classifyLocalFileType({ name: 'character.jpg', type: 'image/jpeg' })).toBe('IMAGE');
    expect(classifyLocalFileType({ name: 'texture.webp', type: 'image/webp' })).toBe('IMAGE');
    expect(classifyLocalFileType({ name: 'broll.mp4', type: 'video/mp4' })).toBe('VIDEO');
    expect(classifyLocalFileType({ name: 'render.webm', type: 'video/webm' })).toBe('VIDEO');
    expect(classifyLocalFileType({ name: 'bgm.mp3', type: 'audio/mp3' })).toBe('AUDIO');
    expect(classifyLocalFileType({ name: 'voiceover.wav', type: 'audio/wav' })).toBe('AUDIO');
  });

  it('persists and retrieves local media library metadata independently of any Google project ID', () => {
    const memory = new Map<string, string>();
    const storageAdapter = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, val: string) => { memory.set(key, val); },
    };

    expect(loadLocalMediaList(storageAdapter)).toEqual([]);

    const item1: LocalMediaItem = {
      id: 'local-media-1001',
      mediaId: 'local-media-1001',
      name: 'concept_art.png',
      fileName: 'concept_art.png',
      type: 'IMAGE',
      mediaType: 'IMAGE',
      mimeType: 'image/png',
      size: 1024 * 500,
      createdAt: Date.now(),
      previewUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    };

    const item2: LocalMediaItem = {
      id: 'local-media-1002',
      mediaId: 'local-media-1002',
      name: 'broll_scene.mp4',
      fileName: 'broll_scene.mp4',
      type: 'VIDEO',
      mediaType: 'VIDEO',
      mimeType: 'video/mp4',
      size: 1024 * 1024 * 8,
      createdAt: Date.now(),
    };

    saveLocalMediaList([item1, item2], storageAdapter);

    const loaded = loadLocalMediaList(storageAdapter);
    expect(loaded).toHaveLength(2);
    expect(loaded[0].name).toBe('concept_art.png');
    expect(loaded[1].name).toBe('broll_scene.mp4');
    expect(loaded[0].type).toBe('IMAGE');
    expect(loaded[1].type).toBe('VIDEO');
  });
});
