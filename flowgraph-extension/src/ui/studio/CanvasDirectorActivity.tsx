import React, { useEffect, useState } from 'react';
import type { FlowNode, RunStatus } from './model';
import { normalizeDirectorOutput } from './directorOutput';

interface DirectorActivity {
  status: string;
  title: string;
  detail: string;
  runStatus: string;
  error: string;
  awaitingApproval: boolean;
}

/** Activity belongs on the canvas, not inside the compact AI chat composer. */
export function CanvasDirectorActivity({ nodes = [], runStatus = 'ready' }: { nodes?: FlowNode[]; runStatus?: RunStatus }) {
  const [activity, setActivity] = useState<DirectorActivity | null>(null);

  useEffect(() => {
    const receive = (event: Event) => {
      const next = (event as CustomEvent<DirectorActivity>).detail;
      if (!next || typeof next.status !== 'string') return;
      setActivity(next);
    };
    window.addEventListener('flowgraph:director-activity', receive);
    return () => window.removeEventListener('flowgraph:director-activity', receive);
  }, []);

  useEffect(() => {
    if (!activity) return;
    const ongoing = activity.status === 'running' || activity.status === 'rendering'
      || activity.runStatus === 'running' || activity.awaitingApproval;
    if (ongoing) return;
    const timeout = window.setTimeout(() => setActivity(null), 4500);
    return () => window.clearTimeout(timeout);
  }, [activity]);

  // Direct canvas state is authoritative, even when the AI dock has not mounted.
  if (runStatus === 'running') {
    const total = nodes.length;
    const completed = nodes.filter(node => node.data.status === 'success').length;
    const failed = nodes.filter(node => node.data.status === 'failed').length;
    const skipped = nodes.filter(node => node.data.status === 'skipped').length;
    const running = nodes.filter(node => node.data.status === 'running');
    const queued = nodes.filter(node => node.data.status === 'queued').length;
    const percent = total ? Math.round(completed / total * 100) : 0;
    const current = running.map(node => 'Node ' + node.id + ' · ' + node.data.title).join(' | ');
    return (
      <div className="canvas-director-activity is-running has-workflow-progress" role="status" aria-live="polite" aria-label="Tiến độ workflow">
        <span className="canvas-director-activity-dot" aria-hidden="true" />
        <div className="canvas-director-activity-copy">
          <div className="workflow-activity-heading"><strong>Workflow đang chạy</strong><b>{percent}%</b></div>
          <span className="workflow-activity-current" title={current || undefined}>{current || 'Đang chuẩn bị bước tiếp theo…'}</span>
          <div className="workflow-activity-track" role="progressbar" aria-label="Số node hoàn thành" aria-valuemin={0} aria-valuemax={total || 1} aria-valuenow={completed} aria-valuetext={completed + '/' + total + ' node hoàn thành'}>
            <div className="workflow-activity-fill" style={{ width: percent + '%' }} />
          </div>
          <div className="workflow-activity-counts"><span>{completed}/{total} hoàn thành</span><span>{running.length} chạy · {queued} chờ{failed ? ' · ' + failed + ' lỗi' : ''}{skipped ? ' · ' + skipped + ' bỏ qua' : ''}</span></div>
        </div>
      </div>
    );
  }

  if (!activity) return null;
  const active = activity.status === 'running' || activity.status === 'rendering' ||
    activity.runStatus === 'running';
  const failed = activity.status === 'error' || Boolean(activity.error);
  const requiresApproval = activity.awaitingApproval;
  const show = active || failed || requiresApproval || activity.status === 'success' ||
    activity.status === 'aborted';
  if (!show) return null;

  const stateLabel = requiresApproval ? 'Chờ xác nhận' : failed ? 'Có lỗi' :
    active ? 'Đang hoạt động' : activity.status === 'success' ? 'Hoàn tất' : 'Đã dừng';
  const rawDetail = activity.error || activity.detail || '';
  const detail = rawDetail.trim() ? normalizeDirectorOutput(rawDetail, failed) : '';
  return (
    <div className={`canvas-director-activity ${failed ? 'is-error' : active ? 'is-running' : ''}`}
      role="status" aria-live="polite" aria-label="Hoạt động AI Director trên canvas">
      <span className="canvas-director-activity-dot" aria-hidden="true" />
      <span className="canvas-director-activity-copy">
        <strong>{stateLabel} · {activity.title || 'AI Director'}</strong>
        {detail && <span title={detail}>{detail}</span>}
      </span>
    </div>
  );
}
