import type { FlowEdge, FlowNode } from '../../ui/studio/model';
import type { AgentApprovalRequest, AgentTool } from '../types';
import { readFilmBible } from '../filmBible';
import { evaluateVisualQc } from '../visualQc';
import { currentVisionReview, readVisionReviews } from '../visionQcEvidence';
import { prepareQcRepairPlan } from '../qcRepairPlan';
import { qcPromptFingerprint, qcShotPrompt } from '../qcPromptIdentity';
import { runAutonomousQc, type QcSnapshot } from '../evaluation/AutonomousVisualQc';
import { planSelectiveRepair } from '../evaluation/SelectiveRepairPlanner';
import { inspectProductionQuality } from '../evaluation/ProductionQualityGate';
import { assessRepairHistory, readRepairLedger, reserveRepairAttempt, confirmRepairAttempt } from '../evaluation/RepairLedger';

export const QC_REPAIR_TOOL_DEFS: AgentTool[] = [
  {type:'function',function:{name:'get_quality_action_plan',description:'Read-only film-level quality gate. Prioritizes missing/stale/partial QC evidence, conservative repair candidates, prompt budgets and previous repair attempts. Use after generation or when continuing QC/repair. Never dispatches render. Sampled acceptance is not final film acceptance.',parameters:{type:'object',properties:{},additionalProperties:false}}},
  {type:'function',function:{name:'run_autonomous_qc',description:'Analyze actual sampled frames of current rendered video nodes, up to 4 new reviews per call. Uses exact media capture and configured Vision model (may consume AI gateway usage). Reuses current evidence; never generates or edits media. Call only for requested visual QC.',parameters:{type:'object',properties:{nodeIds:{type:'array',items:{type:'string'}},limit:{type:'integer',minimum:1,maximum:4},fresh:{type:'boolean',description:'Rescan existing evidence when it is stale or lacks full brief.'}},additionalProperties:false}}},
  {type:'function',function:{name:'plan_selective_repair',description:'Read-only repair proposal from fresh autonomous sampled-frame QC for one shot, with exact downstream invalidation and Continue simulation. If promptBudgetOk is false, replan with a complete revisedPrompt of at most 1150 characters preserving all essential identity, prop, style, action and continuity requirements. Explicit approval is required. No edit or render.',parameters:{type:'object',properties:{nodeId:{type:'string'},revisedPrompt:{type:'string',maxLength:1150}},required:['nodeId'],additionalProperties:false}}},
  {type:'function',function:{name:'apply_selective_repair',description:'Apply only an explicitly requested selective repair plan after separate user confirmation. Keeps independent shots; never starts render. Requires planId returned by plan_selective_repair in this turn.',parameters:{type:'object',properties:{planId:{type:'string'}},required:['planId'],additionalProperties:false}}},
  {
    type:'function',
    function:{
      name:'get_qc_repair_plan',
      description:'Tạo bản đề xuất sửa prompt dựa trên QC Vision đã thực hiện cho đúng node và media hiện tại. Chỉ trả về kế hoạch, không thay đổi graph và không render. Nếu bằng chứng cũ, prompt dùng chung hoặc thiếu phát hiện đáng sửa, sẽ từ chối.',
      parameters:{type:'object',properties:{
        nodeId:{type:'string',description:'Node ảnh/video đang cần sửa theo báo cáo QC'}
      },required:['nodeId'],additionalProperties:false},
    },
  },
  {
    type:'function',
    function:{
      name:'get_visual_qc_report',
      description:'Kiểm tra bằng chứng kỹ thuật của ảnh/video trên canvas theo Film Bible: trạng thái node, media ID, loại đầu ra, quyền sở hữu dự án và cảnh cần review. Không dùng computer vision nên không được kết luận đã PASS khuôn mặt, trang phục, chuyển động hay continuity.',
      parameters:{type:'object',properties:{},additionalProperties:false},
    },
  },
];

export interface QcRepairState { qcInFlight: boolean; qcRequested: number; directorPlanSequence: number; selectiveRepair?: { id: string; graph: string; plan: ReturnType<typeof planSelectiveRepair> }; }
export interface QcRepairRuntime { state: QcRepairState; getActiveProjectId: () => string | undefined; initialProjectId: string | undefined; getNodes: () => FlowNode[]; getEdges: () => FlowEdge[]; qcSnapshot: () => QcSnapshot; planEvidenceIdentity: () => string; clearApprovedRender: () => void; validateGraph: () => { valid: boolean }; onRequestApproval: (req: AgentApprovalRequest) => Promise<boolean>; updateNodeConfig: (args: { nodeId: string; expectedPrompt?: string; config: Record<string, any> }) => any; }

