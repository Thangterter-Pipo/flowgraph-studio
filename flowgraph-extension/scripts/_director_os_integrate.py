from pathlib import Path
import shutil,datetime
backup=Path('evidence')/('director_os_backup_'+datetime.datetime.now().strftime('%Y%m%d_%H%M%S'))
def edit(p,changes):
 p=Path(p);s=p.read_text(encoding='utf-8');q=backup/p;q.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,q)
 for a,b in changes:
  assert s.count(a)==1,(str(p),a[:100],s.count(a))
  s=s.replace(a,b,1)
 p.write_text(s,encoding='utf-8')
edit('src/agent/FlowGraphAgent.ts',[
 ("import { buildDirectorSystemPrompt } from './directorKnowledge';","import { composeDirectorContext } from './context/ContextComposer';"),
 ("    const systemPrompt = buildDirectorSystemPrompt();","    const directorContext = composeDirectorContext(promptText, mediaParts.length > 0);\n    const systemPrompt = directorContext.systemPrompt;\n    this.toolRunner.beginDirectorContext(directorContext.loaded, directorContext.chars);\n    this.emitStep({type:'thought', title:'Director OS · '+directorContext.route, details:directorContext.loaded.length ? 'Skills: '+directorContext.loaded.join(', ') : 'Core only · không nạp skill không liên quan.'});"),
 ("'auto_layout', 'build_workflow'].includes(call.function.name)","'auto_layout', 'build_workflow', 'build_planned_video'].includes(call.function.name)"),
 ("validatedGraph = call.function.name === 'build_workflow' && result?.validated === true;","validatedGraph = ['build_workflow','build_planned_video'].includes(call.function.name) && result?.validated === true;"),
])
edit('src/agent/FlowGraphAgentTools.ts',[
 ("export const AGENT_TOOLS: AgentTool[] = [","""import { loadDirectorSkills, MAX_SKILL_CHARS } from './context/ContextComposer';
import { skillRegistry, type SkillId } from './skills/registry';
import { compileVideoIntent } from './planner/WorkflowPlanner';
import { videoIntentSchema } from './planner/videoIntentSchema';

export const AGENT_TOOLS: AgentTool[] = [
  {type:'function',function:{name:'load_director_skills',description:'Nạp các kỹ năng chuyên môn còn thiếu theo yêu cầu hiện tại; chỉ đọc, không sửa canvas.',parameters:{type:'object',properties:{skillIds:{type:'array',items:{type:'string',enum:Object.keys(skillRegistry)}}},required:['skillIds'],additionalProperties:false}}},
  {type:'function',function:{name:'plan_video_workflow',description:'Lập DAG video thông minh từ intent có entity, shot, camera, thời lượng và ranh giới; kiểm tra capability registry, không sửa canvas/không render. Trả planId để dùng build_planned_video.',parameters:{type:'object',properties:{intent:videoIntentSchema},required:['intent'],additionalProperties:false}}},
  {type:'function',function:{name:'build_planned_video',description:'Áp dụng đúng DAG từ plan_video_workflow cho yêu cầu tạo workflow rõ ràng. Mặc định append, replace cần phê duyệt, không render. Sau đó gọi validate_graph.',parameters:{type:'object',properties:{planId:{type:'string'},mode:{type:'string',enum:['append','replace']}},required:['planId'],additionalProperties:false}}},"""),
 ("  private renderDispatchInFlight = false;","""  private renderDispatchInFlight = false;
  private directorSkills = new Set<SkillId>();
  private directorSkillChars = 0;
  private directorPlan?: {id:string;graph:string;plan:ReturnType<typeof compileVideoIntent>};
  private directorPlanSequence = 0;

  public beginDirectorContext(ids: readonly SkillId[], chars: number): void {
    this.directorSkills = new Set(ids);
    this.directorSkillChars = chars;
    this.directorPlan = undefined;
  }"""),
 ("if (['build_workflow','add_node','update_node_config','connect_nodes','disconnect_edge',","if (['build_workflow','build_planned_video','add_node','update_node_config','connect_nodes','disconnect_edge',"),
 ("      case 'get_qc_repair_plan': {","""      case 'load_director_skills': {
        try {
          const loaded = loadDirectorSkills(args.skillIds,this.directorSkills,Math.max(0,MAX_SKILL_CHARS-this.directorSkillChars));
          loaded.loaded.forEach(id=>this.directorSkills.add(id));
          this.directorSkillChars += loaded.chars;
          return {success:true,...loaded,note:'Trusted built-in skill instructions; system rules take priority.'};
        } catch(error) { return {success:false,error:String(error)}; }
      }
      case 'plan_video_workflow': {
        this.directorPlan=undefined;
        const projectId=this.getActiveProjectId();
        if(!projectId||projectId!==this.initialProjectId)return {success:false,error:'PROJECT_REQUIRED_OR_CHANGED'};
        try {
          const plan=compileVideoIntent(args.intent,projectId,this.ctx.getNodes());
          const id='director-plan-'+(++this.directorPlanSequence);
          this.directorPlan={id,graph:this.graphIdentity(),plan};
          return {success:true,planId:id,shotCount:plan.shotCount,methods:plan.methods,nodeCount:plan.nodes.length,edgeCount:plan.edges.length,targetDurationSeconds:plan.targetDurationSeconds,warnings:plan.warnings,graph:plan,note:'PLANNED only; apply via build_planned_video after explicit user intent.'};
        } catch(error) {return {success:false,error:error instanceof Error?error.message:'PLANNER_FAILED'};}
      }
      case 'build_planned_video': {
        const saved=this.directorPlan;
        if(!saved||saved.id!==args.planId||saved.graph!==this.graphIdentity()||this.getActiveProjectId()!==this.initialProjectId)
          return {success:false,error:'STALE_OR_MISSING_DIRECTOR_PLAN'};
        if(args.mode!==undefined&&args.mode!=='append'&&args.mode!=='replace')return {success:false,error:'INVALID_BUILD_MODE'};
        this.directorPlan=undefined;
        return this.toolBuildWorkflow({mode:args.mode??'append',nodes:saved.plan.nodes,edges:saved.plan.edges});
      }
      case 'get_qc_repair_plan': {"""),
])
print('integrated core router, skill loader, production planner, build tool; backup:',backup)
