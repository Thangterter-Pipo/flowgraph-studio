import type { FilmAsset, FilmAssetType, FilmProject, FilmScene, FilmShot, FilmTake, ShotStatus } from '../../types/film';

const now = () => new Date().toISOString();

// Monotonic suffix so IDs stay unique even when two entities are created within
// the same millisecond (Date.now() alone collides in tight loops and fast tests).
let idCounter = 0;
const uniqueId = (prefix: string) => `${prefix}-${Date.now()}-${(idCounter += 1)}`;

export function createFilmProject(projectId: string, title: string): FilmProject {
  const createdAt = now();
  const sequenceId = `sequence-${projectId}-001`;
  const sceneId = `scene-${projectId}-001`;

  return {
    id: projectId,
    title: title.trim() || 'Untitled Film',
    status: 'DEVELOPMENT',
    targetDurationSeconds: 60,
    aspectRatio: '16:9',
    frameRate: 24,
    createdAt,
    updatedAt: createdAt,
    assets: [],
    timeline: [],
    sequences: [
      {
        id: sequenceId,
        projectId,
        sequenceNumber: '01',
        title: 'Sequence 01',
        scenes: [
          {
            id: sceneId,
            sequenceId,
            sceneNumber: '01',
            title: 'Scene 01',
            description: '',
            shots: [],
          },
        ],
      },
    ],
  };
}

export function createDemoFilmProject(): FilmProject {
  const projectId = 'film-demo-001';
  const sequenceId = 'seq-001';
  const sceneId = 'scene-001';
  const scene2Id = 'scene-002';

  return {
    id: projectId,
    title: 'Neon Run',
    status: 'PRODUCTION',
    targetDurationSeconds: 180,
    aspectRatio: '16:9',
    frameRate: 24,
    createdAt: now(),
    updatedAt: now(),
    assets: [
      {
        id: 'asset-char-driver',
        projectId,
        type: 'CHARACTER',
        name: 'The Driver',
        description: 'Lead driver with a calm, focused expression and dark futuristic racing jacket.',
        tags: ['lead', 'driver', 'hero'],
        continuityNotes: 'Keep hairstyle, jacket silhouette and facial structure consistent across all interior shots.',
        locked: true,
      },
      {
        id: 'asset-location-neon',
        projectId,
        type: 'LOCATION',
        name: 'Neon Downtown',
        description: 'Rain-soaked cyberpunk downtown street with magenta and cyan signage.',
        tags: ['night', 'rain', 'neon'],
        continuityNotes: 'Wet asphalt, dense signage and cool-magenta palette.',
        locked: true,
      },
      {
        id: 'asset-location-tunnel',
        projectId,
        type: 'LOCATION',
        name: 'City Tunnel',
        description: 'Long modern tunnel with repeating warm ceiling lights and reflective road surface.',
        tags: ['tunnel', 'night'],
        continuityNotes: 'Keep ceiling light spacing and lane markings stable.',
      },
      {
        id: 'asset-prop-car',
        projectId,
        type: 'PROP',
        name: 'Hero Car',
        description: 'Low futuristic sports car with sharp LED signature and graphite bodywork.',
        tags: ['vehicle', 'hero'],
        continuityNotes: 'Do not change body shape, headlights, wheels or graphite paint.',
        locked: true,
      },
    ],
    timeline: [],
    sequences: [
      {
        id: sequenceId,
        projectId,
        sequenceNumber: '01',
        title: 'Night Chase',
        scenes: [
          {
            id: sceneId,
            sequenceId,
            sceneNumber: '01',
            title: 'Neon Street',
            description: 'A futuristic car enters a rain-soaked neon street and accelerates into the night.',
            location: 'Neon Downtown',
            shots: [
              shot(sceneId, '001', 'Establishing street', 6, 'Wide establishing shot of the neon district in heavy rain.', 'WIDE', 'Eye level', '24mm', 'Slow dolly in', 'APPROVED'),
              shot(sceneId, '002', 'Car reveal', 8, 'Hero car emerges from shadow and crosses the wet intersection.', 'MEDIUM WIDE', 'Low angle', '35mm', 'Tracking', 'REVIEW'),
              shot(sceneId, '003', 'Acceleration', 8, 'The car accelerates hard; reflections stretch across the road.', 'CLOSE', 'Low angle', '50mm', 'Side tracking', 'READY'),
            ],
          },
          {
            id: scene2Id,
            sequenceId,
            sceneNumber: '02',
            title: 'Tunnel Pursuit',
            description: 'The chase enters a tunnel with fast lighting transitions.',
            location: 'City Tunnel',
            shots: [
              shot(scene2Id, '004', 'Tunnel entrance', 6, 'Car dives into the tunnel as city lights fall away.', 'WIDE', 'Rear three-quarter', '28mm', 'Follow', 'PLANNED'),
              shot(scene2Id, '005', 'Driver insert', 4, 'Short interior insert showing the driver focused on the road.', 'CLOSE', 'Eye level', '70mm', 'Locked', 'PLANNED'),
            ],
          },
        ],
      },
    ],
  };
}

