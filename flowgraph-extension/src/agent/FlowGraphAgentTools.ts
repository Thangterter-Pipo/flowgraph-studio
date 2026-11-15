import type { FlowEdge, FlowNode, FlowNodeData } from '../ui/studio/model';
import { node, palette, paletteSpecForKind } from '../ui/studio/model';
import { WorkflowReconciler, type WorkflowSnapshot } from '../engine/WorkflowReconciler';
import { nodePortCatalog, portTypesCompatible, type PortDataType } from '../ui/studio/ports';
import { validateGraph, type NodeSpecForValidation, type ValidationReport } from '../runtime/GraphValidator';
import { deriveRegistryConfig } from '../ui/studio/flowModelRegistry';
import { registryModelResolver } from '../runtime/registryModelResolver';
import { capabilityFor, runtimeCapabilityMatrix } from '../ui/studio/capabilities';
import type { AgentApprovalRequest, AgentTool, SceneSummary } from './types';
import { readFilmBible, updateFilmBible, type FilmBiblePatch } from './filmBible';
import { evaluateVisualQc } from './visualQc';
import { currentVisionReview } from './visionQcEvidence';
import { prepareQcRepairPlan } from './qcRepairPlan';
import { qcPromptFingerprint, qcShotPrompt } from './qcPromptIdentity';
import { rejectQcStyleDrift } from './qcStyleGuard';
import { collectDownstreamNodeIds, resetRuntimeStateForNodes } from '../ui/studio/reverseSyncInvalidation';

import { loadDirectorSkills, MAX_SKILL_CHARS } from './context/ContextComposer';
import { skillRegistry, type SkillId } from './skills/registry';
import { compileVideoIntent } from './planner/WorkflowPlanner';
import { validateWorkflowDefinitions, validateNewRequiredInputs, isLegacyPlanChunk, autoWireReferenceInputs } from './DirectorWorkflowArchitect';
import { videoIntentSchema } from './planner/videoIntentSchema';
import { inspectProductionState, productionContext, saveProductionCheckpoint, type ProductionDescriptor } from './memory/ProductionStateStore';
import { evaluateContinueSafety } from './policies/RecoveryPolicy';
import { runAutonomousQc, type QcSnapshot } from './evaluation/AutonomousVisualQc';
import { planSelectiveRepair } from './evaluation/SelectiveRepairPlanner';
import { inspectProductionQuality } from './evaluation/ProductionQualityGate';
import { assessRepairHistory,readRepairLedger,reserveRepairAttempt,confirmRepairAttempt } from './evaluation/RepairLedger';
import { readVisionReviews } from './visionQcEvidence';

