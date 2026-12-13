import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import {
  Activity, CheckCircle2, XCircle, AlertTriangle, Clock, RefreshCw,
  Copy, Check, Trash2, Terminal, X, Download,
} from 'lucide-react';
import { isImeComposing } from './canvasKeyboard';
import { RUN_HISTORY_KEY, RUN_HISTORY_CHANGED, scopedRunHistory, clearScopedRunHistory, logEventStatus, safeLogText } from './workflowLog';
import { useLanguage } from '../i18n';
import './debugLogDrawer.css';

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

// Localized labels for run status badges (was raw SUCCESS/FAILED/CANCELLED).
function runStatusLabel(status: string, t: (vi: string, en: string) => string): string {
  switch (status) {
    case 'success':
      return t('THÀNH CÔNG', 'SUCCESS');
    case 'failed':
      return t('LỖI', 'FAILED');
    case 'cancelled':
      return t('ĐÃ HỦY', 'CANCELLED');
    case 'paused':
      return t('TẠM DỪNG', 'PAUSED');
    default:
      return status;
  }
}

export function DebugLogDrawer({ projectId, workflowId, open, onClose, nodeTitles = {}, activeLiveEvents = [], liveStatus }: DebugLogDrawerProps) {
  const { t, locale, isEnglish } = useLanguage();
  const [historyVersion, setHistoryVersion] = useState(0);
  const [selectedRunId, setSelectedRunId] = useState<string>('');
  const [clearError, setClearError] = useState('');
  const [copiedId, setCopiedId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'realtime' | 'history'>('realtime');
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [drawerHeight, setDrawerHeight] = useState(280);
  const drawerRef = useRef<HTMLElement | null>(null);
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
      return { runs: [] as RunRecord[], readError: t('Không đọc được lịch sử chạy.', 'Unable to read run history.') };
    }
  }, [open, projectId, workflowId, historyVersion, t]);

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

  useLayoutEffect(() => {
    const host = drawerRef.current?.closest('.studio-app') as HTMLElement | null;
    if (!host) return;
    if (open) {
      host.style.setProperty('--studio-debug-drawer-h', `${drawerHeight}px`);
    } else {
      host.style.removeProperty('--studio-debug-drawer-h');
    }
    return () => {
      host.style.removeProperty('--studio-debug-drawer-h');
    };
  }, [open, drawerHeight]);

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
      setClearError(t('Không thể xóa lịch sử của workflow này.', 'Unable to clear history for this workflow.'));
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
    <aside
      ref={drawerRef}
      className="debug-log-drawer"
      aria-label={t('Nhật ký chạy workflow', 'Workflow run logs')}
      style={{ '--debug-drawer-h': `${drawerHeight}px` } as React.CSSProperties}
    >
      <div className="debug-resize-grip" role="separator" tabIndex={0}
        aria-label={t('Thay đổi chiều cao nhật ký', 'Resize log drawer')} aria-orientation="horizontal"
        aria-valuemin={190} aria-valuemax={Math.max(190, window.innerHeight - 90)} aria-valuenow={drawerHeight}
        onPointerDown={beginResize}
        onKeyDown={event => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          setDrawerHeight(h => clampHeight(h + (event.key === 'ArrowUp' ? 20 : -20)));
        }}>
        <span aria-hidden="true" />
      </div>
      <div className="debug-log-header">
        <div className="debug-header-title">
          <Terminal size={15} className="debug-header-icon" aria-hidden="true" />
          <span className="debug-header-label">{t('Nhật ký chạy workflow', 'Workflow run logs')}</span>
          <span className={`debug-run-count${runs.length > 0 ? ' has-runs' : ''}`}>
            {t('{count} lượt', runs.length === 1 ? '{count} run' : '{count} runs', { count: runs.length })}
          </span>
          <div className="debug-mode-toggles">
            <button
              type="button"
              className={`debug-mode-btn ${activeTab === 'realtime' ? 'active' : ''}`}
              aria-pressed={activeTab === 'realtime'}
              onClick={() => setActiveTab('realtime')}
            >
              <span className={`live-dot${liveStatus === 'running' ? ' is-running' : ''}`} aria-hidden="true" /> {t('Trực tiếp ({count})', 'Live ({count})', { count: activeLiveEvents.length })}
            </button>
            <button
              type="button"
              className={`debug-mode-btn ${activeTab === 'history' ? 'active' : ''}`}
              aria-pressed={activeTab === 'history'}
              onClick={() => setActiveTab('history')}
            >
              {t('Lịch sử ({count})', 'History ({count})', { count: runs.length })}
            </button>
          </div>
        </div>
        <div className="debug-header-actions">
          <button type="button" className="debug-icon-btn" onClick={loadHistory} title={t('Làm mới log', 'Refresh logs')} aria-label={t('Làm mới log', 'Refresh logs')}>
            <RefreshCw size={13} aria-hidden="true" />
          </button>
          <button
            ref={clearTriggerRef}
            type="button"
            className="debug-icon-btn"
            disabled={runs.length === 0}
            onClick={() => setClearConfirmOpen(true)}
            title={runs.length === 0 ? t('Chưa có lịch sử chạy để xóa', 'No run history to clear') : t('Xóa lịch sử', 'Clear history')}
            aria-label={t('Xóa lịch sử chạy', 'Clear run history')}
          >
            <Trash2 size={13} aria-hidden="true" />
          </button>
          <button type="button" className="debug-close-btn" onClick={onClose} title={t('Đóng bảng', 'Close panel')} aria-label={t('Đóng bảng nhật ký', 'Close log drawer')}>
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      {clearConfirmOpen && (
        <div
          className="debug-clear-confirm"
          role="alertdialog"
          aria-modal="true"
          aria-label={t('Xác nhận xóa lịch sử chạy', 'Confirm clearing run history')}
          onKeyDown={(event) => {
            if (isImeComposing(event)) return;
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setClearConfirmOpen(false);
            }
          }}
        >
          <span>{t('Xóa lịch sử chạy của workflow hiện tại?', 'Clear run history for the current workflow?')}</span>
          <button ref={clearCancelRef} type="button" className="fg-btn" onClick={() => setClearConfirmOpen(false)}>{t('Hủy', 'Cancel')}</button>
          <button type="button" className="fg-btn fg-btn-danger" onClick={clearHistory}>{t('Xóa', 'Clear')}</button>
        </div>
      )}

      {historyError && <div className="debug-history-error" role="alert">{historyError}</div>}
      <div className="debug-log-body">
        {activeTab === 'realtime' ? (
          <div className="debug-realtime-view">
            <div className="debug-realtime-toolbar">
              <div className="debug-realtime-status">
                <span className={`realtime-pulse ${liveStatus === 'running' ? 'active' : ''}`} aria-hidden="true" />
                <span>{t('Trạng thái luồng:', 'Stream status:')} <strong>{liveStatus === 'running' ? t('Đang chạy', 'Running') : t('Sẵn sàng', 'Ready')}</strong></span>
              </div>
              <div className="debug-realtime-meta">
                <span className="debug-event-counter">{t('Sự kiện:', 'Events:')} <strong>{activeLiveEvents.length}</strong></span>
                {activeLiveEvents.length > 0 && (
                  <button
                    type="button"
                    className="debug-copy-inline-btn"
                    onClick={() => {
                      const lines = activeLiveEvents.map((evt) => {
                        const ts = new Date(evt.timestamp || Date.now()).toISOString();
                        const title = (evt.nodeId ? nodeTitles[evt.nodeId] : undefined) || evt.nodeId || 'System';
                        const detail = evt.error
                          ? `${evt.error.code}: ${evt.error.message}`
                          : evt.message || (evt.result?.mediaId ? `Media ID: ${safeLogText(evt.result.mediaId)}` : '');
                        return safeLogText(`[${ts}] [${evt.kind || evt.type || 'NODE'}] ${title} (${logEventStatus(evt)}) ${detail}`.trim());
                      });
                      handleCopy(lines.join('\n'), 'realtime-all');
                    }}
                    title={t('Sao chép toàn bộ log trực tiếp', 'Copy all live logs')}
                  >
                    {copiedId === 'realtime-all' ? (
                      <><Check size={12} aria-hidden="true" /> {t('Đã chép', 'Copied')}</>
                    ) : (
                      <><Copy size={12} aria-hidden="true" /> {t('Sao chép log', 'Copy logs')}</>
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
                    <div className="debug-empty-title">{t('Chưa có sự kiện trực tiếp', 'No live events yet')}</div>
                    <p className="debug-empty-desc">
                      {isEnglish ? (
                        <>Click <strong>Run workflow</strong> to monitor real-time millisecond logs, or switch to the <strong>History</strong> tab to view previous runs.</>
                      ) : (
                        <>Bấm <strong>Chạy workflow</strong> để theo dõi log thời gian thực theo từng mili-giây, hoặc chuyển sang tab <strong>Lịch sử</strong> để xem các phiên chạy trước.</>
                      )}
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
                      <span className="realtime-time">
                        {(() => {
                          const d = new Date(evt.timestamp || Date.now());
                          const timeStr = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
                          const ms = String(d.getMilliseconds()).padStart(3, '0');
                          return `${timeStr}.${ms}`;
                        })()}
                      </span>
                      <span className="realtime-kind">[{evt.kind || evt.type || 'NODE'}]</span>
                      <strong className="realtime-node" title={nodeTitle}>
                        {nodeTitle}
                      </strong>
                      <span className={`realtime-badge ${logEventStatus(evt)}`}>{(logEventStatus(evt)).toUpperCase()}</span>
                      {evt.error && (
                        <div className="realtime-err-detail">
                          <code>{safeLogText(evt.error.code)}</code>: {safeLogText(evt.error.message)}
                        </div>
                      )}
                      {evt.message && !evt.error && (
                        <div className="realtime-event-detail">
                          {evt.telemetry?.code && <><code>{evt.telemetry.code}</code>: </>}
                          {safeLogText(evt.message)}
                          {evt.telemetry?.requestId && <> · request <code>{evt.telemetry.requestId}</code></>}
                          {evt.telemetry?.fromTabId !== undefined && evt.telemetry?.toTabId !== undefined && (
                            <> · tab <code>{evt.telemetry.fromTabId}</code> → <code>{evt.telemetry.toTabId}</code></>
                          )}
                        </div>
                      )}
                      {evt.result?.mediaId && (
                        <div className="realtime-media-detail">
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
            <div className="debug-runs-sidebar">
              <div className="debug-section-label">{t('LỊCH SỬ PHIÊN CHẠY', 'RUN HISTORY')}</div>
              {runs.length === 0 ? (
                <div className="debug-empty">{t('Chưa có dữ liệu phiên chạy nào. Bấm Chạy workflow để bắt đầu.', 'No run records yet. Click Run workflow to begin.')}</div>
              ) : (
                <div className="debug-runs-list">
                  {runs.map((r) => {
                    const isSelected = r.runId === (currentRun?.runId);
                    const hasFail = r.status === 'failed';
                    const successCount = r.nodeRuns?.filter((n) => n.status === 'success').length || 0;
                    const totalCount = r.nodeRuns?.length || 0;
                    const timeStr = new Date(r.startedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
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
                        <div className="debug-run-top">
                          <span className={`debug-status-dot ${r.status}`} aria-hidden="true" />
                          <strong className="debug-run-name" title={runName}>{runName}</strong>
                          <span className="debug-run-time">{timeStr}</span>
                        </div>
                        <div className="debug-run-stats">
                          <span>{t('Đạt: {success}/{total} nodes', 'Passed: {success}/{total} nodes', { success: successCount, total: totalCount })}</span>
                          <span className={`debug-badge ${r.status}`}>{runStatusLabel(r.status, t)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Cột phải: Chi tiết từng node của phiên đang chọn */}
            <div className="debug-details-view">
              {!currentRun ? (
                <div className="debug-empty-detail">{t('Chọn một phiên chạy để xem chi tiết từng bước.', 'Select a run to inspect step-by-step details.')}</div>
              ) : (
                <>
                  <div className="debug-run-banner">
                    <div className="debug-banner-main">
                      <h3>{safeLogText(currentRun.workflowName)}</h3>
                      <div className="debug-banner-meta">
                        <span>ID: <code title={currentRun.runId}>{currentRun.runId.slice(0, 8)}</code></span>
                        <span>{t('Bắt đầu:', 'Started:')} {new Date(currentRun.startedAt).toLocaleTimeString(locale)}</span>
                        <span>{t('Kết thúc:', 'Finished:')} {new Date(currentRun.finishedAt).toLocaleTimeString(locale)}</span>
                      </div>
                    </div>
                    <div className="debug-banner-actions">
                      <div className={`debug-run-outcome ${currentRun.status}`}>
                        {currentRun.status === 'success' ? (
                          <><CheckCircle2 size={15} aria-hidden="true" /> {t('HOÀN THÀNH TOÀN DIỆN', 'ALL STEPS COMPLETED')}</>
                        ) : (
                          <><AlertTriangle size={15} aria-hidden="true" /> {runStatusLabel(currentRun.status, t)}</>
                        )}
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
                      }}><Download size={12} aria-hidden="true" /> {t('Xuất nhật ký JSON', 'Export JSON log')}</button>
                    </div>
                  </div>
                  <div className="debug-nodes-container">
                    <div className="debug-section-label">
                      {t('TIẾN TRÌNH CHI TIẾT TỪNG NODE ({count} nodes)', 'NODE EXECUTION DETAILS ({count} nodes)', { count: currentRun.nodeRuns?.length || 0 })}
                    </div>
                    <div className="debug-node-list">
                      {currentRun.nodeRuns?.map((node, idx) => {
                        const nodeTitle = safeLogText(nodeTitles[node.nodeId] || node.nodeId);
                        const isError = node.status === 'failed';
                        const isSuccess = node.status === 'success';

                        return (
                          <div key={`${node.nodeId}-${idx}`} className={`debug-node-card ${node.status}`}>
                            <div className="debug-node-card-top">
                              <div className="debug-node-title-wrap">
                                {isSuccess ? (
                                  <CheckCircle2 size={14} className="icon-success" aria-hidden="true" />
                                ) : isError ? (
                                  <XCircle size={14} className="icon-failed" aria-hidden="true" />
                                ) : (
                                  <Clock size={14} className="icon-skipped" aria-hidden="true" />
                                )}
                                <span className="debug-node-title" title={nodeTitle}>
                                  {nodeTitle}
                                </span>
                                <code className="debug-node-id" title={node.nodeId}>
                                  ({node.nodeId})
                                </code>
                              </div>
                              <span className={`debug-pill ${node.status}`}>
                                {node.status.toUpperCase()}
                              </span>
                            </div>

                            {/* Nếu có lỗi thì bung hộp thoại phân tích lỗi chi tiết */}
                            {isError && (
                              <div className="debug-error-box">
                                <div className="debug-error-head">
                                  <span className="debug-error-code">{t('Mã lỗi:', 'Error code:')} {safeLogText(node.errorCode) || 'RUNTIME_ERROR'}</span>
                                  {node.diagnosticId && (
                                    <span className="debug-diag-id">
                                      Diag ID: {safeLogText(node.diagnosticId)}
                                    </span>
                                  )}
                                </div>
                                <div className="debug-error-msg">
                                  {safeLogText(node.errorMessage) || t('Không nhận được thông điệp lỗi cụ thể từ executor.', 'No specific error message received from the executor.')}
                                </div>
                              </div>
                            )}

                            {/* Nếu thành công và có sản phẩm mediaId thì hiển thị */}
                            {isSuccess && node.result?.mediaId && (
                              <div className="debug-success-box">
                                <span className="debug-media-label">
                                  {t('Kết quả ({type}):', 'Output ({type}):', { type: node.result.type?.toUpperCase() || '' })}
                                </span>
                                <code className="debug-media-id" title={safeLogText(node.result.mediaId)}>
                                  {safeLogText(node.result.mediaId)}
                                </code>
                                <button
                                  type="button"
                                  className="debug-copy-btn"
                                  onClick={() => handleCopy(safeLogText(node.result!.mediaId), node.nodeId)}
                                  title={t('Sao chép Media ID', 'Copy Media ID')}
                                  aria-label={t('Sao chép Media ID', 'Copy Media ID')}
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
