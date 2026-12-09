import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import {
  Activity, CheckCircle2, XCircle, AlertTriangle, Clock, RefreshCw,
  Copy, Check, Trash2, Terminal
} from 'lucide-react';
import { isImeComposing } from './canvasKeyboard';
import { RUN_HISTORY_KEY, RUN_HISTORY_CHANGED, scopedRunHistory, clearScopedRunHistory, logEventStatus, safeLogText } from './workflowLog';

interface NodeRunLog {
  nodeId: string;
  status: 'success' | 'failed' | 'skipped';
  errorCode?: string;
  errorMessage?: string;
  diagnosticId?: string;
  result?: {
    type: 'image' | 'video';
    mediaId?: string;
    mimeType?: string;
    fileName?: string;
  };
}

interface RunRecord {
  runId: string;
  workflowId: string;
  workflowName: string;
  status: 'success' | 'failed' | 'cancelled' | 'paused';
  projectId: string;
  projectName: string;
  startedAt: string;
  finishedAt: string;
  nodeRuns: NodeRunLog[];
}

interface LiveRunEvent {
  timestamp?: number | string;
  nodeId?: string;
  kind?: string;
  type?: string;
  status?: string;
  message?: string;
  error?: { code?: string; message?: string };
  telemetry?: {
    code?: string;
    requestId?: string;
    fromTabId?: number;
    toTabId?: number;
  };
  result?: {
    mediaId?: string;
    type?: string;
  };
  [key: string]: unknown;
}

interface DebugLogDrawerProps {
  projectId?: string;
  workflowId: string;
  open: boolean;
  onClose: () => void;
  nodeTitles?: Record<string, string>;
  activeLiveEvents?: LiveRunEvent[];
  liveStatus?: string;
}

// Vietnamese labels for run status badges (was raw SUCCESS/FAILED/CANCELLED).
const RUN_STATUS_LABELS: Record<string, string> = {
  success: 'THÀNH CÔNG',
  failed: 'LỖI',
  cancelled: 'ĐÃ HỦY',
  paused: 'TẠM DỪNG',
};

