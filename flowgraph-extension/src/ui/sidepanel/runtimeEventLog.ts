import { t } from '../i18n/i18n';
import { runStatusText } from './state';

export type FlowgraphRuntimeEventMessage = {
  kind?: string;
  runId?: string;
  nodeId?: string;
  status?: string;
  error?: { message?: string };
};

export function formatFlowgraphRuntimeEvent(message: FlowgraphRuntimeEventMessage): string {
  const kind = message.kind ?? '';
  if (kind === 'node:status') {
    const base = `${t('Nút', 'Node')} [${message.nodeId || '?'}]: ${runStatusText(message.status)}`;
    if (message.error?.message) {
      return `${base} — ${message.error.message}`;
    }
    return base;
  }
  if (kind === 'node:result') {
    return `${t('Nút', 'Node')} [${message.nodeId || '?'}]: ${t('Thành công', 'Succeeded')}`;
  }
  if (kind === 'run:state') {
    return `${t('Lượt chạy', 'Run')} [${(message.runId || '?').slice(0, 8)}]: ${runStatusText(message.status)}${message.error?.message ? ` — ${message.error.message}` : ''}`;
  }
  if (kind === 'run:error') {
    return `${t('Lỗi lượt chạy', 'Run error')}: ${message.error?.message || t('Không có chi tiết lỗi', 'No error details')}`;
  }
  return `${t('Sự kiện thực thi', 'Execution event')}: ${kind || t('chưa xác định', 'unknown')}`;
}

export function shouldRefreshLastRun(message: FlowgraphRuntimeEventMessage): boolean {
  if (message.kind === 'run:error') return true;
  return message.kind === 'run:state'
    && (message.status === 'success' || message.status === 'failed' || message.status === 'cancelled' || message.status === 'canceled');
}
