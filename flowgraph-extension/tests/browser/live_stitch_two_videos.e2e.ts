/// <reference types="chrome" />
import { VideoConcatExecutor } from '../../src/runtime/executors/VideoConcatExecutor';
import { RealGoogleFlowAdapter } from '../../src/adapters/google-flow/GoogleFlowAdapter';
import { mediaValue } from '../../src/runtime/RuntimeValue';

declare global {
  interface Window { __liveStitchTwoVideos?: { run: () => Promise<Record<string, unknown>> } }
}

const projectId = '23e7d6d8-d0bc-441b-b720-e63b0ffa9d32';
const sources = [
  'fde3fd13-cc76-4c76-aea6-38236f7e9b0f',
  '30b6623e-56f0-49f1-9afb-bd9be1b97a97',
];

window.__liveStitchTwoVideos = {
  run: async () => {
    const started = Date.now();
    const adapter = new RealGoogleFlowAdapter();
    const executor = new VideoConcatExecutor({ adapter });
    const values = sources.map((mediaId) => mediaValue({
      type: 'VIDEO',
      provider: 'GOOGLE_FLOW',
      mediaId,
      projectId,
    }));

    const result = await executor.execute({
      nodeId: 'live-stitch-two-videos',
      runId: `live-stitch-${Date.now()}`,
      inputs: { videos: values },
      config: {
        fps: '24',
        transition: 'cut',
        clipDurationsSeconds: '[2,2]',
        expectedClipCount: '2',
        expectedDurationSeconds: '4',
      },
      context: { activeProject: { projectId } },
    } as any);

    const media = result.outputs.video;
    const item = media?.type === 'video' ? (media.value as { previewUrl?: string; mediaId: string; type: string }) : undefined;
    if (!item || !item.previewUrl) throw new Error('Stitch returned no local media artifact');

    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.src = item.previewUrl;
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('Stitch output failed decode in Chrome'));
      video.load();
    });

    const blob = await (await fetch(item.previewUrl)).blob();
    if (!blob.size || !/^video\/webm(?:;|$)/i.test(blob.type)) {
      throw new Error('Invalid recorded WebM: ' + blob.type);
    }
    const prefix = [...new Uint8Array(await blob.slice(0, 8).arrayBuffer())];
    return {
      ok: true,
      success: true,
      projectId,
      sourceCount: sources.length,
      expectedSeconds: 4,
      outputSeconds: video.duration,
      mimeType: blob.type,
      size: blob.size,
      header: prefix,
      outputId: item.mediaId,
      outputType: item.type,
      ms: Date.now() - started,
    };
  },
};