import {DirectorMasterTools,type DirectorAudioAttachment} from './DirectorMasterTools';
import {explicitMasterSignoff,hasCompleteReviewEvidence,masterQualityAuthorized} from './MasterSignoff';
export const AGENT_TOOLS: AgentTool[] = [
 {type:'function',function:{name:'get_master_sources',description:'Read available Stitch sources and current user audio attachments. No generation.',parameters:{type:'object',properties:{},additionalProperties:false}}},
 {type:'function',function:{name:'prepare_master',description:'Create normalized local WebM master from a verified Stitch source. Select optional user attached audio by ID. No credit generation. Only for requested production/postproduction.',parameters:{type:'object',properties:{nodeId:{type:'string'},stems:{type:'array',maxItems:4,items:{type:'object',properties:{attachmentId:{type:'string'},role:{type:'string',enum:['voice','music','ambience','foley']},gainDb:{type:'number'},loop:{type:'boolean'}},required:['attachmentId','role','gainDb','loop'],additionalProperties:false}}},additionalProperties:false}}},
 {type:'function',function:{name:'verify_master',description:'Verify actual master bytes, hash and recorded loudness. No delivery claim without download receipt.',parameters:{type:'object',properties:{masterId:{type:'string'}},required:['masterId'],additionalProperties:false}}},
 {type:'function',function:{name:'download_master',description:'Download verified normalized master to local Downloads only for requested export. Same turn master ID required.',parameters:{type:'object',properties:{masterId:{type:'string'},filename:{type:'string'}},required:['masterId'],additionalProperties:false}}},
  {type:'function',function:{name:'get_quality_action_plan',description:'Read-only film-level quality gate. Prioritizes missing/stale/partial QC evidence, conservative repair candidates, prompt budgets and previous repair attempts. Use after generation or when continuing QC/repair. Never dispatches render. Sampled acceptance is not final film acceptance.',parameters:{type:'object',properties:{},additionalProperties:false}}},
  {type:'function',function:{name:'run_autonomous_qc',description:'Analyze actual sampled frames of current rendered video nodes, up to 4 new reviews per call. Uses exact media capture and configured Vision model (may consume AI gateway usage). Reuses current evidence; never generates or edits media. Call only for requested visual QC.',parameters:{type:'object',properties:{nodeIds:{type:'array',items:{type:'string'}},limit:{type:'integer',minimum:1,maximum:4},fresh:{type:'boolean',description:'Rescan existing evidence when it is stale or lacks full brief.'}},additionalProperties:false}}},
  {type:'function',function:{name:'plan_selective_repair',description:'Read-only repair proposal from fresh autonomous sampled-frame QC for one shot, with exact downstream invalidation and Continue simulation. If promptBudgetOk is false, replan with a complete revisedPrompt of at most 1150 characters preserving all essential identity, prop, style, action and continuity requirements. Explicit approval is required. No edit or render.',parameters:{type:'object',properties:{nodeId:{type:'string'},revisedPrompt:{type:'string',maxLength:1150}},required:['nodeId'],additionalProperties:false}}},
  {type:'function',function:{name:'apply_selective_repair',description:'Apply only an explicitly requested selective repair plan after separate user confirmation. Keeps independent shots; never starts render. Requires planId returned by plan_selective_repair in this turn.',parameters:{type:'object',properties:{planId:{type:'string'}},required:['planId'],additionalProperties:false}}},
  {type:'function',function:{name:'get_production_state',description:'Đọc checkpoint và tiến độ hiện tại của đúng project; kiểm tra node bị thay đổi, run receipt tái sử dụng, lỗi và phạm vi downstream. Chỉ đọc; không tự retry, render hoặc xác nhận QC.',parameters:{type:'object',properties:{},additionalProperties:false}}},
  {type:'function',function:{name:'load_director_skills',description:'Nạp các kỹ năng chuyên môn còn thiếu theo yêu cầu hiện tại; chỉ đọc, không sửa canvas.',parameters:{type:'object',properties:{skillIds:{type:'array',items:{type:'string',enum:Object.keys(skillRegistry)}}},required:['skillIds'],additionalProperties:false}}},
  {type:'function',function:{name:'plan_video_workflow',description:'Lập DAG video thông minh từ intent có entity, shot, camera, thời lượng và ranh giới; kiểm tra capability registry, không sửa canvas/không render. Trả planId để dùng build_planned_video.',parameters:{type:'object',properties:{intent:videoIntentSchema},required:['intent'],additionalProperties:false}}},
  {type:'function',function:{name:'build_planned_video',description:'Áp dụng đúng DAG từ plan_video_workflow cho yêu cầu tạo workflow rõ ràng. Mặc định reconcile (reuse trước), append chỉ khi mở rộng độc lập, replace cần phê duyệt, không render. Sau đó gọi validate_graph.',parameters:{type:'object',properties:{planId:{type:'string'},mode:{type:'string',enum:['reconcile','append','replace']}},required:['planId'],additionalProperties:false}}},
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

  {
    type:'function',
    function:{
      name:'get_film_bible',
      description:'Đọc bộ nhớ sáng tạo của project đang mở: phim, nhân vật, bối cảnh, style, shot và quyết định. Chỉ trả dữ liệu thuộc đúng project hiện tại.',
      parameters:{type:'object',properties:{},additionalProperties:false},
    },
  },
  {
    type:'function',
    function:{
      name:'update_film_bible',
      description:'Lưu hoặc cập nhật thông tin Film Bible của project khi người dùng xác định rõ nhân vật, bối cảnh, phong cách hay quyết định sản xuất. Trước tiên gọi get_film_bible để lấy revision, chỉ ghi thông tin đã biết hoặc đã được duyệt. Không lưu bí mật, không tự suy diễn nhân vật.',
      parameters:{type:'object',
        properties:{
          section:{type:'string',enum:['project','style','characters','locations','shots','decisions']},
          expectedRevision:{type:'integer',description:'revision từ get_film_bible gần nhất'},
          id:{type:'string',description:'Mã ổn định, chỉ cần cho nhân vật/bối cảnh/shot/quyết định'},
          fields:{type:'object',description:'Các trường cho project: title/logline/genre/targetDuration/aspectRatio; style: visual/camera/lighting/pacing/audio; mục còn lại: name/description/referenceMediaId'},
        },
        required:['section','expectedRevision','fields'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_available_nodes',
      description: 'Lấy danh sách tất cả các loại node được hỗ trợ trong FlowGraph Studio, bao gồm cổng vào (inputs), cổng ra (outputs) và các cấu hình mặc định.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_current_graph',
      description: 'Lấy trạng thái hiện tại của canvas gồm tất cả các node và các đường dây nối (edges).',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'build_workflow',
      description: 'Dựng một workflow gồm nhiều node và dây nối trong MỘT lần thao tác. Dùng alias riêng cho mỗi node; nối bằng alias và handle chính xác từ get_available_nodes. Nếu đã plan_video_workflow, dùng build_planned_video với planId; không dựng lại từng phần thủ công. Kiểm tra toàn bộ trước khi áp dụng; không render hoặc tiêu credit. mode=replace yêu cầu xác nhận khi canvas có dữ liệu.',
      parameters: {
        type: 'object',
        properties: {
          mode: { type: 'string', enum: ['reconcile', 'append', 'replace'], description: 'reconcile tái sử dụng node và dọn nhánh AI thừa; append chỉ để mở rộng độc lập; replace cần xác nhận.' },
          nodes: { type: 'array', description: 'Các node của kế hoạch, theo thứ tự hợp lý; mỗi node có alias duy nhất, kind được hỗ trợ, title và config.', items: {
            type: 'object', properties: {
              alias: { type: 'string' }, kind: { type: 'string' }, title: { type: 'string' },
              config: { type: 'object' },
              x: { type: 'number' }, y: { type: 'number' },
            }, required: ['alias', 'kind'],
          }},
          edges: { type: 'array', description: 'Các dây nối tham chiếu alias nguồn/đích và handle hợp lệ. Reconcile/append có thể dùng source=existing:<nodeId> từ get_current_graph; target vẫn là alias node mới.', items: {
            type: 'object', properties: {
              source: { type: 'string' }, sourceHandle: { type: 'string' },
              target: { type: 'string' }, targetHandle: { type: 'string' },
            }, required: ['source', 'sourceHandle', 'target', 'targetHandle'],
          }},
        }, required: ['nodes', 'edges'], additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'add_node',
      description: 'Thêm một node mới vào canvas với loại node (kind), tiêu đề tùy chỉnh, vị trí và cấu hình ban đầu.',
      parameters: {
        type: 'object',
        properties: {
          kind: {
            type: 'string',
            description: 'Loại node trong toàn bộ 32 loại được hỗ trợ: Tạo sinh (prompt, gemini, t2i, t2v, i2v, extend, interpolation, reference, creationAgent), Nhân vật (characterAssign, likenessCheck, likenessList), Xử lý ảnh (storyboardSplit, imageTransform, imageUpscale, imageSelect, uploadImage, imageInput), Video & Ghép (videoConcat, videoLastFrame, videoUpscale, videoInput, mediaInput), Tiện ích (note, sceneGroup, preview, download, condition, delay, cancelGeneration).',
          },
          title: {
            type: 'string',
            description: 'Tiêu đề hiển thị của node (ví dụ: "Cảnh 1: Xe chạy trong mưa", "Ghép Video Cuối").',
          },
          x: {
            type: 'number',
            description: 'Tọa độ X trên canvas (tùy chọn, mặc định tự tính).',
          },
          y: {
            type: 'number',
            description: 'Tọa độ Y trên canvas (tùy chọn, mặc định tự tính).',
          },
          config: {
            type: 'object',
            description: 'Cấu hình chi tiết (ví dụ: prompt, model, duration, aspectRatio, promptSource, ...).',
          },
        },
        required: ['kind'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_node_config',
      description: 'Cập nhật tiêu đề hoặc các thông số cấu hình của một node đã có trên canvas.',
      parameters: {
        type: 'object',
        properties: {
          nodeId: {
            type: 'string',
            description: 'ID của node cần cập nhật.',
          },
          title: {
            type: 'string',
            description: 'Tiêu đề mới của node (tùy chọn).',
          },
          expectedPrompt: {
            type: 'string',
            description: 'Prompt gốc trước khi sửa, dùng cho QC để chặn cập nhật khi node đã thay đổi.',
          },
          config: {
            type: 'object',
            description: 'Các cặp key-value cấu hình cần ghi đè hoặc bổ sung (ví dụ: { prompt: "...", duration: "10 seconds" }).',
          },
        },
        required: ['nodeId', 'config'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'connect_nodes',
      description: 'Nối dây giữa cổng ra (output handle) của node nguồn với cổng vào (input handle) của node đích. Hệ thống sẽ tự kiểm tra tính tương thích dữ liệu giữa hai cổng.',
      parameters: {
        type: 'object',
        properties: {
          sourceNodeId: {
            type: 'string',
            description: 'ID của node nguồn phát dữ liệu.',
          },
          sourceHandle: {
            type: 'string',
            description: 'Tên cổng ra của node nguồn (ví dụ: prompt, image, video, shot1).',
          },
          targetNodeId: {
            type: 'string',
            description: 'ID của node đích nhận dữ liệu.',
          },
          targetHandle: {
            type: 'string',
            description: 'Tên cổng vào của node đích (ví dụ: prompt, image, videos, startImage, endImage).',
          },
        },
        required: ['sourceNodeId', 'sourceHandle', 'targetNodeId', 'targetHandle'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'disconnect_edge',
      description: 'Xóa một đường dây nối cụ thể trên canvas bằng edgeId.',
      parameters: {
        type: 'object',
        properties: {
          edgeId: {
            type: 'string',
            description: 'ID của dây nối cần xóa.',
          },
        },
        required: ['edgeId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'remove_node',
      description: 'Xóa một node khỏi canvas và tự động loại bỏ tất cả các dây nối gắn vào node đó.',
      parameters: {
        type: 'object',
        properties: {
          nodeId: {
            type: 'string',
            description: 'ID của node cần xóa.',
          },
        },
        required: ['nodeId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'clear_canvas',
      description: 'Yêu cầu người dùng xác nhận trước khi xóa sạch tất cả node và dây nối trên canvas để dựng kịch bản hoàn toàn mới.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'auto_layout',
      description: 'Tự động tính toán lại vị trí các node trên canvas theo cấu trúc trực quan thẳng hàng, luồng pipeline hoặc dạng lưới để người dùng dễ nhìn.',
      parameters: {
        type: 'object',
        properties: {
          strategy: {
            type: 'string',
            enum: ['pipeline', 'diamond', 'grid'],
            description: 'Chiến lược dàn trang: pipeline (tuần tự ngang), diamond (phân nhánh ghép), grid (dạng lưới). Mặc định là pipeline.',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'validate_graph',
      description: 'Chạy bộ kiểm tra quy tắc đồ thị (GraphValidator) để phát hiện các lỗi kết nối, cổng bắt buộc chưa nối, chu trình khép kín (cycle) hoặc dây nối treo trước khi yêu cầu render.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'request_render_approval',
      description: 'Trình bày tóm tắt kịch bản, các phân cảnh đã dựng và số lượng node/chi phí ước tính để người dùng DUYỆT một lần trước khi kích hoạt render thực tế.',
      parameters: {
        type: 'object',
        properties: {
          title: {
            type: 'string',
            description: 'Tên phim hoặc tiêu đề workflow.',
          },
          summary: {
            type: 'string',
            description: 'Đánh giá phân tích của đạo diễn AI về bố cục, nhịp điệu và lý do thiết kế đồ thị.',
          },
          scenes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                index: { type: 'number' },
                title: { type: 'string' },
                prompt: { type: 'string' },
                model: { type: 'string' },
                duration: { type: 'string' },
              },
              required: ['index', 'title', 'prompt'],
            },
            description: 'Danh sách các phân cảnh trong phim.',
          },
          estimatedCredits: {
            type: 'string',
            description: 'Ước tính số credit hoặc ghi chú chi phí.',
          },
          mode: {
            type: 'string',
            enum: ['continue', 'restart'],
            description: 'Phê duyệt đúng chế độ chạy; mặc định continue.',
          },
        },
        required: ['title', 'summary', 'scenes'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'trigger_render',
      description: 'Kích hoạt quy trình render các node video/ảnh trên Google Flow runtime. Chỉ gọi sau khi đã validate_graph thành công (0 lỗi) và sau khi đã nhận được duyệt kịch bản (hoặc khi người dùng yêu cầu chạy render ngay).',
      parameters: {
        type: 'object',
        properties: {
          mode: {
            type: 'string',
            enum: ['continue', 'restart'],
            description: "Chế độ chạy: 'continue' (tận dụng kết quả cũ, mặc định) hoặc 'restart' (chạy lại tất cả, cần phê duyệt riêng).",
          },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_run_status',
      description: 'Đọc trạng thái thực thi hiện tại của quy trình làm phim: tiến độ các node, trạng thái render trên Google Flow và phản hồi hệ thống.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'cancel_render',
      description: 'Dừng hoặc hủy bỏ quy trình render đang chạy trên Google Flow.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
];

export interface ToolExecutionContext {
  getAudioAttachments?:()=>readonly DirectorAudioAttachment[];
  getNodes: () => FlowNode[];
  setNodes: (updater: (prev: FlowNode[]) => FlowNode[]) => void;
  getEdges: () => FlowEdge[];
  setEdges: (updater: (prev: FlowEdge[]) => FlowEdge[]) => void;
  /** Single synchronous graph publication boundary for a validated candidate. */
  commitGraph?: (nodes:FlowNode[],edges:FlowEdge[])=>boolean;
  getActiveProject: () => { projectId: string } | null;
  onRequestApproval: (request: AgentApprovalRequest) => Promise<boolean>;
  /** Called once by the UI before the first graph mutation in an Agent run. */
  onBeforeGraphMutation?: (kind: string) => void;
  onRunWorkflow?: (mode?: 'continue' | 'restart') => void;
  getRunStatus?: () => string;
  getRunFeedback?: () => string;
  onCancelRun?: () => void;
}

function aliasesHasId(aliases: Map<string,string>,id:string):boolean { return [...aliases.values()].includes(id); }

export class FlowGraphAgentToolRunner {
  private ctx: ToolExecutionContext;
  private nextNodeIdCounter = 1;
  /** Single-use render approval, tied to graph/project and run mode. */
  private approvedRender: { graph: string; mode: 'continue' | 'restart' } | null = null;
  private renderDispatchInFlight = false;
  private directorSkills = new Set<SkillId>();
  private directorSkillChars = 0;
  private directorPlan?: {id:string;graph:string;plan:ReturnType<typeof compileVideoIntent>};
  private directorPlanSequence = 0;
  private workflowBuildInFlight=false;
  private planAttempted=false;
  private planFailure?:string;
  private appliedPlan?:{id:string;graph:string;mode:'reconcile'|'append'|'replace';plan:ReturnType<typeof compileVideoIntent>};
  private selectiveRepair?: {id:string;graph:string;plan:ReturnType<typeof planSelectiveRepair>};
  private qcInFlight=false;
  private qcRequested=0;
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
  }
  private masterTools=new DirectorMasterTools(()=>this.qcSnapshot(),()=>this.ctx.getAudioAttachments?.()??[]);

  private qcSnapshot(): QcSnapshot {
    const projectId=this.getActiveProjectId();
    if(!projectId||projectId!==this.initialProjectId)throw Error('PROJECT_REQUIRED_OR_CHANGED');
    if(this.ctx.getRunStatus?.()==='running'||this.renderDispatchInFlight)throw Error('QC_RUNTIME_BUSY');
    return {projectId,nodes:this.ctx.getNodes(),edges:this.ctx.getEdges(),bible:readFilmBible(projectId)};
  }

  public beginDirectorContext(ids: readonly SkillId[], chars: number): void {
    this.directorSkills = new Set(ids);
    this.directorSkillChars = chars;
    this.directorPlan = undefined;
    this.appliedPlan = undefined;
    this.planAttempted=false;
    this.planFailure=undefined;
    this.selectiveRepair=undefined;
    this.qcRequested=0;
    this.masterSignoff=undefined;
  }
  private readonly initialProjectId: string | undefined;

  private planEvidenceIdentity(): string {
    return JSON.stringify({graph:this.graphIdentity(),evidence:this.ctx.getNodes().map(n=>({
      id:n.id,status:n.data.status,mediaId:n.data.result?.mediaId,projectId:n.data.result?.projectId,
      mediaType:n.data.result?.type,receipt:n.data.runReceipt,
    }))});
  }

  public getGraphIdentity():string {return this.graphIdentity();}

  private graphIdentity(): string {
    const projectId = this.ctx.getActiveProject()?.projectId ?? '';
    const nodes = this.ctx.getNodes().map(n => ({
      id: n.id, kind: n.data.kind, config: n.data.config,
    }));
    const edges = this.ctx.getEdges().map(e => ({
      id: e.id, source: e.source, target: e.target,
      sourceHandle: e.sourceHandle, targetHandle: e.targetHandle,
    }));
    return JSON.stringify({ projectId, nodes, edges });
  }

  constructor(ctx: ToolExecutionContext) {
    this.ctx = ctx;
    this.initialProjectId = ctx.getActiveProject()?.projectId;
    // Đồng bộ counter ID để không trùng lặp
    const currentNodes = ctx.getNodes();
    for (const n of currentNodes) {
      const num = parseInt(n.id, 10);
      if (!isNaN(num) && num >= this.nextNodeIdCounter) {
        this.nextNodeIdCounter = num + 1;
      }
    }
  }

  public getProductionContext(): string {
    const projectId=this.getActiveProjectId();
    if(!projectId||projectId!==this.initialProjectId)return '';
    try { return productionContext(projectId,this.ctx.getNodes(),this.ctx.getEdges()); }
    catch { return 'Production memory unavailable; call get_production_state for the exact error. Never infer missing evidence.'; }
  }

  public getActiveProjectId(): string | undefined {
    return this.ctx.getActiveProject()?.projectId;
  }

  public async executeTool(name: string, args: Record<string, any>, signal?:AbortSignal): Promise<any> {
    if(signal?.aborted)return {success:false,error:'AGENT_ABORTED'};
    if(this.workflowBuildInFlight&&['plan_video_workflow','build_planned_video','build_workflow','add_node','update_node_config','connect_nodes','disconnect_edge','remove_node','clear_canvas','auto_layout','apply_selective_repair','trigger_render'].includes(name))return {success:false,error:'WORKFLOW_BUILD_IN_FLIGHT'};
    if(this.planAttempted&&['add_node','update_node_config','connect_nodes','disconnect_edge','remove_node','clear_canvas'].includes(name))return {success:false,error:'ATOMIC_PLAN_EDIT_BLOCKED',message:'Apply or replan the complete DAG; use a separate turn for manual edits.'};
    if(this.planAttempted&&!this.directorPlan&&!this.appliedPlan&&name==='build_workflow')return {success:false,error:'COMPILED_PLAN_REQUIRED',message:'Repair the failed video plan before applying any workflow. '+(this.planFailure??'')};
    if (['build_workflow','build_planned_video','add_node','update_node_config','connect_nodes','disconnect_edge',
      'remove_node','clear_canvas','auto_layout'].includes(name)) this.approvedRender = null;
    switch (name) {
      case 'get_master_sources':return this.masterTools.execute(name,args,signal);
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
      }
      case 'get_quality_action_plan': {
        try{return {success:true,...inspectProductionQuality(this.qcSnapshot())};}
        catch(e){return {success:false,error:e instanceof Error?e.message:'QUALITY_PLAN_FAILED'};}
      }
      case 'run_autonomous_qc': {
        if(this.qcInFlight)return {success:false,error:'QC_ALREADY_RUNNING'};
        const limit=args.limit??4;
        if(!Number.isInteger(limit)||limit<1||limit>4||this.qcRequested+limit>8)return {success:false,error:'QC_TURN_BUDGET_EXCEEDED'};
        this.qcRequested+=limit;
        this.qcInFlight=true;
        try{
          const result=await runAutonomousQc({snapshot:()=>this.qcSnapshot(),nodeIds:args.nodeIds,limit,signal,fresh:args.fresh===true});
          return {success:!signal?.aborted,...result};
        }catch(e){return {success:false,error:e instanceof Error?e.message:'QC_FAILED'};}
        finally{this.qcInFlight=false;}
      }
      case 'plan_selective_repair': {
        this.selectiveRepair=undefined;
        try{
          const snapshot=this.qcSnapshot();
          const plan=planSelectiveRepair(snapshot,args.nodeId,undefined,args.revisedPrompt);
          const id='repair-'+(++this.directorPlanSequence);
          this.selectiveRepair={id,graph:this.planEvidenceIdentity(),plan};
          return {success:true,planId:id,plan};
        }catch(e){return {success:false,error:e instanceof Error?e.message:'REPAIR_PLAN_FAILED'};}
      }
      case 'apply_selective_repair': {
        const saved=this.selectiveRepair;
        this.selectiveRepair=undefined;
        this.approvedRender=null;
        if(!saved||saved.id!==args.planId||saved.graph!==this.planEvidenceIdentity())return {success:false,error:'STALE_OR_MISSING_REPAIR_PLAN'};
        try{
          const verify=()=>{
            const snapshot=this.qcSnapshot();
            if(snapshot.nodes.some(n=>n.data.status==='running'||n.data.status==='queued'))throw Error('QC_RUNTIME_BUSY');
            const current=planSelectiveRepair(snapshot,saved.plan.nodeId,undefined,saved.plan.revisedPrompt);
            if(JSON.stringify(current)!==JSON.stringify(saved.plan)||saved.graph!==this.planEvidenceIdentity())throw Error('STALE_REPAIR_EVIDENCE');
            if(!current.canContinueSelectively)throw Error('SELECTIVE_CONTINUE_NOT_SAFE');
            const review=readVisionReviews(snapshot.projectId).find(r=>r.nodeId===current.nodeId);
            const history=assessRepairHistory(snapshot,current.nodeId,review,readRepairLedger(snapshot.projectId));
            if(history.blocked)throw Error('REPAIR_ATTEMPT_LIMIT_OR_RECHECK_REQUIRED');
            if(review?.briefCoverage!=='complete_input'||review.limitations.some(l=>/truncat|ends mid.sentenc|incomplete (?:brief|prompt)|brief.{0,35}(?:cut off|missing)/i.test(l)))throw Error('REPAIR_REQUIRES_FULL_BRIEF_RESCAN');
            return {snapshot,current};
          };
          const {snapshot,current}=verify();
          if(!this.toolValidateGraph().valid)throw Error('REPAIR_GRAPH_INVALID');
          const approved=await this.ctx.onRequestApproval({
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
          const applied=this.toolUpdateNodeConfig({nodeId:current.targetNodeId,expectedPrompt:current.originalPrompt,config:{prompt:current.proposedPrompt}});
          // Prompt-only mutation changes neither ports nor node kinds. Validate again to establish structural receipt.
          let ledgerConfirmed=false;
          if(applied.success===true){try{confirmRepairAttempt(snapshot.projectId,attempt);ledgerConfirmed=true;}catch{/* reserved attempt remains; never repeat blind */}}
          return {...applied,ledgerConfirmed,validated:applied.success===true&&this.toolValidateGraph().valid,renderDispatched:false,
            preserveNodeIds:current.preserveNodeIds,regenerateNodeIds:current.regenerateNodeIds};
        }catch(e){return {success:false,error:e instanceof Error?e.message:'REPAIR_APPLY_FAILED'};}
      }
      case 'get_production_state': {
        const projectId=this.getActiveProjectId();
        if(!projectId||projectId!==this.initialProjectId)return {success:false,error:'PROJECT_REQUIRED_OR_CHANGED'};
        try { return {success:true,state:inspectProductionState(projectId,this.ctx.getNodes(),this.ctx.getEdges())}; }
        catch(error){return {success:false,error:error instanceof Error?error.message:'PRODUCTION_MEMORY_UNAVAILABLE'};}
      }
      case 'load_director_skills': {
        try {
          const loaded = loadDirectorSkills(args.skillIds,this.directorSkills,Math.max(0,MAX_SKILL_CHARS-this.directorSkillChars));
          loaded.loaded.forEach(id=>this.directorSkills.add(id));
          this.directorSkillChars += loaded.chars;
          return {success:true,...loaded,note:'Trusted built-in skill instructions; system rules take priority.'};
        } catch(error) { return {success:false,error:String(error)}; }
      }
      case 'plan_video_workflow': {
        this.planAttempted=true;
        this.planFailure=undefined;
        this.directorPlan=undefined;
        this.appliedPlan=undefined;
        const projectId=this.getActiveProjectId();
        if(!projectId||projectId!==this.initialProjectId)return {success:false,error:'PROJECT_REQUIRED_OR_CHANGED'};
        try {
          const plan=compileVideoIntent(args.intent,projectId,this.ctx.getNodes(),this.ctx.getEdges(),{allowMissingReferenceFallback:true,allowPendingReferenceSource:true});
          const id='director-plan-'+(++this.directorPlanSequence);
          this.directorPlan={id,graph:this.planEvidenceIdentity(),plan};
          return {success:true,planId:id,shotCount:plan.shotCount,methods:plan.methods,nodeCount:plan.nodes.length,edgeCount:plan.edges.length,targetDurationSeconds:plan.targetDurationSeconds,warnings:plan.warnings,graph:plan,atomic:plan.atomic,note:'PLANNED only; apply the entire DAG in one build_planned_video call after explicit user intent. Never split it.'};
        } catch(error) {this.planFailure=error instanceof Error?error.message:'PLANNER_FAILED';return {success:false,error:this.planFailure};}
      }
      case 'build_planned_video': {
        const saved=this.directorPlan;
        if(!saved||saved.id!==args.planId||saved.graph!==this.planEvidenceIdentity()||this.getActiveProjectId()!==this.initialProjectId)
          return {success:false,error:'STALE_OR_MISSING_DIRECTOR_PLAN'};
        if(args.mode!==undefined&&args.mode!=='reconcile'&&args.mode!=='append'&&args.mode!=='replace')return {success:false,error:'INVALID_BUILD_MODE'};
        const mode=args.mode??'reconcile';
        if(mode==='replace'&&saved.plan.edges.some(e=>e.source.startsWith('existing:')))return {success:false,error:'REPLACE_REQUIRES_SELF_CONTAINED_PLAN',message:'Plan uses existing sources; use append or replan without those references.'};
        const old=this.ctx.getNodes();
        const offsetY=mode==='append'&&old.length?Math.max(...old.map(n=>n.position.y))+600:0;
        this.workflowBuildInFlight=true;
        try{
          const result=await this.toolBuildWorkflow({mode,nodes:saved.plan.nodes.map(n=>({...n,y:n.y+offsetY})),edges:saved.plan.edges},saved.graph,saved.plan.descriptor,signal);
          if(result.success===true&&result.changed===true){this.directorPlan=undefined;this.appliedPlan={id:saved.id,graph:this.planEvidenceIdentity(),mode,plan:saved.plan};}
          return {...result,planId:saved.id,atomic:result.success===true};
        }finally{this.workflowBuildInFlight=false;}
      }
      case 'get_qc_repair_plan': {
        const projectId=this.getActiveProjectId();
        if(!projectId)return {success:false,error:'PROJECT_REQUIRED'};
        if(projectId!==this.initialProjectId)return {success:false,error:'PROJECT_CHANGED'};
        const shot=this.ctx.getNodes().find(n=>n.id===args?.nodeId);
        if(!shot?.data.result?.mediaId)return {success:false,error:'QC_REPAIR_NO_MEDIA'};
        const bible=readFilmBible(projectId);
        const review=currentVisionReview(projectId,shot.id,shot.data.result.mediaId,bible.revision);
        if(!review)return {success:false,error:'QC_REPAIR_REVIEW_MISSING'};
        try{
          const plan=prepareQcRepairPlan({
            projectId,nodeId:shot.id,nodes:this.ctx.getNodes(),edges:this.ctx.getEdges(),
            bible,review,
          });
          return {success:true,plan,note:'Preview only: requires explicit graph edit and separate approval to render.'};
        }catch(error){
          return {success:false,error:error instanceof Error?error.message:'QC_REPAIR_FAILED'};
        }
      }
      case 'get_visual_qc_report': {
        const projectId=this.getActiveProjectId();
        if(!projectId) return {success:false,error:'PROJECT_REQUIRED'};
        if(projectId!==this.initialProjectId) return {success:false,error:'PROJECT_CHANGED'};
        const bible=readFilmBible(projectId);
        const nodes=this.ctx.getNodes();
        const report=evaluateVisualQc(projectId,nodes,this.ctx.getEdges(),bible);
        const sampledFrameReviews=nodes.flatMap(node=>{
          const mediaId=node.data.result?.mediaId;
          if(!mediaId || node.data.result?.projectId!==projectId) return [];
          const saved=currentVisionReview(projectId,node.id,mediaId,bible.revision);
          return saved && saved.promptFingerprint===qcPromptFingerprint(qcShotPrompt(node,nodes,this.ctx.getEdges()))
            ?[saved]:[];
        });
        return {success:true,report,sampledFrameReviews,
          note:'sampledFrameReviews is model assessment of sampled frames, not full-video or identity verification.'};
      }
      case 'get_film_bible': {
        const projectId=this.getActiveProjectId();
        if (!projectId) return {success:false, error:'PROJECT_REQUIRED'};
        if(projectId !== this.initialProjectId) return {success:false,error:'PROJECT_CHANGED'};
        return {success:true,bible:readFilmBible(projectId)};
      }
      case 'update_film_bible': {
        const projectId=this.getActiveProjectId();
        if (!projectId) return {success:false,error:'PROJECT_REQUIRED'};
        if(projectId !== this.initialProjectId) return {success:false,error:'PROJECT_CHANGED'};
        try {
          const bible=updateFilmBible(projectId,args as FilmBiblePatch);
          return {success:true,revision:bible.revision,section:(args as FilmBiblePatch).section,bible};
        } catch (error) {
          return {success:false,error:error instanceof Error?error.message:'FILM_BIBLE_WRITE_FAILED'};
        }
      }
      case 'get_available_nodes':
        return this.toolGetAvailableNodes();
      case 'build_workflow': {
        // A pending compiled video plan is authoritative for this build. Do not
        // let legacy manual chunks silently omit the planner's reference edges.
        if(this.directorPlan){
          if(!Array.isArray(args?.nodes)||!args.nodes.length||!Array.isArray(args?.edges))return {success:false,error:'INVALID_WORKFLOW_SIZE'};
          const saved=this.directorPlan;
          if(!isLegacyPlanChunk(args,saved.plan,true))return {success:false,error:'PLAN_APPLICATION_REQUIRED',planId:saved.id,message:'Apply the compiled plan via build_planned_video; do not rebuild unrelated manual chunks.'};
          const result=await this.executeTool('build_planned_video',{planId:saved.id,mode:args?.mode??'reconcile'},signal);
          return {...result,...(result.success===true?{recovery:'COMPILED_PLAN_APPLIED',planId:saved.id}:{} )};
        }
        // A repeated legacy chunk after applying a plan is not another build.
        // The graph must still match the commit receipt. Replan for new work.
        if(this.appliedPlan){
          const applied=this.appliedPlan;
          if(applied.graph!==this.planEvidenceIdentity())return {success:false,error:'STALE_APPLIED_PLAN',message:'Canvas changed; create a new plan before building.'};
          if((args?.mode??'reconcile')!==applied.mode)return {success:false,error:'PLAN_MODE_CHANGED',message:'Create a new plan before changing build mode.'};
          if(!isLegacyPlanChunk(args,applied.plan,false))return {success:false,error:'PLAN_ALREADY_APPLIED_REPLAN_REQUIRED',message:'Additional work needs a new plan.'};
          return {success:true,changed:false,validated:true,atomic:true,alreadyApplied:true,planId:applied.id,recovery:'PLAN_ALREADY_APPLIED',message:'Compiled plan already committed; this manual chunk was not applied. Replan for additional work.'};
        }
        this.workflowBuildInFlight=true;
        try{return await this.toolBuildWorkflow(args as any,undefined,undefined,signal);}finally{this.workflowBuildInFlight=false;}
      }
      case 'get_current_graph':
        return this.toolGetCurrentGraph();
      case 'add_node':
        return this.toolAddNode(args as any);
      case 'update_node_config':
        return this.toolUpdateNodeConfig(args as any);
      case 'connect_nodes':
        return this.toolConnectNodes(args as any);
      case 'disconnect_edge':
        return this.toolDisconnectEdge(args as any);
      case 'remove_node':
        return this.toolRemoveNode(args as any);
      case 'clear_canvas':
        return this.toolClearCanvas();
      case 'auto_layout':
        return this.toolAutoLayout(args?.strategy);
      case 'validate_graph':
        return this.toolValidateGraph();
      case 'request_render_approval':
        return this.toolRequestRenderApproval(args as any);
      case 'trigger_render':
        return this.toolTriggerRender(args as any);
      case 'get_run_status':
        return this.toolGetRunStatus();
      case 'cancel_render':
        return this.toolCancelRender();
      default:
        throw new Error(`Công cụ không xác định: ${name}`);
    }
  }

  private toolGetAvailableNodes(): any {
    // Runtime/palette registry is the single source of truth. Never suggest
    // deprecated/removed kinds, non-connectable ports or unsupported executor
    // paths as production-ready.
    const list = palette.map((spec) => {
      const ports = nodePortCatalog[spec.kind] || { inputs: [], outputs: [] };
      const cap = capabilityFor(spec.kind);
      const runtime = runtimeCapabilityMatrix.find(row => row.kind === spec.kind);
      return {
        kind: spec.kind, title: spec.title, description: spec.subtitle, group: spec.group,
        maturity: cap.maturity, runtime: runtime?.runtime || 'COMING_SOON',
        runnable: Boolean(runtime?.executor && !spec.paletteDisabled),
        experimental: Boolean(spec.experimental || cap.experimental),
        limits: cap.summary,
        inputs: ports.inputs.map(p => ({
          id: p.id, type: p.type, required: Boolean(p.required), multiple: Boolean(p.multiple),
          connectable: p.connectable !== false, configKey: p.configKey,
          note: p.note,
        })),
        outputs: ports.outputs.map(p => ({
          id: p.id, type: p.type, connectable: p.connectable !== false, note: p.note,
        })),
        configKeys: Object.keys(spec.config),
        defaultConfig: spec.config,
      };
    });
    const unavailableNodes = runtimeCapabilityMatrix
      .filter(row => !row.executor)
      .map(row => ({ kind: row.kind, status: row.runtime,
        description: paletteSpecForKind(row.kind)?.subtitle || row.note,
        reason: row.note }));
    // imageSelect has a palette specification, but no executable runtime row.
    unavailableNodes.push({kind:'imageSelect',status:'COMING_SOON',
      description:'Batch image selector',reason:'No registered executable selector for IMAGE_LIST.'});
    return {
      availableNodes: list,
      unavailableNodes,
      totalKinds: list.length,
      note: 'Catalog đọc từ palette/runtime hiện tại; không dùng node ẩn hoặc node thiếu executor. Chỉ dùng output connectable và cổng đúng kiểu. Tạo workflow nhiều cảnh bằng build_workflow, validate_graph trước khi báo thành công. Không tự render.',
      practicalRules: [
        'i2v cần IMAGE vào cổng image và PROMPT vào cổng prompt (hoặc config.prompt nếu hợp lệ).',
        't2i batchCount=1 dùng output image; batchCount>1 dùng output images và imageSelect.',
        't2v/i2v.lastFrame không connectable; dùng videoLastFrame riêng.',
        'videoConcat nhận nhiều VIDEO ở cổng videos, không tự tạo AUDIO.',
        'audioInput không có executor; không hứa sản xuất soundtrack qua node chưa hỗ trợ.',
        '4K upscale có thể cần tài khoản Ultra; không giả định entitlement.',
        'Cấu hình duration/model phải đúng registry; Omni hiện có 3–15 giây ở các mode được hỗ trợ.',
        'Nguồn imageInput/videoInput cần mediaId thực của đúng dự án.',
      ],
    };
  }

  private async toolBuildWorkflow(args: {
    mode?: 'reconcile' | 'append' | 'replace';
    nodes?: Array<{alias: string; kind: string; title?: string; config?: Record<string, unknown>; x?: number; y?: number}>;
    edges?: Array<{source: string; sourceHandle: string; target: string; targetHandle: string}>;
  }, expectedPlanEvidence?:string, productionDescriptor?:ProductionDescriptor, signal?:AbortSignal): Promise<any> {
    if(this.getActiveProjectId()!==this.initialProjectId)return {success:false,error:'PROJECT_CHANGED'};
    if(this.ctx.getRunStatus?.()==='running'||this.ctx.getNodes().some(n=>n.data.status==='running'||n.data.status==='queued'))return {success:false,error:'WORKFLOW_RUNTIME_BUSY'};
    const inputNodes = args?.nodes;
    const inputEdges = args?.edges;
    if (!Array.isArray(inputNodes) || !inputNodes.length || inputNodes.length > 100
      || !Array.isArray(inputEdges) || inputEdges.length > 300) {
      return { success: false, error:'INVALID_WORKFLOW_SIZE', message: 'Kế hoạch phải có 1–100 node và 0–300 dây nối.' };
    }
    if(args.mode!==undefined&&args.mode!=='reconcile'&&args.mode!=='append'&&args.mode!=='replace')return {success:false,error:'INVALID_BUILD_MODE'};
    const definitions=validateWorkflowDefinitions(inputNodes,inputEdges);
    if(definitions.length)return {success:false,validated:false,error:'INVALID_WORKFLOW_DEFINITION',errors:definitions,message:'Kế hoạch có node/edge không hợp lệ; canvas được giữ nguyên.'};
    const mode = args.mode ?? 'reconcile';
    const previousNodes = this.ctx.getNodes();
    const previousEdges = this.ctx.getEdges();
    const originalIdentity=this.graphIdentity();
    const originalEvidence=this.planEvidenceIdentity();
    const aliases = new Map<string, string>();
    const existingIds = new Set(previousNodes.map(n => n.id));
    let next = this.nextNodeIdCounter;
    const planned: FlowNode[] = [];
    const runnable = new Set(palette.filter(p => runtimeCapabilityMatrix.some(row =>
      row.kind === p.kind && row.executor && !p.paletteDisabled)).map(p => p.kind));

    for (let i=0; i<inputNodes.length; i++) {
      const entry=inputNodes[i];
      if (!entry || typeof entry.alias !== 'string' || !/^[a-zA-Z][\w-]{0,63}$/.test(entry.alias)
        || aliases.has(entry.alias)) {
        return { success:false, error:'INVALID_NODE_ALIAS', message:'Alias node trùng hoặc không hợp lệ ở vị trí '+(i+1) };
      }
      if (!runnable.has(entry.kind)) return {
        success:false, error:'UNSUPPORTED_NODE_KIND', message:'Node '+String(entry.kind)+' chưa có executor hoạt động hoặc đã ẩn. Hãy chọn node từ get_available_nodes.',
      };
      if (entry.config && (typeof entry.config !== 'object' || Array.isArray(entry.config))) {
        return { success:false,error:'INVALID_NODE_CONFIG',message:'config phải là object ở '+entry.alias };
      }
      const config:Record<string,string>={};
      for(const [key,value] of Object.entries(entry.config || {})) {
        if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
          return { success:false,error:'INVALID_CONFIG_VALUE',message:'config.'+key+' không phải giá trị đơn giản ở '+entry.alias };
        }
        config[key]=String(value);
      }
      let id=String(next++);
      while(existingIds.has(id) || aliasesHasId(aliases,id)) id=String(next++);
      aliases.set(entry.alias,id);
      const x=typeof entry.x==='number' && Number.isFinite(entry.x) ? entry.x : 80+(i%4)*360;
      const y=typeof entry.y==='number' && Number.isFinite(entry.y) ? entry.y : 120+Math.floor(i/4)*280;
      const newNode=node(id,entry.kind,x,y,{title:entry.title?.slice(0,120)||paletteSpecForKind(entry.kind)?.title,config,createdBy:'ai'});
      planned.push(newNode);
    }
    let newEdges:FlowEdge[]=[];
    const edgeKeys=new Set<string>();
    for(const edge of inputEdges) {
      const existingSource=mode!=='replace'&&edge.source.startsWith('existing:')?previousNodes.find(n=>n.id===edge.source.slice(9)):undefined;
      const src=aliases.get(edge.source)??existingSource?.id;
      const dst=aliases.get(edge.target);
      if(!src || !dst) return {success:false,error:'UNKNOWN_EDGE_ALIAS',message:'Dây nối tham chiếu alias không tồn tại: '+edge.source+' → '+edge.target};
      const sourceKind=(existingSource??planned.find(n=>n.id===src))!.data.kind;
      const targetKind=planned.find(n=>n.id===dst)!.data.kind;
      const output=nodePortCatalog[sourceKind]?.outputs.find(p=>p.id===edge.sourceHandle && p.connectable!==false);
      const input=nodePortCatalog[targetKind]?.inputs.find(p=>p.id===edge.targetHandle && p.connectable!==false);
      if(!output || !input || !portTypesCompatible(output.type,input.type)) {
        return {success:false,error:'INVALID_EDGE_PORT',message:'Cổng nối không hợp lệ: '+edge.source+'.'+edge.sourceHandle+' → '+edge.target+'.'+edge.targetHandle};
      }
      const key=src+':'+edge.sourceHandle+'>'+dst+':'+edge.targetHandle;
      if(edgeKeys.has(key)) return {success:false,error:'DUPLICATE_EDGE',message:'Dây nối trùng: '+key};
      edgeKeys.add(key);
      newEdges.push({ id:'e_'+key.replace(/[^a-zA-Z0-9]/g,'_'),source:src,
        sourceHandle:edge.sourceHandle,target:dst,targetHandle:edge.targetHandle,type:'default' });
    }
    // Compiled plans already contain their complete reference bindings. Legacy
    // manual batches may recover uniquely named anchors, before validation.
    const referenceRepair=expectedPlanEvidence===undefined?autoWireReferenceInputs({existingNodes:mode!=='replace'?previousNodes:[],existingEdges:mode!=='replace'?previousEdges:[],newNodes:planned,newEdges,projectId:this.getActiveProjectId()??''}):{edges:newEdges,repairs:[],issues:[]};
    newEdges=referenceRepair.edges;
    if(newEdges.length>300)return {success:false,error:'WORKFLOW_EDGE_LIMIT'};
    const initialSpecs=planned.map(n=>({id:n.id,kind:n.data.kind,config:deriveRegistryConfig(n.data.kind,n.data.config||{}),inputs:nodePortCatalog[n.data.kind]?.inputs||[],outputs:nodePortCatalog[n.data.kind]?.outputs||[]}));
    const initialErrors=[...validateNewRequiredInputs(initialSpecs,newEdges),...referenceRepair.issues];
    if(initialErrors.length)return {success:false,validated:false,error:'WORKFLOW_VALIDATION_FAILED',errors:initialErrors,warnings:[]};
    let candidateNodes=mode==='replace'?planned:[...previousNodes,...planned];
    let candidateEdges=mode==='replace'?newEdges:[...previousEdges,...newEdges];
    let reconciliation: {added:number;removed:string[];reused:string[];updated:string[];edgeAdds:number;edgeRemoves:string[]}|undefined;
    if(mode==='reconcile'){
      const projectId=this.getActiveProjectId()??'preview-project';
      const snapshot:WorkflowSnapshot={projectId,revision:0,nodes:previousNodes,edges:previousEdges};
      // Only explicitly AI-owned nodes can be removed automatically. Legacy nodes may
      // participate as exact reuse candidates but remain protected from implicit deletion.
      const ownedIds=new Set(previousNodes.filter(n=>n.data.createdBy==='ai'&&!n.data.locked&&!n.data.pinned).map(n=>n.id));
      const externalIds=new Set(newEdges.filter(e=>existingIds.has(e.source)).map(e=>e.source));
      let grow=true;
      while(grow){grow=false;for(const e of previousEdges)if(externalIds.has(e.target)&&!externalIds.has(e.source)){externalIds.add(e.source);grow=true;}}
      const externalNodes=previousNodes.filter(n=>externalIds.has(n.id));
      const externalEdges=previousEdges.filter(e=>externalIds.has(e.source)&&externalIds.has(e.target));
      try{
        const engine=new WorkflowReconciler({preserveNodesWithMedia:true});
        const delta=engine.reconcileIntent(snapshot,{mode:'update',nodes:[...externalNodes,...planned],edges:[...externalEdges,...newEdges],managedNodeIds:previousNodes.map(n=>n.id),prune:false});
        const staged=engine.applyDeltaWithRollback(snapshot,delta);
        // Never silently discard a user/legacy node or a previous rendered branch.
        // Restore obsolete branches before scoped reachability GC; old output roots are
        // retained when they still consume protected media or belong to the user.
        const retained=new Set(staged.nodes.map(n=>n.id));
        const removed=previousNodes.filter(n=>!retained.has(n.id));
        for(const n of removed){staged.nodes.push(n);retained.add(n.id);}
        const edgeIds=new Set(staged.edges.map(e=>e.id));
        const deletedIds=new Set(removed.map(n=>n.id));
        for(const e of previousEdges)if(!edgeIds.has(e.id)&&(deletedIds.has(e.source)||deletedIds.has(e.target))){staged.edges.push(e);edgeIds.add(e.id);}
        const liveOutputIds=planned.filter(n=>['preview','download'].includes(n.data.kind)).map(n=>delta.nodeIdMap[n.id]??n.id);
        const protectedOldOutputs=previousNodes.filter(n=>['preview','download'].includes(n.data.kind)&&!ownedIds.has(n.id)).map(n=>n.id);
        const gc=new WorkflowReconciler({preserveNodesWithMedia:true,managedNodeIds:[...ownedIds,...planned.map(n=>delta.nodeIdMap[n.id]??n.id).filter(id=>!existingIds.has(id))],sinkNodeIds:[...new Set([...liveOutputIds,...protectedOldOutputs])]});
        const cleaned=liveOutputIds.length?gc.pruneOrphanNodes(staged).cleanedGraph:staged;
        candidateNodes=cleaned.nodes;candidateEdges=cleaned.edges;
        const finalIds=new Set(candidateNodes.map(n=>n.id));
        for(const [alias,id] of aliases){const mapped=delta.nodeIdMap[id]??id;if(!finalIds.has(mapped))throw Error('PLANNED_NODE_PRUNED:'+alias);aliases.set(alias,mapped);}
        reconciliation={added:candidateNodes.filter(n=>!existingIds.has(n.id)).length,removed:previousNodes.filter(n=>!finalIds.has(n.id)).map(n=>n.id),reused:delta.reusedNodeIds.filter(id=>finalIds.has(id)),updated:delta.nodesToUpdate.map(n=>n.id),edgeAdds:candidateEdges.filter(e=>!previousEdges.some(o=>o.id===e.id)).length,edgeRemoves:previousEdges.filter(e=>!candidateEdges.some(o=>o.id===e.id)).map(e=>e.id)};
      }catch(e){return {success:false,validated:false,error:'WORKFLOW_RECONCILIATION_FAILED',message:e instanceof Error?e.message:String(e)};}
    }
    const nodeSpecs=candidateNodes.map(n=>({
      id:n.id,kind:n.data.kind,config:deriveRegistryConfig(n.data.kind,n.data.config||{}),
      inputs:nodePortCatalog[n.data.kind]?.inputs||[],outputs:nodePortCatalog[n.data.kind]?.outputs||[],
    }));
    const inputErrors=validateNewRequiredInputs(nodeSpecs.filter(n=>[...aliases.values()].includes(n.id)),candidateEdges);
    const report=validateGraph(nodeSpecs,candidateEdges,{
      activeProject:this.ctx.getActiveProject()||{projectId:'preview-project'},
      supportedKinds:new Set(runtimeCapabilityMatrix.filter(row=>row.executor).map(row=>row.kind)),
      modelResolver:registryModelResolver,
    });
    inputErrors.push(...referenceRepair.issues);
    if(inputErrors.length){
      for(const issue of inputErrors)if(!report.errors.some(e=>e.code===issue.code&&e.nodeIds.includes(issue.nodeIds[0])&&e.message===issue.message))report.errors.push(issue);
      report.valid=false;
    }
    if(!report.valid) return {
      success:false, validated:false, error:'WORKFLOW_VALIDATION_FAILED',
      errors:report.errors.map(e=>({code:e.code,message:e.message,nodeIds:e.nodeIds})),
      warnings:report.warnings, message:'Kế hoạch chưa hợp lệ, canvas được giữ nguyên.',
    };
    if((mode==='replace' && (previousNodes.length || previousEdges.length)) || (reconciliation?.removed.length??0)>0) {
      if(!this.ctx.onRequestApproval) return {success:false,requiresApproval:true,message:'Cần xác nhận trước khi thay thế workflow.'};
      const approved=await this.ctx.onRequestApproval({
        id:'build_'+Date.now(),kind:'destructive',title:mode==='replace'?'Thay thế workflow hiện tại?':'Dọn nhánh workflow AI không còn sử dụng?',
        summary:mode==='replace'?'Thay '+previousNodes.length+' node và '+previousEdges.length+' đường nối bằng kế hoạch '+planned.length+' node và '+newEdges.length+' dây nối đã xác minh.':'Loại bỏ node AI không còn cần: '+reconciliation?.removed.join(', ')+'. Giữ media hiện có.',
        scenes:[],nodeCount:previousNodes.length,edgeCount:previousEdges.length,
        graphSnapshot:{nodes:previousNodes,edges:previousEdges},
      });
      if(!approved) return {success:false,cancelled:true,message:'Đã giữ nguyên canvas.'};
      const latestNodes=this.ctx.getNodes();
      const latestEdges=this.ctx.getEdges();
      if(this.graphIdentity()!==originalIdentity || latestNodes.length!==previousNodes.length || latestEdges.length!==previousEdges.length
        || latestNodes.some((node,i)=>node.id!==previousNodes[i]?.id)
        || latestEdges.some((edge,i)=>edge.id!==previousEdges[i]?.id)) {
        return {success:false,reason:'STALE_GRAPH',
          message:'Canvas đã thay đổi khi chờ xác nhận; không ghi đè dữ liệu mới. Hãy kiểm tra lại workflow.'};
      }
    }
    if(signal?.aborted)return {success:false,error:'AGENT_ABORTED'};
    if(this.ctx.getRunStatus?.()==='running'||this.ctx.getNodes().some(n=>n.data.status==='running'||n.data.status==='queued'))return {success:false,error:'WORKFLOW_RUNTIME_BUSY'};
    if(this.getActiveProjectId()!==this.initialProjectId||this.graphIdentity()!==originalIdentity||this.planEvidenceIdentity()!==originalEvidence)return {success:false,error:'STALE_GRAPH',message:'Canvas changed before commit; replan.'};
    if(expectedPlanEvidence!==undefined&&expectedPlanEvidence!==this.planEvidenceIdentity())
      return {success:false,reason:'STALE_PLAN_EVIDENCE',message:'Media or graph changed before commit; replan.'};
    this.ctx.onBeforeGraphMutation?.('build_workflow');
    if(this.ctx.commitGraph){
      if(!this.ctx.commitGraph(candidateNodes,candidateEdges))return {success:false,error:'WORKFLOW_COMMIT_REJECTED',message:'Canvas owner changed before commit.'};
    }else{
      this.ctx.setNodes(()=>candidateNodes);
      this.ctx.setEdges(()=>candidateEdges);
    }
    this.nextNodeIdCounter=next;
    let productionMemory:unknown=undefined;
    if(productionDescriptor){
      try {
        const projectId=this.getActiveProjectId();
        if(!projectId||projectId!==this.initialProjectId)throw Error('PROJECT_CHANGED');
        productionMemory={saved:true,...saveProductionCheckpoint(projectId,productionDescriptor,Object.fromEntries(aliases),candidateNodes,candidateEdges)};
      } catch(error) {
        // Graph already committed. A storage failure must never make AI build it twice.
        productionMemory={saved:false,warning:'Workflow built; production checkpoint not saved: '+(error instanceof Error?error.message:'storage unavailable')};
      }
    }
    return {success:true,changed:true,validated:true,mode,productionMemory,
      addedNodes:reconciliation?.added??planned.length,addedEdges:reconciliation?.edgeAdds??newEdges.length,reconciliation,autoWiredRefCount:referenceRepair.repairs.length,referenceRepairs:referenceRepair.repairs,
      aliases:Object.fromEntries(aliases),warnings:report.warnings,
      message:'Đã dựng và xác minh toàn bộ workflow; chưa kích hoạt render.'};
  }

  private toolGetCurrentGraph(): any {
    const nodes = this.ctx.getNodes().map((n) => ({
      id: n.id,
      kind: n.data.kind,
      title: n.data.title,
      position: n.position,
      config: n.data.config,
      status: n.data.status,
    }));
    const edges = this.ctx.getEdges().map((e) => ({
      id: e.id,
      source: e.source,
      sourceHandle: e.sourceHandle,
      target: e.target,
      targetHandle: e.targetHandle,
    }));
    return {
      nodeCount: nodes.length,
      edgeCount: edges.length,
      nodes,
      edges,
    };
  }

  private toolAddNode(args: {
    kind: string;
    title?: string;
    x?: number;
    y?: number;
    config?: Record<string, string>;
  }): any {
    const kind = args.kind;
    const spec = paletteSpecForKind(kind);
    if (!spec) {
      throw new Error(`Loại node "${kind}" không tồn tại trong hệ thống.`);
    }

    const currentNodes = this.ctx.getNodes();
    const id = String(this.nextNodeIdCounter++);

    let x = args.x;
    let y = args.y;
    if (x === undefined || y === undefined) {
      // Tự động tính toán vị trí nối tiếp
      const count = currentNodes.length;
      x = 80 + (count % 4) * 320;
      y = 120 + Math.floor(count / 4) * 260;
    }

    const extra: Partial<FlowNodeData> = {};
    if (args.title) extra.title = args.title;
    if (args.config) extra.config = args.config;

    const newNode = node(id, kind, x, y, extra);
    this.ctx.onBeforeGraphMutation?.('add_node');
    this.ctx.setNodes((prev) => [...prev, newNode]);

    return {
      success: true,
      node: {
        id: newNode.id,
        kind: newNode.data.kind,
        title: newNode.data.title,
        position: newNode.position,
        config: newNode.data.config,
      },
    };
  }

  private toolUpdateNodeConfig(args: {
    nodeId: string;
    title?: string;
    expectedPrompt?: string;
    config: Record<string, string>;
  }): any {
    const currentNodes = this.ctx.getNodes();
    const target = currentNodes.find((n) => n.id === args.nodeId);
    if (!target) {
      throw new Error(`Không tìm thấy node có ID "${args.nodeId}".`);
    }

    if (args.expectedPrompt !== undefined && target.data.config.prompt !== args.expectedPrompt) {
      return { success:false, error:'STALE_NODE_PROMPT',
        message:'Prompt của node đã thay đổi; không ghi đè bằng đề xuất QC cũ.' };
    }
    if (args.expectedPrompt !== undefined && typeof args.config?.prompt === 'string') {
      const styleError=rejectQcStyleDrift(args.expectedPrompt,args.config.prompt);
      if (styleError) return { success:false,error:styleError,
        message:'Đề xuất QC làm thay đổi phong cách hình ảnh gốc. Giữ style cũ và chỉ sửa lỗi được quan sát.' };
    }

    const updatedConfig = deriveRegistryConfig(target.data.kind, {
      ...target.data.config,
      ...args.config,
    });
    const configChanged = JSON.stringify(target.data.config) !== JSON.stringify(updatedConfig);
    const affected = configChanged
      ? collectDownstreamNodeIds([args.nodeId], this.ctx.getEdges())
      : new Set<string>();

    this.ctx.onBeforeGraphMutation?.('update_node_config');
    this.ctx.setNodes((prev) => {
      const patched = prev.map((n) => {
        if (n.id !== args.nodeId) return n;
        return {
          ...n,
          data: {
            ...n.data,
            title: args.title || n.data.title,
            config: updatedConfig,
          },
        };
      });
      // Semantic edits invalidate the edited node and EVERY downstream node,
      // including stale media/receipts. A green node cannot represent a new
      // prompt while still showing its predecessor's provider video ID.
      return configChanged ? resetRuntimeStateForNodes(patched, affected) : patched;
    });

    return {
      success: true,
      nodeId: args.nodeId,
      updatedConfig,
      invalidatedNodeIds: [...affected],
      mediaState: configChanged ? 'invalidated_pending_new_render' : 'unchanged',
    };
  }

  private toolConnectNodes(args: {
    sourceNodeId: string;
    sourceHandle: string;
    targetNodeId: string;
    targetHandle: string;
  }): any {
    const nodes = this.ctx.getNodes();
    const sourceNode = nodes.find((n) => n.id === args.sourceNodeId);
    const targetNode = nodes.find((n) => n.id === args.targetNodeId);

    if (!sourceNode) throw new Error(`Node nguồn ID "${args.sourceNodeId}" không tồn tại.`);
    if (!targetNode) throw new Error(`Node đích ID "${args.targetNodeId}" không tồn tại.`);

    const sourceSpec = nodePortCatalog[sourceNode.data.kind];
    const targetSpec = nodePortCatalog[targetNode.data.kind];

    if (!sourceSpec) throw new Error(`Không tìm thấy cấu hình cổng cho loại node "${sourceNode.data.kind}".`);
    if (!targetSpec) throw new Error(`Không tìm thấy cấu hình cổng cho loại node "${targetNode.data.kind}".`);

    const sourcePort = sourceSpec.outputs.find((p) => p.id === args.sourceHandle);
    const targetPort = targetSpec.inputs.find((p) => p.id === args.targetHandle);

    if (!sourcePort) {
      throw new Error(`Cổng ra "${args.sourceHandle}" không có trên node "${sourceNode.data.title}" (${sourceNode.data.kind}). Các cổng ra hợp lệ: ${sourceSpec.outputs.map((p) => p.id).join(', ')}`);
    }
    if (!targetPort) {
      throw new Error(`Cổng vào "${args.targetHandle}" không có trên node "${targetNode.data.title}" (${targetNode.data.kind}). Các cổng vào hợp lệ: ${targetSpec.inputs.map((p) => p.id).join(', ')}`);
    }

    if (!portTypesCompatible(sourcePort.type, targetPort.type)) {
      throw new Error(`Không tương thích kiểu dữ liệu: Cổng ra "${args.sourceHandle}" (${sourcePort.type}) không thể nối vào cổng vào "${args.targetHandle}" (${targetPort.type}).`);
    }

    const strokeColor =
      sourcePort.type === 'PROMPT'
        ? '#9a52f8'
        : sourcePort.type === 'IMAGE'
        ? '#4e9fff'
        : sourcePort.type === 'VIDEO'
        ? '#3ad39c'
        : '#888888';

    const edgeId = `e_${args.sourceNodeId}_${args.sourceHandle}__${args.targetNodeId}_${args.targetHandle}`;

    const newEdge: FlowEdge = {
      id: edgeId,
      source: args.sourceNodeId,
      sourceHandle: args.sourceHandle,
      target: args.targetNodeId,
      targetHandle: args.targetHandle,
      type: 'default',
      animated: false,
      style: { stroke: strokeColor },
    };

    this.ctx.onBeforeGraphMutation?.('connect_nodes');
    this.ctx.setEdges((prev) => {
      const filtered = prev.filter((e) => e.id !== edgeId);
      return [...filtered, newEdge];
    });

    return {
      success: true,
      edge: newEdge,
    };
  }

  private toolDisconnectEdge(args: { edgeId: string }): any {
    this.ctx.onBeforeGraphMutation?.('disconnect_edge');
    this.ctx.setEdges((prev) => prev.filter((e) => e.id !== args.edgeId));
    return { success: true, removedEdgeId: args.edgeId };
  }

  private toolRemoveNode(args: { nodeId: string }): any {
    this.ctx.onBeforeGraphMutation?.('remove_node');
    this.ctx.setNodes((prev) => prev.filter((n) => n.id !== args.nodeId));
    this.ctx.setEdges((prev) => prev.filter((e) => e.source !== args.nodeId && e.target !== args.nodeId));
    return { success: true, removedNodeId: args.nodeId };
  }

  private async toolClearCanvas(): Promise<any> {
    const nodes = this.ctx.getNodes();
    const edges = this.ctx.getEdges();

    if (nodes.length === 0 && edges.length === 0) {
      return {
        success: true,
        changed: false,
        message: 'Canvas đã trống, không có gì cần xóa.',
        removedNodeCount: 0,
        removedEdgeCount: 0,
      };
    }

    if (!this.ctx.onRequestApproval) {
      return {
        success: false,
        requiresApproval: true,
        message: 'Cần người dùng xác nhận trước khi làm trống canvas.',
      };
    }

    const approved = await this.ctx.onRequestApproval({
      id: `mutation_${Date.now()}`,
      kind: 'destructive',
      title: 'Làm trống canvas?',
      summary: `Thao tác này sẽ xóa ${nodes.length} node và ${edges.length} đường nối khỏi canvas hiện tại. Bạn vẫn có thể hoàn tác sau khi xác nhận.`,
      scenes: [],
      nodeCount: nodes.length,
      edgeCount: edges.length,
      graphSnapshot: { nodes, edges },
    });

    if (!approved) {
      return {
        success: false,
        cancelled: true,
        message: 'Đã giữ nguyên canvas theo yêu cầu của người dùng.',
        removedNodeCount: 0,
        removedEdgeCount: 0,
      };
    }

    this.ctx.onBeforeGraphMutation?.('clear_canvas');
    this.ctx.setNodes(() => []);
    this.ctx.setEdges(() => []);
    this.nextNodeIdCounter = 1;
    return {
      success: true,
      changed: true,
      message: 'Canvas đã được làm trống.',
      removedNodeCount: nodes.length,
      removedEdgeCount: edges.length,
    };
  }

  private toolAutoLayout(strategy: string = 'pipeline'): any {
    const nodes = this.ctx.getNodes();
    const edges = this.ctx.getEdges();

    // Sắp xếp phân tầng theo Topological Sort đơn giản
    const inDegree: Record<string, number> = {};
    const adj: Record<string, string[]> = {};
    for (const n of nodes) {
      inDegree[n.id] = 0;
      adj[n.id] = [];
    }
    for (const e of edges) {
      if (adj[e.source]) adj[e.source].push(e.target);
      if (inDegree[e.target] !== undefined) inDegree[e.target]++;
    }

    const layers: string[][] = [];
    let currentLayer = nodes.filter((n) => inDegree[n.id] === 0).map((n) => n.id);
    const visited = new Set<string>();

    while (currentLayer.length > 0) {
      layers.push(currentLayer);
      currentLayer.forEach((id) => visited.add(id));
      const nextLayer: string[] = [];
      for (const id of currentLayer) {
        for (const neighbor of adj[id] || []) {
          inDegree[neighbor]--;
          if (inDegree[neighbor] === 0 && !visited.has(neighbor)) {
            nextLayer.push(neighbor);
          }
        }
      }
      currentLayer = nextLayer;
    }

    // Các node mồ côi hoặc trong chu trình nếu còn sót
    const remaining = nodes.filter((n) => !visited.has(n.id)).map((n) => n.id);
    if (remaining.length > 0) {
      layers.push(remaining);
    }

    const positions: Record<string, { x: number; y: number }> = {};
    const X_GAP = 360;
    const Y_GAP = 280;
    const START_X = 80;
    const START_Y = 120;

    layers.forEach((layerNodeIds, layerIdx) => {
      layerNodeIds.forEach((nodeId, nodeIdxInLayer) => {
        const x = START_X + layerIdx * X_GAP;
        const y = START_Y + nodeIdxInLayer * Y_GAP;
        positions[nodeId] = { x, y };
      });
    });

    this.ctx.onBeforeGraphMutation?.('auto_layout');
    this.ctx.setNodes((prev) =>
      prev.map((n) => {
        const p = positions[n.id];
        return p ? { ...n, position: p } : n;
      })
    );

    return {
      success: true,
      strategy,
      layersCount: layers.length,
      nodePositions: positions,
    };
  }

  private toolValidateGraph(): ValidationReport {
    const nodes = this.ctx.getNodes();
    const edges = this.ctx.getEdges();
    const activeProject = this.ctx.getActiveProject();

    const nodeSpecs: NodeSpecForValidation[] = nodes.map((n) => {
      const portSpec = nodePortCatalog[n.data.kind] || { inputs: [], outputs: [] };
      const canonicalConfig = deriveRegistryConfig(n.data.kind, n.data.config || {});
      return {
        id: n.id,
        kind: n.data.kind,
        inputs: portSpec.inputs,
        outputs: portSpec.outputs,
        config: canonicalConfig,
      };
    });

    return validateGraph(nodeSpecs, edges, {
      activeProject: activeProject || { projectId: 'preview-project' },
      modelResolver: registryModelResolver,
    });
  }

  private renderPreflight(mode:'continue'|'restart'): {success:false;error:string;message:string;nodeIds?:string[]}|undefined {
    const projectId=this.getActiveProjectId();
    if(!projectId||projectId!==this.initialProjectId)
      return {success:false,error:'PROJECT_REQUIRED_OR_CHANGED',message:'Project changed; reopen the director for the active project.'};
    const nodes=this.ctx.getNodes();
    if(this.renderDispatchInFlight||this.ctx.getRunStatus?.()==='running'||nodes.some(n=>n.data.status==='running'||n.data.status==='queued'))
      return {success:false,error:'RUN_ALREADY_ACTIVE',message:'A runtime execution is already running or queued; inspect it first.'};
    if(mode==='continue'){
      const safety=evaluateContinueSafety(projectId,nodes,this.ctx.getEdges());
      if(!safety.allowed) return {success:false,error:safety.reason||'CONTINUE_PLAN_BLOCKED',
        nodeIds:[...new Set([...safety.successfulPaidAtRisk,...safety.runtime.blocked])],
        message:'Continue blocked: successful media or graph evidence cannot be reused safely. Inspect get_production_state; reconcile receipts or explicitly request restart with separate approval.'};
    }
    return undefined;
  }

  private async toolRequestRenderApproval(args: {
    title: string;
    summary: string;
    scenes: SceneSummary[];
    estimatedCredits?: string;
    mode?: 'continue' | 'restart';
  }): Promise<any> {
    this.approvedRender = null;
    const mode = args.mode === 'restart' ? 'restart' : 'continue';
    const safety=this.renderPreflight(mode);
    if(safety)return {...safety,approvalCompleted:false,approved:false};
    const graphAtRequest = this.planEvidenceIdentity();
    const nodes = this.ctx.getNodes();
    const edges = this.ctx.getEdges();

    const approvalRequest: AgentApprovalRequest = {
      id: `apr_${Date.now()}`,
      kind: 'render',
      title: args.title,
      summary: args.summary + (mode === 'restart'
        ? ' | Chạy lại từ đầu: các bước đã hoàn thành có thể được tạo lại và tiêu thêm credit.'
        : ' | Chạy tiếp: ưu tiên tái sử dụng kết quả đã hoàn thành.'),
      scenes: args.scenes,
      nodeCount: nodes.length,
      edgeCount: edges.length,
      estimatedCredits: args.estimatedCredits || 'Chưa xác định — chi phí phụ thuộc model, thời lượng và độ phân giải.',
      graphSnapshot: { nodes, edges },
    };

    const isApproved = await this.ctx.onRequestApproval(approvalRequest);
    const graphUnchanged = graphAtRequest === this.planEvidenceIdentity() && !this.renderPreflight(mode);
    if (isApproved && graphUnchanged) this.approvedRender = { graph: graphAtRequest, mode };
    return {
      approvalCompleted: true,
      approved: isApproved && graphUnchanged,
      mode,
      message: !graphUnchanged
        ? 'Canvas hoặc project đã thay đổi trong lúc duyệt; phải kiểm tra và duyệt lại.'
        : isApproved
          ? 'Phê duyệt một lần được ghi nhận cho đúng workflow và chế độ chạy.'
          : 'Người dùng đã từ chối render.',
    };
  }

  private async toolTriggerRender(args?: { mode?: 'continue' | 'restart' }): Promise<any> {
    const mode = args?.mode === 'restart' ? 'restart' : 'continue';
    const identity = this.planEvidenceIdentity();
    if (this.renderDispatchInFlight) {
      return { success: false, message: 'Đã có yêu cầu render đang được gửi.' };
    }
    if (!this.approvedRender || this.approvedRender.graph !== identity || this.approvedRender.mode !== mode) {
      return { success: false, requiresApproval: true,
        message: 'Render cần được phê duyệt riêng cho đúng project, workflow và chế độ chạy.' };
    }
    // Consume BEFORE dispatch so retries or repeated tool calls cannot reuse approval.
    this.approvedRender = null;
    const safety=this.renderPreflight(mode);
    if(safety)return safety;
    const report = this.toolValidateGraph();
    if (!report.valid) {
      return { success: false, message: 'Không thể render: workflow chưa hợp lệ.',
        errors: report.errors };
    }
    if (!this.ctx.onRunWorkflow) {
      return { success: false, message: 'Chưa kết nối bộ điều khiển render.' };
    }
    this.renderDispatchInFlight = true;
    try {
      await this.ctx.onRunWorkflow(mode);
    } finally {
      this.renderDispatchInFlight = false;
    }
    return { success: true, mode,
      message: 'Đã gửi lệnh render tới runtime; chưa xác nhận video đầu ra hoàn thành.',
      status: this.ctx.getRunStatus?.() ?? 'submitted' };
  }

  private toolGetRunStatus(): any {
    const status = this.ctx.getRunStatus?.() || 'idle';
    const feedback = this.ctx.getRunFeedback?.() || '';
    const nodes = this.ctx.getNodes();
    const stats = {
      total: nodes.length,
      idle: nodes.filter((n) => !n.data.status || n.data.status === 'idle').length,
      running: nodes.filter((n) => n.data.status === 'running').length,
      success: nodes.filter((n) => n.data.status === 'success').length,
      error: nodes.filter((n) => n.data.status === 'failed').length,
    };
    return {
      status,
      feedback,
      stats,
    };
  }

  private toolCancelRender(): any {
    if (this.ctx.onCancelRun) {
      this.ctx.onCancelRun();
      return { success: true, message: 'Đã gửi lệnh hủy tiến trình render tới Google Flow.' };
    }
    return { success: false, message: 'Bộ hủy render chưa được kết nối.' };
  }
}
