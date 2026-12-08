import type {DeliveryReceipt} from '../post/DeliveryReceipt';
import { RuntimeError } from '../RuntimeError';
import { createAssetManifest, verifyAssetIntegrity, type AssetManifest, type AssetMetadata, type AssetType } from './AssetManifest';

export interface AssetRecord {
  blob: Blob; projectId: string; manifest?: AssetManifest;
  flowMediaId?: string; width?: number; height?: number; duration?: number; deliveries?: DeliveryReceipt[];
}
export interface AssetInventoryEntry { id: string; projectId: string; manifest?: AssetManifest; }
export const ASSET_ACCESS_THROTTLE_MS = 5 * 60 * 1000;
const cancelled = () => new RuntimeError('CANCELLED','Asset storage operation cancelled.');
export class AssetIndexedDb {
  constructor(readonly databaseName:string,readonly storeName:string,readonly type:AssetType,
    readonly prefix:string) {}
  private open():Promise<IDBDatabase> {
    return new Promise((resolve,reject)=>{
      if(typeof indexedDB==='undefined') return reject(new RuntimeError('MEDIA_FAILED','IndexedDB required.'));
      const r=indexedDB.open(this.databaseName,1);
      let settled=false;
      const fail=(message:string)=>{if(settled)return;settled=true;clearTimeout(timer);reject(new RuntimeError('MEDIA_FAILED',message));};
      const timer=setTimeout(()=>fail('Asset database open timed out.'),10000);
      r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains(this.storeName))r.result.createObjectStore(this.storeName);};
      r.onblocked=()=>fail('Asset database blocked.');
      r.onerror=()=>fail('Cannot open asset database.');
      r.onsuccess=()=>{if(settled){r.result.close();return;}settled=true;clearTimeout(timer);resolve(r.result);};
    });
  }
  private async tx<T>(mode:IDBTransactionMode, operation:(store:IDBObjectStore,finish:(v:T)=>void,abort:()=>void)=>void,
    signal?:AbortSignal):Promise<T> {
    if(signal?.aborted)throw cancelled();
    const db=await this.open();
    try{
      if(signal?.aborted)throw cancelled();
      return await new Promise<T>((resolve,reject)=>{
        const tx=db.transaction(this.storeName,mode);
        let value:T;let cause:unknown;
        const abort=()=>{try{tx.abort();}catch{/* transaction already closed */}};
        const timer=setTimeout(abort,15000);
        const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);};
        tx.oncomplete=()=>{cleanup();resolve(value);};
        tx.onabort=()=>{cleanup();reject(cause??(signal?.aborted?cancelled():
          new RuntimeError(tx.error?.name==='QuotaExceededError'?'QUOTA_EXCEEDED':'MEDIA_FAILED','Asset transaction did not commit.')));};
        signal?.addEventListener('abort',abort,{once:true});
        if(signal?.aborted){abort();return;}
        try{operation(tx.objectStore(this.storeName),v=>{value=v;},abort);}catch(e){cause=e;abort();}
      });
    }finally{db.close();}
  }
  private validate(id:string,projectId:string):void {
    if(!id.startsWith(this.prefix)||!projectId)throw new RuntimeError('INVALID_INPUT','Invalid local asset identity.');
  }
  async save(projectId:string,blob:Blob,metadata:AssetMetadata={},signal?:AbortSignal):Promise<string>{
    if(signal?.aborted)throw cancelled();
    const id=this.prefix+crypto.randomUUID();
    const manifest=await createAssetManifest({id,projectId,type:this.type,blob,metadata});
    if(signal?.aborted)throw cancelled();
    await this.tx<void>('readwrite',(s,finish)=>{
      s.add({blob,projectId,...manifest.metadata,manifest},id).onsuccess=()=>finish(undefined);
    },signal);
    return id;
  }
  async read(id:string,projectId:string):Promise<AssetRecord & {manifest:AssetManifest}>{
    this.validate(id,projectId);
    const value=await this.tx<AssetRecord|undefined>('readonly',(s,finish)=>{const q=s.get(id);q.onsuccess=()=>finish(q.result);});
    if(!value||!(value.blob instanceof Blob)||!value.blob.size)throw new RuntimeError('MEDIA_FAILED','Asset is missing; rerun its source.');
    if(value.projectId!==projectId)throw new RuntimeError('PROJECT_ISOLATION','Asset belongs to another project.');
    let manifest=value.manifest;
    const hadManifest=Boolean(manifest);
    if(manifest){
      await verifyAssetIntegrity(manifest,value.blob,{id,projectId,type:this.type});
    }else{
      // Old v1 records have no historical checksum/timestamp; first verified
      // read establishes the integrity baseline without changing the durable ID.
      manifest=await createAssetManifest({id,projectId,type:this.type,blob:value.blob,
        metadata:{width:value.width,height:value.height,duration:value.duration}});
    }
    const now=Date.now();
    if(hadManifest && now - manifest.lastAccessedAt < ASSET_ACCESS_THROTTLE_MS){
      return {...value,manifest:{...manifest,refCount:0}};
    }
    const updated={...manifest,lastAccessedAt:Math.max(now,manifest.lastAccessedAt),refCount:0};
    const stored=await this.tx<AssetRecord|undefined>('readwrite',(s,finish,abort)=>{
      const get=s.get(id);get.onsuccess=()=>{
        const current=get.result as AssetRecord|undefined;
        if(!current||current.projectId!==projectId||current.blob.size!==value.blob.size||current.blob.type!==value.blob.type||
          (current.manifest&&current.manifest.sha256!==updated.sha256)){abort();return;}
        const next={...current,manifest:{...updated,createdAt:current.manifest?.createdAt??updated.createdAt,lastAccessedAt:Math.max(updated.lastAccessedAt,current.manifest?.lastAccessedAt??0)}};
        s.put(next,id).onsuccess=()=>finish(next);
      };
    });
    if(!stored?.manifest)throw new RuntimeError('MEDIA_FAILED','Asset changed while reading.');
    return {...stored,blob:value.blob,manifest:stored.manifest};
  }
  async list(projectId:string):Promise<AssetInventoryEntry[]>{
    if(!projectId)throw new RuntimeError('INVALID_INPUT','Project is required.');
    return this.tx('readonly',(s,finish)=>{
      const out:AssetInventoryEntry[]=[];const q=s.openCursor();
      q.onsuccess=()=>{const c=q.result;if(!c){finish(out);return;}
        const v=c.value as AssetRecord;
        if(typeof c.key==='string'&&c.key.startsWith(this.prefix)&&v.projectId===projectId)
          out.push({id:c.key,projectId,manifest:v.manifest});
        c.continue();
      };
    });
  }
  /** Compare-and-delete: never delete legacy, changed, or other-project rows. */
  async deleteUnchanged(entry:AssetInventoryEntry,eligible:()=>boolean):Promise<boolean>{
    this.validate(entry.id,entry.projectId);
    return this.tx('readwrite',(s,finish)=>{
      const q=s.get(entry.id);q.onsuccess=()=>{
        const v=q.result as AssetRecord|undefined;
        if(!eligible()||!v?.manifest||v.deliveries?.length||!entry.manifest||v.projectId!==entry.projectId||
          v.manifest.sha256!==entry.manifest.sha256||v.manifest.lastAccessedAt!==entry.manifest.lastAccessedAt||
          v.manifest.createdAt!==entry.manifest.createdAt){finish(false);return;}
        s.delete(entry.id).onsuccess=()=>finish(true);
      };
    });
  }
  async attachDelivery(receipt:DeliveryReceipt,signal?:AbortSignal):Promise<void>{
    const id=receipt.blobStorageKey,projectId=receipt.projectId;this.validate(id,projectId);
    await this.tx<void>('readwrite',(s,finish,abort)=>{
      const q=s.get(id);q.onsuccess=()=>{
        const v=q.result as AssetRecord|undefined;
        if(!v||v.projectId!==projectId||v.manifest?.sha256!==receipt.sha256||v.blob.size!==receipt.bytes||
          v.blob.type!=='video/'+receipt.format||v.deliveries?.some(x=>x.deliveryId===receipt.deliveryId)){abort();return;}
        s.put({...v,deliveries:[...(v.deliveries??[]),receipt]},id).onsuccess=()=>finish(undefined);
      };
    },signal);
  }
  async listDeliveries(projectId:string):Promise<DeliveryReceipt[]>{
    if(!projectId)return [];
    return this.tx('readonly',(s,finish)=>{
      const out:DeliveryReceipt[]=[];const q=s.openCursor();q.onsuccess=()=>{
        const c=q.result;if(!c){finish(out.sort((a,b)=>b.exportedAt-a.exportedAt));return;}
        const v=c.value as AssetRecord;
        if(v.projectId===projectId)for(const r of v.deliveries??[])if(r.projectId===projectId&&r.blobStorageKey===c.key)out.push(r);
        c.continue();
      };
    });
  }
  async linkedProviderId(id:string,projectId:string):Promise<string|undefined>{
    return (await this.read(id,projectId)).flowMediaId;
  }
  async linkProviderId(id:string,projectId:string,flowMediaId:string):Promise<void>{
    this.validate(id,projectId);
    await this.tx<void>('readwrite',(s,finish,abort)=>{
      const q=s.get(id);q.onsuccess=()=>{
        const v=q.result as AssetRecord|undefined;
        if(!v||v.projectId!==projectId||!(v.blob instanceof Blob)||(v.flowMediaId&&v.flowMediaId!==flowMediaId)){abort();return;}
        s.put({...v,flowMediaId},id).onsuccess=()=>finish(undefined);
      };
    });
  }
}
