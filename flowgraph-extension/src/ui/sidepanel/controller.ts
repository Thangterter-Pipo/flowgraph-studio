import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import type { AccountStatus, CreditsData, FlowStatus, ProjectInfo } from '../../shared/bridge';
import { formatTime, t } from '../i18n/i18n';
import { formatFlowgraphRuntimeEvent, type FlowgraphRuntimeEventMessage } from './runtimeEventLog';

interface SidepanelLogEntry {
  id: number;
  time: string;
  text: string;
  error: boolean;
}

interface Snapshot {
  account: AccountStatus; flow: FlowStatus; credits?: CreditsData;
  refreshing: boolean; projects: ProjectInfo[]; projectsLoading: boolean; projectsLoaded: boolean;
  projectsError?: string; selecting: boolean; running: boolean;
  pendingCreated?: ProjectInfo;
  studioOpen: boolean | undefined;
  logs: SidepanelLogEntry[];
  runtimeError?: SidepanelLogEntry;
  liveRun?: FlowgraphRuntimeEventMessage;
}
const ACTIVE_PROJECT_KEY = 'flowgraph.activeProject';
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

function publishActiveProject(project: ProjectInfo): void {
  try {
    localStorage.setItem(ACTIVE_PROJECT_KEY, JSON.stringify({
      projectId: project.projectId,
      projectName: project.projectTitle,
      selectedAt: new Date().toISOString(),
    }));
  } catch {
    // Studio vẫn có thể đồng bộ qua Flow health check nếu storage bị khóa.
  }
}

export function extractProjectId(input: string): string {
  const trimmed = input.trim();
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (uuid.test(trimmed)) return trimmed.toLowerCase();
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    const match = url.hostname === 'flow.google.com'
      ? url.pathname.match(/^\/project\/([^/]+)\/?$/)
      : url.hostname === 'labs.google'
        ? url.pathname.match(/^\/fx\/(?:[a-z]{2}(?:-[A-Za-z]{2})?\/)?tools\/flow\/project\/([^/]+)\/?$/)
        : null;
    return match && uuid.test(match[1]) ? match[1].toLowerCase() : '';
  } catch { return ''; }
}

