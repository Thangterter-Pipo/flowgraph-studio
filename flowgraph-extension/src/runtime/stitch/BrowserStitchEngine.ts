
import { RuntimeError } from '../RuntimeError';
import type { StitchArtifact } from './StitchArtifactStore';
import type { OfflinePostMix } from './OfflineStitchEngine';
import { stitchWait } from './StitchAsync';
import { assertWebmCoverage, readWebmBytes } from './WebmCoverage';

export { selectStitchClipDurations, planStitchTimeline } from './StitchTimeline';
export { stitchWait } from './StitchAsync';

/** Final acceptance boundary: validate exactly the bytes returned for storage.
 * Rendering is offline; there is no realtime recorder fallback or post-gate edit.
 */
export async function stitchInBrowser(sources: string[], config: Record<string, unknown>, signal?: AbortSignal,postMix?:OfflinePostMix): Promise<StitchArtifact> {
  const check = () => {
    if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Stitch was cancelled.');
  };
  const readerController = new AbortController();
  const cancelRead = () => readerController.abort();
  try {
    check();
    const {renderOfflineStitch}=await import('./OfflineStitchEngine');
    check();
    const render=(options:Record<string,unknown>)=>postMix?renderOfflineStitch(sources,options,signal,postMix):renderOfflineStitch(sources,options,signal);
    let artifact:StitchArtifact;
    try{artifact=await render(config);}catch(error){
      check();
      if(!(error instanceof RuntimeError)||error.reason!=='RENDER_CONTEXT_OR_CODEC_LOST')throw error;
      // Only retry a local render after its previous attempt has settled cleanup.
      // Never retry a provider generation, aborted operation, or validation error.
      try{artifact=await render({...config,outputFormat:'webm',preferSoftware:true});}
      catch(recoveryError){check();if(recoveryError instanceof RuntimeError&&recoveryError.reason==='RENDER_CLEANUP_UNCONFIRMED')throw recoveryError;throw new RuntimeError('MEDIA_FAILED','Không thể khôi phục bộ mã hóa video cục bộ. Hãy thử lại sau khi đóng các tab media khác.',{reason:'RENDER_RECOVERY_FAILED'});}
    }
    check();
    if (!Number.isFinite(artifact.duration) || artifact.duration <= 0
      || ![artifact.width, artifact.height].every(value => Number.isInteger(value) && value > 0)
      || !/^video\/(?:webm|mp4)(?:;|$)/i.test(artifact.blob.type)) {
      throw new RuntimeError('MEDIA_FAILED', 'Stitch produced invalid offline output metadata.');
    }
    signal?.addEventListener('abort', cancelRead, { once: true });
    // A timed-out read is cancelled in finally, not merely abandoned.
    if(artifact.blob.type==='video/mp4'){
      const {assertMp4Coverage}=await import('../post/Mp4Coverage');
      check();
      await assertMp4Coverage(artifact.blob,artifact.duration,Number(config.fps??30),artifact.width,artifact.height,signal);
    }else{
      const bytes = await stitchWait(readWebmBytes(artifact.blob, readerController.signal), signal);
      check();
      assertWebmCoverage(bytes, artifact.duration, Number(config.fps ?? 30));
    }
    check();
    return artifact;
  } catch (error) {
    check();
    if (error instanceof RuntimeError) throw error;
    throw new RuntimeError('MEDIA_FAILED', 'Stitch failed to render or validate its offline output.', {reason:error instanceof RangeError?'OUT_OF_MEMORY':'OUTPUT_VALIDATION'});
  } finally {
    readerController.abort();
    signal?.removeEventListener('abort', cancelRead);
  }
}
