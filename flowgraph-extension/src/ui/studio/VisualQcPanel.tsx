import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ShieldCheck, X, RefreshCw, ScanEye } from 'lucide-react';
import type { FlowNode, FlowEdge } from './model';
import { readFilmBible } from '../../agent/filmBible';
import { evaluateVisualQc, type VisualQcReport } from '../../agent/visualQc';
import { captureVisualFrames } from '../../agent/qcFrameCapture';
import { resolveQcMediaUrl } from '../../agent/qcMediaResolver';
import { inspectMediaWithVision, type VisionReview } from '../../agent/visionQcReview';
import { currentVisionReview, readVisionReviews, saveVisionReview } from '../../agent/visionQcEvidence';
import { prepareQcRepairPlan } from '../../agent/qcRepairPlan';
import { qcPromptFingerprint, qcShotPrompt } from '../../agent/qcPromptIdentity';
import { runAutonomousQc, isCurrentAutoReview, SHOT_KINDS } from '../../agent/evaluation/AutonomousVisualQc';
import { MasterDeliveryPanel } from './MasterDeliveryPanel';
import { planSelectiveRepair } from '../../agent/evaluation/SelectiveRepairPlanner';
import { isImeComposing } from './canvasKeyboard';

type Props = { projectId?: string; nodes: FlowNode[]; edges: FlowEdge[]; onClose: () => void; onPrepareRepair?: (message: string) => void; docked?: boolean };
const labels = { pass: 'Đạt kỹ thuật', fail: 'Lỗi kỹ thuật', review: 'Cần kiểm tra', pending: 'Chưa hoàn tất' } as const;
const verdicts = { acceptable: 'Có vẻ phù hợp (frame mẫu)', needs_review: 'Cần xem xét', needs_regeneration: 'Đề xuất sửa take' } as const;
export function VisualQcPanel({ projectId = '', nodes, edges, onClose, onPrepareRepair, docked = false }: Props) {
  const hasProject = Boolean(projectId && /^[a-zA-Z0-9_-]{1,128}$/.test(projectId));
  const safeProjectId = hasProject ? projectId : '';
  const [refreshKey, refresh] = useState(0);
  const [reviews, setReviews] = useState<VisionReview[]>(() => safeProjectId ? readVisionReviews(safeProjectId) : []);
  const [working, setWorking] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [previewRepairId, setPreviewRepairId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const latestRef = useRef({ projectId: safeProjectId, nodes, edges });
  latestRef.current = { projectId: safeProjectId, nodes, edges };
  useEffect(() => {
    setReviews(safeProjectId ? readVisionReviews(safeProjectId) : []); setMessage(''); setPreviewRepairId(null);
    return () => { abortRef.current?.abort(); abortRef.current = null; };
  }, [safeProjectId]);
  const bible = useMemo(() => safeProjectId ? readFilmBible(safeProjectId) : null, [safeProjectId, refreshKey]);
  const report = useMemo<VisualQcReport | null>(() => safeProjectId && bible ? evaluateVisualQc(safeProjectId, nodes, edges, bible) : null,
    [safeProjectId, nodes, edges, bible]);
  const repairPreview = useMemo(() => {
    if (!previewRepairId || !safeProjectId || !bible) return null;
    try { return { plan: planSelectiveRepair({ projectId: safeProjectId, nodes, edges, bible }, previewRepairId, reviews) }; }
    catch (error) { return { error: error instanceof Error ? error.message : 'REPAIR_PLAN_FAILED' }; }
  }, [previewRepairId, safeProjectId, nodes, edges, bible, reviews]);
  const close = () => { abortRef.current?.abort(); onClose(); };
  if (!hasProject || !bible || !report) {
    return <section className={`director-bible-panel director-qc-panel ${docked ? 'studio-dock-side-panel' : ''}`}
      role={docked ? 'region' : 'dialog'} aria-modal={docked ? undefined : 'false'} aria-label="Báo cáo Visual QC"
      onKeyDown={e => { if (isImeComposing(e)) return; if (e.key === 'Escape') { e.stopPropagation(); close(); } }}>
      <div className="director-bible-heading">
        <span><ShieldCheck size={16} /> Kiểm duyệt (Visual QC)</span>
        <button type="button" aria-label="Đóng Visual QC" onClick={close}><X size={16} /></button>
      </div>
      <div className="director-bible-meta">Chọn hoặc mở một dự án Google Flow để kiểm tra chất lượng đầu ra theo từng dự án.</div>
    </section>;
  }
  const scanVideos = async (nodeIds?: string[], fresh = false) => {
    if (working || abortRef.current) return;
    const controller = new AbortController(); abortRef.current = controller;
    setWorking('batch'); setMessage('Đang quét video bằng nguồn media thật; không tạo video mới.');
    try {
      const result = await runAutonomousQc({
        snapshot: () => { const latest = latestRef.current; return { ...latest, bible: readFilmBible(latest.projectId) }; },
        nodeIds, signal: controller.signal, limit: 4, fresh,
        onProgress: (done, total, id) => setMessage('QC ' + (done + 1) + '/' + total + ' · node ' + id),
      });
      if (controller.signal.aborted || latestRef.current.projectId !== safeProjectId) return;
      setReviews(readVisionReviews(safeProjectId));
      const failed = result.items.filter(i => i.status === 'unverified' || i.status === 'stale').length;
      const actionable = result.items.filter(i => i.review?.verdict === 'needs_regeneration').length;
      setMessage('QC: ' + result.reviewedCount + ' đánh giá mới, ' + result.items.filter(i => i.status === 'reused').length +
        ' tái sử dụng, ' + actionable + ' đề xuất xem xét sửa, ' + failed + ' chưa xác minh. ' + result.remainingNodeIds.length + ' node còn chờ. Chỉ đánh giá frame mẫu.' +
        (failed ? ' ' + result.items.filter(i => i.reason).map(i => i.nodeId + ': ' + (i.stage ? i.stage + '/' : '') + i.reason).slice(0, 4).join('; ') : ''));
    } catch (error) { if (!controller.signal.aborted) setMessage('Chưa thể quét: ' + (error instanceof Error ? error.message : 'QC_FAILED')); }
    finally { if (abortRef.current === controller) { abortRef.current = null; setWorking(null); } }
  };
  const prepareRepair = (nodeId: string, vision: VisionReview) => {
    try {
      const target = nodes.find(n => n.id === nodeId);
      if (target && SHOT_KINDS.has(target.data.kind)) {
        if (!onPrepareRepair) { setMessage('AI Director chưa sẵn sàng nhận kế hoạch sửa.'); return; }
        onPrepareRepair('Lập phương án sửa chọn lọc cho node ' + nodeId + ' dựa trên Autonomous Visual QC hiện tại. Dùng plan_selective_repair; nếu chưa có bằng chứng hiện hành, chạy run_autonomous_qc cho node này trước. Chỉ lập phương án: liệt kê node phải tạo lại, node được bảo toàn, rủi ro và prompt. Không chỉnh canvas, không render.');
        close(); return;
      }
      const plan = prepareQcRepairPlan({ projectId, nodeId, nodes, edges, bible, review: vision });
      if (!onPrepareRepair) { setMessage('AI Director chưa sẵn sàng nhận kế hoạch sửa.'); return; }
      const request = [
        'Hãy đề xuất và chỉnh sửa CHỈ prompt của node ' + plan.targetNodeId +
        ' trong project hiện tại theo QC. Không chạy render, không tiêu credit.',
        'Node đầu ra cần sửa: ' + plan.nodeId + '. Media đã QC: ' + plan.mediaId + '.',
        'Giữ nguyên phong cách hình ảnh gốc (photorealistic không được đổi sang hoạt hình 3D). Chỉ sửa các lỗi đã quan sát. Dấu cố định ở một góc có thể là watermark/overlay, không nên dùng render lặp để cố xóa.',
        'Chỉ chỉnh khi media, Film Bible và prompt gốc còn khớp dữ liệu hiện tại. Dùng update_node_config.expectedPrompt để chặn ghi đè.',
        'Prompt gốc:\n' + plan.originalPrompt,
        'Prompt đề xuất cần đánh giá trước khi thay đổi:\n' + plan.proposedPrompt,
        'Sau chỉnh sửa hãy validate_graph và báo đã sửa node nào; không render.',
      ].join('\n\n');
      onPrepareRepair(request);
      close();
    } catch (error) {
      setMessage('Không thể chuẩn bị sửa an toàn: ' +
        (error instanceof Error ? error.message : 'QC_REPAIR_ERROR'));
    }
  };
  const analyze = async (nodeId: string) => {
    const node = nodes.find(n => n.id === nodeId);
    const result = node?.data.result;
    if (working || !node || node.data.status !== 'success' || !result?.mediaId
      || result.projectId !== projectId || /^(local-|mock:|data:|blob:)/i.test(result.mediaId)) {
      setMessage('Media chưa có nguồn và project ID hợp lệ; chưa thể đánh giá bằng AI.');
      return;
    }
    if (result.type === 'video' && (SHOT_KINDS.has(node.data.kind) || node.data.kind === 'videoConcat')) {
      await scanVideos([nodeId]); return;
    }
    const controller = new AbortController();
    abortRef.current = controller; setWorking(nodeId); setMessage('');
    try {
      const previewUrl = await resolveQcMediaUrl({
        mediaId: result.mediaId,
        projectId, type: result.type, previewUrl: result.previewUrl
      });
      const frames = await captureVisualFrames(previewUrl, result.type, controller.signal);
      const prompt = qcShotPrompt(node, nodes, edges);
      // Only compare a Film Bible reference if a real IMAGE node of this same
      // project exposes a matching media ID and a readable preview.
      const referenceMediaIds = new Set(bible.characters.map(c => c.referenceMediaId).filter(Boolean));
      const referenceNode = nodes.find(n => n.data.result?.type === 'image'
        && n.data.result.projectId === projectId && n.data.result.mediaId !== result.mediaId
        && referenceMediaIds.has(n.data.result.mediaId));
      let referenceFrames: Awaited<ReturnType<typeof captureVisualFrames>> = [];
      if (referenceNode?.data.result?.mediaId) {
        try {
          const referenceUrl = await resolveQcMediaUrl({
            mediaId: referenceNode.data.result.mediaId,
            projectId, type: 'image', previewUrl: referenceNode.data.result.previewUrl, timeoutMs: 10000
          });
          referenceFrames = await captureVisualFrames(referenceUrl, 'image', controller.signal);
        } catch (error) {
          if (controller.signal.aborted) throw error;
          // Source frames remain valid. Do not claim a reference comparison.
          referenceFrames = [];
        }
      }
      const review = await inspectMediaWithVision({
        projectId, nodeId, mediaId: result.mediaId, mediaType: result.type,
        frames, referenceFrames, bible, shotPrompt: prompt, signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const latest = latestRef.current;
      const current = latest.nodes.find(n => n.id === nodeId)?.data.result;
      const latestNode = latest.nodes.find(n => n.id === nodeId);
      if (latest.projectId !== projectId || current?.mediaId !== result.mediaId
        || !latestNode || qcShotPrompt(latestNode, latest.nodes, latest.edges) !== prompt
        || readFilmBible(projectId).revision !== bible.revision) {
        setMessage('Media hoặc Film Bible đã thay đổi trong lúc đánh giá. Kết quả cũ không được lưu.');
        return;
      }
      saveVisionReview(review);
      setReviews(readVisionReviews(projectId));
      setMessage('Đã phân tích ' + frames.length + ' frame thật. Không chạy lại hoặc tạo media.');
    } catch (error) {
      if (!controller.signal.aborted) {
        const code = error instanceof Error ? error.message : 'VISION_FAILED';
        setMessage('Chưa đánh giá được: ' + code.slice(0, 260) + '. Nếu model không hỗ trợ ảnh, hãy chọn model Vision trong Cài đặt AI.');
      }
    } finally {
      if (abortRef.current === controller) { abortRef.current = null; setWorking(null); }
    }
  };
  return <section className={`director-bible-panel director-qc-panel ${docked ? 'studio-dock-side-panel' : ''}`} role={docked ? 'region' : 'dialog'} aria-modal={docked ? undefined : 'false'}
    aria-label="Báo cáo Visual QC" onKeyDown={e => { if (isImeComposing(e)) return; if (e.key === 'Escape') { e.stopPropagation(); close(); } }}>
    <div className="director-bible-heading">
      <span><ShieldCheck size={16} /> Kiểm duyệt (Visual QC)</span>
      <button type="button" aria-label="Đóng Visual QC" onClick={close}><X size={16} /></button>
    </div>
    <div className="director-bible-meta">Kiểm tra kỹ thuật, phân tích frame mẫu và đối chiếu Film Bible</div>
    <div className="director-qc-summary">
      <strong>{labels[report.overall]}</strong>
      <span>{report.counts.withMedia}/{report.counts.shots} node media có ID</span>
    </div>
    <p className="director-qc-caution">Kết quả AI dựa trên tối đa 3 frame thật, không thể xác nhận toàn bộ chuyển động, âm thanh hoặc danh tính chính xác khi thiếu ảnh tham chiếu.</p>
    <div className="director-qc-counters">
      <span>Lỗi: {report.counts.failed}</span><span>Cần xem: {report.counts.review}</span><span>Chưa xong: {report.counts.pending}</span>
    </div>
    {message && <p className="director-qc-issue" role="status">{message}</p>}
    <div className="director-bible-actions">
      <button type="button" className="director-qc-vision-button director-qc-batch-button" disabled={Boolean(working) || nodes.some(n => n.data.status === 'running' || n.data.status === 'queued') || !nodes.some(n => (SHOT_KINDS.has(n.data.kind) || n.data.kind === 'videoConcat') && n.data.status === 'success' && n.data.result?.type === 'video' && n.data.result.projectId === projectId && !!n.data.result.mediaId && !/^(local-|mock:|data:|blob:)/i.test(n.data.result.mediaId))}
        onClick={() => void scanVideos()}><ScanEye size={13} /> {working === 'batch' ? 'Đang quét...' : 'Quét video tự động (tối đa 4)'}</button>
    </div>
    {repairPreview && <section className="director-qc-vision-result director-selective-preview" aria-label="Phạm vi sửa chọn lọc">
      <strong>Phương án sửa chọn lọc · node {previewRepairId}</strong>
      {repairPreview.plan ? <div className="director-selective-receipt">
        <p>Cần tạo lại: {repairPreview.plan.regenerateNodeIds.join(', ') || '—'}</p>
        <p>Giữ video/ảnh độc lập: {repairPreview.plan.preserveNodeIds.join(', ') || '—'}</p>
        <p>Node bị ảnh hưởng: {repairPreview.plan.affectedNodeIds.join(', ')}</p>
        <p>Prompt: {repairPreview.plan.promptLength}/1150 ký tự · {repairPreview.plan.canContinueSelectively ? 'Có thể Continue chọn lọc sau phê duyệt' : 'Chưa đủ điều kiện áp dụng'}</p>
        {repairPreview.plan.blockers.map(x => <p className="director-qc-issue" key={x}>{x}</p>)}
        <details><summary>Prompt gốc và đề xuất</summary><p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{repairPreview.plan.originalPrompt}</p><p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{repairPreview.plan.proposedPrompt}</p></details>
        <p>Chỉ lập phương án; không thay đổi canvas hoặc render.</p>
      </div> : <p role="status">{repairPreview.error}</p>}
    </section>}
    <button type="button" className="director-qc-vision-button director-qc-batch-button director-qc-fresh-button" disabled={Boolean(working) || nodes.some(n => n.data.status === 'running' || n.data.status === 'queued') || !nodes.some(n => SHOT_KINDS.has(n.data.kind) && n.data.status === 'success' && n.data.result?.projectId === projectId && !!n.data.result.mediaId)} onClick={() => void scanVideos(nodes.filter(n => SHOT_KINDS.has(n.data.kind)).map(n => n.id), true)}>Quét mới 4 cảnh (không dùng cache)</button>
    <MasterDeliveryPanel projectId={projectId} nodes={nodes} locked={Boolean(working) || nodes.some(n => n.data.status === 'running' || n.data.status === 'queued')} />
    <div className="director-qc-list">
      {report.shots.length === 0 && <p>Canvas chưa có node media để đánh giá.</p>}
      {report.shots.map(shot => {
        const n = nodes.find(n => n.id === shot.nodeId);
        const result = n?.data.result;
        const vision = reviews.find(r => r.projectId === projectId && r.nodeId === shot.nodeId
          && r.mediaId === result?.mediaId && r.bibleRevision === bible.revision
          && r.promptFingerprint === qcPromptFingerprint(qcShotPrompt(n!, nodes, edges))
          && (!('sourceFingerprint' in r) || isCurrentAutoReview(r, n!, { projectId, nodes, edges, bible })));
        const eligible = n?.data.status === 'success' && result?.mediaId && result.projectId === projectId && !/^(local-|mock:|data:|blob:)/i.test(result.mediaId);
        return <article className="director-qc-shot" key={shot.nodeId}>
          <div className="director-qc-shot-title"><strong>{shot.title}</strong><span>{labels[shot.technical]}</span></div>
          <div className="director-bible-meta">{shot.kind} · {shot.nodeId}</div>
          {vision ? <div className="director-qc-vision-result">
            <strong>{verdicts[vision.verdict]}</strong>
            <p>{vision.summary}</p>
            {vision.findings.map((f, i) => <p key={i}><b>{f.category} · {f.severity}:</b> {f.observation}{f.suggestion ? ' — ' + f.suggestion : ''}</p>)}
            {vision.limitations.map((l, i) => <p key={i} className="director-qc-issue">Giới hạn: {l}</p>)}
            <div className="director-bible-meta">{vision.frameCount} frame · {vision.model} · Chỉ đánh giá mẫu</div>
            {n && SHOT_KINDS.has(n.data.kind) && vision.verdict === 'needs_regeneration' && isCurrentAutoReview(vision, n, { projectId, nodes, edges, bible }) && <button type="button" className="director-qc-vision-button director-selective-preview-button" disabled={Boolean(working)} onClick={() => setPreviewRepairId(shot.nodeId)}>Xem phạm vi sửa chọn lọc</button>}
            {vision.verdict !== 'acceptable' && vision.findings.some(f => f.suggestion.trim() && ['medium', 'high'].includes(f.severity)) && (
              <button type="button" className="director-qc-vision-button director-qc-repair-button"
                disabled={Boolean(working) || !onPrepareRepair}
                onClick={() => prepareRepair(shot.nodeId, vision)}>
                Lập phương án sửa với AI Director
              </button>
            )}
          </div> : <div className="director-bible-meta">Visual: Chưa có đánh giá frame thật</div>}
          {shot.issues.filter(issue => issue.severity !== 'info' || !vision).map(issue =>
            <p key={issue.code} className="director-qc-issue">{issue.message}</p>)}
          <button type="button" className="director-qc-vision-button" disabled={!eligible || Boolean(working)}
            onClick={() => void analyze(shot.nodeId)}>
            <ScanEye size={13} /> {working === shot.nodeId ? 'Đang phân tích...' : vision ? (result?.type === 'video' ? 'Kiểm tra bằng chứng' : 'Phân tích lại') : 'Phân tích bằng AI'}
          </button>
        </article>;
      })}
    </div>
    <div className="director-bible-actions">
      {working && <button type="button" onClick={() => abortRef.current?.abort()}>Hủy phân tích</button>}
      <button type="button" onClick={() => { refresh(x => x + 1); setReviews(readVisionReviews(projectId)); }}><RefreshCw size={12} /> Kiểm tra lại</button>
      <button type="button" className="primary" onClick={close}>Đóng</button>
    </div>
  </section>;
}