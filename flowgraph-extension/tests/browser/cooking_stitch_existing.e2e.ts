import { VideoConcatExecutor } from '../../src/runtime/executors/VideoConcatExecutor';
import { RealGoogleFlowAdapter } from '../../src/adapters/google-flow/GoogleFlowAdapter';
import { mediaValue } from '../../src/runtime/RuntimeValue';

declare global {
  interface Window { __filmStitchE2E?: { run: () => Promise<Record<string,unknown>> } }
}
const projectId = 'dfbb6531-5dee-4592-982a-f721e2aed98d';
const sources = ['4514597c-6d7f-485e-9c67-9e01c72fb5a3', '2f95b037-9626-4c6e-8c1c-807cb74ce879'];
window.__filmStitchE2E = {
  run: async () => {
    const executor = new VideoConcatExecutor({adapter:new RealGoogleFlowAdapter()});
    const values = sources.map((mediaId) => mediaValue({
      type: 'VIDEO',provider:'GOOGLE_FLOW',mediaId,projectId,
    }));
    const result = await executor.execute({
      nodeId: 'e2e-stitch-existing-two-shots',runId:'e2e-existing-only',
      inputs:{videos:values},config:{fps:'24',transition:'cut',
        clipDurationsSeconds:'[2,2]',expectedClipCount:'2',expectedDurationSeconds:'4'},
      context:{activeProject:{projectId}},
    } as any);
    const media = result.outputs.video;
    const item = media?.type === 'video' ? media.value : undefined;
    if (!item || !item.previewUrl) throw new Error('Stitch returned no local media artifact');
    const video = document.createElement('video');
    video.preload='auto';video.muted=true;video.src=item.previewUrl;
    await new Promise<void>((resolve,reject)=>{
      video.onloadedmetadata=()=>resolve();
      video.onerror=()=>reject(new Error('Stitch output failed decode in Chrome'));
      video.load();
    });
    const blob = await (await fetch(item.previewUrl)).blob();
    if (!blob.size || !/^video\/webm(?:;|$)/i.test(blob.type)) throw new Error('Invalid recorded WebM: ' + blob.type);
    const prefix=[...new Uint8Array(await blob.slice(0,8).arrayBuffer())];
    return {
      success:true,sourceCount:sources.length,expectedSeconds:4,outputSeconds:video.duration,
      mimeType:blob.type,size:blob.size,header:prefix,
      outputId:item.mediaId,outputType:item.type,
    };
  },
};
