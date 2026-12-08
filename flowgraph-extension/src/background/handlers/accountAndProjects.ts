// Account status, credits, and Google Flow project listing/creation handlers.
import {
  normalizeError,
  timeoutable,
  type AccountStatus,
  type CreditsData,
  type ProjectCreateData,
  type ProjectListData,
} from '../../shared/bridge';
import { buildCreateProjectRequest } from '../../shared/flowPayloads';
import { AISANDBOX_BASE, REQUEST_TIMEOUT_MS } from '../swConstants';
import { parseFlowCreditsBatchexecuteResponse } from '../flowCreditsRpc';
import { SESSION_RECHECK_DELAY_MS, sessionExpiryVerdict } from '../swSessionExpiry';

function isFlowGoogleOrigin(url?: string): boolean {
  if (!url) return false;
  try {
    return new URL(url).hostname === 'flow.google.com';
  } catch {
    return false;
  }
}

export interface AccountAndProjectDeps {
  findFlowTab: (expectedProjectId?: string) => Promise<chrome.tabs.Tab | null | undefined>;
  ensureSession: () => Promise<{ user?: { email?: string; name?: string }; expiresAt?: string }>;
  bearerHeaders: () => HeadersInit;
  clearSession: () => void;
  setActiveProjectId: (projectId: string) => void;
  flowLibraryTabIds: Set<number>;
  fxApiGet: (path: string) => Promise<unknown>;
  fxApiPost: (path: string, body: unknown) => Promise<unknown>;
  bridgeError: (code: string, message: string, retryable: boolean) => Error;
  providerError: (status: number, body: Record<string, unknown>) => Error;
  dismissFlowOnboardingPopup?: (tabId: number) => Promise<boolean>;
  hasActiveGenerations?: () => boolean;
}

let deps: AccountAndProjectDeps;

export function configureAccountAndProjectDeps(nextDeps: AccountAndProjectDeps): void {
  deps = nextDeps;
}

export function unwrapTrpc(json: unknown): unknown {
  const root = json as { result?: { data?: { json?: { result?: unknown; status?: number; statusText?: string } } } };
  return root?.result?.data?.json?.result;
}

// Serialized by executeScript: keep all validation inside this read-only function.
export function readFlowProjectCards(expectedUrl: string): ProjectListData {
  const unavailable = (): ProjectListData => ({ projects: [], source: 'flow-dom', partial: true,
    error: 'Chưa đọc được dự án. Hãy mở trang danh sách dự án Google Flow, đợi tải xong rồi thử lại.' });
  const page = new URL(location.href);
  if (location.href !== expectedUrl || page.origin !== 'https://flow.google.com' || page.username || page.password ||
    page.hash || [...page.searchParams.keys()].some(key => key !== 'pli')) return unavailable();
  const active = page.pathname.match(/^\/(?:u\/\d+\/)?project\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i);
  if (active) {
    const projectId = active[1].toLowerCase();
    const title = document.title.replace(/^Google Flow\s*[–—-]\s*/i, '').trim();
    const projectTitle = title && !/^Google Flow$/i.test(title) ? title.slice(0, 300) : 'Dự án đang mở';
    return { projects: [{ projectId, projectTitle }], source: 'flow-dom', partial: true };
  }
  if (!/^\/(?:u\/\d+\/)?$/.test(page.pathname)) return unavailable();
  const projects: ProjectListData['projects'] = [];
  const seen = new Set<string>();
  for (const link of document.querySelectorAll<HTMLAnchorElement>('a.project-thumbnail-container[href], a[href*="/project/"]')) {
    let url: URL;
    try { url = new URL(link.getAttribute('href') ?? '', page.origin); } catch { continue; }
    if (url.origin !== page.origin || url.username || url.password || url.hash ||
      [...url.searchParams.keys()].some(key => key !== 'pli')) continue;
    const match = url.pathname.match(/^\/(?:u\/\d+\/)?project\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i);
    if (!match) continue;
    const projectId = match[1].toLowerCase();
    if (seen.has(projectId)) continue;
    const card = link.closest<HTMLElement>('.project-card, flow-project-card');
    const title = (card?.innerText || card?.textContent || link.getAttribute('aria-label') || link.getAttribute('title') || '')
      .split('\n').map(line => line.trim()).find(Boolean);
    if (!title || /^(edit|delete)$/i.test(title)) continue;
    const img = typeof (card || link).querySelector === 'function' ? (card || link).querySelector<HTMLImageElement>('img') : null;
    const thumbnailUrl = img?.getAttribute('src') || img?.currentSrc || undefined;
    seen.add(projectId);
    projects.push({
      projectId,
      projectTitle: title.slice(0, 300),
      ...(thumbnailUrl ? { thumbnailUrl } : {}),
    });
  }
  return projects.length ? { projects, source: 'flow-dom', partial: true } : unavailable();
}

