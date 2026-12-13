import { node, type FlowEdge, type FlowNode } from '../model';
import { deriveRegistryConfig } from '../flowModelRegistry';

// Studio wire palette shared across built-in and generated templates.
export const W_PROMPT = { stroke: '#9a52f8' };
export const W_IMAGE = { stroke: '#4e9fff' };
export const W_VIDEO = { stroke: '#3ad39c' };

export const STUDIO_DEFAULT_TIER = 'SERVICE_TIER_INTERMEDIATE' as const;

export const edge = (
  id: string,
  source: string,
  sourceHandle: string,
  target: string,
  targetHandle: string,
  style: { stroke: string },
): FlowEdge => ({
  id,
  source,
  sourceHandle,
  target,
  targetHandle,
  type: 'default',
  animated: false,
  style,
});

export const promptNode = (
  id: string,
  x: number,
  y: number,
  title: string,
  subtitle: string,
  prompt: string,
): FlowNode => node(id, 'prompt', x, y, { title, subtitle, config: { prompt } });

export const t2iConfig = (aspectRatio: string, batchCount = '1'): Record<string, string> =>
  deriveRegistryConfig('t2i', {
    model: '🍌 Nano Banana 2',
    serviceTier: STUDIO_DEFAULT_TIER,
    aspectRatio,
    batchCount,
    promptSource: 'Input',
  });
