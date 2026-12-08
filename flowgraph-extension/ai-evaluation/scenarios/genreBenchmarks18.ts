import {
  BENCHMARK_18_IDS,
  GENRE_BENCHMARK_MATRIX_18,
  getBenchmarkSpecById,
  type Benchmark18Id,
  type DirectorBenchmarkSpec,
} from '../benchmarks/genreMatrix18';
import type { Intent } from '../../src/agent/planner/workflowIntentParser';
import type { Screenplay } from '../../src/agent/screenplay/ScriptQualityGate';

export interface DirectorGenreBenchmarkScenario {
  id: Benchmark18Id;
  index: number;
  title: string;
  genre: string;
  taskCategory: string;
  spec: DirectorBenchmarkSpec;
  executionPolicy: {
    zeroCreditOfflineOnly: true;
    verifiedLive: false;
    allowLiveNetwork: false;
  };
  buildCandidateArtifacts: () => {
    intent: Intent;
    screenplay: Screenplay;
  };
}

export const genreBenchmarkScenarios18: readonly DirectorGenreBenchmarkScenario[] =
  GENRE_BENCHMARK_MATRIX_18.map((spec) => ({
    id: spec.id,
    index: spec.index,
    title: spec.title,
    genre: spec.genre,
    taskCategory: spec.taskCategory,
    spec,
    executionPolicy: {
      zeroCreditOfflineOnly: true,
      verifiedLive: false,
      allowLiveNetwork: false,
    },
    buildCandidateArtifacts: () => ({
      intent: structuredClone(spec.canonicalIntent),
      screenplay: structuredClone(spec.canonicalScreenplay),
    }),
  }));

export function getGenreBenchmarkScenario(id: Benchmark18Id): DirectorGenreBenchmarkScenario {
  const found = genreBenchmarkScenarios18.find((s) => s.id === id);
  if (!found) {
    const spec = getBenchmarkSpecById(id);
    return {
      id: spec.id,
      index: spec.index,
      title: spec.title,
      genre: spec.genre,
      taskCategory: spec.taskCategory,
      spec,
      executionPolicy: {
        zeroCreditOfflineOnly: true,
        verifiedLive: false,
        allowLiveNetwork: false,
      },
      buildCandidateArtifacts: () => ({
        intent: structuredClone(spec.canonicalIntent),
        screenplay: structuredClone(spec.canonicalScreenplay),
      }),
    };
  }
  return found;
}

export function createMutatedBenchmarkScenario(
  id: Benchmark18Id,
  mutator: (draft: { intent: Intent; screenplay: Screenplay; spec: DirectorBenchmarkSpec }) => void,
): DirectorGenreBenchmarkScenario {
  const base = getGenreBenchmarkScenario(id);
  const clonedSpec = structuredClone(base.spec);
  return {
    ...base,
    spec: clonedSpec,
    buildCandidateArtifacts: () => {
      const draft = {
        intent: structuredClone(clonedSpec.canonicalIntent),
        screenplay: structuredClone(clonedSpec.canonicalScreenplay),
        spec: clonedSpec,
      };
      mutator(draft);
      return { intent: draft.intent, screenplay: draft.screenplay };
    },
  };
}

export { BENCHMARK_18_IDS };