// Serialized by executeScript: keep all logic self-contained inside this read-only function.
export function readFlowAccountIdentity(): { email?: string; name?: string } | null {
  const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(
    'a[aria-label], button[aria-label], [role="button"][aria-label], img[alt], [data-email], [title]',
  ));
  const texts = nodes.flatMap((n) => [
    n.getAttribute('aria-label') || '',
    n.getAttribute('data-email') || '',
    n.getAttribute('alt') || '',
    n.getAttribute('title') || '',
  ]);
  const ranked = [...texts.filter((t) => /google|tài khoản/i.test(t)), ...texts];
  for (const label of ranked) {
    const m = label.match(EMAIL);
    if (!m) continue;
    const nameMatch = label.match(/Tài khoản Google:\s*([^\n(]+)/i) || label.match(/Google Account:\s*([^\n(]+)/i);
    return { email: m[0].trim(), name: nameMatch ? nameMatch[1].trim() : undefined };
  }
  return null;
}

export async function handleAccountStatus(): Promise<AccountStatus> {
  const { findFlowTab, ensureSession } = deps;
  let statusTabId: number | undefined;
  try {
    const tab = await findFlowTab();
    if (!tab || tab.id === undefined) {
      return {
        state: 'DISCONNECTED',
        error: 'Chỉ kết nối khi trang Google Flow đang mở.',
      };
    }
    statusTabId = tab.id;

    try {
      const injected = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: readFlowAccountIdentity,
      });
      const userFromDom = injected?.[0]?.result;
      if (userFromDom?.email) {
        return {
          state: 'CONNECTED',
          email: userFromDom.email,
          name: userFromDom.name,
        };
      }
    } catch {
      // Ignore DOM probe errors and fall through to MAIN world WIZ probe.
    }

    try {
      const wizInjected = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: 'MAIN',
        func: () => {
          const wiz = (window as { WIZ_global_data?: Record<string, unknown> }).WIZ_global_data;
          const rawEmail = wiz?.oPEP7c;
          const email = typeof rawEmail === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) ? rawEmail : undefined;
          return { email, signedIn: Boolean(wiz?.SNlM0e) };
        },
      });
      const wizIdentity = wizInjected?.[0]?.result;
      if (wizIdentity?.email) {
        return {
          state: 'CONNECTED',
          email: wizIdentity.email,
        };
      }
      if (wizIdentity?.signedIn) {
        return { state: 'CONNECTED' };
      }
    } catch {
      // Ignore MAIN world probe errors and fall through to existing status flow.
    }

    if (isFlowGoogleOrigin(tab.url)) {
      return { state: 'CHECKING', error: 'Chưa xác minh được tài khoản Google trên tab Flow đang chọn.' };
    }
    const auth = await ensureSession();
    return {
      state: 'CONNECTED',
      email: auth.user?.email,
      name: auth.user?.name,
      expiresAt: auth.expiresAt,
    };
  } catch (error) {
    const normalized = normalizeError(error);
    if (normalized.code === 'AUTH_EXPIRED') {
      const settled = async () => (statusTabId === undefined ? undefined : await chrome.tabs.get(statusTabId).catch(() => undefined));
      let liveTab = await settled();
      let verdict = sessionExpiryVerdict({ tabStatus: liveTab?.status, discarded: liveTab?.discarded, confirmations: 1 });
      if (verdict === 'RECHECK') {
        await new Promise((resolve) => setTimeout(resolve, SESSION_RECHECK_DELAY_MS));
        try {
          const auth = await ensureSession();
          return { state: 'CONNECTED', email: auth.user?.email, name: auth.user?.name, expiresAt: auth.expiresAt };
        } catch (recheckError) {
          const again = normalizeError(recheckError);
          if (again.code !== 'AUTH_EXPIRED') {
            return { state: again.code === 'NO_FLOW_TAB' ? 'DISCONNECTED' : 'ERROR', error: again.message };
          }
          liveTab = await settled();
          verdict = sessionExpiryVerdict({ tabStatus: liveTab?.status, discarded: liveTab?.discarded, confirmations: 2 });
        }
      }
      if (verdict === 'CHECKING') return { state: 'CHECKING' };
      return { state: 'SESSION_EXPIRED', error: normalized.message };
    }
    return {
      state: normalized.code === 'NO_FLOW_TAB' ? 'DISCONNECTED' : 'ERROR',
      error: normalized.message,
    };
  }
}