export function createSidepanelController(
  adapter: Pick<GoogleFlowAdapter, 'healthCheck' | 'listProjects' | 'selectProject'> & Partial<Pick<GoogleFlowAdapter, 'createProject'>>,
  studioIsOpen: () => Promise<boolean | undefined>,
) {
  let state: Snapshot = { account: { state: 'CHECKING' }, flow: { state: 'CHECKING' },
    refreshing: false, projects: [], projectsLoading: false, projectsLoaded: false, selecting: false,
    running: false, studioOpen: undefined, logs: [] };
  let disposed = false, revision = 0, accountRevision = 0, queued = false, logId = 0, runtimeRevision = 0;
  let creatingProject = false;
  let selectingProjectId: string | undefined;
  let deferredFlow: FlowStatus | undefined;
  let healthWork: Promise<void> | undefined;
  let projectsWork: Promise<void> | undefined;
  let projectsQueued = false;
  let accountIdentity: string | undefined;
  const accountKey = (account: AccountStatus) => account.state === 'CONNECTED'
    ? account.email?.trim().toLowerCase() || undefined : undefined;
  let selectionWork: Promise<void> | undefined;
  const runs = new Set<string>();
  const listeners = new Set<() => void>();
  function publish(patch: Partial<Snapshot>) {
    if (disposed) return;
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  }
  function refresh(): Promise<void> {
    if (disposed) return Promise.resolve();
    if (healthWork) return healthWork;
    healthWork = (async () => {
      do {
        queued = false;
        const version = revision;
        const runVersion = runtimeRevision;
        publish({ refreshing: true });
        try {
          const [healthResult, studioResult] = await Promise.allSettled([adapter.healthCheck(), studioIsOpen()]);
          if (disposed || version !== revision) continue;
          const studioOpen = studioResult.status === 'fulfilled' ? studioResult.value : undefined;
          // Execution lives in Studio; only a confirmed absence can retire orphan runs.
          if (studioOpen === false && runVersion === runtimeRevision) {
            runs.clear();
            publish({ running: false, liveRun: ['running', 'validating', 'queued'].includes(state.liveRun?.status ?? '')
              ? undefined : state.liveRun });
          }
          publish({ studioOpen });
          if (healthResult.status === 'rejected') throw healthResult.reason;
          const health = healthResult.value;
          const identity = accountKey(health.account);
          const previousAccountState = state.account.state;
          // The first health check is not an account switch. Later identity
          // changes (including logout) invalidate in-flight project lists.
          const changed = identity !== accountIdentity || health.account.state !== previousAccountState;
          const accountSwitched = changed && previousAccountState !== 'CHECKING';
          const reloadForSwitch = accountSwitched && health.account.state === 'CONNECTED';
          if (accountSwitched) {
            revision++;
            accountRevision++;
            publish({ projects: [], projectsLoaded: false, projectsError: undefined,
              pendingCreated: undefined, runtimeError: undefined });
            if (projectsWork) projectsQueued = true;
          }
          accountIdentity = identity;
          publish({ ...health, credits: health.credits });
          if (reloadForSwitch) {
            // Load only a fresh provider list, never an unscoped local cache.
            void loadProjects();
          }
        } catch (error) {
          if (version === revision) {
            revision++;
            accountRevision++;
            accountIdentity = undefined;
            publish({ account: { state: 'ERROR', error: errorText(error) },
              flow: { state: 'ERROR', error: errorText(error) }, credits: { error: errorText(error) },
              projects: [], projectsLoaded: false, projectsError: undefined, pendingCreated: undefined });
          }
        }
      } while (queued && !disposed);
    })().finally(() => { healthWork = undefined; publish({ refreshing: false }); });
    return healthWork;
  }
  function flowChanged(flow: FlowStatus): boolean {
    if (creatingProject) {
      deferredFlow = flow;
      return false;
    }
    if (selectingProjectId !== undefined && (flow.projectId === selectingProjectId || flow.state === 'PROJECT_REQUIRED' || flow.state === 'CHECKING')) {
      return false;
    }
    // Opening/closing the disposable library tab can broadcast a gate event.
    // Ignore equivalent Flow states so loading cannot loop forever.
    if (state.flow.state === flow.state
      && (state.flow.projectId || '') === (flow.projectId || '')) return false;
    revision++;
    publish({ flow, credits: undefined, projects: [], projectsLoaded: false, projectsError: undefined, pendingCreated: undefined, runtimeError: undefined });
    if (healthWork) queued = true;
    else void refresh();
    return true;
  }
  function loadProjects(): Promise<void> {
    if (disposed) return Promise.resolve();
    if (state.account.state === 'DISCONNECTED' || state.account.state === 'SESSION_EXPIRED' || state.account.state === 'ERROR') {
      publish({ projects: [], projectsLoaded: false, projectsLoading: false,
        projectsError: undefined, pendingCreated: undefined });
      return Promise.resolve();
    }
    if (projectsWork) {
      projectsQueued = true;
      return projectsWork;
    }
    const version = revision;
    publish({ projectsLoading: true, projectsError: undefined });
    projectsWork = (async () => {
      try {
        const data = await adapter.listProjects();
        if (disposed || version !== revision) return;
        if (!data || !Array.isArray(data.projects)) {
          throw new Error(t('Danh sách dự án không đúng định dạng.', 'Invalid project list format.'));
        }
        const projects = data.projects.filter((p) => p && typeof p.projectId === 'string' && typeof p.projectTitle === 'string');
        // The provider list comes from the active Flow tab; do not union it
        // with projects cached under a different Google login.
        if (state.pendingCreated && !projects.some(p => p.projectId === state.pendingCreated?.projectId)) projects.unshift(state.pendingCreated);
        publish({
          projectsLoaded: true,
          projects,
          projectsError: data.error || (data.source === 'fallback'
            ? t('Chỉ có danh sách dự phòng; thử tải lại.', 'Only a fallback list is available; try reloading.')
            : (data.source === 'flow-dom' || data.partial)
              ? t(
                  'Chỉ hiển thị dự án đang tải ở trang Flow; đây chưa phải toàn bộ lịch sử dự án.',
                  'Showing only projects currently loaded on the Flow page; this is not the full project history.',
                )
              : undefined),
        });
      } catch (error) {
        if (version === revision) {
          // Fail closed: stale or global cache must NEVER stand in for
          // ownership-verified projects after a provider failure.
          publish({ projects: [], projectsLoaded: false, projectsError: errorText(error) });
        }
      }
    })().finally(() => {
      projectsWork = undefined;
      publish({ projectsLoading: false });
      if (projectsQueued && !disposed) {
        projectsQueued = false;
        void loadProjects();
      }
    });
    return projectsWork;
  }
  function selectProject(projectId: string): Promise<void> {
    if (disposed) return Promise.resolve();
    if (selectionWork) return selectionWork;
    if (!state.projects.some((p) => p.projectId === projectId) || state.running || state.selecting) {
      publish({
        projectsError: t(
          'Không thể đổi dự án khi đang chạy, đang chọn hoặc dự án không hợp lệ.',
          'Cannot switch projects while running, selecting, or when the project is invalid.',
        ),
      });
      return Promise.resolve();
    }
    publish({ selecting: true, projectsError: undefined, runtimeError: undefined });
    selectingProjectId = projectId;
    selectionWork = (async () => {
      try {
        const version = revision;
        const runVersion = runtimeRevision;
        const studioOpen = await studioIsOpen().catch(() => undefined);
        publish({ studioOpen });
        if (disposed) return;
        if (state.running || version !== revision || runVersion !== runtimeRevision) {
          throw new Error(t(
            'Lượt chạy hoặc dự án đã thay đổi. Kiểm tra Google Flow rồi thử lại.',
            'The active run or project changed. Check Google Flow and try again.',
          ));
        }
        const selected = await adapter.selectProject(projectId);
        if (disposed) return;
        // ponytail: observation only; worker/Studio must share an atomic lock to prevent dispatch races.
        if (state.running || runVersion !== runtimeRevision) {
          throw new Error(t(
            'Lượt chạy đã thay đổi trong khi chọn. Dự án có thể đã đổi; kiểm tra Flow rồi thử lại.',
            'The run changed during selection. The active project may have changed; check Flow and try again.',
          ));
        }
        if (selected.projectId !== projectId) {
          throw new Error(t('Phản hồi chọn dự án không khớp.', 'Project selection response did not match.'));
        }
        revision++;
        publish({ flow: { state: 'CHECKING' }, credits: undefined });
        // Google Flow navigation and content bridge hydration are asynchronous.
        // A single health check immediately after tabs.update() can return the
        // previous project; confirm with bounded fresh reads before rejecting.
        let confirmed = false;
        for (let attempt = 0; attempt < 8; attempt++) {
          if (disposed || state.running || runVersion !== runtimeRevision) {
            throw new Error(t(
              'Lượt chạy hoặc phiên kết nối đã thay đổi khi xác nhận dự án.',
              'The run or session changed while confirming the project.',
            ));
          }
          if (healthWork) { queued = true; await healthWork; }
          else await refresh();
          if (state.flow.projectId === projectId && state.flow.state === 'READY') {
            confirmed = true;
            break;
          }
          if (attempt < 7) await new Promise(resolve => setTimeout(resolve, 250));
        }
        if (!confirmed) {
          throw new Error(t(
            'Google Flow chưa xác nhận dự án đã chọn. Kiểm tra tab Flow đã mở đúng dự án rồi thử lại.',
            'Google Flow has not confirmed the selected project. Make sure the Flow tab opened the right project and try again.',
          ));
        }
        if (state.pendingCreated?.projectId === projectId) publish({ pendingCreated: undefined });
        const selectedProject = state.projects.find((project) => project.projectId === projectId);
        if (selectedProject) publishActiveProject(selectedProject);
      } catch (error) { publish({ projectsError: errorText(error) }); }
    })().finally(() => { selectingProjectId = undefined; selectionWork = undefined; publish({ selecting: false }); });
    return selectionWork;
  }
  async function createProject(title = ''): Promise<void> {
    if (disposed || state.running || state.selecting) return;
    if (state.pendingCreated) return selectProject(state.pendingCreated.projectId);
    if (title.length > 100) {
      publish({
        projectsError: t(
          'Tên dự án không được vượt quá 100 ký tự.',
          'Project name cannot exceed 100 characters.',
        ),
      });
      return;
    }
    // ponytail: worker requires a title; prompt-based renaming needs a Studio/backend contract.
    const cleanTitle = title.trim() || t('Dự án chưa đặt tên', 'Untitled project');
    const consumeDeferredFlow = (): FlowStatus | undefined => { const next = deferredFlow; deferredFlow = undefined; return next; };
    publish({ selecting: true, projectsError: undefined });
    creatingProject = true;
    deferredFlow = undefined;
    try {
      const runVersion = runtimeRevision;
      const startAccountRevision = accountRevision;
      if (typeof adapter.createProject !== 'function') {
        throw new Error(t(
          'Chức năng tạo dự án không khả dụng trên adapter hiện tại.',
          'Project creation is unavailable on the current adapter.',
        ));
      }
      const created = await adapter.createProject(cleanTitle);
      if (disposed) return;
      if (startAccountRevision !== accountRevision || state.account.state === 'DISCONNECTED' || state.account.state === 'SESSION_EXPIRED') {
        throw new Error(t(
          'Tài khoản đã thay đổi khi đang tạo dự án. Hãy tải lại danh sách hiện tại.',
          'The account changed while creating the project. Reload the current project list.',
        ));
      }
      if (!created?.projectId) {
        throw new Error(t('Không nhận được ID dự án từ máy chủ.', 'Did not receive a project ID from the server.'));
      }
      const newProj = { projectId: created.projectId, projectTitle: created.projectTitle || cleanTitle };
      publish({
        pendingCreated: newProj,
        projects: [newProj, ...state.projects.filter((p) => p.projectId !== created.projectId)],
        projectsLoaded: true,
      });
      if (state.running || runVersion !== runtimeRevision) {
        throw new Error(t(
          'Đã tạo dự án nhưng lượt chạy đã thay đổi. Thử chọn lại dự án đã tạo, không cần tạo mới.',
          'Project was created, but the active run changed. Retry selecting the created project without creating another.',
        ));
      }
      deferredFlow = undefined;
      creatingProject = false;
      publish({ selecting: false });
      await selectProject(created.projectId);
    } catch (error) {
      publish({ projectsError: errorText(error) });
    } finally {
      const pendingFlow = consumeDeferredFlow();
      creatingProject = false;
      publish({ selecting: false });
      if (pendingFlow && !disposed && (state.flow.state !== pendingFlow.state || (state.flow.projectId || '') !== (pendingFlow.projectId || ''))) {
        revision++;
        publish({ flow: pendingFlow, credits: undefined });
        if (healthWork) queued = true;
        else void refresh();
      }
    }
  }
  async function addCustomProject(projectIdOrUrl: string, title?: string): Promise<void> {
    if (disposed || state.running || state.selecting) return;
    const cleanId = extractProjectId(projectIdOrUrl);
    if (!cleanId) {
      publish({ projectsError: t('ID dự án hoặc URL không hợp lệ.', 'Invalid project ID or URL.') });
      return;
    }
    const existing = state.projects.find((p) => p.projectId === cleanId);
    if (!existing) {
      const customProj = { projectId: cleanId, projectTitle: title?.trim() || cleanId };
      publish({
        projects: [customProj, ...state.projects],
        projectsLoaded: true,
      });
    }
    await selectProject(cleanId);
  }
  function clearRuntimeError() {
    if (disposed || !state.runtimeError) return;
    publish({ runtimeError: undefined });
  }
  function runtimeEvent(message: FlowgraphRuntimeEventMessage) {
    if (!message.kind || disposed) return;
    runtimeRevision++;
    const terminal = ['success', 'failed', 'cancelled', 'canceled'].includes(message.status ?? '') || message.kind === 'run:error';
    if (message.runId) {
      if (message.kind.startsWith('run:') && terminal) runs.delete(message.runId);
      else if (['running', 'validating', 'queued'].includes(message.status ?? '')) runs.add(message.runId);
    }
    const entry: SidepanelLogEntry = {
      id: ++logId,
      time: formatTime(new Date()),
      text: formatFlowgraphRuntimeEvent(message),
      error: Boolean(message.error) || message.kind === 'run:error' || message.status === 'failed',
    };
    const clearsRuntimeError = !entry.error
      && message.kind === 'run:state'
      && ['running', 'validating', 'queued', 'success', 'cancelled', 'canceled'].includes(message.status ?? '');
    publish({ running: runs.size > 0,
      ...(message.kind.startsWith('run:') ? { liveRun: message } : {}),
      ...(entry.error ? { runtimeError: entry } : clearsRuntimeError ? { runtimeError: undefined } : {}),
      logs: [entry, ...state.logs].slice(0, 20) });
  }
  return { getSnapshot: () => state, refresh, flowChanged, loadProjects, selectProject, createProject, addCustomProject, runtimeEvent, clearRuntimeError,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    dispose() { disposed = true; revision++; accountRevision++; queued = false; listeners.clear(); },
  };
}