function shot(
  sceneId: string,
  shotNumber: string,
  title: string,
  durationSeconds: number,
  description: string,
  shotSize: string,
  angle: string,
  lens: string,
  movement: string,
  status: ShotStatus,
): FilmShot {
  return {
    id: `shot-${shotNumber}`,
    sceneId,
    shotNumber,
    title,
    durationSeconds,
    description,
    characters: [],
    props: [],
    camera: { shotSize, angle, lens, movement },
    workflowId: `workflow-shot-${shotNumber}`,
    takes: [],
    status,
  };
}

export function allScenes(project: FilmProject): FilmScene[] {
  return project.sequences.flatMap((sequence) => sequence.scenes);
}

export function allShots(project: FilmProject): FilmShot[] {
  return allScenes(project).flatMap((scene) => scene.shots);
}

export function projectDuration(project: FilmProject): number {
  return allShots(project).reduce((total, item) => total + item.durationSeconds, 0);
}

export function updateShot(project: FilmProject, shotId: string, updater: (shot: FilmShot) => FilmShot): FilmProject {
  return {
    ...project,
    updatedAt: now(),
    sequences: project.sequences.map((sequence) => ({
      ...sequence,
      scenes: sequence.scenes.map((scene) => ({
        ...scene,
        shots: scene.shots.map((item) => item.id === shotId ? updater(item) : item),
      })),
    })),
  };
}

export function addShot(project: FilmProject, sceneId: string): { project: FilmProject; shotId: string } {
  const nextNumber = nextShotNumber(project);
  const shotId = uniqueId('shot');
  const newShot: FilmShot = {
    id: shotId,
    sceneId,
    shotNumber: nextNumber,
    title: 'New Shot',
    durationSeconds: 6,
    description: 'Describe the visual action for this shot.',
    characters: [],
    props: [],
    camera: { shotSize: 'MEDIUM', angle: 'Eye level', lens: '50mm', movement: 'Static' },
    workflowId: `workflow-${shotId}`,
    takes: [],
    status: 'PLANNED',
  };

  return {
    shotId,
    project: {
      ...project,
      updatedAt: now(),
      sequences: project.sequences.map((sequence) => ({
        ...sequence,
        scenes: sequence.scenes.map((scene) => scene.id === sceneId ? { ...scene, shots: [...scene.shots, newShot] } : scene),
      })),
    },
  };
}


export function updateAsset(project: FilmProject, assetId: string, patch: Partial<FilmAsset>): FilmProject {
  return {
    ...project,
    updatedAt: now(),
    assets: project.assets.map((asset) => asset.id === assetId ? { ...asset, ...patch } : asset),
  };
}

export function addAsset(project: FilmProject, type: FilmAssetType): { project: FilmProject; assetId: string } {
  const assetId = `asset-${type.toLowerCase()}-${Date.now()}`;
  const asset: FilmAsset = {
    id: assetId,
    projectId: project.id,
    type,
    name: type === 'CHARACTER' ? 'New Character' : type === 'LOCATION' ? 'New Location' : type === 'PROP' ? 'New Prop' : `New ${type}`,
    description: '',
    tags: [],
    referenceUrls: [],
    continuityNotes: '',
    locked: false,
  };
  return {
    assetId,
    project: { ...project, updatedAt: now(), assets: [...project.assets, asset] },
  };
}

export function toggleShotAsset(project: FilmProject, shotId: string, asset: FilmAsset): FilmProject {
  return updateShot(project, shotId, (shot) => {
    if (asset.type === 'CHARACTER') {
      const exists = shot.characters.includes(asset.id);
      return { ...shot, characters: exists ? shot.characters.filter((id) => id !== asset.id) : [...shot.characters, asset.id] };
    }
    if (asset.type === 'PROP') {
      const props = shot.props ?? [];
      const exists = props.includes(asset.id);
      return { ...shot, props: exists ? props.filter((id) => id !== asset.id) : [...props, asset.id] };
    }
    if (asset.type === 'LOCATION') {
      return { ...shot, location: shot.location === asset.id ? undefined : asset.id };
    }
    return shot;
  });
}

export function assetUsageCount(project: FilmProject, assetId: string): number {
  return allShots(project).filter((shot) => shot.characters.includes(assetId) || shot.location === assetId || (shot.props ?? []).includes(assetId)).length;
}

