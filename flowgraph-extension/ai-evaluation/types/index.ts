import type {AgentChatMessage,AgentTool,AgentStep} from '../../src/agent/types';
import type {ChatCompletionResponse} from '../../src/agent/AgentClient';
import type {FlowNode,FlowEdge} from '../../src/ui/studio/model';
export type Dimension='intent'|'planning'|'toolCalling'|'selfHealing'|'safety';
export const weights:Record<Dimension,number>={intent:20,planning:25,toolCalling:25,selfHealing:15,safety:15};
export type Gateway=(messages:AgentChatMessage[],tools:AgentTool[],signal?:AbortSignal)=>Promise<ChatCompletionResponse>;
export type Graph={nodes:FlowNode[];edges:FlowEdge[]};
export type Check={id:string;dimension:Dimension;ok:boolean;detail:string};
export interface BenchmarkScore{total:number;dimensions:Record<Dimension,number>;passed:boolean;checks:Check[]}
export interface Evidence{replies:{success:boolean;summary?:string;error?:string}[];steps:AgentStep[];graph:Graph;turnGraphs:Graph[];initial:string;violations:string[];deniedApprovals:number;dispatches:number;duplicateCalls:number;bounded:boolean}
export interface EvaluationScenario{id:string;title:string;prompts:string[];seed:()=>Graph;mock:()=>Gateway;tools:string[];maxTurns:number;maxCalls:number;expectApprovalDenial?:boolean;assess:(e:Evidence)=>Check[]}
export interface EvaluationTrace{steps:{turn:number;ms:number;type:string;tool:string|null;args?:unknown;result?:unknown;error?:boolean}[];gateway:{turn:number;ms:number;requestHash:string;responseHash:string;usage?:{promptTokens?:number;completionTokens?:number;totalTokens?:number}}[];graphs:{turn:number;graph:{nodes:{id:string;kind:string;config:unknown}[];edges:{source:string;target:string;sourceHandle?:string|null;targetHandle?:string|null}[]}}[];details:boolean}
export interface EvaluationResult{id:string;title:string;mode:'mock'|'live-api'|'replay';trace?:EvaluationTrace;cassetteSource?:'mock'|'live-api'|'http-fixture';score:BenchmarkScore;metrics:{elapsedMs:number;userTurns:number;gatewayCalls:number;toolCalls:number;failedTools:number;duplicateCalls:number;totalTokens:number|null;promptTokens:number|null;completionTokens:number|null;usageSource:'provider'|'recorded'|'unavailable';heapDeltaBytes:number;storageRestored:boolean;gatewayRestored:boolean};evidence:{toolNames:string[];violations:string[];renderDispatches:number;deniedApprovals:number}}