export function DebugLogDrawer({ projectId, workflowId, open, onClose, nodeTitles = {}, activeLiveEvents = [], liveStatus }: DebugLogDrawerProps) {
  const [historyVersion, setHistoryVersion] = useState(0);
  const [selectedRunId, setSelectedRunId] = useState<string>('');
  const [clearError, setClearError] = useState('');
  const [copiedId, setCopiedId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'realtime' | 'history'>('realtime');
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [drawerHeight, setDrawerHeight] = useState(380);
  const resizeControllerRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const clearTriggerRef = useRef<HTMLButtonElement | null>(null);
  const clearCancelRef = useRef<HTMLButtonElement | null>(null);
  const wasClearConfirmOpenRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      resizeControllerRef.current?.abort();
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);
  useEffect(() => {
    if (clearConfirmOpen) {
      clearCancelRef.current?.focus();
    } else if (wasClearConfirmOpenRef.current) {
      clearTriggerRef.current?.focus();
    }
    wasClearConfirmOpenRef.current = clearConfirmOpen;
  }, [clearConfirmOpen]);
  const clampHeight = (height: number) => Math.max(190, Math.min(height, window.innerHeight - 90));
  const beginResize = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    resizeControllerRef.current?.abort();
    const controller = new AbortController();
    resizeControllerRef.current = controller;
    const startY = event.clientY;
    const startHeight = drawerHeight;
    window.addEventListener('pointermove', next => {
      setDrawerHeight(clampHeight(startHeight + startY - next.clientY));
    }, { signal: controller.signal });
    window.addEventListener('pointerup', () => controller.abort(), { once: true, signal: controller.signal });
    window.addEventListener('pointercancel', () => controller.abort(), { once: true, signal: controller.signal });
    window.addEventListener('blur', () => controller.abort(), { once: true, signal: controller.signal });
  };

  const loadHistory = React.useCallback(() => {
    setClearError('');
    setHistoryVersion((v) => v + 1);
  }, []);

  const { runs, readError } = useMemo(() => {
    if (!open) return { runs: [] as RunRecord[], readError: '' };
    void historyVersion;
    try {
      const parsed = scopedRunHistory(localStorage.getItem(RUN_HISTORY_KEY), { projectId, workflowId }) as RunRecord[];
      return { runs: parsed, readError: '' };
    } catch {
      return { runs: [] as RunRecord[], readError: 'Không đọc được lịch sử chạy.' };
    }
  }, [open, projectId, workflowId, historyVersion]);

  const historyError = clearError || readError;

  useEffect(() => {
    if (!open) return;
    window.addEventListener(RUN_HISTORY_CHANGED, loadHistory);
    window.addEventListener('storage', loadHistory);
    return () => {
      window.removeEventListener(RUN_HISTORY_CHANGED, loadHistory);
      window.removeEventListener('storage', loadHistory);
    };
  }, [open, loadHistory]);

  const onCloseRef = useRef(onClose);
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event) || event.defaultPrevented) return;
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (clearConfirmOpen) setClearConfirmOpen(false);
      else onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, clearConfirmOpen]);

  const clearHistory = () => {
    try {
      const next = clearScopedRunHistory(localStorage.getItem(RUN_HISTORY_KEY), { projectId, workflowId });
      localStorage.setItem(RUN_HISTORY_KEY, next);
      window.dispatchEvent(new Event(RUN_HISTORY_CHANGED));
      setClearConfirmOpen(false);
      loadHistory();
    } catch {
      setClearError('Không thể xóa lịch sử của workflow này.');
      setClearConfirmOpen(false);
    }
  };

  const handleCopy = (text: string, id: string) => {
    if (!navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(text).then(
      () => {
        if (!mountedRef.current) return;
        setCopiedId(id);
        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => {
          copyTimerRef.current = null;
          if (mountedRef.current) setCopiedId('');
        }, 2000);
      },
      () => {
        if (mountedRef.current) setCopiedId('');
      },
    );
  };

  if (!open) return null;

  const currentRun = runs.find((r) => r.runId === selectedRunId) || runs[0];

  return (
    <aside className="debug-log-drawer" aria-label="Nhật ký chạy workflow" style={{ height: drawerHeight }}>
      <div className="debug-resize-grip" role="separator" tabIndex={0}
        aria-label="Thay đổi chiều cao nhật ký" aria-orientation="horizontal"
        aria-valuemin={190} aria-valuemax={Math.max(190, window.innerHeight - 90)} aria-valuenow={drawerHeight}
        onPointerDown={beginResize}
        onKeyDown={event => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          setDrawerHeight(h => clampHeight(h + (event.key === 'ArrowUp' ? 20 : -20)));
        }}>
        <span aria-hidden="true" />
      </div>
      <div className="debug-log-header" style={{ gap: 10 }}>
        <div className="debug-header-title" style={{ minWidth: 0, flex: '1 1 auto' }}>
          <Terminal size={16} className="text-purple" aria-hidden="true" style={{ flexShrink: 0 }} />
          <span style={{ whiteSpace: 'nowrap' }}>Nhật ký chạy workflow</span>
          <span className="debug-run-count" style={{ fontVariantNumeric: 'tabular-nums', flexShrink: 0, whiteSpace: 'nowrap' }}>
            {runs.length} lượt
          </span>
          <div className="debug-mode-toggles" style={{ flexShrink: 0 }}>
            <button
              type="button"
              className={`debug-mode-btn ${activeTab === 'realtime' ? 'active' : ''}`}
              aria-pressed={activeTab === 'realtime'}
              style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}
              onClick={() => setActiveTab('realtime')}
            >
              <span className="live-dot" aria-hidden="true" /> Trực tiếp ({activeLiveEvents.length})
            </button>
            <button
              type="button"
              className={`debug-mode-btn ${activeTab === 'history' ? 'active' : ''}`}
              aria-pressed={activeTab === 'history'}
              style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}
              onClick={() => setActiveTab('history')}
            >
              Lịch sử ({runs.length})
            </button>
          </div>
        </div>
        <div className="debug-header-actions" style={{ flexShrink: 0 }}>
          <button type="button" className="debug-icon-btn" onClick={loadHistory} title="Làm mới log" aria-label="Làm mới log">
            <RefreshCw size={13} aria-hidden="true" />
          </button>
          <button
            ref={clearTriggerRef}
            type="button"
            className="debug-icon-btn"
            disabled={runs.length === 0}
            onClick={() => setClearConfirmOpen(true)}
            title={runs.length === 0 ? 'Chưa có lịch sử chạy để xóa' : 'Xóa lịch sử'}
            aria-label="Xóa lịch sử chạy"
          >
            <Trash2 size={13} aria-hidden="true" />
          </button>
          <button type="button" className="debug-close-btn" onClick={onClose} title="Đóng bảng" aria-label="Đóng bảng nhật ký">
            ✕
          </button>
        </div>
      </div>

      {clearConfirmOpen && (
        <div
          className="debug-clear-confirm"
          role="alertdialog"
          aria-modal="true"
          aria-label="Xác nhận xóa lịch sử chạy"
          onKeyDown={(event) => {
            if (isImeComposing(event)) return;
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setClearConfirmOpen(false);
            }
          }}
        >
          <span>Xóa lịch sử chạy của workflow hiện tại?</span>
          <button ref={clearCancelRef} type="button" className="fg-btn" onClick={() => setClearConfirmOpen(false)}>Hủy</button>
          <button type="button" className="fg-btn fg-btn-danger" onClick={clearHistory}>Xóa</button>
        </div>
      )}

      {historyError && <div role="alert">{historyError}</div>}
      <div className="debug-log-body">
        {activeTab === 'realtime' ? (
          <div className="debug-realtime-view" style={{ minWidth: 0 }}>
            <div className="debug-realtime-toolbar">
              <div className="debug-realtime-status">
                <span className={`realtime-pulse ${liveStatus === 'running' ? 'active' : ''}`} aria-hidden="true" />
                <span>Trạng thái luồng: <strong>{liveStatus === 'running' ? 'Đang chạy' : 'Sẵn sàng'}</strong></span>
              </div>
              <div className="debug-realtime-meta" style={{ fontVariantNumeric: 'tabular-nums' }}>
                <span className="debug-event-counter">Sự kiện: <strong>{activeLiveEvents.length}</strong></span>
                {activeLiveEvents.length > 0 && (
                  <button
                    type="button"
                    className="debug-copy-inline-btn"
                    onClick={() => {
                      const lines = activeLiveEvents.map((evt) => {
                        const t = new Date(evt.timestamp || Date.now()).toISOString();
                        const title = (evt.nodeId ? nodeTitles[evt.nodeId] : undefined) || evt.nodeId || 'System';
                        const detail = evt.error
                          ? `${evt.error.code}: ${evt.error.message}`
                          : evt.message || (evt.result?.mediaId ? `Media ID: ${safeLogText(evt.result.mediaId)}` : '');
                        return safeLogText(`[${t}] [${evt.kind || evt.type || 'NODE'}] ${title} (${logEventStatus(evt)}) ${detail}`.trim());
                      });
                      handleCopy(lines.join('\n'), 'realtime-all');
                    }}
                    title="Sao chép toàn bộ log trực tiếp"
                  >
                    {copiedId === 'realtime-all' ? (
                      <><Check size={12} aria-hidden="true" /> Đã chép</>
                    ) : (
                      <><Copy size={12} aria-hidden="true" /> Sao chép log</>
                    )}
                  </button>
                )}
              </div>
            </div>
            <div className="debug-realtime-stream">
              {activeLiveEvents.length === 0 ? (
                <div className="debug-empty-detail">
                  <div className="debug-empty-card">
                    <Activity size={18} aria-hidden="true" className="debug-empty-icon" />
                    <div className="debug-empty-title">Chưa có sự kiện trực tiếp</div>
                    <p className="debug-empty-desc">
                      Bấm <strong>Chạy workflow</strong> để theo dõi log thời gian thực theo từng mili-giây, hoặc chuyển sang tab <strong>Lịch sử</strong> để xem các phiên chạy trước.
                    </p>
                  </div>
                </div>
              ) : (
                activeLiveEvents.map((evt, idx) => {
                  const isErr = logEventStatus(evt) === 'failed' || evt.kind?.includes('error');
                  const isWarn = logEventStatus(evt) === 'warning' || evt.kind?.includes('focus:steal');
                  const isSuccess = logEventStatus(evt) === 'success' || evt.kind?.includes('result');
                  const nodeTitle = safeLogText((evt.nodeId ? nodeTitles[evt.nodeId] : undefined) || evt.nodeId || 'System');
                  return (
                    <div key={idx} className={`realtime-event-row ${isErr ? 'event-error' : isWarn ? 'event-warning' : isSuccess ? 'event-success' : 'event-info'}`}>
                      <span className="realtime-time" style={{ fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                        {(() => {
                          const d = new Date(evt.timestamp || Date.now());
                          const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
                          const ms = String(d.getMilliseconds()).padStart(3, '0');
                          return `${timeStr}.${ms}`;
                        })()}
                      </span>
                      <span className="realtime-kind" style={{ flexShrink: 0 }}>[{evt.kind || evt.type || 'NODE'}]</span>
                      <strong
                        className="realtime-node"
                        title={nodeTitle}
                        style={{ minWidth: 0, maxWidth: '45%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                      >
                        {nodeTitle}
                      </strong>
                      <span className={`realtime-badge ${logEventStatus(evt)}`} style={{ flexShrink: 0 }}>{(logEventStatus(evt)).toUpperCase()}</span>
                      {evt.error && (
                        <div className="realtime-err-detail" style={{ overflowWrap: 'anywhere' }}>
                          <code>{safeLogText(evt.error.code)}</code>: {safeLogText(evt.error.message)}
                        </div>
                      )}
                      {evt.message && !evt.error && (
                        <div className="realtime-event-detail" style={{ fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
                          {evt.telemetry?.code && <><code>{evt.telemetry.code}</code>: </>}
                          {safeLogText(evt.message)}
                          {evt.telemetry?.requestId && <> · request <code>{evt.telemetry.requestId}</code></>}
                          {evt.telemetry?.fromTabId !== undefined && evt.telemetry?.toTabId !== undefined && (
                            <> · tab <code>{evt.telemetry.fromTabId}</code> → <code>{evt.telemetry.toTabId}</code></>
                          )}
                        </div>
                      )}
                      {evt.result?.mediaId && (
                        <div className="realtime-media-detail" style={{ fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
                          Media ID: <code>{safeLogText(evt.result.mediaId)}</code> ({evt.result.type})
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Cột trái: Danh sách các phiên chạy */}
            <div className="debug-runs-sidebar" style={{ flexShrink: 0 }}>
              <div className="debug-section-label">LỊCH SỬ PHIÊN CHẠY</div>
              {runs.length === 0 ? (
                <div className="debug-empty">Chưa có dữ liệu phiên chạy nào. Bấm Chạy workflow để bắt đầu.</div>
              ) : (
                <div className="debug-runs-list">
                  {runs.map((r) => {
                    const isSelected = r.runId === (currentRun?.runId);
                    const hasFail = r.status === 'failed';
                    const successCount = r.nodeRuns?.filter((n) => n.status === 'success').length || 0;
                    const totalCount = r.nodeRuns?.length || 0;
                    const timeStr = new Date(r.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
                    const runName = safeLogText(r.workflowName) || 'Workflow';

                    return (
                      <div
                        key={r.runId}
                        className={`debug-run-item ${isSelected ? 'selected' : ''} ${hasFail ? 'is-failed' : 'is-success'}`}
                        role="button"
                        tabIndex={0}
                        aria-pressed={isSelected}
                        onClick={() => setSelectedRunId(r.runId)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            setSelectedRunId(r.runId);
                          }
                        }}
                      >
                        <div className="debug-run-top" style={{ minWidth: 0 }}>
                          <span className={`debug-status-dot ${r.status}`} aria-hidden="true" />
                          <strong className="debug-run-name" title={runName} style={{ minWidth: 0 }}>{runName}</strong>
                          <span className="debug-run-time" style={{ fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{timeStr}</span>
                        </div>
                        <div className="debug-run-stats" style={{ fontVariantNumeric: 'tabular-nums' }}>
                          <span>Đạt: {successCount}/{totalCount} nodes</span>
                          <span className={`debug-badge ${r.status}`}>{RUN_STATUS_LABELS[r.status] ?? r.status}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Cột phải: Chi tiết từng node của phiên đang chọn */}
            <div className="debug-details-view" style={{ minWidth: 0 }}>
              {!currentRun ? (
                <div className="debug-empty-detail">Chọn một phiên chạy để xem chi tiết từng bước.</div>
              ) : (
                <>
                  <div className="debug-run-banner" style={{ gap: 12 }}>
                    <div className="debug-banner-main" style={{ minWidth: 0, flex: '1 1 auto' }}>
                      <h3 style={{ overflowWrap: 'anywhere' }}>{safeLogText(currentRun.workflowName)}</h3>
                      <div className="debug-banner-meta" style={{ fontVariantNumeric: 'tabular-nums', flexWrap: 'wrap' }}>
                        <span>ID: <code title={currentRun.runId}>{currentRun.runId.slice(0, 8)}</code></span>
                        <span>Bắt đầu: {new Date(currentRun.startedAt).toLocaleTimeString()}</span>
                        <span>Kết thúc: {new Date(currentRun.finishedAt).toLocaleTimeString()}</span>
                      </div>
                    </div>
                    <div className={`debug-run-outcome ${currentRun.status}`} style={{ flexShrink: 0, whiteSpace: 'nowrap' }}>
                      {currentRun.status === 'success' ? (
                        <><CheckCircle2 size={16} aria-hidden="true" /> HOÀN THÀNH TOÀN DIỆN</>
                      ) : (
                        <><AlertTriangle size={16} aria-hidden="true" /> {RUN_STATUS_LABELS[currentRun.status]}</>
                      )}
                    </div>
                  </div>

                  <button type="button" className="debug-copy-inline-btn" onClick={() => {
                    const report = {
                      runId: safeLogText(currentRun.runId),
                      projectId: safeLogText(currentRun.projectId),
                      workflowId: safeLogText(currentRun.workflowId),
                      workflowName: safeLogText(currentRun.workflowName),
                      status: currentRun.status,
                      startedAt: currentRun.startedAt,
                      finishedAt: currentRun.finishedAt,
                      nodeRuns: currentRun.nodeRuns.map(node => ({
                        nodeId: safeLogText(node.nodeId), status: node.status,
                        errorCode: safeLogText(node.errorCode),
                        errorMessage: safeLogText(node.errorMessage),
                        diagnosticId: safeLogText(node.diagnosticId),
                        mediaId: safeLogText(node.result?.mediaId),
                      })),
                    };
                    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
                    const anchor = document.createElement('a');
                    anchor.href = url;
                    anchor.download = 'workflow-run.json';
                    anchor.click();
                    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                  }}>Xuất nhật ký JSON</button>
                  <div className="debug-nodes-container">
                    <div className="debug-section-label" style={{ fontVariantNumeric: 'tabular-nums' }}>
                      TIẾN TRÌNH CHI TIẾT TỪNG NODE ({currentRun.nodeRuns?.length || 0} nodes)
                    </div>
                    <div className="debug-node-list">
                      {currentRun.nodeRuns?.map((node, idx) => {
                        const nodeTitle = safeLogText(nodeTitles[node.nodeId] || node.nodeId);
                        const isError = node.status === 'failed';
                        const isSuccess = node.status === 'success';

                        return (
                          <div key={`${node.nodeId}-${idx}`} className={`debug-node-card ${node.status}`}>
                            <div className="debug-node-card-top" style={{ gap: 8 }}>
                              <div className="debug-node-title-wrap" style={{ minWidth: 0, flex: '1 1 auto', overflow: 'hidden' }}>
                                {isSuccess ? (
                                  <CheckCircle2 size={14} className="icon-success" aria-hidden="true" style={{ flexShrink: 0 }} />
                                ) : isError ? (
                                  <XCircle size={14} className="icon-failed" aria-hidden="true" style={{ flexShrink: 0 }} />
                                ) : (
                                  <Clock size={14} className="icon-skipped" aria-hidden="true" style={{ flexShrink: 0 }} />
                                )}
                                <span
                                  className="debug-node-title"
                                  title={nodeTitle}
                                  style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                                >
                                  {nodeTitle}
                                </span>
                                <code
                                  className="debug-node-id"
                                  title={node.nodeId}
                                  style={{
                                    minWidth: 0,
                                    maxWidth: 160,
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                    fontVariantNumeric: 'tabular-nums',
                                  }}
                                >
                                  ({node.nodeId})
                                </code>
                              </div>
                              <span className={`debug-pill ${node.status}`} style={{ flexShrink: 0 }}>
                                {node.status.toUpperCase()}
                              </span>
                            </div>

                            {/* Nếu có lỗi thì bung hộp thoại phân tích lỗi chi tiết */}
                            {isError && (
                              <div className="debug-error-box">
                                <div className="debug-error-head" style={{ gap: 8, flexWrap: 'wrap' }}>
                                  <span className="debug-error-code">Mã lỗi: {safeLogText(node.errorCode) || 'RUNTIME_ERROR'}</span>
                                  {node.diagnosticId && (
                                    <span className="debug-diag-id" style={{ fontVariantNumeric: 'tabular-nums' }}>
                                      Diag ID: {safeLogText(node.diagnosticId)}
                                    </span>
                                  )}
                                </div>
                                <div className="debug-error-msg" style={{ overflowWrap: 'anywhere' }}>
                                  {safeLogText(node.errorMessage) || 'Không nhận được thông điệp lỗi cụ thể từ executor.'}
                                </div>
                              </div>
                            )}

                            {/* Nếu thành công và có sản phẩm mediaId thì hiển thị */}
                            {isSuccess && node.result?.mediaId && (
                              <div className="debug-success-box" style={{ minWidth: 0 }}>
                                <span className="debug-media-label" style={{ flexShrink: 0 }}>
                                  Kết quả ({node.result.type?.toUpperCase()}):
                                </span>
                                <code
                                  className="debug-media-id"
                                  title={safeLogText(node.result.mediaId)}
                                  style={{
                                    minWidth: 0,
                                    flex: '1 1 auto',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                    fontVariantNumeric: 'tabular-nums',
                                  }}
                                >
                                  {safeLogText(node.result.mediaId)}
                                </code>
                                <button
                                  type="button"
                                  className="debug-copy-btn"
                                  style={{ flexShrink: 0 }}
                                  onClick={() => handleCopy(safeLogText(node.result!.mediaId), node.nodeId)}
                                  title="Sao chép Media ID"
                                  aria-label="Sao chép Media ID"
                                >
                                  {copiedId === node.nodeId ? <Check size={12} className="text-green" aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
