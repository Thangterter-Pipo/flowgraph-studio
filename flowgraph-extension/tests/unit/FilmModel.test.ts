import { describe, expect, it } from 'vitest';
import {
  addScene,
  addShot,
  addTake,
  allShots,
  createFilmProject,
  nextShotNumber,
  removeShot,
  reorderShot,
  selectTake,
} from '../../src/ui/studio/filmModel';

describe('Film project binding', () => {
  it('creates a blank production model bound to the active Google Flow project', () => {
    const project = createFilmProject('flow-project-123', 'My Film');

    expect(project.id).toBe('flow-project-123');
    expect(project.title).toBe('My Film');
    expect(project.assets).toEqual([]);
    expect(project.timeline).toEqual([]);
    expect(project.sequences).toHaveLength(1);
    expect(project.sequences[0].projectId).toBe('flow-project-123');
    expect(project.sequences[0].scenes[0].shots).toEqual([]);
  });

  it('assigns every new shot a stable dedicated workflowId', () => {
    const initial = createFilmProject('flow-project-123', 'My Film');
    const sceneId = initial.sequences[0].scenes[0].id;
    const first = addShot(initial, sceneId);
    const firstShot = first.project.sequences[0].scenes[0].shots.find((shot) => shot.id === first.shotId);

    expect(firstShot?.workflowId).toBe(`workflow-${first.shotId}`);
    expect(firstShot?.workflowId).not.toBe('main');
  });
});

describe('Film shot editing operations', () => {
  function seed() {
    const project = createFilmProject('flow-project-xyz', 'Edit Film');
    const sceneId = project.sequences[0].scenes[0].id;
    return { project, sceneId };
  }

  it('does not reuse a shot number after a shot is deleted', () => {
    const { project, sceneId } = seed();
    const a = addShot(project, sceneId);
    const b = addShot(a.project, sceneId);
    // Numbers 001, 002 exist. Remove the first, then add again.
    const afterRemove = removeShot(b.project, a.shotId);
    const c = addShot(afterRemove, sceneId);
    const numbers = allShots(c.project).map((shot) => shot.shotNumber);

    // The new shot must take 003 (max+1), never recycle the freed 001.
    expect(numbers).toContain('003');
    expect(numbers.filter((n) => n === '002')).toHaveLength(1);
  });

  it('nextShotNumber returns max+1 ignoring deleted shots', () => {
    const { project, sceneId } = seed();
    const a = addShot(project, sceneId);
    const b = addShot(a.project, sceneId);
    expect(nextShotNumber(b.project)).toBe('003');
    const pruned = removeShot(b.project, b.shotId);
    // Even though only one shot remains, the next number stays 002 (max of remaining+1),
    // and after removing everything it resets to 001.
    expect(nextShotNumber(pruned)).toBe('002');
  });

  it('removeShot clears the removed shot from other shots dependencies', () => {
    const { project, sceneId } = seed();
    const a = addShot(project, sceneId);
    const b = addShot(a.project, sceneId);
    // Make shot B depend on shot A.
    let withDep = b.project;
    withDep = {
      ...withDep,
      sequences: withDep.sequences.map((seq) => ({
        ...seq,
        scenes: seq.scenes.map((scene) => ({
          ...scene,
          shots: scene.shots.map((shot) =>
            shot.id === b.shotId ? { ...shot, dependencies: [a.shotId] } : shot,
          ),
        })),
      })),
    };
    const afterRemove = removeShot(withDep, a.shotId);
    const bShot = allShots(afterRemove).find((shot) => shot.id === b.shotId);
    expect(bShot?.dependencies ?? []).not.toContain(a.shotId);
  });

  it('addScene appends an empty scene with an incrementing number', () => {
    const { project } = seed();
    const sequenceId = project.sequences[0].id;
    const { project: next, sceneId } = addScene(project, sequenceId);
    const scenes = next.sequences[0].scenes;
    expect(scenes).toHaveLength(2);
    expect(scenes[1].id).toBe(sceneId);
    expect(scenes[1].sceneNumber).toBe('02');
    expect(scenes[1].shots).toEqual([]);
  });

  it('reorderShot moves a shot within its scene and clamps out-of-range offsets', () => {
    const { project, sceneId } = seed();
    const a = addShot(project, sceneId);
    const b = addShot(a.project, sceneId);
    const c = addShot(b.project, sceneId);
    // Order: a, b, c. Move c up by 1 → a, c, b.
    const moved = reorderShot(c.project, c.shotId, -1);
    const order = moved.sequences[0].scenes[0].shots.map((shot) => shot.id);
    expect(order).toEqual([a.shotId, c.shotId, b.shotId]);

    // Clamp: moving first shot further up is a no-op (returns same project reference).
    const clamped = reorderShot(moved, a.shotId, -5);
    expect(clamped).toBe(moved);
  });
});

describe('Film take operations', () => {
  function seedWithShot() {
    const project = createFilmProject('flow-project-take', 'Take Film');
    const sceneId = project.sequences[0].scenes[0].id;
    const { project: withShot, shotId } = addShot(project, sceneId);
    return { project: withShot, shotId };
  }

  it('addTake assigns monotonically increasing versions', () => {
    const { project, shotId } = seedWithShot();
    const t1 = addTake(project, shotId, { mediaId: 'media-1' });
    const t2 = addTake(t1.project, shotId, { mediaId: 'media-2' });
    const shot = allShots(t2.project).find((s) => s.id === shotId);
    expect(shot?.takes.map((take) => take.version)).toEqual([1, 2]);
  });

  it('selectTake only accepts a take that belongs to the shot', () => {
    const { project, shotId } = seedWithShot();
    const t1 = addTake(project, shotId, { mediaId: 'media-1' });
    const selected = selectTake(t1.project, shotId, t1.takeId);
    expect(allShots(selected).find((s) => s.id === shotId)?.selectedTakeId).toBe(t1.takeId);

    // Unknown take id leaves selection unchanged.
    const ignored = selectTake(selected, shotId, 'take-does-not-exist');
    expect(allShots(ignored).find((s) => s.id === shotId)?.selectedTakeId).toBe(t1.takeId);

    // Clearing selection works.
    const cleared = selectTake(selected, shotId, undefined);
    expect(allShots(cleared).find((s) => s.id === shotId)?.selectedTakeId).toBeUndefined();
  });
});
