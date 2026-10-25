import { DownloadExecutor } from '../../src/runtime/executors/DownloadExecutor';
import { mediaValue } from '../../src/runtime/RuntimeValue';

declare global {
  interface Window { __nativeStitchDownloadE2E?: { run: () => Promise<Record<string, unknown>> } }
}

window.__nativeStitchDownloadE2E = {
  run: async () => {
    const mediaId = 'stitch-idb:720383f1-dde5-4cd4-b79c-7d933615f7b9';
    const projectId = 'dfbb6531-5dee-4592-982a-f721e2aed98d';
    const media = mediaValue({ provider:'GOOGLE_FLOW', type:'VIDEO', mediaId, projectId });
    const executor = new DownloadExecutor({ adapter:{} as any });
    const result = await executor.execute({
      nodeId:'test-existing-stitch-output',runId:'existing-no-generate',
      inputs:{media},config:{autoDownload:'true',fileName:'NativeStitch_Output_Regression.webm'},
      context:{activeProject:{projectId},throwIfAborted:()=>{}},
    } as any);
    const name = String((result.outputs.file as {value:string}).value);
    const recent = await chrome.downloads.search({limit:5,orderBy:['-startTime']});
    const saved = recent.find(x=>x.filename===name && x.state==='complete');
    if (!saved || saved.bytesReceived<100000) throw new Error('No completed real Chrome WebM download');
    return { success:true,outputMime:result.result?.mimeType,bytes:saved.bytesReceived,
      filename:saved.filename,downloadState:saved.state,sourceMediaId:mediaId };
  },
};
