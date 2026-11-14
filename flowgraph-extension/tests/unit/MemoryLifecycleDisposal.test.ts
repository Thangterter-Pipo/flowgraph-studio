import {it,expect,vi,afterEach} from 'vitest';
import {IDBFactory} from 'fake-indexeddb';
import {webcrypto} from 'node:crypto';
import {AssetIndexedDb} from '../../src/runtime/assets/AssetIndexedDb';
import {AssetLifecycleManager} from '../../src/runtime/assets/AssetLifecycleManager';
afterEach(()=>vi.unstubAllGlobals());
it('reclaims every URL across 50 repeated concurrent consumer cycles',async()=>{
 vi.stubGlobal('indexedDB',new IDBFactory());vi.stubGlobal('crypto',webcrypto);
 const store=new AssetIndexedDb('stress','assets','video','stitch-idb:');
 const active=new Set<string>();let next=0;
 const manager=new AssetLifecycleManager(store,{createObjectURL:()=>{const u='blob:stress-'+ ++next;active.add(u);return u;},revokeObjectURL:u=>{expect(active.delete(u)).toBe(true);}});
 const id=await store.save('p',new Blob(['fixture'],{type:'video/webm'}));
 for(let i=0;i<50;i++){const a=await Promise.all([manager.acquireLease(id,'p','render'),manager.acquireLease(id,'p','preview')]);expect(manager.refCount(id,'p')).toBe(2);try{if(i%2)throw Error('simulated cancel');}catch{}finally{a.forEach(l=>l.release());}expect(manager.refCount(id,'p')).toBe(0);expect(active.size).toBe(0);}
 expect(next).toBe(50);
});
it('loads export facade lazily and preserves public entry points',async()=>{
 const master=await import('../../src/runtime/post/MasterDelivery');const stitch=await import('../../src/runtime/stitch/BrowserStitchEngine');expect(typeof master.prepareMaster).toBe('function');expect(typeof stitch.stitchInBrowser).toBe('function');
 const c=new AbortController();c.abort();await expect(stitch.stitchInBrowser(['unused'],{},c.signal)).rejects.toMatchObject({code:'CANCELLED'});
});
