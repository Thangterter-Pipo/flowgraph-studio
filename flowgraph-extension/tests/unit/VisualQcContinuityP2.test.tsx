// @vitest-environment happy-dom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { node, type FlowNode, type FlowEdge } from '../../src/ui/studio/model';
import { blankFilmBible } from '../../src/agent/filmBible';
import { evaluateVisualQc } from '../../src/agent/visualQc';
import { VisualQcPanel } from '../../src/ui/studio/VisualQcPanel';
import { FlowGraphAgentToolRunner } from '../../src/agent/FlowGraphAgentTools';

const project='project-p2';
const bible=()=>blankFilmBible(project);
function shot(kind='t2i', id='1'):FlowNode { return node(id,kind,0,0); }
afterEach(()=>cleanup());
describe('P2 Visual QC and continuity evidence gate',()=>{
  it('never claims visual PASS based only on media metadata',()=>{
    const n=shot();
    n.data.status='success';
    n.data.result={type:'image',mediaId:'provider-123',previewUrl:'https://example.org/x.png',projectId:project};
    const report=evaluateVisualQc(project,[n],[],bible());
    expect(report.technicalStatus).toBe('pass');
    expect(report.overall).toBe('review');
    expect(report.visualStatus).toBe('unverified');
    expect(report.shots[0].continuity).toBe('review');
  });
  it('finds cross-project outputs and success without media',()=>{
    const a=shot('t2i','a'); a.data.status='success';
    const b=shot('i2v','b'); b.data.status='success';
    b.data.result={type:'video',mediaId:'external-123',previewUrl:'https://example.org/x.mp4',projectId:'another-project'};
    const r=evaluateVisualQc(project,[a,b],[],bible());
    expect(r.overall).toBe('fail');
    expect(r.shots[0].issues.some(x=>x.code==='MISSING_MEDIA')).toBe(true);
    expect(r.shots[1].issues.some(x=>x.code==='CROSS_PROJECT_MEDIA')).toBe(true);
  });
  it('does not mark pending render as failed or visually verified',()=>{
    const n=shot('t2v');n.data.status='running';
    const r=evaluateVisualQc(project,[n],[],bible());
    expect(r.technicalStatus).toBe('pending');
    expect(r.counts.pending).toBe(1);
    expect(r.visualStatus).toBe('unverified');
  });
  it('warns about missing expected character cues without asserting face mismatch',()=>{
    const b=bible();
    b.characters=[{id:'hero',name:'Linh',description:'red coat'}];
    const n=shot('t2v');
    n.data.status='success';
    n.data.config.prompt='A futuristic automobile on wet neon streets';
    n.data.result={type:'video',mediaId:'m1',previewUrl:'https://example.org/v.mp4',projectId:project};
    const r=evaluateVisualQc(project,[n],[],b);
    expect(r.shots[0].issues.some(x=>x.code==='CHARACTER_PROMPT_UNVERIFIED')).toBe(true);
    expect(r.shots[0].issues.some(x=>x.code==='VISUAL_CONTINUITY_UNVERIFIED')).toBe(true);
    expect(r.overall).toBe('review');
  });
  it('matches Vietnamese character names in source prompt before raising continuity warnings',()=>{
    const b=bible(); b.characters=[{id:'hero',name:'Linh',description:'áo đỏ, tóc đen'}];
    const p=shot('prompt','p'); p.data.config.prompt='Nhân vật Linh đứng cạnh xe thể thao dưới mưa';
    const v=shot('i2v','v'); v.data.status='success';
    v.data.result={type:'video',mediaId:'provider-203',previewUrl:'https://example.org/clip.mp4',projectId:project};
    const edges=[{id:'p-v',source:'p',sourceHandle:'prompt',target:'v',targetHandle:'prompt'}] as FlowEdge[];
    const r=evaluateVisualQc(project,[p,v],edges,b);
    expect(r.shots[0].issues.some(x=>x.code==='CHARACTER_PROMPT_UNVERIFIED')).toBe(false);
    expect(r.shots[0].issues.some(x=>x.code==='VISUAL_CONTINUITY_UNVERIFIED')).toBe(true);
  });
  it('rejects reading another project Film Bible',()=>{
    expect(()=>evaluateVisualQc(project,[],[],blankFilmBible('different'))).toThrow('QC_PROJECT_MISMATCH');
  });
  it('tool gives scoped read-only report without changing graph or triggering render',async()=>{
    const n=shot();n.data.status='failed';n.data.errorMessage='Provider failed';
    const change=vi.fn(),renderWorkflow=vi.fn();
    let active=project;
    const tool=new FlowGraphAgentToolRunner({
      getNodes:()=>[n],setNodes:change,getEdges:()=>[],setEdges:change,
      getActiveProject:()=>({projectId:active}),onRequestApproval:vi.fn().mockResolvedValue(false),
      onRunWorkflow:renderWorkflow,
    });
    const report=await tool.executeTool('get_visual_qc_report',{});
    expect(report.success).toBe(true);
    expect(report.report.overall).toBe('fail');
    expect(change).not.toHaveBeenCalled();
    expect(renderWorkflow).not.toHaveBeenCalled();
    active='new-project';
    expect(await tool.executeTool('get_visual_qc_report',{})).toMatchObject({success:false,error:'PROJECT_CHANGED'});
  });
  it('keeps AI inspection unavailable when no provider media is present',()=>{
    const pending=shot('t2v','pending');
    const view=render(React.createElement(VisualQcPanel,{
      projectId:project,nodes:[pending],edges:[],onClose:vi.fn(),
    }));
    const button=view.container.querySelector('.director-qc-vision-button:not(.director-qc-batch-button)') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.textContent).toContain('Phân tích bằng AI');
  });
  it('allows analysis when provider ID exists but preview must be recovered',()=>{
    const n=shot('t2v','saved');
    n.data.status='success';
    n.data.result={type:'video',mediaId:'media-123',previewUrl:'',projectId:project};
    const view=render(React.createElement(VisualQcPanel,{projectId:project,nodes:[n],edges:[],onClose:vi.fn()}));
    const button=view.container.querySelector('.director-qc-vision-button') as HTMLButtonElement;
    expect(button.disabled).toBe(false);
  });
  it('renders a project report and the unverified-vision notice',()=>{
    render(React.createElement(VisualQcPanel,{projectId:project,nodes:[shot()],edges:[] as FlowEdge[],onClose:vi.fn()}));
    expect(screen.getByText(/Kết quả AI dựa trên tối đa 3 frame thật/)).toBeTruthy();
    expect(screen.getAllByText('Chưa hoàn tất').length).toBeGreaterThan(0);
  });
});