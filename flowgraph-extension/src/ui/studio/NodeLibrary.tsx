// NodeLibrary.tsx — Node palette sidebar component.
// Extracted from main.tsx to reduce file size (FG refactor).
// Shows categorized draggable node types, search, filter pills.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { NodeIcon } from './WorkflowNode';
import { palette, type PaletteSpec } from './model';

export interface NodeLibraryProps {
  search: string;
  setSearch: (value: string) => void;
  locked: boolean;
  onOpenTemplatesModal?: () => void;
  onAddNode?: (spec: PaletteSpec) => void;
  onClose?: () => void;
}

// 8 standard categories aligned with semantic UX architecture
const CATEGORIES = [
  { id: 'input',     name: 'ĐẦU VÀO',          kinds: ['prompt', 'imageInput', 'videoInput'] },
  { id: 'ai',        name: 'AI & TĂNG CƯỜNG',  kinds: ['gemini', 'creationAgent'] },
  { id: 'image',     name: 'ẢNH',              kinds: ['t2i', 'imageSelect', 'imageUpscale', 'imageWatermarkRemove', 'storyboardSplit', 'imageTransform'] },
  { id: 'video',     name: 'VIDEO',            kinds: ['t2v', 'i2v', 'interpolation', 'extend', 'videoWatermarkRemove', 'videoUpscale', 'videoLastFrame', 'videoConcat'] },
  { id: 'character', name: 'NHÂN VẬT',         kinds: ['characterAssign', 'likenessCheck', 'likenessList'] },
  { id: 'output',    name: 'ĐẦU RA',           kinds: ['download'] },
  { id: 'logic',     name: 'LOGIC & ĐIỀU KHIỂN', kinds: ['condition', 'delay', 'note', 'cancelGeneration'] },
];

// Filter keys stay as logic values; these are the Vietnamese display labels.
const FILTER_LABELS: Record<'All' | 'Image' | 'Video' | 'Utility', string> = {
  All: 'Tất cả',
  Image: 'Ảnh',
  Video: 'Video',
  Utility: 'Tiện ích',
};

