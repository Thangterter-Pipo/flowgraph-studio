import type { CreditsData } from '../../shared/bridge';
import { formatNumber, t } from '../i18n/i18n';

export const HISTORY_KEY = 'flowgraph.runHistory.v1';
export const LEGACY_HISTORY_KEY = 'flowgraph.runHistory';

export function creditsView(data: CreditsData | undefined, loading: boolean) {
  if (loading) return { state: 'loading', text: t('Đang tải…', 'Loading…') };
  if (data?.error) return { state: 'error', text: t('Không đọc được số dư', 'Unable to read balance') };
  if (typeof data?.credits !== 'number' || !Number.isFinite(data.credits) || data.credits < 0) {
    return { state: 'unknown', text: t('Chưa xác định', 'Unknown') };
  }
  return { state: data.credits === 0 ? 'zero' : 'known', text: formatNumber(data.credits) };
}

export function runStatusText(status?: string): string {
  switch (status ?? '') {
    case 'success':
      return t('Thành công', 'Succeeded');
    case 'failed':
      return t('Thất bại', 'Failed');
    case 'cancelled':
    case 'canceled':
      return t('Đã hủy', 'Cancelled');
    case 'running':
      return t('Đang chạy', 'Running');
    case 'validating':
      return t('Đang kiểm tra', 'Validating');
    case 'queued':
      return t('Đang chờ', 'Queued');
    case 'skipped':
      return t('Đã bỏ qua', 'Skipped');
    default:
      return t('Chưa xác định', 'Unknown');
  }
}

export interface LastRun {
  runId: string;
  projectId?: string;
  workflowName?: string;
  status?: string;
  startedAt?: string;
  finishedAt?: string;
}

export function readLastRun(raw: string | null, projectId?: string): LastRun | null {
  if (!raw) return null;
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error(t('Lịch sử chạy không đúng định dạng.', 'Invalid run history format.'));
  const runs = parsed.filter((item): item is LastRun => item && typeof item === 'object'
    && typeof item.runId === 'string'
    && ['projectId', 'workflowName', 'status', 'startedAt', 'finishedAt'].every(
      (key) => item[key] === undefined || typeof item[key] === 'string'));
  // Legacy records have no project id: label them unscoped, never infer ownership.
  return (projectId ? runs.find((run) => run.projectId === projectId) ?? runs.find((run) => !run.projectId) : runs[0]) ?? null;
}
