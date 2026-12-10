import React from 'react';
import { BaseEdge, getBezierPath, type EdgeProps } from '@xyflow/react';

const LEGACY_EDGE_STROKE_TO_TOKEN: Record<string, string> = {
  '#9a52f8': 'var(--edge-purple)',
  '#ad70ff': 'var(--edge-purple)',
  '#4e9fff': 'var(--edge-blue)',
  '#5aa8ff': 'var(--edge-blue)',
  '#3ad39c': 'var(--edge-green)',
  '#48d7a8': 'var(--edge-green)',
  '#ff9941': 'var(--edge-orange)',
};

function normalizeEdgeStyle(style: React.CSSProperties): React.CSSProperties {
  if (typeof style.stroke !== 'string') return style;
  const mapped = LEGACY_EDGE_STROKE_TO_TOKEN[style.stroke.trim().toLowerCase()];
  if (!mapped) return style;
  return { ...style, stroke: mapped };
}

/**
 * Standard Smooth Bézier Edge (Trở về đường cong mượt mà tự nhiên tiêu chuẩn của React Flow)
 * Dây luôn nằm ở z-index thấp hơn thân Node (được bảo đảm bởi CSS .react-flow__edges { z-index: 0 }).
 */
function AvoidObstacleEdgeImpl(props: EdgeProps) {
  const {
    id,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    style = {},
    markerEnd,
  } = props;

  const [edgePath] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  return (
    <BaseEdge
      id={id}
      path={edgePath}
      style={normalizeEdgeStyle(style)}
      markerEnd={markerEnd}
    />
  );
}

export const AvoidObstacleEdge = React.memo(AvoidObstacleEdgeImpl);