export async function executeQcRepairTool(name: 'get_quality_action_plan'|'run_autonomous_qc'|'plan_selective_repair'|'apply_selective_repair'|'get_qc_repair_plan'|'get_visual_qc_report', args: Record<string, any>, rt: QcRepairRuntime, signal?: AbortSignal): Promise<any> {
  switch (name) {
      case 'get_quality_action_plan': {
        try{return {success:true,...inspectProductionQuality(rt.qcSnapshot())};}
        catch(e){return {success:false,error:e instanceof Error?e.message:'QUALITY_PLAN_FAILED'};}
      }
      case 'run_autonomous_qc': {
        if(rt.state.qcInFlight)return {success:false,error:'QC_ALREADY_RUNNING'};
        const limit=args.limit??4;
        const maxTurnBudget=24;
        const remaining=maxTurnBudget-rt.state.qcRequested;
        if(!Number.isInteger(limit)||limit<1||limit>4)return {success:false,error:'QC_TURN_BUDGET_EXCEEDED'};
        if(remaining<=0)return {success:false,error:'QC_TURN_BUDGET_EXCEEDED',remainingBudget:0};
        const effectiveLimit=Math.min(limit,remaining);
        rt.state.qcInFlight=true;
        try{
          const result=await runAutonomousQc({snapshot:()=>rt.qcSnapshot(),nodeIds:args.nodeIds,limit:effectiveLimit,signal,fresh:args.fresh===true});
          const charged=typeof result.reviewedCount==='number'&&Number.isFinite(result.reviewedCount)?Math.max(0,result.reviewedCount):0;
          rt.state.qcRequested+=charged;
          return {success:!signal?.aborted,...result,remainingBudget:Math.max(0,maxTurnBudget-rt.state.qcRequested)};
        }catch(e){return {success:false,error:e instanceof Error?e.message:'QC_FAILED'};}
        finally{rt.state.qcInFlight=false;}
      }
      case 'plan_selective_repair': {
        rt.state.selectiveRepair=undefined;
        try{
          const snapshot=rt.qcSnapshot();
          const plan=planSelectiveRepair(snapshot,args.nodeId,undefined,args.revisedPrompt);
          const id='repair-'+(++rt.state.directorPlanSequence);
          rt.state.selectiveRepair={id,graph:rt.planEvidenceIdentity(),plan};
          return {success:true,planId:id,plan};
        }catch(e){return {success:false,error:e instanceof Error?e.message:'REPAIR_PLAN_FAILED'};}
      }
      case 'apply_selective_repair': {
        const saved=rt.state.selectiveRepair;
        rt.state.selectiveRepair=undefined;
        rt.clearApprovedRender();
        if(!saved||saved.id!==args.planId||saved.graph!==rt.planEvidenceIdentity())return {success:false,error:'STALE_OR_MISSING_REPAIR_PLAN'};
        try{
          const verify=()=>{
            const snapshot=rt.qcSnapshot();
            if(snapshot.nodes.some(n=>n.data.status==='running'||n.data.status==='queued'))throw Error('QC_RUNTIME_BUSY');
            const current=planSelectiveRepair(snapshot,saved.plan.nodeId,undefined,saved.plan.revisedPrompt);
            if(JSON.stringify(current)!==JSON.stringify(saved.plan)||saved.graph!==rt.planEvidenceIdentity())throw Error('STALE_REPAIR_EVIDENCE');
            if(!current.canContinueSelectively)throw Error('SELECTIVE_CONTINUE_NOT_SAFE');
            const review=readVisionReviews(snapshot.projectId).find(r=>r.nodeId===current.nodeId);
            const history=assessRepairHistory(snapshot,current.nodeId,review,readRepairLedger(snapshot.projectId));
            if(history.blocked)throw Error('REPAIR_ATTEMPT_LIMIT_OR_RECHECK_REQUIRED');
            if(review?.briefCoverage!=='complete_input'||review.limitations.some(l=>/truncat|ends mid.sentenc|incomplete (?:brief|prompt)|brief.{0,35}(?:cut off|missing)/i.test(l)))throw Error('REPAIR_REQUIRES_FULL_BRIEF_RESCAN');
            return {snapshot,current};
          };
          const {snapshot,current}=verify();
          if(!rt.validateGraph().valid)throw Error('REPAIR_GRAPH_INVALID');
          const approved=await rt.onRequestApproval({
            id:'repair_'+Date.now(),kind:'repair',title:'Duyệt sửa cảnh theo Visual QC',
            summary:'Chỉ chỉnh prompt; node tạo media cần chạy lại khi render riêng: '+current.regenerateNodeIds.join(', ')+'. Giữ node media độc lập: '+(current.preserveNodeIds.join(', ')||'không có')+'. Không render hoặc tiêu credit ở bước này.',
            scenes:[{index:1,title:'Prompt gốc · '+current.targetNodeId,prompt:current.originalPrompt},{index:2,title:'Prompt đề xuất · '+current.nodeId,prompt:current.proposedPrompt}],
            nodeCount:current.affectedNodeIds.length,edgeCount:snapshot.edges.length,
            estimatedCredits:'Chưa render · không tạo media',
            graphSnapshot:{nodes:snapshot.nodes,edges:snapshot.edges},
          });
          if(!approved||signal?.aborted)return {success:false,cancelled:true,error:'REPAIR_NOT_APPROVED'};
          const verified=verify();
          const attempt=reserveRepairAttempt(verified.snapshot,current,readVisionReviews(snapshot.projectId).find(r=>r.nodeId===current.nodeId));
          const applied=rt.updateNodeConfig({nodeId:current.targetNodeId,expectedPrompt:current.originalPrompt,config:{prompt:current.proposedPrompt}});
          // Prompt-only mutation changes neither ports nor node kinds. Validate again to establish structural receipt.
          let ledgerConfirmed=false;
          if(applied.success===true){try{confirmRepairAttempt(snapshot.projectId,attempt);ledgerConfirmed=true;}catch{/* reserved attempt remains; never repeat blind */}}
          return {...applied,ledgerConfirmed,validated:applied.success===true&&rt.validateGraph().valid,renderDispatched:false,
            preserveNodeIds:current.preserveNodeIds,regenerateNodeIds:current.regenerateNodeIds};
        }catch(e){return {success:false,error:e instanceof Error?e.message:'REPAIR_APPLY_FAILED'};}
      }
      case 'get_qc_repair_plan': {
        const projectId=rt.getActiveProjectId();
        if(!projectId)return {success:false,error:'PROJECT_REQUIRED'};
        if(projectId!==rt.initialProjectId)return {success:false,error:'PROJECT_CHANGED'};
        const shot=rt.getNodes().find(n=>n.id===args?.nodeId);
        if(!shot?.data.result?.mediaId)return {success:false,error:'QC_REPAIR_NO_MEDIA'};
        const bible=readFilmBible(projectId);
        const review=currentVisionReview(projectId,shot.id,shot.data.result.mediaId,bible.revision);
        if(!review)return {success:false,error:'QC_REPAIR_REVIEW_MISSING'};
        try{
          const plan=prepareQcRepairPlan({
            projectId,nodeId:shot.id,nodes:rt.getNodes(),edges:rt.getEdges(),
            bible,review,
          });
          return {success:true,plan,note:'Preview only: requires explicit graph edit and separate approval to render.'};
        }catch(error){
          return {success:false,error:error instanceof Error?error.message:'QC_REPAIR_FAILED'};
        }
      }
      case 'get_visual_qc_report': {
        const projectId=rt.getActiveProjectId();
        if(!projectId) return {success:false,error:'PROJECT_REQUIRED'};
        if(projectId!==rt.initialProjectId) return {success:false,error:'PROJECT_CHANGED'};
        const bible=readFilmBible(projectId);
        const nodes=rt.getNodes();
        const report=evaluateVisualQc(projectId,nodes,rt.getEdges(),bible);
        const sampledFrameReviews=nodes.flatMap(node=>{
          const mediaId=node.data.result?.mediaId;
          if(!mediaId || node.data.result?.projectId!==projectId) return [];
          const saved=currentVisionReview(projectId,node.id,mediaId,bible.revision);
          return saved && saved.promptFingerprint===qcPromptFingerprint(qcShotPrompt(node,nodes,rt.getEdges()))
            ?[saved]:[];
        });
        return {success:true,report,sampledFrameReviews,
          note:'sampledFrameReviews is model assessment of sampled frames, not full-video or identity verification.'};
      }
  }
}
