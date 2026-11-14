import React from 'react';
import { createPortal } from 'react-dom';
import { useReactFlow } from '@xyflow/react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Unplug,
  Film,
  Image as ImageIcon,
  MessageSquare,
  Plus,
  Sparkles,
  Workflow,
  X,
} from 'lucide-react';
import { portsForKind, portTypesCompatible, type PortDataType } from '../../ports';
import { getPresentationSpec } from '../../nodePresentationSpec';
import { NodeIcon } from '../../WorkflowNode';
import type { FlowNode, FlowEdge } from '../../model';
import { resolveSpawnConnection } from '../../spawnAndConnect';

export interface CompatibleNodesMenuProps {
  side: 'in' | 'out';
  nodeId: string;
  nodeKind: string;
  nodeTitle: string;
  position: { x: number; y: number };
  onClose: () => void;
  onConnect: (source: string, sourceHandle: string, target: string, targetHandle: string) => void;
  onDisconnect: (edgeId: string) => void;
}

interface CompatibleCandidate {
  node: FlowNode;
  pair: {
    sourceHandle: string;
    targetHandle: string;
    sourceType: PortDataType;
    targetType: PortDataType;
    label: string;
  };
  connectedEdgeId?: string;
}

export function CompatibleNodesMenu({
  side,
  nodeId,
  nodeKind,
  nodeTitle,
  position,
  onClose,
  onConnect,
  onDisconnect,
}: CompatibleNodesMenuProps) {
  const { getNodes, getEdges } = useReactFlow();
  const allNodes = getNodes() as FlowNode[];
  const allEdges = getEdges() as FlowEdge[];

  const myPorts = portsForKind(nodeKind);
  const myInputs = myPorts.inputs.filter((p) => p.connectable !== false);
  const myOutputs = myPorts.outputs.filter((p) => p.connectable !== false);

  const candidates: CompatibleCandidate[] = [];

  if (side === 'in') {
    // Tìm các node có thể TRUYỀN DỮ LIỆU VÀO node hiện tại (source -> currentNode)
    for (const sourceNode of allNodes) {
      if (sourceNode.id === nodeId) continue;
      const sourceOutputs = portsForKind(sourceNode.data.kind).outputs.filter((p) => p.connectable !== false);

      for (const outP of sourceOutputs) {
        for (const inP of myInputs) {
          if (portTypesCompatible(outP.type, inP.type)) {
            const connectedEdge = allEdges.find(
              (e) =>
                e.source === sourceNode.id &&
                (e.sourceHandle === outP.id || !e.sourceHandle) &&
                e.target === nodeId &&
                (e.targetHandle === inP.id || !e.targetHandle),
            );
            candidates.push({
              node: sourceNode,
              pair: {
                sourceHandle: outP.id,
                targetHandle: inP.id,
                sourceType: outP.type,
                targetType: inP.type,
                label: `${outP.type}`,
              },
              connectedEdgeId: connectedEdge?.id,
            });
            break; // 1 kết nối đại diện cho mỗi node
          }
        }
      }
    }
  } else {
    // Tìm các node có thể NHẬN DỮ LIỆU TỪ node hiện tại (currentNode -> targetNode)
    for (const targetNode of allNodes) {
      if (targetNode.id === nodeId) continue;
      const targetInputs = portsForKind(targetNode.data.kind).inputs.filter((p) => p.connectable !== false);

      for (const outP of myOutputs) {
        for (const inP of targetInputs) {
          if (portTypesCompatible(outP.type, inP.type)) {
            const connectedEdge = allEdges.find(
              (e) =>
                e.source === nodeId &&
                (e.sourceHandle === outP.id || !e.sourceHandle) &&
                e.target === targetNode.id &&
                (e.targetHandle === inP.id || !e.targetHandle),
            );
            candidates.push({
              node: targetNode,
              pair: {
                sourceHandle: outP.id,
                targetHandle: inP.id,
                sourceType: outP.type,
                targetType: inP.type,
                label: `${outP.type}`,
              },
              connectedEdgeId: connectedEdge?.id,
            });
            break; // 1 kết nối đại diện cho mỗi node
          }
        }
      }
    }
  }

  // Danh sách các loại node tương thích có thể TẠO MỚI nhanh
  const quickSpawnKinds: Array<{ kind: string; label: string; icon: any }> = [];
  if (side === 'in') {
    const acceptsTypes = new Set(myInputs.map((i) => i.type));
    if (acceptsTypes.has('PROMPT') || acceptsTypes.has('TEXT')) {
      quickSpawnKinds.push({ kind: 'prompt', label: 'Prompt Kịch Bản', icon: MessageSquare });
      quickSpawnKinds.push({ kind: 'gemini', label: 'Gemini Enhance', icon: Sparkles });
    }
    if (acceptsTypes.has('IMAGE') || acceptsTypes.has('IMAGE_LIST') || acceptsTypes.has('MEDIA') || acceptsTypes.has('ANY')) {
      quickSpawnKinds.push({ kind: 't2i', label: 'Text to Image (Banana)', icon: ImageIcon });
      quickSpawnKinds.push({ kind: 'imageInput', label: 'Ảnh Cục Bộ', icon: ImageIcon });
    }
    if (acceptsTypes.has('VIDEO') || acceptsTypes.has('MEDIA') || acceptsTypes.has('ANY')) {
      quickSpawnKinds.push({ kind: 't2v', label: 'Text to Video (Omni 1.2 / Veo 3.1)', icon: Film });
      quickSpawnKinds.push({ kind: 'i2v', label: 'Image to Video (Omni 1.2 / Veo 3.1)', icon: Film });
      quickSpawnKinds.push({ kind: 'videoInput', label: 'Video Cục Bộ', icon: Film });
    }
  } else {
    const emitsTypes = new Set(myOutputs.map((o) => o.type));
    if (emitsTypes.has('PROMPT')) {
      quickSpawnKinds.push({ kind: 't2i', label: 'Text to Image (Nano Banana)', icon: ImageIcon });
      quickSpawnKinds.push({ kind: 't2v', label: 'Text to Video (Omni 1.2 / Veo 3.1)', icon: Film });
      quickSpawnKinds.push({ kind: 'gemini', label: 'Gemini Enhance', icon: Sparkles });
    }
    if (emitsTypes.has('IMAGE')) {
      quickSpawnKinds.push({ kind: 'i2v', label: 'Image to Video (Omni 1.2 / Veo 3.1)', icon: Film });
      quickSpawnKinds.push({ kind: 'interpolation', label: 'Start - End Frame', icon: Film });
      quickSpawnKinds.push({ kind: 'imageUpscale', label: 'Nâng Cấp Ảnh (Upscale)', icon: ImageIcon });
    }
    if (emitsTypes.has('VIDEO')) {
      quickSpawnKinds.push({ kind: 'extend', label: 'Mở Rộng Video (Extend)', icon: Film });
      quickSpawnKinds.push({ kind: 'videoConcat', label: 'Ghép Timeline (Stitch)', icon: Film });
      quickSpawnKinds.push({ kind: 'videoUpscale', label: 'Upscale Video 4K', icon: Film });
      quickSpawnKinds.push({ kind: 'download', label: 'Xuất Video (Output)', icon: Film });
    }
  }

  const handleConnectCandidate = (candidate: CompatibleCandidate) => {
    if (candidate.connectedEdgeId) return;
    if (side === 'in') {
      onConnect(candidate.node.id, candidate.pair.sourceHandle, nodeId, candidate.pair.targetHandle);
    } else {
      onConnect(nodeId, candidate.pair.sourceHandle, candidate.node.id, candidate.pair.targetHandle);
    }
    onClose();
  };

  const handleDisconnectCandidate = (candidate: CompatibleCandidate) => {
    if (!candidate.connectedEdgeId) return;
    onDisconnect(candidate.connectedEdgeId);
    onClose();
  };

  const spawnableKinds = quickSpawnKinds.filter(({ kind }) => {
    const anchor = allNodes.find(node => node.id === nodeId);
    if (!anchor) return false;
    return Boolean(resolveSpawnConnection({
      kind, newId: '__preview_new_node__',
      sourceNode: side === 'out' ? anchor : undefined,
      targetNode: side === 'in' ? anchor : undefined,
      edges: allEdges,
    }));
  });

  const handleSpawnAndConnect = (kind: string) => {
    window.dispatchEvent(
      new CustomEvent('flowgraph:spawn-and-connect', {
        detail: {
          kind,
          source: side === 'out' ? nodeId : undefined,
          sourceHandle: side === 'out' ? myOutputs[0]?.id : undefined,
          target: side === 'in' ? nodeId : undefined,
          targetHandle: side === 'in' ? myInputs[0]?.id : undefined,
        },
      }),
    );
    onClose();
  };

  // Tính toán vị trí hiển thị popover
  const menuWidth = 290;
  const leftPos = side === 'in'
    ? Math.max(10, position.x - menuWidth - 12)
    : Math.min(window.innerWidth - menuWidth - 10, position.x + 12);
  const topPos = Math.max(20, Math.min(window.innerHeight - 440, position.y - 80));

  return createPortal(
    <div
      className="compatible-nodes-popover-menu nodrag nopan nowheel"
      style={{
        position: 'fixed',
        left: `${leftPos}px`,
        top: `${topPos}px`,
        width: `${menuWidth}px`,
        zIndex: 100000,
      }}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseLeave={onClose}
    >
      {/* Header */}
      <div className="cmp-menu-header">
        <div className="cmp-menu-title-wrap">
          <span className={`cmp-menu-side-badge ${side}`}>
            {side === 'in' ? <ArrowDownLeft size={12} /> : <ArrowUpRight size={12} />}
            {side === 'in' ? 'CỔNG VÀO (INPUT)' : 'CỔNG RA (OUTPUT)'}
          </span>
          <h4 className="cmp-menu-node-title" title={nodeTitle}>
            {nodeTitle}
          </h4>
        </div>
        <button
          type="button"
          className="cmp-menu-close-btn"
          onClick={onClose}
          aria-label="Đóng menu"
        >
          <X size={13} />
        </button>
      </div>

      <div className="cmp-menu-subtitle">
        {side === 'in'
          ? 'Chọn node trên canvas để truyền dữ liệu vào đây:'
          : 'Chọn node trên canvas để nhận dữ liệu từ đây:'}
      </div>

      {/* Danh sách Node tương thích trên Canvas */}
      <div className="cmp-menu-section-label">
        Node Trên Canvas ({candidates.length})
      </div>

      <div className="cmp-menu-list">
        {candidates.length === 0 ? (
          <div className="cmp-empty-item">
            <span>Chưa có node tương thích nào trên Canvas.</span>
          </div>
        ) : (
          candidates.map((cand) => {
            const spec = getPresentationSpec(cand.node.data.kind);
            return (
              <div
                key={cand.node.id}
                className={`cmp-node-item ${cand.connectedEdgeId ? 'already-connected' : ''}`}
                onClick={() => handleConnectCandidate(cand)}
                title={cand.connectedEdgeId ? 'Đã nối — dùng nút Ngắt để tháo dây' : 'Nhấn để tạo dây nối ngay'}
              >
                <div className="cmp-node-item-left">
                  <span className={`cmp-item-icon ${cand.node.data.tone || 'purple'}`}>
                    <NodeIcon kind={cand.node.data.kind} size={12} />
                  </span>
                  <div className="cmp-item-info">
                    <strong className="cmp-item-title">{cand.node.data.title || cand.node.data.kind}</strong>
                    <span className="cmp-item-type">{cand.pair.label}</span>
                  </div>
                </div>

                <div className="cmp-node-item-right">
                  {cand.connectedEdgeId ? (
                    <button
                      type="button"
                      className="cmp-disconnect-btn"
                      aria-label={`Ngắt kết nối với ${cand.node.data.title || cand.node.data.kind}`}
                      title="Ngắt dây nối này (Ctrl+Z để hoàn tác)"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDisconnectCandidate(cand);
                      }}
                    >
                      <Unplug size={11} /> Ngắt
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="cmp-connect-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleConnectCandidate(cand);
                      }}
                    >
                      Nối
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Mục tạo mới & kết nối nhanh */}
      {spawnableKinds.length > 0 && (
        <>
          <div className="cmp-menu-section-label" style={{ marginTop: 8 }}>
            Tạo Mới & Nối Tức Thì
          </div>
          <div className="cmp-quick-spawn-grid">
            {spawnableKinds.map((q) => {
              const IconComp = q.icon;
              return (
                <button
                  key={q.kind}
                  type="button"
                  className="cmp-quick-spawn-btn"
                  onClick={() => handleSpawnAndConnect(q.kind)}
                  title={`Tạo node ${q.label} và nối tự động`}
                >
                  <IconComp size={11} />
                  <span>{q.label}</span>
                  <Plus size={11} className="cmp-quick-plus" />
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>,
    document.body,
  );
}
