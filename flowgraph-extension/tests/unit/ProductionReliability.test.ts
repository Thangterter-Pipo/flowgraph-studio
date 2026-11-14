import {afterEach,describe,it,expect,vi} from 'vitest';
import {RuntimeError} from '../../src/runtime/RuntimeError';
import {stitchInBrowser} from '../../src/runtime/stitch/BrowserStitchEngine';
import {renderOfflineStitch} from '../../src/runtime/stitch/OfflineStitchEngine';
import {stitchWait} from '../../src/runtime/stitch/StitchAsync';
import {AssetIndexedDb} from '../../src/runtime/assets/AssetIndexedDb';
import {AssetLifecycleManager} from '../../src/runtime/assets/AssetLifecycleManager';
import {IDBFactory} from 'fake-indexeddb';
import {webcrypto} from 'node:crypto';
vi.mock('../../src/runtime/stitch/OfflineStitchEngine',()=>({renderOfflineStitch:vi.fn()}));
vi.mock('../../src/runtime/stitch/WebmCoverage',()=>({assertWebmCoverage:vi.fn(),readWebmBytes:async(b:Blob)=>new Uint8Array(await b.arrayBuffer())}));
const render=vi.mocked(renderOfflineStitch);
const artifact={blob:new Blob(['fixture'],{type:'video/webm'}),duration:1,width:320,height:180};
const lost=()=>new RuntimeError('MEDIA_FAILED','Context lost',{reason:'RENDER_CONTEXT_OR_CODEC_LOST'});
afterEach(()=>{vi.resetAllMocks();vi.unstubAllGlobals();});
describe('local render reliability boundary',()=>{
 it('retries exactly once with fresh software-preferred WebM configuration',async()=>{
  render.mockRejectedValueOnce(lost()).mockResolvedValueOnce(artifact);
  await expect(stitchInBrowser(['source'],{outputFormat:'mp4',fps:30})).resolves.toBe(artifact);
  expect(render).toHaveBeenCalledTimes(2);
  expect(render.mock.calls[1][1]).toMatchObject({outputFormat:'webm',preferSoftware:true,fps:30});
 });
 it('fails with a friendly error if recovery fails and does not loop',async()=>{
  render.mockRejectedValue(lost());
  await expect(stitchInBrowser(['source'],{})).rejects.toMatchObject({code:'MEDIA_FAILED',reason:'RENDER_RECOVERY_FAILED'});
  expect(render).toHaveBeenCalledTimes(2);
 });
 it.each(['RENDER_CLEANUP_UNCONFIRMED','INTEGRITY_FAILURE'])('does not retry unsafe failure %s',async reason=>{
  render.mockRejectedValue(new RuntimeError('MEDIA_FAILED','unsafe',{reason}));
  await expect(stitchInBrowser(['source'],{})).rejects.toMatchObject({reason});
  expect(render).toHaveBeenCalledTimes(1);
 });
 it('does not retry or publish after mid-render abort and releases the source lease',async()=>{
  vi.stubGlobal('crypto',webcrypto);vi.stubGlobal('indexedDB',new IDBFactory());
  const db=new AssetIndexedDb('reliability','assets','video','stitch-idb:');
  const revoke=vi.fn();const manager=new AssetLifecycleManager(db,{createObjectURL:()=> 'blob:owned',revokeObjectURL:revoke});
  const id=await db.save('p',artifact.blob);const lease=await manager.acquireLease(id,'p');
  const c=new AbortController();const close=vi.fn();const dispose=vi.fn();const publish=vi.fn();
  render.mockImplementation(async(_s,_cfg,signal)=>{try{c.abort();await stitchWait(Promise.resolve(),signal);return artifact;}finally{close();dispose();}});
  try{await expect(stitchInBrowser([lease.url],{},c.signal).then(publish)).rejects.toMatchObject({code:'CANCELLED'});}finally{lease.release();}
  expect(close).toHaveBeenCalledOnce();expect(dispose).toHaveBeenCalledOnce();expect(render).toHaveBeenCalledTimes(1);expect(publish).not.toHaveBeenCalled();expect(manager.refCount(id,'p')).toBe(0);expect(revoke).toHaveBeenCalledWith(lease.url);
 });
 it('never retries when cancellation overlaps context loss',async()=>{
  const c=new AbortController();render.mockImplementation(async()=>{c.abort();throw lost();});
  await expect(stitchInBrowser(['source'],{},c.signal)).rejects.toMatchObject({code:'CANCELLED'});expect(render).toHaveBeenCalledTimes(1);
 });
});
