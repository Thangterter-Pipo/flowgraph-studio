import type { AgentTool } from '../types';
import type { DirectorMasterTools } from '../DirectorMasterTools';
import { masterQualityAuthorized } from '../MasterSignoff';
import { studioAgentToolsByCategory } from '../../../mcp-server/src/mcp/studioToolCatalog';

export const MASTER_TOOL_DEFS: AgentTool[] = studioAgentToolsByCategory('master');

export interface MasterToolRuntime {
  masterTools: DirectorMasterTools;
  currentMasterQuality: () => { quality: any; identity: string };
  getMasterSignoffIdentity: () => string | undefined;
}

export async function executeMasterTool(
  name: 'get_master_sources' | 'prepare_master' | 'verify_master' | 'download_master',
  args: Record<string, any>,
  rt: MasterToolRuntime,
  signal?: AbortSignal,
): Promise<any> {
  if (name === 'get_master_sources') return rt.masterTools.execute(name, args, signal);
  try {
    const { quality, identity } = rt.currentMasterQuality();
    const signed = rt.getMasterSignoffIdentity() === identity;
    if (!masterQualityAuthorized(quality, signed)) throw Error('MASTER_QUALITY_NOT_AUTHORIZED');
    const result = await rt.masterTools.execute(name, args, signal);
    if (rt.currentMasterQuality().identity !== identity) throw Error('MASTER_QUALITY_EVIDENCE_CHANGED');
    return { ...result, qualityDisposition: signed ? 'SIGN_OFF_OVERRIDE' : 'SAMPLED_ACCEPTABLE' };
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : 'MASTER_QUALITY_CHECK_FAILED' };
  }
}
