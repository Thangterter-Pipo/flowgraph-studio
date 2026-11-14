export function productionIntent(text:string){
 const t=text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/đ/g,'d');
 const negative=/^(?:khong (?:can |duoc )?(?:xuat|tai|download|render|qc)|only plan|chi lap phuong an)/.test(t);
 const master=!negative&&/(?:xuat|export|download|tai).{0,45}(?:master|phim hoan chinh)|master.{0,30}(?:hoan chinh|delivery)/.test(t);
 const qc=master||(!negative&&/(?:kiem tra chat luong|visual qc|quality check|danh gia).{0,55}(?:toan bo|tat ca|all|scene|canh)/.test(t));
 return {qc,master};
}
export class CompletionGate{
 readonly intent:ReturnType<typeof productionIntent>;
 quality:any;
 masterId?:string;
 verified=false;
 downloaded=false;
 constructor(text:string){this.intent=productionIntent(text);}
 observe(name:string,r:any){
  if(r?.success===false||r?.error)return;
  if(name==='get_quality_action_plan')this.quality=r;
  if(['run_autonomous_qc','apply_selective_repair','trigger_render','update_node_config','build_workflow','build_planned_video'].includes(name)){this.quality=undefined;this.masterId=undefined;this.verified=false;this.downloaded=false;}
  if(name==='prepare_master'&&r?.downloadReady===true&&typeof r.masterId==='string'){this.masterId=r.masterId;this.verified=false;this.downloaded=false;}
  if(name==='verify_master'&&r?.downloadReady===true&&this.masterId)this.verified=true;
  if(name==='download_master'&&this.verified&&Number.isSafeInteger(r?.downloadId)&&r.downloadId>0&&r.bytes>0&&typeof r.sha256==='string')this.downloaded=true;
 }
 next():string|undefined{
  if(!this.intent.qc)return;
  if(!this.quality)return 'get_quality_action_plan';
  if(!this.quality.totalShots||this.quality.currentReviews!==this.quality.totalShots||this.quality.shots?.some((s:any)=>s.briefIncomplete||s.evidence!=='CURRENT'))return 'run_autonomous_qc';
  if(!this.intent.master)return;
  if(this.quality.sampleGate!=='SAMPLED_ACCEPTABLE')return 'resolve QC findings using selective repair and approval; do not export';
  if(!this.masterId)return 'prepare_master';
  if(!this.verified)return 'verify_master';
  if(!this.downloaded)return 'download_master';
 }
 permits(name:string,args:any){
  if(!this.intent.master)return true;
  if(name==='prepare_master')return this.quality?.sampleGate==='SAMPLED_ACCEPTABLE';
  if(name==='verify_master'||name==='download_master')return !!this.masterId&&args.masterId===this.masterId&&(name!=='download_master'||this.verified)&&this.quality?.sampleGate==='SAMPLED_ACCEPTABLE';
  return true;
 }
}
