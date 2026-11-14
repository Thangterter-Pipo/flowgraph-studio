import { describe, expect, it } from 'vitest';
import { retryNodeScope } from '../../src/ui/studio/runWorkflowExecution';
import type { FlowNode, FlowEdge } from '../../src/ui/studio/model';

describe('explicit node retry isolation', () => {
  const nodes = ['prompt','t2i','imageUpscale','i2v','videoUpscale'].map((kind,i)=>(
    { id: String(i), data: { kind } } as unknown as FlowNode
  ));
  const edges = [
    { source: '0', target: '1' },
    { source: '1', target: '2' },
    { source: '2', target: '3' },
    { source: '3', target: '4' },
  ] as FlowEdge[];
  it('T2I retry includes only Prompt + Text to Image, not incomplete I2V downstream', () => {
    const result=retryNodeScope(nodes,edges,'1');
    expect(result.nodes.map(n=>n.id)).toEqual(['0','1']);
    expect(result.edges).toEqual([{ source:'0',target:'1' }]);
  });
  it('upscale retry includes exact ancestors without unrelated branches', () => {
    expect(retryNodeScope(nodes,edges,'2').nodes.map(n=>n.id)).toEqual(['0','1','2']);
  });
});