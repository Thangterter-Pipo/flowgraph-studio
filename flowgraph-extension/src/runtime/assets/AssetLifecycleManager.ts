import { RuntimeError } from '../RuntimeError';
import type { AssetManifest } from './AssetManifest';
import type { AssetIndexedDb, AssetInventoryEntry } from './AssetIndexedDb';

type Entry={refs:Map<string,number>;url?:string;pending:Promise<string>;legacy:boolean};
export interface AssetUrlLease { url:string; release():void; }
export interface PurgeOptions {
  /** Only explicitly audited candidates are eligible; absence is never proof of orphaning. */
  candidateIds?:ReadonlySet<string>;
  /** Complete durable reference inventory (all saved workflows, receipts, undo, etc.). */
  protectedIds?:ReadonlySet<string>;
  minimumAgeMs?:number;
  /** Explicit opt-in; callers must guarantee no other writer/reader context is active. */
  exclusiveAccess?:boolean;
  dryRun?:boolean;
  now?:number;
}
export interface PurgeReport { candidates:string[]; deleted:string[]; bytesReclaimed:number; skipped:number; }
export class AssetLifecycleManager {
  private entries=new Map<string,Entry>();
  private purging=new Set<string>();
  constructor(private readonly store:AssetIndexedDb,
    private readonly urls:Pick<typeof URL,'createObjectURL'|'revokeObjectURL'>=URL){}
  private key(id:string,projectId:string){return JSON.stringify([projectId,id]);}
  refCount(id:string,projectId:string):number{
    return [...(this.entries.get(this.key(id,projectId))?.refs.values()??[])].reduce((a,b)=>a+b,0);
  }
  private add(id:string,projectId:string,owner:string):Entry{
    const key=this.key(id,projectId);
    if(this.purging.has(key))throw new RuntimeError('MEDIA_FAILED','Asset purge in progress.');
    let entry=this.entries.get(key);
    if(!entry){
      const e:Entry={refs:new Map(),legacy:false,pending:Promise.resolve('')};
      e.pending=this.store.read(id,projectId).then(record=>{
        if(this.entries.get(key)!==e||!e.refs.size)throw new RuntimeError('CANCELLED','Asset URL acquisition released.');
        e.url=this.urls.createObjectURL(record.blob);
        return e.url;
      }).catch(error=>{if(this.entries.get(key)===e)this.entries.delete(key);throw error;});
      this.entries.set(key,e);entry=e;
    }
    entry.refs.set(owner,(entry.refs.get(owner)??0)+1);
    return entry;
  }
  async retain(id:string,projectId:string,owner='anonymous'):Promise<string>{
    return this.add(id,projectId,owner).pending;
  }
  acquireUrl(id:string,projectId:string,owner='anonymous'):Promise<string>{return this.retain(id,projectId,owner);}
  release(id:string,projectId:string,owner='anonymous'):void{
    const key=this.key(id,projectId),entry=this.entries.get(key);
    if(!entry)return;
    const n=entry.refs.get(owner)??0;
    if(n>1)entry.refs.set(owner,n-1);else if(n===1)entry.refs.delete(owner);
    if(!entry.refs.size){this.entries.delete(key);if(entry.url)this.urls.revokeObjectURL(entry.url);}
  }
  releaseUrl(id:string,projectId:string,owner='anonymous'):void{this.release(id,projectId,owner);}
  async acquireLease(id:string,projectId:string,owner='lease'):Promise<AssetUrlLease>{
    // Unique owner prevents a delayed cleanup from releasing a newer lease.
    const token=owner+':'+crypto.randomUUID();
    const url=await this.retain(id,projectId,token);
    let released=false;
    return {url,release:()=>{if(!released){released=true;this.release(id,projectId,token);}}};
  }
  /** Compatibility for existing callers that return a raw URL in node results.
   * One explicit project/session pin, not one reference per repeated lookup. */
  async legacyUrl(id:string,projectId:string):Promise<string>{
    const previous=this.entries.get(this.key(id,projectId));
    if(previous?.legacy)return previous.pending;
    const entry=this.add(id,projectId,'$legacy');
    entry.legacy=true;return entry.pending;
  }
  releaseLegacyUrl(id:string,projectId:string):void{
    const e=this.entries.get(this.key(id,projectId));
    if(e?.legacy){e.legacy=false;this.release(id,projectId,'$legacy');}
  }
  /** Invoke at a proven quiescent boundary with all still-reachable raw URLs. */
  releaseUnreferencedLegacyUrls(projectId:string,protectedIds:ReadonlySet<string>):number{
    let released=0;
    for(const [key,entry] of this.entries){
      const [project,id]=JSON.parse(key) as [string,string];
      if(project===projectId&&entry.legacy&&!protectedIds.has(id)){this.releaseLegacyUrl(id,projectId);released++;}
    }
    return released;
  }
  async manifest(id:string,projectId:string):Promise<AssetManifest>{
    const r=await this.store.read(id,projectId);
    return {...r.manifest,refCount:this.refCount(id,projectId)};
  }
  async quota():Promise<{usage?:number;quota?:number}>{
    if(typeof navigator==='undefined'||!navigator.storage?.estimate)return {};
    return navigator.storage.estimate();
  }
  async purgeOrphanedAssets(projectId:string,options:PurgeOptions={}):Promise<PurgeReport>{
    const rows=await this.store.list(projectId);
    const out:PurgeReport={candidates:[],deleted:[],bytesReclaimed:0,skipped:0};
    const now=options.now??Date.now();
    const age=options.minimumAgeMs??24*60*60*1000;
    if(!Number.isFinite(age)||age<0)throw new RuntimeError('INVALID_INPUT','Invalid purge grace period.');
    const eligible=(r:AssetInventoryEntry)=>!!r.manifest&&
      !!options.candidateIds?.has(r.id)&&!!options.protectedIds&&!options.protectedIds.has(r.id)&&
      !this.refCount(r.id,projectId)&&!this.purging.has(this.key(r.id,projectId))&&
      now-r.manifest.lastAccessedAt>=age;
    for(const row of rows){
      if(!eligible(row)){out.skipped++;continue;}
      out.candidates.push(row.id);
      if(options.dryRun!==false||options.exclusiveAccess!==true)continue;
      const key=this.key(row.id,projectId);this.purging.add(key);
      try{
        if(await this.store.deleteUnchanged(row,()=>!this.refCount(row.id,projectId)&&!options.protectedIds!.has(row.id))){
          out.deleted.push(row.id);out.bytesReclaimed+=row.manifest!.byteSize;
        }else out.skipped++;
      }finally{this.purging.delete(key);}
    }
    return out;
  }
}