export async function detectFlowServiceTierFromUi(): Promise<string | undefined> {
  try {
    const tab = await deps.findFlowTab();
    if (!tab?.id) return undefined;
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const texts = Array.from(document.querySelectorAll('button, span, div, a'))
          .map((element) => (element.textContent || '').replace(/\s+/g, ' ').trim())
          .filter((text) => text.length > 0 && text.length <= 80);
        if (texts.some((text) => /(^|\s)ULTRA($|\s)/i.test(text))) return 'SERVICE_TIER_ADVANCED';
        if (texts.some((text) => /(^|\s)PRO($|\s)/i.test(text))) return 'SERVICE_TIER_INTERMEDIATE';
        return undefined;
      },
    });
    const inferred = results?.[0]?.result;
    return typeof inferred === 'string' ? inferred : undefined;
  } catch {
    return undefined;
  }
}

export async function handleCredits(): Promise<CreditsData> {
  const { findFlowTab, ensureSession, bearerHeaders, clearSession, bridgeError, providerError } = deps;
  try {
    const tab = await findFlowTab();
    if (tab?.id !== undefined && isFlowGoogleOrigin(tab.url)) {
      try {
        const rpcRes = await timeoutable(
          chrome.scripting.executeScript({
            target: { tabId: tab.id },
            world: 'MAIN',
            func: async () => {
              const wiz = (window as { WIZ_global_data?: Record<string, string> }).WIZ_global_data;
              const at = wiz?.SNlM0e || '';
              if (!at) return { ok: false, text: '' };
              const bl = wiz?.cfb2h || 'boq_labs-ai-sandbox-frontend_20261110.00_p0';
              const fsid = wiz?.FdrFJe || '';
              const hl = wiz?.eptZe || 'vi';
              const reqid = String(100000 + Math.floor(Math.random() * 899999));
              const accountPrefix = /^\/u\/\d+(?=\/|$)/.exec(location.pathname)?.[0] ?? '';
              const url = `${accountPrefix}/_/AiSandboxAngularFrontend/data/batchexecute?rpcids=nzlxg&source-path=${encodeURIComponent(location.pathname)}&bl=${encodeURIComponent(bl)}&f.sid=${encodeURIComponent(fsid)}&hl=${encodeURIComponent(hl)}&_reqid=${reqid}&rt=c`;
              const body = new URLSearchParams({
                'f.req': JSON.stringify([[['nzlxg', '[]', null, 'generic']]]),
                at,
              });
              const response = await fetch(url, {
                method: 'POST',
                credentials: 'include',
                headers: {
                  'x-same-domain': '1',
                  'content-type': 'application/x-www-form-urlencoded;charset=UTF-8',
                },
                body: body.toString(),
              });
              return { ok: response.ok, text: await response.text() };
            },
          }),
          REQUEST_TIMEOUT_MS,
        );
        const raw = (rpcRes?.[0]?.result as { ok?: boolean; text?: string } | undefined)?.text ?? '';
        const parsed = parseFlowCreditsBatchexecuteResponse(raw);
        if (parsed) {
          const serviceTier = await detectFlowServiceTierFromUi();
          return { credits: parsed.credits, resetAt: parsed.resetAt, serviceTier };
        }
      } catch {}

      try {
        const injected = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => {
            const containers = [...document.querySelectorAll('.credits-row, .credits-info-wrapper')];
            for (const el of containers) {
              const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
              const match = text.match(/\b(\d+)\s*(?:tín dụng Google Flow|Google Flow credits?)\b/i);
              if (match) {
                const val = parseInt(match[1], 10);
                if (!isNaN(val)) return val;
              }
            }
            return null;
          },
        });
        const domCredit = injected?.[0]?.result;
        if (typeof domCredit === 'number') {
          const serviceTier = await detectFlowServiceTierFromUi();
          return { credits: domCredit, serviceTier };
        }
      } catch {}

      const serviceTier = await detectFlowServiceTierFromUi();
      return { error: 'Không đọc được số dư tín dụng từ Google Flow.', serviceTier };
    }

    let data: Record<string, unknown> | null = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await ensureSession();
      const response = await timeoutable(
        fetch(`${AISANDBOX_BASE}/credits`, { headers: bearerHeaders() }),
        REQUEST_TIMEOUT_MS,
      );
      const parsed = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (response.ok) {
        data = parsed;
        break;
      }
      if (response.status === 401 && attempt === 0) {
        clearSession();
        continue;
      }
      throw providerError(response.status, parsed);
    }
    if (!data) throw bridgeError('AUTH_EXPIRED', 'Google Flow credits session could not be refreshed.', true);
    const credits = typeof data.credits === 'number'
      ? data.credits
      : typeof data.remainingCredits === 'number'
        ? data.remainingCredits
        : undefined;
    const serviceTier = typeof data.serviceTier === 'string'
      ? data.serviceTier
      : await detectFlowServiceTierFromUi();
    return {
      credits,
      userPaygateTier: typeof data.userPaygateTier === 'string' ? data.userPaygateTier : undefined,
      serviceTier,
    };
  } catch (error) {
    const normalized = normalizeError(error);
    const serviceTier = await detectFlowServiceTierFromUi();
    return { error: normalized.message, serviceTier };
  }
}

