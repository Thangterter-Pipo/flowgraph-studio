// @vitest-environment happy-dom
import React from 'react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
vi.mock('@xyflow/react', () => ({ Handle: () => null, Position: {Left:'left',Right:'right'}, useUpdateNodeInternals:()=>()=>{} }));
import WorkflowNode from '../../src/ui/studio/WorkflowNode';
import { node } from '../../src/ui/studio/model';

afterEach(() => cleanup());
const PROJECT='051f1c4e-9c31-4841-bb21-d28e3e3c1899';
const MEDIA='65bdee87-426f-432c-8b5c-8272bb5fb9fd';

describe('Provider media manual binding UI', () => {
  for (const kind of ['imageInput','videoInput','mediaInput'] as const) {
    it(`${kind} does not dispatch when fields are empty and shows inline validation`, () => {
      const n=node('test-'+kind,kind,0,0);
      const dispatched: unknown[]=[];
      const listener=(e: Event)=>dispatched.push((e as CustomEvent).detail);
      window.addEventListener('flowgraph:bind-provider-media',listener);
      try {
        render(<WorkflowNode {...({id:n.id,data:n.data,selected:false} as ComponentProps<typeof WorkflowNode>)} />);
        fireEvent.click(screen.getByRole('button',{name:/Chọn media Flow có sẵn/}));
        fireEvent.click(screen.getByRole('button',{name:'Liên kết media'}));
        expect(screen.getByRole('alert').textContent).toContain('Nhập mediaId');
        expect(dispatched).toHaveLength(0);
        fireEvent.change(screen.getByRole('textbox',{name:'Mã media'}),{target:{value:MEDIA}});
        fireEvent.click(screen.getByRole('button',{name:'Liên kết media'}));
        expect(screen.getByRole('alert').textContent).toContain('Nhập projectId');
        expect(dispatched).toHaveLength(0);
        fireEvent.change(screen.getByRole('textbox',{name:'Mã dự án Google Flow'}),{target:{value:PROJECT}});
        fireEvent.click(screen.getByRole('button',{name:'Liên kết media'}));
        expect(dispatched).toHaveLength(1);
        expect(dispatched[0]).toMatchObject({nodeId:n.id,kind,mediaId:MEDIA,projectId:PROJECT,
          mediaType:kind==='videoInput'?'VIDEO':'IMAGE'});
        fireEvent(window,new CustomEvent('flowgraph:provider-media-bind-result',{
          detail:{nodeId:n.id,ok:false,message:'Media thuộc project khác.'}}));
        expect(screen.getByRole('alert').textContent).toContain('Media thuộc project khác.');
      } finally {
        window.removeEventListener('flowgraph:bind-provider-media',listener);
      }
    });
  }
});
