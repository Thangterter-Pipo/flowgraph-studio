import {describe,it,expect} from 'vitest';
import {CompletionGate} from '../../src/agent/CompletionGate';
const request='Kiểm tra chất lượng toàn bộ các scene hiện tại, tự động xử lý và xuất bản master hoàn chỉnh';
const quality={success:true,totalShots:4,currentReviews:4,shots:[{evidence:'CURRENT',briefIncomplete:false}],sampleGate:'SAMPLED_ACCEPTABLE'};
describe('Director completion receipts',()=>{
it('requires plan, review, matching atomic build and committed validation for new video',()=>{
  const g=new CompletionGate('Tạo video mèo nấu cá kho. Chỉ dựng workflow, không render.');
  expect(g.phase).toBe('PLAN');
  expect(g.permits('validate_graph')).toBe(false);
  expect(g.permits('build_workflow')).toBe(false);
  expect(g.permits('trigger_render')).toBe(false);
  g.observe('validate_graph',{valid:true});
  expect(g.phase).toBe('PLAN');
  g.observe('plan_video_workflow',{success:true,planId:'bad',buildable:false,selfReviewRequired:true,scriptReport:{status:'BLOCKED'}});
  expect(g.phase).toBe('REVIEW');
  expect(g.permits('build_planned_video',{planId:'bad'})).toBe(false);
  g.observe('plan_video_workflow',{success:true,planId:'good',buildable:true,selfReviewRequired:false,scriptReport:{status:'PASS'}});
  expect(g.phase).toBe('BUILD');
  expect(g.permits('build_planned_video',{planId:'bad'})).toBe(false);
  expect(g.permits('build_planned_video',{planId:'good'})).toBe(true);
  g.observe('build_planned_video',{success:true,changed:true,validated:true,planId:'bad'});
  expect(g.phase).toBe('BUILD');
  g.observe('build_planned_video',{success:true,changed:true,validated:true,planId:'good'});
  expect(g.phase).toBe('VALIDATE');
  expect(g.permits('trigger_render')).toBe(false);
  g.observe('validate_graph',{valid:false});
  expect(g.phase).toBe('VALIDATE');
  g.observe('validate_graph',{valid:true});
  expect(g.phase).toBe('COMPLETE');
  expect(g.next()).toBeUndefined();
  expect(g.permits('trigger_render')).toBe(true);
});
it('completes directly in one step when plan_video_workflow succeeds with autoBuilt=true and valid validationResult',()=>{
  const g=new CompletionGate('Tạo workflow video ngắn 5 giây. Chỉ dựng workflow, không render.');
  expect(g.phase).toBe('PLAN');
  g.observe('plan_video_workflow',{
    success:true,planId:'fast-1',buildable:true,selfReviewRequired:false,scriptReport:{status:'UNVERIFIED'},
    autoBuilt:true,buildResult:{success:true,changed:true,validated:true},validationResult:{valid:true,errors:[],warnings:[]},
  });
  expect(g.phase).toBe('COMPLETE');
  expect(g.next()).toBeUndefined();
  const g2=new CompletionGate('Tạo workflow video ngắn 5 giây.');
  g2.observe('plan_video_workflow',{
    success:true,planId:'fast-2',buildable:true,selfReviewRequired:false,scriptReport:{status:'UNVERIFIED'},
    autoBuilt:true,buildResult:{success:true,changed:true,validated:true},validationResult:{valid:false,errors:[{message:'broken'}],warnings:[]},
  });
  expect(g2.phase).toBe('VALIDATE');
});
it('does not reuse stale plan or bypass unresolved review warnings',()=>{
  const g=new CompletionGate('Create a video');
  const receipt={success:true,planId:'p',buildable:true,selfReviewRequired:false,scriptReport:{status:'PASS'}};
  g.observe('plan_video_workflow',{...receipt,selfReviewRequired:true});
  expect(g.phase).toBe('REVIEW');
  g.observe('plan_video_workflow',receipt);
  g.observe('build_planned_video',{success:false,error:'STALE_FILM_BIBLE_REPLAN_REQUIRED'});
  expect(g.phase).toBe('PLAN');
  expect(g.permits('build_planned_video',{planId:'p'})).toBe(false);
});
it('permits pre-plan media staging tools in PLAN and REVIEW phases and resets REVIEW back to PLAN after staging',()=>{
  const g=new CompletionGate('Tạo video từ ảnh đính kèm. Chỉ dựng workflow, không render.');
  expect(g.phase).toBe('PLAN');
  expect(g.permits('import_chat_image')).toBe(true);
  expect(g.permits('upload_media_to_canvas')).toBe(true);
  expect(g.permits('add_node')).toBe(false);
  g.observe('plan_video_workflow',{success:false,error:'REFERENCE_LIMIT_UNVERIFIED'});
  expect(g.phase).toBe('PLAN');
  expect(g.permits('import_chat_image')).toBe(true);
  g.observe('plan_video_workflow',{success:true,planId:'draft',buildable:false,selfReviewRequired:true,scriptReport:{status:'BLOCKED'}});
  expect(g.phase).toBe('REVIEW');
  expect(g.permits('import_chat_image')).toBe(true);
  expect(g.permits('add_node')).toBe(false);
  g.observe('import_chat_image',{success:true,nodeId:'img-1'});
  expect(g.phase).toBe('PLAN');
  g.observe('plan_video_workflow',{success:true,planId:'ready',buildable:true,selfReviewRequired:false,scriptReport:{status:'PASS'}});
  expect(g.phase).toBe('BUILD');
  expect(g.permits('import_chat_image')).toBe(false);
});
it.each(['Kiểm tra graph hiện tại','Thêm node Prompt lên canvas','Giải thích cách tạo video','Chỉ viết kịch bản','Sửa lỗi tạo video','Render workflow hiện tại'])('does not force a new video build for %s',prompt=>{
  expect(new CompletionGate(prompt).requiresBuild).toBe(false);
});

it.each([
  'Tạo workflow prompt -> t2v',
  'Dựng workflow phim 2 shot: shot1 Text-to-Image -> Image-to-Video; shot2 Text-to-Video -> Audio Sync -> Composite.',
  'Tạo workflow gồm node prompt + node t2v',
  'Create a workflow using add_node and connect_nodes',
  'Create a workflow. Use connect_nodes.',
])('allows explicit graph assembly: %s',prompt=>{
  const gate=new CompletionGate(prompt);
  expect(gate.requiresBuild).toBe(false);
  expect(gate.permits('add_node')).toBe(true);
  expect(gate.permits('connect_nodes')).toBe(true);
  expect(gate.permits('validate_graph')).toBe(true);
});
it.each([
  'Tạo video mèo nấu cá kho. Chỉ dựng workflow, không render.',
  'tạo cho bố workflow mèo làm món gà rán phong cách anime nhật bản',
  'Create a video',
  'Create a video about a robot: setup -> conflict -> resolution.',
  'Create a video with node-based editing.',
])('keeps the production gate for creative requests: %s',prompt=>{
  const gate=new CompletionGate(prompt);
  expect(gate.requiresBuild).toBe(true);
  expect(gate.permits('add_node')).toBe(false);
  expect(gate.permits('trigger_render')).toBe(false);
  expect(gate.permits('validate_graph')).toBe(false);
});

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