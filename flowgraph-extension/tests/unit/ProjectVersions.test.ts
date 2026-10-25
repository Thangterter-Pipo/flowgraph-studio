import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFilmProject } from '../../src/ui/studio/filmModel';
import {
  deleteProjectVersion,
  listProjectVersions,
  snapshotProject,
} from '../../src/ui/studio/projectVersions';

// projectVersions.ts reads/writes the real localStorage, so we install a small
// in-memory shim for deterministic, isolated tests.
class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
  clear() {
    this.values.clear();
  }
  key(index: number) {
    return [...this.values.keys()][index] ?? null;
  }
  get length() {
    return this.values.size;
  }
}

describe('projectVersions — film snapshot history', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', new MemoryStorage());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('returns an empty list for a project with no history', () => {
    expect(listProjectVersions('project-empty')).toEqual([]);
  });

  it('prepends a manual snapshot and preserves a deep copy of the project', () => {
    const project = createFilmProject('project-snap', 'Snap Film');
    const versions = snapshotProject(project, 'MANUAL', 'First cut');

    expect(versions).toHaveLength(1);
    expect(versions[0].kind).toBe('MANUAL');
    expect(versions[0].label).toBe('First cut');
    expect(versions[0].project.title).toBe('Snap Film');

    // The stored snapshot must be a deep copy: mutating the live project must not
    // leak into the saved version.
    project.title = 'Mutated';
    const reread = listProjectVersions('project-snap');
    expect(reread[0].project.title).toBe('Snap Film');
  });

  it('auto-labels manual versions with an increasing counter', () => {
    const project = createFilmProject('project-count', 'Count Film');
    snapshotProject(project, 'MANUAL');
    const second = snapshotProject(project, 'MANUAL');
    const manualLabels = second.filter((v) => v.kind === 'MANUAL').map((v) => v.label);
    expect(manualLabels).toContain('Version 1');
    expect(manualLabels).toContain('Version 2');
  });

  it('throttles AUTO snapshots to at most one per minute', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-25T00:00:00Z'));
    const project = createFilmProject('project-auto', 'Auto Film');

    const first = snapshotProject(project, 'AUTO');
    expect(first).toHaveLength(1);

    // 30s later: still within the throttle window → no new AUTO snapshot.
    vi.setSystemTime(new Date('2026-10-25T00:00:30Z'));
    const second = snapshotProject(project, 'AUTO');
    expect(second).toHaveLength(1);

    // 61s later: throttle window elapsed → a new AUTO snapshot is recorded.
    vi.setSystemTime(new Date('2026-10-25T00:01:01Z'));
    const third = snapshotProject(project, 'AUTO');
    expect(third).toHaveLength(2);
  });

  it('caps the stored history at 20 versions, newest first', () => {
    const project = createFilmProject('project-cap', 'Cap Film');
    let latest = listProjectVersions('project-cap');
    for (let i = 0; i < 25; i += 1) {
      latest = snapshotProject(project, 'MANUAL', `v${i}`);
    }
    expect(latest).toHaveLength(20);
    // Newest snapshot (v24) must be at the front.
    expect(latest[0].label).toBe('v24');
  });

  it('deletes a specific version by id', () => {
    const project = createFilmProject('project-del', 'Del Film');
    const versions = snapshotProject(project, 'MANUAL', 'keep');
    const second = snapshotProject(project, 'MANUAL', 'remove');
    const targetId = second[0].id;

    const afterDelete = deleteProjectVersion('project-del', targetId);
    expect(afterDelete.some((v) => v.id === targetId)).toBe(false);
    expect(afterDelete.some((v) => v.id === versions[0].id)).toBe(true);
  });

  it('survives a corrupted history payload without throwing', () => {
    localStorage.setItem('flowgraph.film.versions.project-bad', '{not json');
    expect(listProjectVersions('project-bad')).toEqual([]);
  });
});
