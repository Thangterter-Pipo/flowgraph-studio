export interface AgentStreamTool {index:number;name:string;argumentChars:number;fields:Record<string,unknown>}
export interface AgentStreamSnapshot {text:string;tools:AgentStreamTool[]}
export interface AgentStreamUpdate extends AgentStreamSnapshot {round:number;phase:'receiving'|'settled'}
