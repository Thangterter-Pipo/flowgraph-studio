import {describe,it,expect} from 'vitest';
import {CompletionGate} from '../../src/agent/CompletionGate';
const request='Kiểm tra chất lượng toàn bộ các scene hiện tại, tự động xử lý và xuất bản master hoàn chỉnh';
const quality={success:true,totalShots:4,currentReviews:4,shots:[{evidence:'CURRENT',briefIncomplete:false}],sampleGate:'SAMPLED_ACCEPTABLE'};
describe('Director completion receipts',()=>{
it('blocks export before QC and before verification',()=>{const g=new CompletionGate(request);expect(g.next()).toBe('get_quality_action_plan');expect(g.permits('prepare_master',{})).toBe(false);g.observe('get_quality_action_plan',{...quality,sampleGate:'NOT_CLEARED'});expect(g.permits('prepare_master',{})).toBe(false);g.observe('get_quality_action_plan',quality);expect(g.next()).toBe('prepare_master');g.observe('prepare_master',{success:true,downloadReady:true,masterId:'m'});expect(g.next()).toBe('verify_master');expect(g.permits('download_master',{masterId:'m'})).toBe(false);g.observe('verify_master',{success:true,downloadReady:true});expect(g.next()).toBe('download_master');g.observe('download_master',{success:true,downloadId:1,bytes:100,sha256:'hash'});expect(g.next()).toBeUndefined();});
it('invalidates receipts after repairs',()=>{const g=new CompletionGate(request);g.observe('get_quality_action_plan',quality);g.observe('prepare_master',{success:true,downloadReady:true,masterId:'m'});g.observe('apply_selective_repair',{success:true});expect(g.next()).toBe('get_quality_action_plan');expect(g.permits('download_master',{masterId:'m'})).toBe(false);});
it('does not force QC for ordinary conversation',()=>{expect(new CompletionGate('Xin chào').next()).toBeUndefined();});
it('stops looping on QC_TURN_BUDGET_EXCEEDED while still blocking unverified master export',()=>{
  const g=new CompletionGate(request);
  g.observe('get_quality_action_plan',{...quality,totalShots:12,currentReviews:8,sampleGate:'NOT_CLEARED'});
  expect(g.next()).toBe('run_autonomous_qc');
  g.observe('run_autonomous_qc',{success:false,error:'QC_TURN_BUDGET_EXCEEDED'});
  expect(g.next()).toBeUndefined();
  expect(g.permits('prepare_master',{})).toBe(false);
});
it('preserves quality snapshot when run_autonomous_qc reuses cached evidence (reviewedCount=0)',()=>{
  const g=new CompletionGate('Kiểm tra chất lượng toàn bộ các scene hiện tại');
  g.observe('get_quality_action_plan',quality);
  g.observe('run_autonomous_qc',{success:true,reviewedCount:0,items:[]});
  expect(g.next()).toBeUndefined();
});
});