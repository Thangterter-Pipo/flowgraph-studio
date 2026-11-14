from pathlib import Path
import datetime,shutil
backup=Path('evidence')/('master_signoff_'+datetime.datetime.now().strftime('%Y%m%d_%H%M%S'))
def edit(name,rs):
 p=Path(name);s=p.read_text(encoding='utf-8');q=backup/p;q.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,q)
 for a,b in rs:
  assert s.count(a)==1,(name,a[:100],s.count(a));s=s.replace(a,b,1)
 p.write_text(s,encoding='utf-8')
Path('src/agent/MasterSignoff.ts').write_text("/** Only the current, direct user request can authorize a reviewed-build delivery. */\nexport function explicitMasterSignoff(text:string):boolean{\n const t=text.trim().normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').replace(/đ/g,'d').toLowerCase();\n return /^(?:toi )?(?:phe duyet|chap thuan) nghiem thu ban dung hien tai\\b/.test(t)&&\n   /\\bprepare_master\\b/.test(t)&&/\\bverify_master\\b/.test(t)&&/\\bdownload_master\\b/.test(t);\n}\nexport function hasCompleteReviewEvidence(q:any):boolean{\n return q?.success!==false&&Number.isSafeInteger(q?.totalShots)&&q.totalShots>0&&\n  q.currentReviews===q.totalShots&&Array.isArray(q.shots)&&q.shots.length===q.totalShots&&\n  Array.isArray(q.finals)&&q.finals.length===1&&\n  [...q.shots,...q.finals].every((x:any)=>x.evidence==='CURRENT'&&typeof x.mediaId==='string'&&x.mediaId.length>0&&!x.briefIncomplete&&!x.missingRefs)&&q.renderSafety?.allowed===true;\n}\nexport function masterQualityAuthorized(q:any,signoffValid:boolean):boolean{\n return hasCompleteReviewEvidence(q)&&(q.sampleGate==='SAMPLED_ACCEPTABLE'||signoffValid);\n}\n",encoding='utf-8')
edit('src/agent/FlowGraphAgentTools.ts',[
 ("import {DirectorMasterTools,type DirectorAudioAttachment} from './DirectorMasterTools';","import {DirectorMasterTools,type DirectorAudioAttachment} from './DirectorMasterTools';\nimport {explicitMasterSignoff,hasCompleteReviewEvidence,masterQualityAuthorized} from './MasterSignoff';"),
 ("  private qcRequested=0;","""  private qcRequested=0;
  private masterSignoff?:{identity:string;id:string};
  private currentMasterQuality(){
    const snapshot=this.qcSnapshot();
    const reviews=readVisionReviews(snapshot.projectId);
    const quality=inspectProductionQuality(snapshot,reviews);
    const identity=JSON.stringify([this.planEvidenceIdentity(),snapshot.bible.revision,reviews]);
    return {quality,identity};
  }
  public authorizeMasterSignoff(currentUserRequest:string){
    this.masterSignoff=undefined;
    if(!explicitMasterSignoff(currentUserRequest))throw Error('MASTER_SIGNOFF_EXPLICIT_REQUEST_REQUIRED');
    const {quality,identity}=this.currentMasterQuality();
    if(!hasCompleteReviewEvidence(quality))throw Error('MASTER_SIGNOFF_EVIDENCE_INCOMPLETE');
    const id=crypto.randomUUID();
    this.masterSignoff={identity,id};
    return {success:true,signoffId:id,status:'SIGN_OFF_OVERRIDE',sampleGate:quality.sampleGate,
      projectId:quality.projectId,shots:quality.shots,finals:quality.finals,
      note:'User accepted the current reviewed cut with disclosed defects. Visual QC remains unchanged. Technical delivery checks mandatory.'};
  }"""),
 ("    this.qcRequested=0;\n  }","    this.qcRequested=0;\n    this.masterSignoff=undefined;\n  }"),
 ("      case 'get_master_sources':case 'prepare_master':case 'verify_master':case 'download_master':\n        return this.masterTools.execute(name,args,signal);","""      case 'get_master_sources':return this.masterTools.execute(name,args,signal);
      case 'prepare_master':case 'verify_master':case 'download_master':{
        try{
          const {quality,identity}=this.currentMasterQuality();
          const signed=this.masterSignoff?.identity===identity;
          if(!masterQualityAuthorized(quality,signed))throw Error('MASTER_QUALITY_NOT_AUTHORIZED');
          // The user-approved review applies only to the current render + QC evidence.
          const result=await this.masterTools.execute(name,args,signal);
          if(this.currentMasterQuality().identity!==identity)throw Error('MASTER_QUALITY_EVIDENCE_CHANGED');
          return {...result,qualityDisposition:signed?'SIGN_OFF_OVERRIDE':'SAMPLED_ACCEPTABLE'};
        }catch(e){return {success:false,error:e instanceof Error?e.message:'MASTER_QUALITY_CHECK_FAILED'};}
      }""")
])
edit('src/agent/DirectorMasterTools.ts',[
 ("private receipt?:{value:MasterReceipt;nodeId:string;identity:string;id:string};","private receipt?:{value:MasterReceipt;nodeId:string;identity:string;id:string;verified:boolean};"),
 ("this.receipt={value,nodeId:n.id,identity,id};","this.receipt={value,nodeId:n.id,identity,id,verified:false};"),
 ("return {success:true,receipt:v,downloadReady:v.loudnessTargetMet===true};","saved.verified=v.loudnessTargetMet===true;\n    return {success:true,receipt:v,downloadReady:saved.verified};"),
 ("if(name!=='download_master'||v.loudnessTargetMet!==true)","if(name!=='download_master'||!saved.verified||v.loudnessTargetMet!==true)")
])
edit('src/agent/FlowGraphAgent.ts',[
 ("import { CompletionGate } from './CompletionGate';","import { CompletionGate } from './CompletionGate';\nimport {explicitMasterSignoff} from './MasterSignoff';"),
 ("mediaParts: AgentContentPart[] = []): Promise<","mediaParts: AgentContentPart[] = [], currentUserRequest: string = userPrompt): Promise<"),
 ("    try {\n      while (turnCount < maxTurns) {","""    try {
      // Explicit sign-off is a bounded deterministic engine path. No LLM-generated
      // approval, extra Generate, or indefinite planning round trip.
      if(explicitMasterSignoff(currentUserRequest)){
        const execute=async(name:string,args:Record<string,any>={})=>{
          if(signal.aborted)throw Error('AGENT_ABORTED');
          this.emitStep({type:'tool_call',title:'Thực thi: '+name,toolName:name,toolArgs:args});
          const result=name==='authorize_master_signoff'
            ?this.toolRunner.authorizeMasterSignoff(currentUserRequest)
            :await this.toolRunner.executeTool(name,args,signal);
          this.emitStep({type:'tool_result',title:(result?.success===true?'Hoàn thành: ':'Lỗi: ')+name,toolName:name,toolResult:result});
          if(result?.success!==true)throw Error(result?.error||'MASTER_TOOL_FAILED');
          return result;
        };
        await execute('get_quality_action_plan');
        const signoff=await execute('authorize_master_signoff');
        const sources=await execute('get_master_sources');
        if(sources.sources?.length!==1)throw Error('MASTER_SELECT_VERIFIED_STITCH');
        const prepared=await execute('prepare_master',{nodeId:sources.sources[0].nodeId});
        if(!prepared.downloadReady||typeof prepared.masterId!=='string')throw Error('MASTER_LOUDNESS_NOT_ACCEPTABLE');
        const verified=await execute('verify_master',{masterId:prepared.masterId});
        if(!verified.downloadReady||verified.receipt?.sha256!==prepared.receipt?.sha256)throw Error('MASTER_VERIFY_RECEIPT_MISMATCH');
        const downloaded=await execute('download_master',{masterId:prepared.masterId,filename:'FlowGraph-master-signoff-review'});
        if(!Number.isSafeInteger(downloaded.downloadId)||downloaded.sha256!==verified.receipt.sha256||downloaded.bytes!==verified.receipt.bytes)throw Error('MASTER_DOWNLOAD_RECEIPT_MISMATCH');
        this.setStatus('success');
        const summary='SIGN_OFF_OVERRIDE: Đã tải master kỹ thuật theo nghiệm thu bản dựng hiện tại; QC hình ảnh vẫn là '+signoff.sampleGate+'. File: '+downloaded.filename+' | SHA-256: '+downloaded.sha256;
        this.emitStep({type:'success',title:'Master kỹ thuật đã tải xuống',details:summary});
        return {success:true,summary};
      }
      while (turnCount < maxTurns) {""")
])
edit('src/ui/studio/FloatingCopilotDock.tsx',[
 ("const res = await agent.runPrompt(fullPrompt, mediaParts);","const res = await agent.runPrompt(fullPrompt, mediaParts, prompt.trim());"),
 ("            onRunWorkflow(mode || 'continue');","            return onRunWorkflow(mode || 'continue');"),
 ("    const agent = new FlowGraphAgent(","    const agent = new FlowGraphAgent(") if False else ("  const activeProjectRef = useRef(activeProject);","  const activeProjectRef = useRef(activeProject);\n  const runStatusRef=useRef(runStatus);runStatusRef.current=runStatus;\n  const runFeedbackRef=useRef(runFeedback);runFeedbackRef.current=runFeedback;"),
 ("getRunStatus: () => runStatus || 'idle',\n        getRunFeedback: () => runFeedback || '',","getRunStatus: () => runStatusRef.current || 'idle',\n        getRunFeedback: () => runFeedbackRef.current || '',")
])
print('Signoff bound to actual current evidence, backup',backup)