/**
 * Next free shot number as a zero-padded string.
 *
 * Uses `max(existing) + 1` rather than `count + 1` so that deleting a shot and
 * adding another does not reuse a number already present on disk/evidence. Shot
 * numbers that are not plain integers are ignored for the max calculation.
 */
export function nextShotNumber(project: FilmProject): string {
  const highest = allShots(project).reduce((max, shot) => {
    const parsed = Number.parseInt(shot.shotNumber, 10);
    return Number.isFinite(parsed) && parsed > max ? parsed : max;
  }, 0);
  return String(highest + 1).padStart(3, '0');
}

/** Remove a shot by id. Also clears it from any other shot's `dependencies`. */
export function removeShot(project: FilmProject, shotId: string): FilmProject {
  return {
    ...project,
    updatedAt: now(),
    sequences: project.sequences.map((sequence) => ({
      ...sequence,
      scenes: sequence.scenes.map((scene) => ({
        ...scene,
        shots: scene.shots
          .filter((shot) => shot.id !== shotId)
          .map((shot) =>
            shot.dependencies?.includes(shotId)
              ? { ...shot, dependencies: shot.dependencies.filter((id) => id !== shotId) }
              : shot,
          ),
      })),
    })),
  };
}

/** Add a new empty scene to a sequence. */
export function addScene(project: FilmProject, sequenceId: string): { project: FilmProject; sceneId: string } {
  const sceneId = uniqueId('scene');
  const sequence = project.sequences.find((item) => item.id === sequenceId);
  const nextNumber = String((sequence?.scenes.length ?? 0) + 1).padStart(2, '0');
  const newScene: FilmScene = {
    id: sceneId,
    sequenceId,
    sceneNumber: nextNumber,
    title: `Scene ${nextNumber}`,
    description: '',
    shots: [],
  };
  return {
    sceneId,
    project: {
      ...project,
      updatedAt: now(),
      sequences: project.sequences.map((item) =>
        item.id === sequenceId ? { ...item, scenes: [...item.scenes, newScene] } : item,
      ),
    },
  };
}

/**
 * Move a shot within its scene by a relative offset (negative = earlier).
 * Out-of-range targets are clamped; a no-op returns the project unchanged.
 */
export function reorderShot(project: FilmProject, shotId: string, offset: number): FilmProject {
  let changed = false;
  const sequences = project.sequences.map((sequence) => ({
    ...sequence,
    scenes: sequence.scenes.map((scene) => {
      const index = scene.shots.findIndex((shot) => shot.id === shotId);
      if (index === -1) return scene;
      const target = Math.max(0, Math.min(scene.shots.length - 1, index + offset));
      if (target === index) return scene;
      const shots = [...scene.shots];
      const [moved] = shots.splice(index, 1);
      shots.splice(target, 0, moved);
      changed = true;
      return { ...scene, shots };
    }),
  }));
  return changed ? { ...project, updatedAt: now(), sequences } : project;
}

/**
 * Append a new take to a shot. The take version is `max(existing versions) + 1`
 * so re-adding after a rejection never collides with a prior version.
 */
export function addTake(
  project: FilmProject,
  shotId: string,
  take: Partial<FilmTake> = {},
): { project: FilmProject; takeId: string } {
  const takeId = take.id ?? uniqueId('take');
  const nextProject = updateShot(project, shotId, (shot) => {
    const version = shot.takes.reduce((max, item) => Math.max(max, item.version), 0) + 1;
    const newTake: FilmTake = {
      id: takeId,
      shotId,
      version,
      status: take.status ?? 'GENERATED',
      createdAt: take.createdAt ?? now(),
      previewUrl: take.previewUrl,
      mediaId: take.mediaId,
      localPath: take.localPath,
      proxyPath: take.proxyPath,
      proxyUrl: take.proxyUrl,
      fileName: take.fileName,
      mimeType: take.mimeType,
      durationSeconds: take.durationSeconds,
      notes: take.notes,
    };
    return { ...shot, takes: [...shot.takes, newTake] };
  });
  return { project: nextProject, takeId };
}

/**
 * Select (or clear) the chosen take for a shot. Passing a takeId that does not
 * belong to the shot leaves the selection unchanged. Passing `undefined` clears it.
 */
export function selectTake(project: FilmProject, shotId: string, takeId: string | undefined): FilmProject {
  return updateShot(project, shotId, (shot) => {
    if (takeId === undefined) return { ...shot, selectedTakeId: undefined };
    if (!shot.takes.some((take) => take.id === takeId)) return shot;
    return { ...shot, selectedTakeId: takeId };
  });
}
