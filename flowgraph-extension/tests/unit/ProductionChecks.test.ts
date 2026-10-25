import { describe, expect, it } from 'vitest';
import type { FilmProject } from '../../src/types/film';
import { addShot, createDemoFilmProject, createFilmProject } from '../../src/ui/studio/filmModel';
import {
  continuityChecks,
  diffProjects,
  renderPreflightChecks,
} from '../../src/ui/studio/productionChecks';

describe('continuityChecks', () => {
  it('flags a shot referencing a deleted location asset', () => {
    const project = createDemoFilmProject();
    // Point a shot at a location asset id that does not exist.
    const broken: FilmProject = {
      ...project,
      sequences: project.sequences.map((seq, si) => ({
        ...seq,
        scenes: seq.scenes.map((scene, ci) => ({
          ...scene,
          shots: scene.shots.map((shot, shi) =>
            si === 0 && ci === 0 && shi === 0 ? { ...shot, location: 'asset-ghost' } : shot,
          ),
        })),
      })),
    };
    const issues = continuityChecks(broken);
    expect(issues.some((i) => i.code === 'MISSING_LOCATION_ASSET')).toBe(true);
  });

  it('detects a dependency cycle between shots', () => {
    const project = createDemoFilmProject();
    const shots = project.sequences[0].scenes[0].shots;
    const [a, b] = shots;
    const cyclic: FilmProject = {
      ...project,
      sequences: project.sequences.map((seq, si) => ({
        ...seq,
        scenes: seq.scenes.map((scene, ci) => ({
          ...scene,
          shots:
            si === 0 && ci === 0
              ? scene.shots.map((shot) => {
                  if (shot.id === a.id) return { ...shot, dependencies: [b.id] };
                  if (shot.id === b.id) return { ...shot, dependencies: [a.id] };
                  return shot;
                })
              : scene.shots,
        })),
      })),
    };
    const issues = continuityChecks(cyclic);
    expect(issues.some((i) => i.code === 'DEPENDENCY_CYCLE')).toBe(true);
  });

  it('does not flag missing-asset errors for the pristine demo project', () => {
    // The demo intentionally has an APPROVED shot without a selected take, which
    // is a legitimate continuity ERROR. What must NOT appear are broken asset
    // references — every asset the demo shots point at should exist.
    const issues = continuityChecks(createDemoFilmProject());
    expect(issues.some((i) => i.code === 'MISSING_ASSET')).toBe(false);
    expect(issues.some((i) => i.code === 'MISSING_LOCATION_ASSET')).toBe(false);
    expect(issues.some((i) => i.code === 'DEPENDENCY_CYCLE')).toBe(false);
  });
});

describe('renderPreflightChecks', () => {
  it('errors when the master timeline has no active video clips', () => {
    const project = createFilmProject('project-empty-timeline', 'Empty');
    const issues = renderPreflightChecks(project);
    expect(issues.some((i) => i.code === 'NO_VIDEO')).toBe(true);
  });

  it('errors when a timeline clip references a non-existent take', () => {
    const project = createFilmProject('project-bad-clip', 'Bad Clip');
    const withTrack: FilmProject = {
      ...project,
      timeline: [
        {
          id: 'track-v1',
          projectId: project.id,
          type: 'VIDEO',
          name: 'V1',
          clips: [
            {
              id: 'clip-1',
              trackId: 'track-v1',
              shotId: 'shot-x',
              takeId: 'take-missing',
              startSeconds: 0,
              durationSeconds: 5,
            },
          ],
        },
      ],
    };
    const issues = renderPreflightChecks(withTrack);
    expect(issues.some((i) => i.code === 'MISSING_TAKE')).toBe(true);
  });

  it('errors when a clip has no take source at all', () => {
    const project = createFilmProject('project-no-take', 'No Take');
    const withTrack: FilmProject = {
      ...project,
      timeline: [
        {
          id: 'track-v1',
          projectId: project.id,
          type: 'VIDEO',
          name: 'V1',
          clips: [
            { id: 'clip-1', trackId: 'track-v1', startSeconds: 0, durationSeconds: 5 },
          ],
        },
      ],
    };
    const issues = renderPreflightChecks(withTrack);
    expect(issues.some((i) => i.code === 'CLIP_WITHOUT_TAKE')).toBe(true);
  });
});

describe('diffProjects', () => {
  it('reports added and removed shots between two project revisions', () => {
    const base = createFilmProject('project-diff', 'Diff Film');
    const sceneId = base.sequences[0].scenes[0].id;
    const withShot = addShot(base, sceneId);

    const added = diffProjects(base, withShot.project);
    expect(added.shotsAdded).toBe(1);
    expect(added.shotsRemoved).toBe(0);

    const removed = diffProjects(withShot.project, base);
    expect(removed.shotsRemoved).toBe(1);
    expect(removed.shotsAdded).toBe(0);
  });

  it('reports no changes when comparing a project to itself', () => {
    const project = createDemoFilmProject();
    const diff = diffProjects(project, project);
    expect(diff.shotsAdded).toBe(0);
    expect(diff.shotsRemoved).toBe(0);
    expect(diff.shotsChanged).toBe(0);
    expect(diff.scenesAdded).toBe(0);
    expect(diff.scenesRemoved).toBe(0);
  });

  it('detects a changed shot (title edit)', () => {
    const base = createDemoFilmProject();
    const firstShot = base.sequences[0].scenes[0].shots[0];
    const edited: FilmProject = {
      ...base,
      sequences: base.sequences.map((seq, si) => ({
        ...seq,
        scenes: seq.scenes.map((scene, ci) => ({
          ...scene,
          shots: scene.shots.map((shot) =>
            si === 0 && ci === 0 && shot.id === firstShot.id
              ? { ...shot, title: 'Totally different title' }
              : shot,
          ),
        })),
      })),
    };
    const diff = diffProjects(base, edited);
    expect(diff.shotsChanged).toBe(1);
  });
});
