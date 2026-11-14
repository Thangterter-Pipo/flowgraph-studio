import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {IDBFactory} from 'fake-indexeddb';
import {webcrypto} from 'node:crypto';
import {AssetIndexedDb} from '../../src/runtime/assets/AssetIndexedDb';
import {AssetLifecycleManager} from '../../src/runtime/assets/AssetLifecycleManager';
import {createAssetManifest,verifyAssetIntegrity} from '../../src/runtime/assets/AssetManifest';
import {saveImageArtifact,loadImageArtifact,linkFlowImageArtifact,linkedFlowImageArtifact,imageAssetLifecycle,imageArtifactUrl,releaseImageArtifactUrl} from '../../src/runtime/image/ImageArtifactStore';
import {saveStitchArtifact,loadStitchArtifact,stitchAssetLifecycle,acquireStitchArtifactUrl} from '../../src/runtime/stitch/StitchArtifactStore';

const image=()=>new Blob(['abc'],{type:'image/png'});
const video=()=>new Blob(['video'],{type:'video/webm'});
let store:AssetIndexedDb;
let manager:AssetLifecycleManager;
let urls:{createObjectURL:ReturnType<typeof vi.fn>;revokeObjectURL:ReturnType<typeof vi.fn>};
beforeEach(()=>{
  vi.stubGlobal('indexedDB',new IDBFactory());
  vi.stubGlobal('crypto',webcrypto);
  store=new AssetIndexedDb('asset-test','records','image','image-idb:');
  let n=0;urls={createObjectURL:vi.fn(()=> 'blob:test-'+ ++n),revokeObjectURL:vi.fn()};
  manager=new AssetLifecycleManager(store,urls);
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
describe('Asset lifecycle, manifest and durable IndexedDB records',()=>{
  it('builds a manifest with a known SHA-256 and validates identity',async()=>{
    const blob=image(),m=await createAssetManifest({id:'i',projectId:'p',type:'image',blob,metadata:{width:3,height:4},now:100});
    expect(m).toEqual({id:'i',projectId:'p',type:'image',mimeType:'image/png',byteSize:3,
      sha256:'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',createdAt:100,lastAccessedAt:100,refCount:0,metadata:{width:3,height:4}});
    await verifyAssetIntegrity(m,blob,{id:'i',projectId:'p',type:'image'});
    await expect(verifyAssetIntegrity(m,new Blob(['abd'],{type:'image/png'}),{id:'i',projectId:'p',type:'image'})).rejects.toThrow('integrity mismatch');
  });
  it('validates media kind and audio metadata',async()=>{
    const m=await createAssetManifest({id:'a',projectId:'p',type:'audio',blob:new Blob(['a'],{type:'audio/wav'}),metadata:{duration:1,channels:2,sampleRate:48000}});
    expect(m.metadata.sampleRate).toBe(48000);
    await expect(createAssetManifest({id:'a',projectId:'p',type:'audio',blob:image()})).rejects.toThrow('MIME');
  });
  it('coalesces concurrent retain and revokes exactly at the last owner release',async()=>{
    const id=await store.save('p',image());
    const [a,b]=await Promise.all([manager.acquireLease(id,'p','node-a'),manager.acquireLease(id,'p','node-b')]);
    expect(a.url).toBe(b.url);expect(urls.createObjectURL).toHaveBeenCalledTimes(1);
    expect(manager.refCount(id,'p')).toBe(2);expect((await manager.manifest(id,'p')).refCount).toBe(2);
    a.release();a.release();expect(manager.refCount(id,'p')).toBe(1);expect(urls.revokeObjectURL).not.toHaveBeenCalled();
    b.release();expect(manager.refCount(id,'p')).toBe(0);expect(urls.revokeObjectURL).toHaveBeenCalledTimes(1);expect(urls.revokeObjectURL).toHaveBeenCalledWith(a.url);
    const c=await manager.acquireLease(id,'p');expect(c.url).not.toBe(a.url);c.release();
  });
  it('supports balanced raw retain/release and compatibility pins',async()=>{
    const id=await store.save('p',image());
    const a=await manager.legacyUrl(id,'p');expect(await manager.legacyUrl(id,'p')).toBe(a);
    await manager.retain(id,'p','node');await manager.retain(id,'p','node');
    expect(manager.refCount(id,'p')).toBe(3);
    manager.release(id,'p','unknown');expect(manager.refCount(id,'p')).toBe(3);
    manager.release(id,'p','node');manager.release(id,'p','node');
    expect(manager.releaseUnreferencedLegacyUrls('p',new Set([id]))).toBe(0);
    expect(manager.releaseUnreferencedLegacyUrls('p',new Set())).toBe(1);
    expect(urls.revokeObjectURL).toHaveBeenCalledTimes(1);expect(urls.revokeObjectURL).toHaveBeenCalledWith(a);
  });
  it('isolates project lookups and recovers durable bytes from a fresh store',async()=>{
    const id=await store.save('p',image());const reopened=new AssetIndexedDb('asset-test','records','image','image-idb:');
    expect(await (await reopened.read(id,'p')).blob.text()).toBe('abc');
    await expect(manager.retain(id,'other')).rejects.toMatchObject({code:'PROJECT_ISOLATION'});
    expect(manager.refCount(id,'other')).toBe(0);
    await expect(manager.retain('image-idb:missing','p')).rejects.toMatchObject({code:'MEDIA_FAILED'});
  });
  it('GC is dry-run by default and protects live and durable references plus other projects',async()=>{
    const orphan=await store.save('p',image()), live=await store.save('p',image()), durable=await store.save('p',image()), other=await store.save('q',image());
    const lease=await manager.acquireLease(live,'p');
    const options={candidateIds:new Set([orphan,live,durable,other]),protectedIds:new Set([durable]),minimumAgeMs:0,now:Date.now()+1000,exclusiveAccess:true};
    expect((await manager.purgeOrphanedAssets('p',options)).candidates).toEqual([orphan]);
    expect((await manager.purgeOrphanedAssets('p',{...options,dryRun:false,exclusiveAccess:false})).deleted).toEqual([]);
    const result=await manager.purgeOrphanedAssets('p',{...options,dryRun:false});
    expect(result.deleted).toEqual([orphan]);expect(result.bytesReclaimed).toBe(3);
    await expect(manager.acquireLease(orphan,'p')).rejects.toMatchObject({code:'MEDIA_FAILED'});
    expect((await store.read(durable,'p')).blob.size).toBe(3);expect((await store.read(other,'q')).blob.size).toBe(3);
    lease.release();
  });
  it('blocks a pre-aborted write',async()=>{
    const c=new AbortController();c.abort();
    await expect(store.save('p',image(),{},c.signal)).rejects.toMatchObject({code:'CANCELLED'});
    expect(await store.list('p')).toEqual([]);
  });
  it('retains existing Image API, provider identity and Stitch metadata',async()=>{
    const id=await saveImageArtifact('p',image());const flow='12345678-1234-1234-1234-123456789abc';
    await linkFlowImageArtifact(id,'p',flow);expect(await linkedFlowImageArtifact(id,'p')).toBe(flow);
    expect(await (await loadImageArtifact(id,'p')).text()).toBe('abc');
    const original=await imageArtifactUrl(id,'p');expect(await imageArtifactUrl(id,'p')).toBe(original);
    expect(imageAssetLifecycle.refCount(id,'p')).toBe(1);releaseImageArtifactUrl(id,'p');
    expect(imageAssetLifecycle.refCount(id,'p')).toBe(0);
    const sid=await saveStitchArtifact('p',{blob:video(),width:1280,height:720,duration:3});
    const saved=await loadStitchArtifact(sid,'p');expect(saved.duration).toBe(3);expect(saved.width).toBe(1280);
    const lease=await acquireStitchArtifactUrl(sid,'p');expect(stitchAssetLifecycle.refCount(sid,'p')).toBe(1);lease.release();
    expect(stitchAssetLifecycle.refCount(sid,'p')).toBe(0);
  });
});
