import type React from 'react';
import type { NodeProps } from '@xyflow/react';
import type { FlowNode } from '../model';
import WorkflowNode from '../WorkflowNode';
import {
  TextToVideoNode,
  ImageToVideoNode,
  ExtendVideoNode,
  InterpolationNode,
  ReferenceVideoNode,
} from './impl/video/VideoNodes';

// React Flow's `nodeTypes` map is typed against the generic `NodeProps`, but each
// of our node renderers is typed against the concrete `NodeProps<FlowNode>`.
// Because NodeProps is generic-invariant these are not directly assignable, so we
// register them through this single alias instead of scattering `as any` casts.
// The cast is sound: every renderer below accepts exactly `NodeProps<FlowNode>`.
type FlowNodeRenderer = React.ComponentType<NodeProps<FlowNode>>;
const asRenderer = (component: FlowNodeRenderer): React.ComponentType<NodeProps> =>
  component as unknown as React.ComponentType<NodeProps>;

export const nodeTypes: Record<string, React.ComponentType<NodeProps>> = {
  flowNode: asRenderer(WorkflowNode),
  prompt: asRenderer(WorkflowNode),
  t2i: asRenderer(WorkflowNode),
  t2v: asRenderer(TextToVideoNode),
  i2v: asRenderer(ImageToVideoNode),
  extend: asRenderer(ExtendVideoNode),
  interpolation: asRenderer(InterpolationNode),
  reference: asRenderer(ReferenceVideoNode),
  videoConcat: asRenderer(WorkflowNode),
  download: asRenderer(WorkflowNode),
  preview: asRenderer(WorkflowNode),
  gemini: asRenderer(WorkflowNode),
  characterCreate: asRenderer(WorkflowNode),
};