export async function handleProjectList(): Promise<ProjectListData> {
  const { flowLibraryTabIds, bridgeError } = deps;
  const tabs = (await chrome.tabs.query({})).filter(tab => {
    try {
      const url = new URL(tab.url ?? '');
      return tab.id !== undefined && (typeof flowLibraryTabIds === 'undefined' || !flowLibraryTabIds.has(tab.id)) && url.protocol === 'https:' && !url.username && !url.password && !url.port &&
        ((url.hostname === 'flow.google.com' && /^\/(?:u\/\d+\/)?(?:project\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/?)?$/i.test(url.pathname)) ||
          (url.hostname === 'labs.google' && /^\/fx\/(?:[a-z]{2}(?:-[A-Za-z]{2})?\/)?tools\/flow(?:\/project\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?\/?$/i.test(url.pathname)));
    } catch { return false; }
  });
  const foreground = tabs.filter(tab => tab.active === true);
  const chosen = tabs.length === 1 ? tabs[0] : foreground.length === 1 ? foreground[0] : undefined;
  if (!chosen) throw bridgeError('PROJECT_LIST_UNAVAILABLE',
    tabs.length === 0
      ? 'Không tìm thấy tab Google Flow đang mở.'
      : 'Có nhiều tab Google Flow và chưa xác định được tab đang sử dụng. Hãy chuyển sang tab Flow cần xem rồi tải lại.', false);
  const tab = chosen;
  if (new URL(tab.url!).hostname === 'flow.google.com') {
    try {
      let data: ProjectListData | undefined;
      for (let attempt = 0; attempt < 12; attempt++) {
        const current = await chrome.tabs.get(tab.id!);
        if (current.url !== tab.url) throw new Error('Flow tab navigated');
        const results = await timeoutable(chrome.scripting.executeScript({
          target: { tabId: tab.id! }, world: 'ISOLATED', func: readFlowProjectCards, args: [tab.url!],
        }), REQUEST_TIMEOUT_MS);
        data = results[0]?.result as ProjectListData | undefined;
        if (data?.projects?.length && !data.error) break;
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      if (!data?.projects?.length || data.error) throw new Error('unavailable');
      if (/^\/(?:u\/\d+\/)?project\//i.test(new URL(tab.url!).pathname)) {
        const activeProjectId = data.projects[0].projectId;
        const accountPrefix = new URL(tab.url!).pathname.match(/^\/(u\/\d+\/)/i)?.[1] ?? '';
        const libraryUrl = `https://flow.google.com/${accountPrefix}`;
        let libraryTabId: number | undefined;
        try {
          const library = await chrome.tabs.create({
            url: libraryUrl, active: false, windowId: tab.windowId,
          });
          libraryTabId = library.id;
          if (libraryTabId !== undefined && typeof flowLibraryTabIds !== 'undefined') flowLibraryTabIds.add(libraryTabId);
          if (libraryTabId === undefined) throw new Error('temporary tab unavailable');
          let lastCount = 0;
          let stableReads = 0;
          let libraryProjects: ProjectListData['projects'] = [];
          for (let attempt = 0; attempt < 18; attempt++) {
            const current = await chrome.tabs.get(libraryTabId);
            if (current.url && !current.url.startsWith(libraryUrl)) {
              if (current.status === 'complete') break;
            } else if (current.status === 'complete') {
              const results = await chrome.scripting.executeScript({
                target: { tabId: libraryTabId }, world: 'ISOLATED',
                func: readFlowProjectCards, args: [current.url ?? libraryUrl],
              });
              const found = results[0]?.result as ProjectListData | undefined;
              if (found?.projects?.length) {
                const collected = new Map(libraryProjects.map(project => [project.projectId, project]));
                for (const project of found.projects) collected.set(project.projectId, project);
                libraryProjects = Array.from(collected.values());
                stableReads = libraryProjects.length === lastCount ? stableReads + 1 : 0;
                lastCount = libraryProjects.length;
                await chrome.scripting.executeScript({
                  target: { tabId: libraryTabId }, world: 'ISOLATED',
                  func: () => {
                    const card = document.querySelector('a.project-thumbnail-container');
                    let parent = card?.parentElement;
                    while (parent && parent !== document.body && parent.scrollHeight <= parent.clientHeight + 4) parent = parent.parentElement;
                    const scroller = parent && parent.scrollHeight > parent.clientHeight + 4
                      ? parent : document.scrollingElement;
                    if (scroller) scroller.scrollTop = scroller.scrollHeight;
                  },
                });
                if (stableReads >= 3) break;
              }
            }
            await new Promise(resolve => setTimeout(resolve, 550));
          }
          const sameTab = await chrome.tabs.get(tab.id!);
          if (sameTab.url === tab.url && libraryProjects.some(project => project.projectId === activeProjectId)) {
            const byId = new Map(libraryProjects.map(project => [project.projectId, project]));
            byId.set(activeProjectId, { ...byId.get(activeProjectId)!, ...data.projects[0] });
            return { projects: Array.from(byId.values()), source: 'flow-dom', partial: true };
          }
        } catch {
          // Account-safe fallback is only the project verified on the original tab.
        } finally {
          if (libraryTabId !== undefined) {
            await chrome.tabs.remove(libraryTabId).catch(() => {});
            if (typeof flowLibraryTabIds !== 'undefined') flowLibraryTabIds.delete(libraryTabId);
          }
        }
      }
      return data;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw bridgeError('PROJECT_LIST_UNAVAILABLE',
        `Không đọc được danh sách dự án trong tab Google Flow: ${reason.slice(0, 160)}`, true);
    }
  }
  throw bridgeError('PROJECT_LIST_UNAVAILABLE', 'Hãy mở trang danh sách tại https://flow.google.com/ rồi thử lại.', false);
}

export async function handleLegacyProjectList(): Promise<ProjectListData> {
  const { fxApiGet, bridgeError } = deps;
  const inputParam = encodeURIComponent(JSON.stringify({ json: { pageSize: 20, toolName: 'PINHOLE' } }));
  const json = await fxApiGet(`trpc/project.searchUserProjects?input=${inputParam}`);
  const result = unwrapTrpc(json) as { projects?: Array<{ projectId: string; projectInfo?: { projectTitle?: string } | string; creationTime?: string }> } | null;
  if (!result || !Array.isArray(result.projects) || result.projects.some(project =>
    !project || typeof project.projectId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(project.projectId) ||
    (typeof project.projectInfo !== 'string' && typeof project.projectInfo?.projectTitle !== 'string')
  )) throw bridgeError('PROVIDER_ERROR', 'Google Flow returned an invalid project list.', false);
  const raw = result.projects;
  const projects = raw.map((project) => ({
    projectId: project.projectId,
    projectTitle: typeof project.projectInfo === 'string' ? project.projectInfo : (project.projectInfo?.projectTitle ?? 'Untitled project'),
    creationTime: project.creationTime,
  }));
  return { projects, source: 'runtime' };
}

function formatDefaultFlowProjectTitle(now = new Date()): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${months[now.getMonth()]} ${pad(now.getDate())} - ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export async function handleProjectCreate(projectTitle = ''): Promise<ProjectCreateData> {
  const { fxApiPost, findFlowTab, setActiveProjectId, bridgeError, hasActiveGenerations } = deps;
  if (hasActiveGenerations?.()) {
    throw bridgeError('GENERATION_IN_PROGRESS', 'Cannot create or switch Google Flow projects while a generation is in progress.', false);
  }
  const tab = await findFlowTab();
  const explicitTitle = projectTitle.trim();
  const isGenericPlaceholder = !explicitTitle || explicitTitle === 'Dự án chưa đặt tên';
  const effectiveLegacyTitle = !isGenericPlaceholder ? explicitTitle : formatDefaultFlowProjectTitle();

  if (!tab?.url || !isFlowGoogleOrigin(tab.url)) {
    try {
      const json = await fxApiPost('trpc/project.createProject', buildCreateProjectRequest(effectiveLegacyTitle));
      const result = unwrapTrpc(json) as { projectId?: string; projectInfo?: { projectTitle?: string } } | null;
      if (result?.projectId) {
        setActiveProjectId(result.projectId);
        return { projectId: result.projectId, projectTitle: result.projectInfo?.projectTitle ?? effectiveLegacyTitle };
      }
    } catch {}
  }

  if (!tab || tab.id === undefined) {
    throw bridgeError('NO_FLOW_TAB', 'Chưa mở tab Google Flow. Hãy mở https://flow.google.com/ rồi thử lại.', false);
  }

  const tabId = tab.id;
  const currentUrl = tab.url || '';
  const flowPage = new URL(currentUrl);
  if (flowPage.hostname !== 'flow.google.com' || flowPage.protocol !== 'https:' || /^\/404(?:\/|$)/.test(flowPage.pathname)) {
    throw bridgeError('FLOW_ACCOUNT_UNVERIFIED', 'Open Google Flow with the intended account before creating a project.', false);
  }
  const previousProjectId = flowPage.pathname.match(/\/project\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i)?.[1]?.toLowerCase();
  const accountSlot = flowPage.pathname.match(/^\/u\/(\d+)(?:\/|$)/)?.[1];
  const libraryUrl = `https://flow.google.com/${accountSlot === undefined ? '' : `u/${accountSlot}/`}`;
  if (flowPage.pathname !== new URL(libraryUrl).pathname) {
    await chrome.tabs.update(tabId, { url: libraryUrl });
    await new Promise((resolve) => setTimeout(resolve, 1800));
  }

  let clicked = false;
  for (let attempt = 0; attempt < 12; attempt++) {
    if (attempt === 0 || attempt === 3) {
      await deps.dismissFlowOnboardingPopup?.(tabId);
    }
    const res = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const btn = document.querySelector<HTMLElement>('.new-project-button')
          || Array.from(document.querySelectorAll<HTMLElement>('button, a')).find((el) => {
            const t = el.innerText?.toLowerCase() || '';
            const aria = el.getAttribute('aria-label')?.toLowerCase() || '';
            return t.includes('dự án mới') || t.includes('new project') || aria.includes('new project');
          });
        if (btn) {
          btn.click();
          return true;
        }
        return false;
      },
    }).catch(() => null);

    if (res?.[0]?.result) {
      clicked = true;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }

  if (!clicked) {
    throw bridgeError('PROVIDER_ERROR', 'Không tìm thấy nút tạo dự án trên tab Google Flow.', false);
  }

  let createdProjectId: string | undefined;
  let detectedFlowTitle: string | undefined;
  for (let attempt = 0; attempt < 25; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 400));
    const freshTab = await chrome.tabs.get(tabId).catch(() => null);
    const url = freshTab?.url || '';
    const match = url.match(/\/project\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
    if (match && match[1].toLowerCase() !== previousProjectId) {
      createdProjectId = match[1];
      const cleaned = (freshTab?.title || '').replace(/^Google Flow\s*[–—-]\s*/i, '').trim();
      if (cleaned && !/^Google Flow$/i.test(cleaned)) {
        detectedFlowTitle = cleaned.slice(0, 300);
      }
      // Give document.title a brief settle window when Flow is still switching from generic English/default tab title.
      for (let settle = 0; settle < 6 && (!detectedFlowTitle || /^[A-Z][a-z]{2}\s+\d{1,2}\s+-\s+\d{1,2}:\d{2}$/.test(detectedFlowTitle)); settle++) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        const settledTab = await chrome.tabs.get(tabId).catch(() => null);
        const settledTitle = (settledTab?.title || '').replace(/^Google Flow\s*[–—-]\s*/i, '').trim();
        if (settledTitle && !/^Google Flow$/i.test(settledTitle)) {
          detectedFlowTitle = settledTitle.slice(0, 300);
          if (!/^[A-Z][a-z]{2}\s+\d{1,2}\s+-\s+\d{1,2}:\d{2}$/.test(detectedFlowTitle)) break;
        }
      }
      break;
    }
  }

  if (!createdProjectId) {
    throw bridgeError('PROVIDER_ERROR', 'Google Flow chưa điều hướng đến dự án mới.', false);
  }

  await deps.dismissFlowOnboardingPopup?.(tabId);
  setActiveProjectId(createdProjectId);
  const finalTitle = (!isGenericPlaceholder ? explicitTitle : undefined)
    || detectedFlowTitle
    || formatDefaultFlowProjectTitle();
  return { projectId: createdProjectId, projectTitle: finalTitle };
}
