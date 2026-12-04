import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearDirectorDocs,
  loadDirectorDocs,
  saveDirectorDocs,
  type DirectorDoc,
} from '../../src/ui/studio/directorDocStore';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('directorDocStore', () => {
  it('saves and loads remembered docs per project key and isolates projects', async () => {
    const docA: DirectorDoc[] = [{ name: 'Promt.docx', text: 'Nội dung dự án A', addedAt: 100 }];
    const docB: DirectorDoc[] = [{ name: 'Other.txt', text: 'Nội dung dự án B', addedAt: 200 }];

    await saveDirectorDocs('proj-a', docA);
    await saveDirectorDocs('proj-b', docB);

    await expect(loadDirectorDocs('proj-a')).resolves.toEqual(docA);
    await expect(loadDirectorDocs('proj-b')).resolves.toEqual(docB);

    await clearDirectorDocs('proj-a');
    await expect(loadDirectorDocs('proj-a')).resolves.toEqual([]);
    await expect(loadDirectorDocs('proj-b')).resolves.toEqual(docB);

    await clearDirectorDocs('proj-b');
  });

  it('fails safely without throwing when indexedDB is unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined);
    await expect(loadDirectorDocs('proj-missing')).resolves.toEqual([]);
    await expect(saveDirectorDocs('proj-missing', [{ name: 'a.txt', text: 'b', addedAt: 1 }])).resolves.toBeUndefined();
    await expect(clearDirectorDocs('proj-missing')).resolves.toBeUndefined();
  });
});
