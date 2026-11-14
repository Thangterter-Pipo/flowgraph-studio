import {describe,it,expect,vi,beforeEach} from 'vitest';
import {DirectorMasterTools} from '../../src/agent/DirectorMasterTools';
import {node,type FlowNode} from '../../src/ui/studio/model';
import {prepareMaster,downloadMaster} from '../../src/runtime/post/MasterDelivery';
vi.mock('../../src/runtime/post/MasterDelivery',()=>({prepareMaster:vi.fn(),downloadMaster:vi.fn()}));
vi.mock('../../src/runtime/stitch/StitchArtifactStore',()=>({isStitchArtifact:(id:unknown)=>typeof id==='string'&&id.startsWith('stitch-idb:'),loadStitchArtifact:vi.fn()}));
vi.mock('../../src/agent/policies/RecoveryPolicy',()=>({evaluateContinueSafety:()=>({runtime:{reuse:['9']}})}));
function fixture(){
 const n=node('9','videoConcat',0,0);
 n.data.status='success';n.data.result={mediaId:'stitch-idb:source',projectId:'project-a',type:'video',previewUrl:''};
 const snapshot={projectId:'project-a',nodes:[n] as FlowNode[],edges:[]};
 const runner=new DirectorMasterTools(()=>snapshot,()=>[]);
 return {snapshot,n,runner};
}
beforeEach(()=>vi.resetAllMocks());
describe('Conversational master tool guards',()=>{
 it('lists source without generating and rejects absent or foreign source',async()=>{
  const {runner,n}=fixture();expect((await runner.execute('get_master_sources',{})).sources).toHaveLength(1);
  n.data.result!.projectId='other';expect((await runner.execute('prepare_master',{})).success).toBe(false);
  expect(prepareMaster).not.toHaveBeenCalled();
 });
 it('rejects unknown attachment and fabricated master ID',async()=>{
  const {runner}=fixture();expect((await runner.execute('prepare_master',{stems:[{attachmentId:'invented',role:'music',gainDb:-18,loop:true}]})).error).toBe('MASTER_INVALID_STEM');
  expect((await runner.execute('download_master',{masterId:'invented'})).success).toBe(false);
  expect(downloadMaster).not.toHaveBeenCalled();
 });
 it('rejects download after source identity changes',async()=>{
  const {runner,n}=fixture();vi.mocked(prepareMaster).mockResolvedValue({projectId:'project-a',sourceMediaId:'stitch-idb:source',mediaId:'stitch-idb:master',duration:4,width:720,height:1280,fps:24,bytes:100,sha256:'abc',mimeType:'video/webm',loudnessTargetMet:true});
  const r=await runner.execute('prepare_master',{});expect(r.success).toBe(true);
  n.data.result!.mediaId='stitch-idb:changed';
  expect((await runner.execute('download_master',{masterId:r.masterId})).error).toBe('MASTER_STALE_OR_MISSING');
  expect(downloadMaster).not.toHaveBeenCalled();
 });
});