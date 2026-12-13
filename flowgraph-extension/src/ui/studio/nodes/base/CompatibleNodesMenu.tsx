import React, { useEffect, useRef } from 'react';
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
  X,
} from 'lucide-react';
import {
  effectiveOutputPortType,
  evaluateEdgeConnection,
  isSourcePortActiveForNode,
  portsForKind,
  portTypesCompatible,
  type NodeLike,
  type PortDataType,
} from '../../ports';
import { STUDIO_SUPPORTED_KINDS } from '../../studioGraphValidation';
import { NodeIcon } from '../../WorkflowNode';
import { getNodeDisplayTitle, type FlowNode, type FlowEdge } from '../../model';
import { localizePortLabel, localizePortNote } from '../../nodePresentationSpec';
import { resolveSpawnConnection } from '../../spawnAndConnect';
import { isImeComposing } from '../../canvasKeyboard';
import { useLanguage } from '../../../i18n';

export interface CompatibleNodesMenuProps {
  side: 'in' | 'out';
  nodeId: string;
  nodeKind: string;
  nodeTitle: string;
  portId?: string;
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

export const COMPATIBLE_MENU_MIN_TOP_PX = 64;
const COMPATIBLE_MENU_VIEWPORT_PAD_PX = 12;
const COMPATIBLE_MENU_MAX_HEIGHT_PX = 440;
const COMPATIBLE_MENU_WIDTH_PX = 296;

export function computeCompatibleMenuBounds(
  side: 'in' | 'out',
  position: { x: number; y: number },
  viewport: { width: number; height: number },
): { left: number; top: number; width: number; maxHeight: number } {
  const width = Math.min(COMPATIBLE_MENU_WIDTH_PX, Math.max(220, viewport.width - COMPATIBLE_MENU_VIEWPORT_PAD_PX * 2));
  const rawLeft = side === 'in' ? position.x - width - 12 : position.x + 12;
  const maxLeft = Math.max(COMPATIBLE_MENU_VIEWPORT_PAD_PX, viewport.width - width - COMPATIBLE_MENU_VIEWPORT_PAD_PX);
  const left = Math.max(COMPATIBLE_MENU_VIEWPORT_PAD_PX, Math.min(maxLeft, rawLeft));

  const availableHeight = Math.max(
    180,
    viewport.height - COMPATIBLE_MENU_MIN_TOP_PX - COMPATIBLE_MENU_VIEWPORT_PAD_PX,
  );
  const maxHeight = Math.min(COMPATIBLE_MENU_MAX_HEIGHT_PX, availableHeight);
  const maxTop = Math.max(
    COMPATIBLE_MENU_MIN_TOP_PX,
    viewport.height - maxHeight - COMPATIBLE_MENU_VIEWPORT_PAD_PX,
  );
  const top = Math.max(COMPATIBLE_MENU_MIN_TOP_PX, Math.min(maxTop, position.y - 80));

  return { left, top, width, maxHeight };
}

export function CompatibleNodesMenu({
  side,
  nodeId,
  nodeKind,
  nodeTitle,
  portId,
  position,
  onClose,
  onConnect,
  onDisconnect,
}: CompatibleNodesMenuProps) {
  const { lang, t } = useLanguage();
  const displayNodeTitle = getNodeDisplayTitle(nodeKind, nodeTitle, lang);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const handleOutsidePointer = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (menuRef.current?.contains(target)) return;
      // Clicking the active port trigger itself is handled by WorkflowNode toggle.
      const portAnchor = target.closest?.('.single-port-anchor');
      if (
        portAnchor?.getAttribute('data-node-id') === nodeId &&
        portAnchor?.getAttribute('data-port-side') === side
      ) {
        return;
      }
      onCloseRef.current();
    };

    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event)) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      }
    };

    document.addEventListener('mousedown', handleOutsidePointer, true);
    window.addEventListener('keydown', handleGlobalKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handleOutsidePointer, true);
      window.removeEventListener('keydown', handleGlobalKeyDown, true);
    };
  }, [nodeId, side]);

  const { getNodes, getEdges } = useReactFlow();
  const allNodes = getNodes() as FlowNode[];
  const allEdges = getEdges() as FlowEdge[];

  const currentNode = allNodes.find((n) => n.id === nodeId);
  const nodesById = new Map<string, NodeLike>(
    allNodes.map((n) => [n.id, { id: n.id, kind: n.data.kind, config: n.data.config }]),
  );
  const myPorts = portsForKind(nodeKind);
  const allMyInputs = myPorts.inputs.filter((p) => p.connectable !== false);
  const allMyOutputs = myPorts.outputs.filter((p) => p.connectable !== false);
  const activeMyOutputs = currentNode
    ? allMyOutputs.filter((p) => isSourcePortActiveForNode(currentNode.data, p.id))
    : allMyOutputs;

  const selectedInputPort = side === 'in' && portId ? allMyInputs.find((p) => p.id === portId) : undefined;
  const selectedOutputPort = side === 'out' && portId ? allMyOutputs.find((p) => p.id === portId) : undefined;
  const myInputs = selectedInputPort ? [selectedInputPort] : allMyInputs;
  const myOutputs = selectedOutputPort ? [selectedOutputPort] : activeMyOutputs;
  const activePortDef = selectedInputPort ?? selectedOutputPort;

  const candidates: CompatibleCandidate[] = [];

  const isSourcePortActive = (srcNode: FlowNode, outPortId: string): boolean => (
    isSourcePortActiveForNode(srcNode.data, outPortId)
  );
  const canConnectAdditional = (srcNode: FlowNode, outPortId: string, dstNode: FlowNode, inPort: { id: string; multiple?: boolean }): boolean => (
    evaluateEdgeConnection({
      sourceNode: { id: srcNode.id, kind: srcNode.data.kind, config: srcNode.data.config },
      targetNode: { id: dstNode.id, kind: dstNode.data.kind, config: dstNode.data.config },
      sourceHandle: outPortId,
      targetHandle: inPort.id,
      edges: allEdges,
      supportedKinds: STUDIO_SUPPORTED_KINDS,
      nodesById,
    }).ok
  );

  if (side === 'in') {
    // Tìm mọi cặp cổng tương thích có thể TRUYỀN DỮ LIỆU VÀO node hiện tại (source -> currentNode)
    for (const sourceNode of allNodes) {
      if (sourceNode.id === nodeId) continue;
      const sourceOutputs = portsForKind(sourceNode.data.kind).outputs.filter((p) => p.connectable !== false);

      for (const outP of sourceOutputs) {
        if (!isSourcePortActive(sourceNode, outP.id)) continue;
        const effectiveOutType = effectiveOutputPortType(sourceNode.data, outP);
        for (const inP of myInputs) {
          if (portTypesCompatible(effectiveOutType, inP.type)) {
            const connectedEdge = allEdges.find(
              (e) =>
                e.source === sourceNode.id &&
                (e.sourceHandle === outP.id || (!e.sourceHandle && sourceOutputs.length === 1)) &&
                e.target === nodeId &&
                (e.targetHandle === inP.id || (!e.targetHandle && allMyInputs.length === 1)),
            );
            if (!connectedEdge && currentNode && !canConnectAdditional(sourceNode, outP.id, currentNode, inP)) continue;
            const outLabel = localizePortLabel(outP.label, lang);
            const inLabel = localizePortLabel(inP.label, lang);
            const inNote = localizePortNote(inP.note, lang);
            const portLabel = allMyInputs.length > 1 || sourceOutputs.length > 1
              ? `${outLabel} → ${inLabel} (${inNote || inP.type})`
              : `${outLabel} · ${effectiveOutType}`;
            candidates.push({
              node: sourceNode,
              pair: {
                sourceHandle: outP.id,
                targetHandle: inP.id,
                sourceType: effectiveOutType,
                targetType: inP.type,
                label: portLabel,
              },
              connectedEdgeId: connectedEdge?.id,
            });
          }
        }
      }
    }
  } else {
    // Tìm mọi cặp cổng tương thích có thể NHẬN DỮ LIỆU TỪ node hiện tại (currentNode -> targetNode)
    // Không dùng break cứng để hiển thị đầy đủ các cổng cùng kiểu (VD: Start & End của Interpolation).
    for (const targetNode of allNodes) {
      if (targetNode.id === nodeId) continue;
      const targetInputs = portsForKind(targetNode.data.kind).inputs.filter((p) => p.connectable !== false);

      for (const outP of myOutputs) {
        if (currentNode && !isSourcePortActive(currentNode, outP.id)) continue;
        const effectiveOutType = currentNode ? effectiveOutputPortType(currentNode.data, outP) : outP.type;
        for (const inP of targetInputs) {
          if (portTypesCompatible(effectiveOutType, inP.type)) {
            const connectedEdge = allEdges.find(
              (e) =>
                e.source === nodeId &&
                (e.sourceHandle === outP.id || (!e.sourceHandle && allMyOutputs.length === 1)) &&
                e.target === targetNode.id &&
                (e.targetHandle === inP.id || (!e.targetHandle && targetInputs.length === 1)),
            );
            if (!connectedEdge && currentNode && !canConnectAdditional(currentNode, outP.id, targetNode, inP)) continue;
            const inLabel = localizePortLabel(inP.label, lang);
            const inNote = localizePortNote(inP.note, lang);
            const portLabel = targetInputs.length > 1 || allMyOutputs.length > 1
              ? `→ ${inLabel} (${inNote || inP.type})`
              : `${inLabel} · ${inP.type}`;
            candidates.push({
              node: targetNode,
              pair: {
                sourceHandle: outP.id,
                targetHandle: inP.id,
                sourceType: effectiveOutType,
                targetType: inP.type,
                label: portLabel,
              },
              connectedEdgeId: connectedEdge?.id,
            });
          }
        }
      }
    }
  }

  // Danh sách các loại node tương thích có thể TẠO MỚI nhanh
  const quickSpawnKinds: Array<{ kind: string; label: string; icon: React.ComponentType<{ size?: number | string }> }> = [];
  if (side === 'in') {
    const acceptsTypes = new Set(myInputs.map((i) => i.type));
    if (acceptsTypes.has('PROMPT') || acceptsTypes.has('TEXT') || acceptsTypes.has('ANY')) {
      quickSpawnKinds.push({ kind: 'prompt', label: t('Prompt kịch bản', 'Script Prompt'), icon: MessageSquare });
      quickSpawnKinds.push({ kind: 'gemini', label: 'Gemini Enhance', icon: Sparkles });
    }
    if (acceptsTypes.has('IMAGE') || acceptsTypes.has('IMAGE_LIST') || acceptsTypes.has('MEDIA') || acceptsTypes.has('ANY')) {
      quickSpawnKinds.push({ kind: 't2i', label: 'Text to Image (Nano Banana)', icon: ImageIcon });
    }
    if (acceptsTypes.has('IMAGE') || acceptsTypes.has('MEDIA') || acceptsTypes.has('ANY')) {
      quickSpawnKinds.push({ kind: 'imageUpscale', label: 'Image Upscale (2K / 4K)', icon: Sparkles });
      quickSpawnKinds.push({ kind: 'storyboardSplit', label: t('Storyboard 9-Grid (Tách 9 cảnh)', 'Storyboard 9-Grid (Split 9 shots)'), icon: ImageIcon });
      quickSpawnKinds.push({ kind: 'imageInput', label: t('Ảnh cục bộ / Flow', 'Local / Flow Image'), icon: ImageIcon });
    }
    if (acceptsTypes.has('VIDEO') || acceptsTypes.has('MEDIA') || acceptsTypes.has('ANY')) {
      quickSpawnKinds.push({ kind: 't2v', label: 'Text to Video (Omni / Veo 3.1)', icon: Film });
      quickSpawnKinds.push({ kind: 'i2v', label: 'Image to Video (Omni / Veo 3.1)', icon: Film });
      quickSpawnKinds.push({ kind: 'videoInput', label: t('Video Flow có sẵn', 'Existing Flow Video'), icon: Film });
    }
  } else {
    const emitsTypes = new Set(
      myOutputs.map((o) => (currentNode ? effectiveOutputPortType(currentNode.data, o) : o.type)),
    );
    if (emitsTypes.has('PROMPT') || emitsTypes.has('TEXT')) {
      quickSpawnKinds.push({ kind: 't2i', label: 'Text to Image (Nano Banana)', icon: ImageIcon });
      quickSpawnKinds.push({ kind: 't2v', label: 'Text to Video (Omni / Veo 3.1)', icon: Film });
      quickSpawnKinds.push({ kind: 'gemini', label: 'Gemini Enhance', icon: Sparkles });
    }
    if (emitsTypes.has('IMAGE_LIST')) {
      quickSpawnKinds.push({ kind: 'imageSelect', label: t('Chọn ảnh từ batch (Select Image)', 'Select Image from Batch'), icon: ImageIcon });
    }
    if (emitsTypes.has('IMAGE')) {
      quickSpawnKinds.push({ kind: 'imageUpscale', label: 'Image Upscale (2K / 4K)', icon: Sparkles });
      quickSpawnKinds.push({ kind: 'storyboardSplit', label: t('Storyboard 9-Grid (Tách 9 cảnh)', 'Storyboard 9-Grid (Split 9 shots)'), icon: ImageIcon });
      quickSpawnKinds.push({ kind: 'i2v', label: 'Image to Video (Omni / Veo 3.1)', icon: Film });
      quickSpawnKinds.push({ kind: 'interpolation', label: 'Start - End Frame', icon: Film });
      quickSpawnKinds.push({ kind: 'download', label: t('Xuất ảnh', 'Export Image'), icon: ImageIcon });
    }
    if (emitsTypes.has('VIDEO')) {
      quickSpawnKinds.push({ kind: 'extend', label: t('Mở rộng / Chỉnh sửa video', 'Extend / Edit Video'), icon: Film });
      quickSpawnKinds.push({ kind: 'videoLastFrame', label: 'Video Last Frame', icon: ImageIcon });
      quickSpawnKinds.push({ kind: 'videoConcat', label: t('Ghép timeline (Stitch)', 'Stitch Timeline'), icon: Film });
      quickSpawnKinds.push({ kind: 'videoUpscale', label: t('Nâng cấp video 1080p / 4K', 'Video Upscale 1080p / 4K'), icon: Film });
      quickSpawnKinds.push({ kind: 'download', label: t('Xuất video', 'Export Video'), icon: Film });
    }
    if (emitsTypes.has('MEDIA')) {
      quickSpawnKinds.push({ kind: 'download', label: t('Xuất media', 'Export Media'), icon: ImageIcon });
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

  const preferredSourceHandle = side === 'out' ? (selectedOutputPort?.id ?? myOutputs[0]?.id) : undefined;
  const preferredTargetHandle = side === 'in' ? (selectedInputPort?.id ?? myInputs[0]?.id) : undefined;

  const spawnableKinds = quickSpawnKinds.filter(({ kind }) => {
    const anchor = allNodes.find((node) => node.id === nodeId);
    if (!anchor) return false;
    return Boolean(resolveSpawnConnection({
      kind,
      newId: '__preview_new_node__',
      sourceNode: side === 'out' ? anchor : undefined,
      targetNode: side === 'in' ? anchor : undefined,
      sourceHandle: preferredSourceHandle,
      targetHandle: preferredTargetHandle,
      edges: allEdges,
    }));
  });

  const handleSpawnAndConnect = (kind: string) => {
    window.dispatchEvent(
      new CustomEvent('flowgraph:spawn-and-connect', {
        detail: {
          kind,
          source: side === 'out' ? nodeId : undefined,
          sourceHandle: preferredSourceHandle,
          target: side === 'in' ? nodeId : undefined,
          targetHandle: preferredTargetHandle,
        },
      }),
    );
    onClose();
  };

  const bounds = computeCompatibleMenuBounds(side, position, {
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  });

  const activePortLabel = activePortDef ? localizePortLabel(activePortDef.label, lang) : '';
  const activePortNote = activePortDef ? localizePortNote(activePortDef.note, lang) : '';

  return createPortal(
    <div
      ref={menuRef}
      role="dialog"
      aria-label={
        side === 'in'
          ? t('Gợi ý nối cổng vào cho {title}', 'Input port connections for {title}', { title: displayNodeTitle })
          : t('Gợi ý nối cổng ra cho {title}', 'Output port connections for {title}', { title: displayNodeTitle })
      }
      className="compatible-nodes-popover-menu nodrag nopan nowheel"
      style={{
        position: 'fixed',
        left: `${bounds.left}px`,
        top: `${bounds.top}px`,
        width: `${bounds.width}px`,
        maxHeight: `${bounds.maxHeight}px`,
        zIndex: 100000,
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className="cmp-menu-header">
        <div className="cmp-menu-title-wrap">
          <span className={`cmp-menu-side-badge ${side}`}>
            {side === 'in' ? <ArrowDownLeft size={12} aria-hidden="true" /> : <ArrowUpRight size={12} aria-hidden="true" />}
            {side === 'in' ? t('CỔNG VÀO', 'INPUT PORT') : t('CỔNG RA', 'OUTPUT PORT')}
            {activePortDef ? ` · ${activePortLabel}` : ''}
          </span>
          <h4 className="cmp-menu-node-title" title={displayNodeTitle} style={{ minWidth: 0 }}>
            {displayNodeTitle}
          </h4>
        </div>
        <button
          type="button"
          className="cmp-menu-close-btn"
          onClick={onClose}
          aria-label={t('Đóng menu', 'Close menu')}
          title={t('Đóng (Esc)', 'Close (Esc)')}
        >
          <X size={13} aria-hidden="true" />
        </button>
      </div>

      <div className="cmp-menu-subtitle">
        {side === 'in'
          ? (activePortDef
            ? t('Chọn node truyền vào cổng {label} ({note}):', 'Choose a node feeding into {label} ({note}):', {
              label: activePortLabel,
              note: activePortNote,
            })
            : t('Chọn node trên canvas để truyền dữ liệu vào đây:', 'Choose a canvas node to send data here:'))
          : (activePortDef
            ? t('Chọn cổng đích nhận từ {label} ({note}):', 'Choose a target port receiving from {label} ({note}):', {
              label: activePortLabel,
              note: activePortNote,
            })
            : t('Chọn node trên canvas để nhận dữ liệu từ đây:', 'Choose a canvas node to receive data from here:'))}
      </div>

      {/* Danh sách Node tương thích trên Canvas */}
      <div className="cmp-menu-section-label" style={{ fontVariantNumeric: 'tabular-nums' }}>
        {t('Node trên canvas ({count})', 'Canvas nodes ({count})', { count: candidates.length })}
      </div>

      <div className="cmp-menu-list">
        {candidates.length === 0 ? (
          <div className="cmp-empty-item">
            <span>{t('Chưa có node tương thích nào trên canvas.', 'No compatible nodes on the canvas yet.')}</span>
          </div>
        ) : (
          candidates.map((cand) => {
            const candidateKey = `${cand.node.id}:${cand.pair.sourceHandle}->${cand.pair.targetHandle}`;
            const candidateTitle = getNodeDisplayTitle(cand.node.data.kind, cand.node.data.title, lang);
            return (
              <div
                key={candidateKey}
                className={`cmp-node-item ${cand.connectedEdgeId ? 'already-connected' : ''}`}
                style={{ minWidth: 0 }}
                onClick={() => handleConnectCandidate(cand)}
                title={
                  cand.connectedEdgeId
                    ? t('Đã nối — dùng nút Ngắt để tháo dây', 'Connected — click Unlink to disconnect')
                    : t('Nhấn để tạo dây nối ngay', 'Click to connect now')
                }
              >
                <button
                  type="button"
                  className="cmp-node-item-left"
                  style={{ background: 'transparent', border: 'none', padding: 0, textAlign: 'left', font: 'inherit', color: 'inherit', cursor: 'pointer', flex: 1, minWidth: 0 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleConnectCandidate(cand);
                  }}
                >
                  <span className={`cmp-item-icon ${cand.node.data.tone || 'purple'}`} aria-hidden="true">
                    <NodeIcon kind={cand.node.data.kind} size={12} />
                  </span>
                  <span className="cmp-item-info" style={{ minWidth: 0, flex: '1 1 auto', overflow: 'hidden' }}>
                    <strong
                      className="cmp-item-title"
                      title={candidateTitle}
                      style={{ minWidth: 0, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    >
                      {candidateTitle}
                    </strong>
                    <span
                      className="cmp-item-type"
                      title={cand.pair.label}
                      style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}
                    >
                      {cand.pair.label}
                    </span>
                  </span>
                </button>

                <div className="cmp-node-item-right" style={{ flexShrink: 0 }}>
                  {cand.connectedEdgeId ? (
                    <button
                      type="button"
                      className="cmp-disconnect-btn"
                      aria-label={t('Ngắt kết nối với {title} ({port})', 'Disconnect from {title} ({port})', {
                        title: candidateTitle,
                        port: cand.pair.targetHandle,
                      })}
                      title={t('Ngắt dây nối này (Ctrl+Z để hoàn tác)', 'Disconnect this edge (Ctrl+Z to undo)')}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDisconnectCandidate(cand);
                      }}
                    >
                      <Unplug size={11} aria-hidden="true" /> {t('Ngắt', 'Unlink')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="cmp-connect-btn"
                      aria-label={t('Nối {title} ({port})', 'Connect {title} ({port})', {
                        title: candidateTitle,
                        port: cand.pair.targetHandle,
                      })}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleConnectCandidate(cand);
                      }}
                    >
                      {t('Nối', 'Connect')}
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
            {t('Tạo mới & nối tức thì', 'Create & connect instantly')}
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
                  title={t('Tạo node {label} và nối tự động', 'Create {label} node and connect automatically', { label: q.label })}
                >
                  <span aria-hidden="true" style={{ display: 'inline-flex', flexShrink: 0 }}>
                    <IconComp size={11} />
                  </span>
                  <span>{q.label}</span>
                  <Plus size={11} className="cmp-quick-plus" aria-hidden="true" />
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
