import type { AgentTool } from '../types';
import type { DirectorMasterTools } from '../DirectorMasterTools';
import { masterQualityAuthorized } from '../MasterSignoff';

export const MASTER_TOOL_DEFS: AgentTool[] = [
 {type:'function',function:{name:'get_master_sources',description:'Read available Stitch sources and current user audio attachments. No generation.',parameters:{type:'object',properties:{},additionalProperties:false}}},
 {type:'function',function:{name:'prepare_master',description:'Create normalized local WebM master from a verified Stitch source. Select optional user attached audio by ID. No credit generation. Only for requested production/postproduction.',parameters:{type:'object',properties:{nodeId:{type:'string'},stems:{type:'array',maxItems:4,items:{type:'object',properties:{attachmentId:{type:'string'},role:{type:'string',enum:['voice','music','ambience','foley']},gainDb:{type:'number'},loop:{type:'boolean'}},required:['attachmentId','role','gainDb','loop'],additionalProperties:false}}},additionalProperties:false}}},
 {type:'function',function:{name:'verify_master',description:'Verify actual master bytes, hash and recorded loudness. No delivery claim without download receipt.',parameters:{type:'object',properties:{masterId:{type:'string'}},required:['masterId'],additionalProperties:false}}},
 {type:'function',function:{name:'download_master',description:'Download verified normalized master to local Downloads only for requested export. Same turn master ID required.',parameters:{type:'object',properties:{masterId:{type:'string'},filename:{type:'string'}},required:['masterId'],additionalProperties:false}}},
];

export interface MasterToolRuntime { masterTools: DirectorMasterTools; currentMasterQuality: () => { quality: any; identity: string }; getMasterSignoffIdentity: () => string | undefined; }

export async function executeMasterTool(name: 'get_master_sources'|'prepare_master'|'verify_master'|'download_master', args: Record<string, any>, rt: MasterToolRuntime, signal?: AbortSignal): Promise<any> {
  if (name === 'get_master_sources') return rt.masterTools.execute(name, args, signal);
  try {
    const { quality, identity } = rt.currentMasterQuality();
    const signed = rt.getMasterSignoffIdentity() === identity;
    if (!masterQualityAuthorized(quality, signed)) throw Error('MASTER_QUALITY_NOT_AUTHORIZED');
    const result = await rt.masterTools.execute(name, args, signal);
    if (rt.currentMasterQuality().identity !== identity) throw Error('MASTER_QUALITY_EVIDENCE_CHANGED');
    return { ...result, qualityDisposition: signed ? 'SIGN_OFF_OVERRIDE' : 'SAMPLED_ACCEPTABLE' };
  } catch (e) { return { success: false, error: e instanceof Error ? e.message : 'MASTER_QUALITY_CHECK_FAILED' }; }
}
