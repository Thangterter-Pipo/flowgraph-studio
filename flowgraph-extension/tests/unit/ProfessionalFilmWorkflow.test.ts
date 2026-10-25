import { describe, expect, it } from 'vitest';
import { buildProfessionalFilm60, TIGER_FILM_60 } from '../../src/ui/studio/ProfessionalFilmWorkflow';
import { BUILTIN_TEMPLATES } from '../../src/ui/studio/workflowTemplates';
import { portsForKind } from '../../src/ui/studio/ports';
import { validateGraph } from '../../src/runtime/GraphValidator';
import { registryModelResolver } from '../../src/runtime/registryModelResolver';
import { supportedKinds } from '../../src/runtime/executors';

describe('Professional Film 60 — complete narrative production contract', () => {
  const film = buildProfessionalFilm60();
  const byId = new Map(film.nodes.map(n => [n.id, n]));
  const edgeById = new Map(film.edges.map(e => [e.id, e]));

  it('is discoverable as a built-in Studio workflow, not six separate short projects', () => {
    expect(BUILTIN_TEMPLATES.some(t => t.id === film.id)).toBe(true);
    expect(film.nodes.filter(n => n.data.kind === 'videoConcat')).toHaveLength(1);
    expect(film.nodes.filter(n => n.data.kind === 'download')).toHaveLength(1);
    expect(film.nodes.filter(n => n.data.kind === 't2i')).toHaveLength(7);
    expect(film.nodes.filter(n => n.data.kind === 'i2v')).toHaveLength(6);
    expect(film.nodes.filter(n => n.data.kind === 'prompt')).toHaveLength(13);
  });

  it('has zero missing/invalid inputs with real runtime ports and provider model registry', () => {
    const report = validateGraph(film.nodes.map(n => ({
      id:n.id, kind:n.data.kind, config:n.data.config,
      inputs:portsForKind(n.data.kind).inputs,
      outputs:portsForKind(n.data.kind).outputs,
    })), film.edges, {
      activeProject:{projectId:'test-project'},
      supportedKinds,
      modelResolver:registryModelResolver,
    });
    expect(report.valid,JSON.stringify(report.errors,null,2)).toBe(true);
  });

  it('pins every shot keyframe to the SAME hero character identity and its own camera beat', () => {
    for (let n=1;n<=6;n++) {
      const key='film60-s'+n;
      expect(edgeById.get(key+'-hero-ref')).toMatchObject({
        source:'film60-hero-image',sourceHandle:'image',
        target:key+'-keyframe',targetHandle:'references',
      });
      expect(edgeById.get(key+'-img-video')).toMatchObject({source:key+'-keyframe',target:key+'-video'});
      expect(edgeById.get(key+'-p-video')).toMatchObject({source:key+'-motion-prompt',target:key+'-video'});
      expect(byId.get(key+'-keyframe-prompt')?.data.config.prompt).toContain(TIGER_FILM_60.characterBible);
      expect(byId.get(key+'-motion-prompt')?.data.config.prompt).toContain(TIGER_FILM_60.beats[n-1].motion);
    }
  });

  it('orders all six 10s clips explicitly, with 60s total and embedded audio respected', () => {
    const incoming=film.edges.filter(e=>e.target==='film60-stitch'&&e.targetHandle==='videos');
    expect(incoming.map(e=>e.source)).toEqual([1,2,3,4,5,6].map(n=>'film60-s'+n+'-video'));
    expect(incoming.every(e=>e.sourceHandle==='video')).toBe(true);
    const seconds=[1,2,3,4,5,6].map(n=>Number.parseInt(byId.get('film60-s'+n+'-video')!.data.config.duration,10));
    expect(seconds).toEqual([10,10,10,10,10,10]);
    expect(seconds.reduce((a,b)=>a+b,0)).toBe(60);
    expect(byId.get('film60-stitch')?.data.config).toMatchObject({transition:'cut',fps:'24',expectedClipCount:'6',expectedDurationSeconds:'60'});
    expect(byId.get('film60-output')?.data.config.fileName).toContain('.webm');
    expect(film.edges.at(-1)).toMatchObject({source:'film60-stitch',target:'film60-output'});
  });

  it('refuses to silently omit, add or leave a story beat unspecified', () => {
    expect(()=>buildProfessionalFilm60({...TIGER_FILM_60,beats:TIGER_FILM_60.beats.slice(0,5)})).toThrow('6 complete');
    expect(()=>buildProfessionalFilm60({...TIGER_FILM_60,beats:[...TIGER_FILM_60.beats.slice(0,5),{title:'',motion:'x',keyframe:'y'}]})).toThrow('6 complete');
    expect(()=>buildProfessionalFilm60({...TIGER_FILM_60,characterBible:' '})).toThrow('6 complete');
  });
});
