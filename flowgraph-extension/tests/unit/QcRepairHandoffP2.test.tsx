// @vitest-environment happy-dom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { node, type FlowEdge } from '../../src/ui/studio/model';
import { saveVisionReview } from '../../src/agent/visionQcEvidence';
import { qcPromptFingerprint } from '../../src/agent/qcPromptIdentity';
import { VisualQcPanel } from '../../src/ui/studio/VisualQcPanel';
import type { VisionReview } from '../../src/agent/visionQcReview';

const project='repair-ui-project';
function fixture(){
 const source=node('prompt-source','prompt',20,20,{config:{prompt:'A red jacket in the rain'}});
 const clip=node('clip-result','t2v',280,20);
 clip.data.status='success';
 clip.data.result={type:'video',mediaId:'provider-001',projectId:project,previewUrl:'https://example.org/clip.mp4'};
 const edge={id:'edge-prompt',source:'prompt-source',sourceHandle:'prompt',target:'clip-result',targetHandle:'prompt'} as FlowEdge;
 const review:VisionReview={
  status:'reviewed',projectId:project,nodeId:clip.id,mediaId:'provider-001',mediaType:'video',
  bibleRevision:0,model:'vision-fixture',frameCount:3,referenceFrameCount:0,
  checkedAt:Date.now(),promptFingerprint:qcPromptFingerprint(source.data.config.prompt),
  verdict:'needs_review',summary:'Jacket color changes during the take.',
  findings:[{category:'wardrobe',severity:'high',
   observation:'The jacket turned blue in the last sample.',
   suggestion:'Keep jacket red throughout the shot.'}],
  limitations:['Only sample frames inspected.'],
 };
 return {source,clip,edge,review};
}
beforeEach(()=>localStorage.clear());
afterEach(()=>cleanup());
describe('QC repair UI handoff without graph mutation',()=>{
 it('prepares a repair request in the AI composer, never executes or renders',()=>{
  const {source,clip,edge,review}=fixture();
  saveVisionReview(review);
  const handoff=vi.fn(),close=vi.fn();
  render(React.createElement(VisualQcPanel,{
   projectId:project,nodes:[source,clip],edges:[edge],onClose:close,onPrepareRepair:handoff,
  }));
  const button=screen.getByRole('button',{name:'Lập phương án sửa với AI Director'});
  fireEvent.click(button);
  expect(handoff).toHaveBeenCalledTimes(1);
  expect(handoff.mock.calls[0][0]).toContain('Không chỉnh canvas, không render');
  expect(handoff.mock.calls[0][0]).toContain('plan_selective_repair');
  expect(handoff.mock.calls[0][0]).not.toContain('Keep jacket red throughout the shot');
  expect(close).toHaveBeenCalledTimes(1);
  expect(source.data.config.prompt).toBe('A red jacket in the rain');
  expect(clip.data.result?.mediaId).toBe('provider-001');
 });
 it('hides the repair option when prompt changed after review',()=>{
  const {source,clip,edge,review}=fixture();
  saveVisionReview(review);
  source.data.config.prompt='The jacket is black in the new design';
  render(React.createElement(VisualQcPanel,{
   projectId:project,nodes:[source,clip],edges:[edge],onClose:vi.fn(),onPrepareRepair:vi.fn(),
  }));
  expect(screen.queryByRole('button',{name:'Lập phương án sửa với AI Director'})).toBeNull();
  expect(screen.getByText(/Visual: Chưa có đánh giá frame thật/)).toBeTruthy();
 });
});