function NodeLibraryImpl({
  search,
  setSearch,
  locked,
  onAddNode,
  onClose,
}: NodeLibraryProps) {
  const [activeFilter, setActiveFilter] = useState<'All' | 'Image' | 'Video' | 'Utility'>('All');
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const categoryGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matches = (node: PaletteSpec): boolean => {
      const matchesSearch = !q || `${node.title} ${node.subtitle} ${node.kind}`.toLowerCase().includes(q);
      if (!matchesSearch) return false;
      if (activeFilter === 'All') return true;
      if (activeFilter === 'Image') return node.group === 'Image' || node.kind.toLowerCase().includes('image') || node.kind === 't2i';
      if (activeFilter === 'Video') return node.group === 'Video' || node.kind.toLowerCase().includes('video') || node.kind === 't2v' || node.kind === 'i2v';
      if (activeFilter === 'Utility') return (node.group as string) === 'Utility' || (node.group as string) === 'Logic' || node.kind === 'prompt';
      return true;
    };
    return CATEGORIES
      .map((cat) => ({
        ...cat,
        nodes: palette.filter((node) => cat.kinds.includes(node.kind) && matches(node)),
      }))
      .filter((cat) => cat.nodes.length > 0);
  }, [search, activeFilter]);

  const dragStart = (event: React.DragEvent, spec: PaletteSpec): void => {
    event.dataTransfer.effectAllowed = 'all';
    (window as unknown as Record<string, unknown>).__draggedPaletteSpec = spec;
    try {
      event.dataTransfer.setData('application/flowgraph-node', JSON.stringify(spec));
      event.dataTransfer.setData('text/plain', JSON.stringify(spec));
    } catch { /* ignore */ }
  };

  return (
    <aside className={`node-library modern-sidebar ${locked ? 'node-library-locked' : ''}`} aria-label="Thư viện Node">
      {/* Header: title + close button */}
      <div className="sidebar-modern-header">
        <span className="sidebar-modern-title">Nodes</span>
        {onClose && (
          <button type="button" className="sidebar-close-btn" onClick={onClose} title="Thu gọn danh sách Nodes" aria-label="Thu gọn Node Library">
            <X size={15} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Search box with ⌘K shortcut */}
      <div className="sidebar-modern-search">
        <Search size={14} className="search-icon-left" aria-hidden="true" />
        <input
          ref={searchRef}
          id="sidebar-node-search"
          type="text"
          placeholder="Tìm kiếm node..."
          aria-label="Tìm kiếm Node trong thư viện"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {search && <button type="button" className="sidebar-search-clear" title="Xóa tìm kiếm" aria-label="Xóa tìm kiếm node" onClick={() => { setSearch(''); searchRef.current?.focus(); }}><X size={13} aria-hidden="true" /></button>}
      </div>

      {/* Filter pills */}
      <div className="sidebar-filter-pills" role="group" aria-label="Lọc loại node">
        {(['All', 'Image', 'Video', 'Utility'] as const).map((filter) => {
          const isDisabled = filter === 'Utility';
          return (
            <button
              key={filter}
              type="button"
              disabled={isDisabled}
              title={isDisabled ? 'Tạm vô hiệu hóa' : undefined}
              aria-pressed={activeFilter === filter}
              className={`filter-pill-btn ${activeFilter === filter ? 'active' : ''}`}
              onClick={() => { if (!isDisabled) setActiveFilter(filter); }}
            >
              {FILTER_LABELS[filter]}
            </button>
          );
        })}
      </div>

      {/* Node list grouped by category */}
      <div className="sidebar-nodes-list">
        {categoryGroups.length === 0 ? (
          <div
            className="sidebar-empty-state"
            role="status"
            style={{
              padding: '20px 12px',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 8,
              color: 'var(--muted, #94a3b8)',
              fontSize: 12,
              lineHeight: 1.45,
            }}
          >
            <span>Không tìm thấy node phù hợp.</span>
            {(search || activeFilter !== 'All') && (
              <button
                type="button"
                className="fg-btn"
                style={{ minHeight: 28, padding: '0 10px', fontSize: 11.5 }}
                onClick={() => {
                  setSearch('');
                  setActiveFilter('All');
                  searchRef.current?.focus();
                }}
              >
                Xóa bộ lọc
              </button>
            )}
          </div>
        ) : (
          categoryGroups.map((cat) => {
            const categoryNodes = cat.nodes;

            return (
              <div key={cat.id} className="sidebar-category-group">
                <div className="sidebar-category-title">{cat.name}</div>
                <div className="sidebar-category-items">
                  {categoryNodes.map((node) => {
                    const disabled = locked || Boolean(node.paletteDisabled);
                    return (
                      <button
                        type="button"
                        key={node.kind}
                        className={`palette-node compact modern-node-row tone-${node.tone} ${node.paletteDisabled ? 'is-disabled' : ''}`}
                        draggable={!disabled}
                        onDragStart={disabled ? undefined : (event) => dragStart(event, node)}
                        onDoubleClick={disabled ? undefined : () => onAddNode?.(node)}
                        onKeyDown={disabled ? undefined : (event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            onAddNode?.(node);
                          }
                        }}
                        title={
                          node.paletteDisabled
                            ? `${node.title} — ${node.subtitle}`
                            : `${node.title} — ${node.subtitle} (Kéo vào Canvas, Click đúp hoặc nhấn Enter để thêm)`
                        }
                        aria-disabled={disabled}
                        tabIndex={disabled ? -1 : 0}
                      >
                        <span className={`palette-icon ${node.tone}`} aria-hidden="true">
                          <NodeIcon kind={node.kind} size={15} />
                        </span>
                        <span className="palette-node-title" style={{ minWidth: 0, overflowWrap: 'anywhere', textAlign: 'left' }}>{node.title}</span>
                        {node.experimental ? (
                          <span className="palette-experimental-badge" title="Tính năng thử nghiệm, có thể bị nhà cung cấp chặn">Thử nghiệm</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}

export const NodeLibrary = React.memo(NodeLibraryImpl);
