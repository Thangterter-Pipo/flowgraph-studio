import React, { useEffect, useState } from 'react';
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
export function CanvasDirectorActivity() {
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
  const detail = normalizeDirectorOutput(activity.error || activity.detail || '', failed);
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
