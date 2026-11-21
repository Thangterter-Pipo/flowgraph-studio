import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { exactEditorPromptMatches } from '../../src/background/videoTileDetection';
import { EGG_FRIED_RICE_SHORTS, buildCookingShortsWorkflow } from '../../src/ui/studio/CookingShortsWorkflow';
import { VideoConcatExecutor } from '../../src/runtime/executors/VideoConcatExecutor';
import { TextToVideoExecutor } from '../../src/runtime/executors/TextToVideoExecutor';
import { ImageToVideoExecutor } from '../../src/runtime/executors/ImageToVideoExecutor';
import { TextToImageExecutor } from '../../src/runtime/executors/TextToImageExecutor';
import { mediaValue } from '../../src/runtime/RuntimeValue';
import * as engine from '../../src/runtime/stitch/BrowserStitchEngine';
import * as store from '../../src/runtime/stitch/StitchArtifactStore';

describe('Film media recovery regressions', () => {
  afterEach(() => vi.restoreAllMocks());
  it('makes every scene start with a unique action, not the shared style preamble', () => {
    const graph = buildCookingShortsWorkflow();
    const prompts = graph.nodes.filter(n => n.data.kind === 'prompt')
      .map(n => String(n.data.config.prompt));
    expect(new Set(prompts.map(p => p.toLowerCase().slice(0, 150))).size).toBe(EGG_FRIED_RICE_SHORTS.stages.length);
    for (const text of prompts) {
      expect(text).not.toMatch(/SCENE \d+\/\d+|FOOD SHORTS —/i);
      expect(text).toContain('no graphic overlays');
    }
  });

  it('rejects distinct scenes with identical 500-character prefixes', () => {
    const common = 'Same kitchen, wok, adult chef and warm light. '.repeat(14);
    const season = common + 'Season the rice with one teaspoon of soy sauce.';
    const plate = common + 'Place the fried rice into a white serving bowl.';
    expect(exactEditorPromptMatches(season,plate)).toBe(false);
    expect(exactEditorPromptMatches(season,season)).toBe(true);
    expect(exactEditorPromptMatches('meta: ' + season,season)).toBe(true);
    expect(exactEditorPromptMatches('short',season)).toBe(false);
  });

  it('does not mark ambiguous post-submit generation timeouts retryable', () => {
    const adapter = {} as any;
    expect(new TextToVideoExecutor({adapter}).retryable({code:'TIMEOUT'})).toBe(false);
    expect(new ImageToVideoExecutor({adapter}).retryable({code:'TIMEOUT'})).toBe(false);
    expect(new TextToImageExecutor({adapter}).retryable({code:'TIMEOUT'})).toBe(false);
    expect(new TextToVideoExecutor({adapter}).retryable({code:'AUTH_EXPIRED'})).toBe(true);
  });

  it('refreshes only exact-ID playback sources when assembling already-generated clips', async () => {
    const status = vi.fn(async ({mediaId,projectId,playbackRefresh}:any) => {
      if (!playbackRefresh) return {status:'FAILED',errorMessage:'No passive <video>'};
      return {status:'SUCCESSFUL',media:{mediaId,projectId,type:'VIDEO',
        previewUrl:'https://flow-content.google/video/'+mediaId+'?valid=1'}};
    });
    const artifact = {blob:new Blob(['fixture'],{type:'video/webm'}),duration:20,width:720,height:1280};
    const capturedSources: string[][] = [];
    vi.spyOn(engine,'stitchInBrowser').mockImplementation(async (srcs) => {
      capturedSources.push([...srcs]);
      return artifact;
    });
    vi.spyOn(store,'saveStitchArtifact').mockResolvedValue('stitch-idb:fixture');
    vi.spyOn(store,'stitchArtifactUrl').mockResolvedValue('blob:fixture');
    const captureStitchVideo = vi.fn(async (mediaId:string,projectId:string) => ({
      mediaId,projectId,mimeType:'video/mp4',
      dataUrl:'data:video/mp4;base64,'+mediaId,
    }));
    const executor = new VideoConcatExecutor({adapter:{waitForMedia:status,captureStitchVideo} as any});
    const media = (id:string) => mediaValue({type:'VIDEO',provider:'GOOGLE_FLOW',mediaId:id,projectId:'project-123'});
    const result = await executor.execute({nodeId:'stitch',runId:'run',
      inputs:{videos:[media('exact-a'),media('exact-b')]},config:{transition:'cut'},
      context:{activeProject:{projectId:'project-123'}}} as any);
    // Exact original bytes take precedence over a provider batch/status URL
    // that may alias a different clip. No passive status call is trusted here.
    expect(status).not.toHaveBeenCalled();
    expect(captureStitchVideo.mock.calls.map(([id,proj])=>[id,proj])).toEqual([
      ['exact-a','project-123'],['exact-b','project-123'],
    ]);
    expect(capturedSources[0]).toEqual([
      'data:video/mp4;base64,exact-a',
      'data:video/mp4;base64,exact-b',
    ]);
    expect((result.outputs.video.value as any).mediaId).toBe('stitch-idb:fixture');
  });

  it('refuses two distinct media IDs whose legacy provider status resolves to the same CDN object', async () => {
    const shared = 'https://flow-content.google/video/shared-asset?Expires=123';
    const waitForMedia = vi.fn(async ({ mediaId, projectId }: any) => ({
      status: 'SUCCESSFUL',
      media: { mediaId, projectId, type: 'VIDEO', previewUrl: shared },
    }));
    const stitch = vi.spyOn(engine, 'stitchInBrowser');
    const executor = new VideoConcatExecutor({ adapter: { waitForMedia } as any });
    const media = (id:string)=>mediaValue({
      mediaId:id,type:'VIDEO',provider:'GOOGLE_FLOW',projectId:'project-123',
    });
    await expect(executor.execute({
      nodeId:'stitch', runId:'run', inputs:{videos:[media('shot-1'),media('shot-2')]},
      config:{},context:{activeProject:{projectId:'project-123'}},
    } as any)).rejects.toMatchObject({code:'MEDIA_FAILED'});
    expect(stitch).not.toHaveBeenCalled();
  });

  it('does not treat a provider poster URL as playable Stitch video', async () => {
    const adapter = {waitForMedia:vi.fn(async ({mediaId,projectId}:any)=>({
      status:'SUCCESSFUL',
      media:{mediaId,projectId,type:'VIDEO',previewUrl:'https://flow-content.google/video/'+mediaId+'?v=1'},
    }))};
    const artifact = {blob:new Blob(['fixture'],{type:'video/webm'}),duration:20,width:720,height:1280};
    const capturedSources: string[][] = [];
    vi.spyOn(engine,'stitchInBrowser').mockImplementation(async (srcs) => {
      capturedSources.push([...srcs]);
      return artifact;
    });
    vi.spyOn(store,'saveStitchArtifact').mockResolvedValue('stitch-idb:poster');
    vi.spyOn(store,'stitchArtifactUrl').mockResolvedValue('blob:poster');
    const media=(id:string)=>mediaValue({
      mediaId:id,type:'VIDEO',provider:'GOOGLE_FLOW',projectId:'project-123',
      previewUrl:'https://flow.google.com/asb/opaque-poster-token',
    });
    const executor = new VideoConcatExecutor({adapter:adapter as any});
    await executor.execute({runId:'run',nodeId:'concat',inputs:{videos:[media('a'),media('b')]},
      config:{transition:'cut'},context:{activeProject:{projectId:'project-123'}}} as any);
    expect(adapter.waitForMedia).toHaveBeenCalledTimes(2);
    expect(capturedSources[0]).toEqual([
      'https://flow-content.google/video/a?v=1',
      'https://flow-content.google/video/b?v=1',
    ]);
  });

  it('refuses project-mismatched recovery results', async () => {
    const adapter={waitForMedia:vi.fn(async ({mediaId}:any)=>({status:'SUCCESSFUL',
      media:{mediaId,projectId:'wrong',type:'VIDEO',previewUrl:'https://evil.example/clip.mp4'}}))};
    const executor=new VideoConcatExecutor({adapter:adapter as any});
    const media=(id:string)=>mediaValue({type:'VIDEO',provider:'GOOGLE_FLOW',mediaId:id,projectId:'correct'});
    await expect(executor.execute({nodeId:'stitch',runId:'run',inputs:{videos:[media('a'),media('b')]},
      config:{},context:{activeProject:{projectId:'correct'}}} as any))
      .rejects.toMatchObject({code:'MEDIA_FAILED'});
  });

  it('keeps delayed editor DOM polling self-contained in the page world', () => {
    const source=readFileSync(resolve(process.cwd(),'src/background/service-worker.ts'),'utf8');
    const flat=source.replace(/\s+/g,' ');
    const start=flat.indexOf('const editorPrompt = (await evalOnPage<string>(');
    const end=flat.indexOf('?? ',start);
    expect(start).toBeGreaterThan(-1);
    const snippet=flat.slice(start,end+40);
    expect(snippet).not.toContain('await waitWhileNotAborted(500, requestId)');
    expect(snippet).toContain('await new Promise((resolve) => setTimeout(resolve, 500))');
    // 2026-10-31 user decision: completion never waits on a playback URL.
    expect(source).toContain('matched-video-preview-deferred');
    expect(source).toContain('findFlowTab(payload.projectId)');
  });
});
