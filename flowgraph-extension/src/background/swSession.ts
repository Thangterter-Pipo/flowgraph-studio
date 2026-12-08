// swSession.ts — In-memory Flow OAuth session + Flow tab discovery.
// Extracted from service-worker.ts. DO NOT import service-worker.ts from here.
// Security: access token lives only in worker memory — never persist / never return to UI.
import { timeoutable, type FlowStatus } from '../shared/bridge';
import { FX_API_BASE, REQUEST_TIMEOUT_MS, TOKEN_TTL_MS } from './swConstants';
import { bridgeError, isFlowUrl, projectIdFromUrl } from './swHelpers';

// Library inspection tabs must never become the active provider/identity tab.
export const flowLibraryTabIds = new Set<number>();

export interface SessionState {
  accessToken: string;
  user?: { name?: string; email?: string; image?: string };
  expiresAt: string;
  obtainedAt: number;
}

// Readiness ping budget: a busy/background Flow tab can take >700ms to answer.
const BRIDGE_PING_TIMEOUT_MS = 2_000;
// After a failed session probe (e.g. HTTP 410) don't re-probe for this long.
const SESSION_NEGATIVE_TTL_MS = 5 * 60 * 1000;

export class FlowSessionBridge {
  session: SessionState | null = null;
  activeProjectId: string | null = null;
  private readyTabs = new Set<number>();
  private ensuringTabs = new Map<number, Promise<void>>();
  private tabListenersBound = false;
  private sessionDeadUntil = 0;
  private sessionDeadMessage = '';

  sessionFresh(): boolean {
    return this.session !== null && Date.now() - this.session.obtainedAt < TOKEN_TTL_MS;
  }

  clearSession(): void {
    this.session = null;
    this.sessionDeadUntil = 0;
  }

  /** Forget cached bridge readiness for a tab (navigation, reload, removal). */
  invalidateFlowTab(tabId: number): void {
    this.readyTabs.delete(tabId);
  }

  private bindTabListeners(): void {
    if (this.tabListenersBound || typeof chrome === 'undefined') return;
    this.tabListenersBound = true;
    chrome.tabs?.onUpdated?.addListener?.((tabId, info) => {
      if (info.status === 'loading' || info.url !== undefined || info.discarded) this.invalidateFlowTab(tabId);
    });
    chrome.tabs?.onRemoved?.addListener?.((tabId) => this.invalidateFlowTab(tabId));
  }

  async fetchSessionDirect(): Promise<{
    ok: boolean;
    token?: string;
    user?: { name?: string; email?: string };
    expiresAt?: string;
    message?: string;
  }> {
    try {
      const response = await timeoutable(
        fetch(`${FX_API_BASE}/auth/session`, { method: 'GET', credentials: 'include' }),
        REQUEST_TIMEOUT_MS,
      );
      if (!response.ok) return { ok: false, message: `Session fetch failed: HTTP ${response.status}` };
      const data = (await response.json()) as {
        access_token?: string;
        user?: { name?: string; email?: string };
        expires?: string;
      };
      if (!data.access_token) return { ok: false, message: 'Session response missing access_token' };
      return {
        ok: true,
        token: data.access_token,
        user: { name: data.user?.name, email: data.user?.email },
        expiresAt: data.expires,
      };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : 'Direct session fetch failed' };
    }
  }

  async ensureSession(): Promise<SessionState> {
    if (this.sessionFresh()) return this.session!;
    if (Date.now() < this.sessionDeadUntil) {
      throw bridgeError('AUTH_EXPIRED', this.sessionDeadMessage || 'Flow session is unavailable.', true);
    }
    const tab = await this.findFlowTab();
    // STRICT RULE: Only authorize via an open Google Flow tab session.
    // Never fallback to direct worker-side cookie fetch if no Flow tab exists.
    if (!tab || tab.id === undefined) {
      throw bridgeError('NO_FLOW_TAB', 'Google Flow tab required. Open flow.google.com to authorize session.', true);
    }

    let reply: {
      ok?: boolean;
      token?: string;
      user?: { name?: string; email?: string };
      expiresAt?: string;
      message?: string;
    } | null = null;
    try {
      reply = await timeoutable(chrome.tabs.sendMessage(tab.id, { type: 'GET_FX_SESSION' }), REQUEST_TIMEOUT_MS);
    } catch {
      reply = null;
    }

    // The legacy labs.google session endpoint is not readable from the
    // flow.google.com origin (CORS) and answers HTTP 410 to the worker. Probing
    // it only produced console errors; Flow UI transport is used instead.
    if ((!reply?.ok || !reply.token) && !isFlowGoogleOrigin(tab.url)) {
      reply = await this.fetchSessionDirect();
    }

    if (!reply?.ok || !reply.token) {
      this.sessionDeadUntil = Date.now() + SESSION_NEGATIVE_TTL_MS;
      this.sessionDeadMessage = reply?.message ?? 'Flow session could not be refreshed from the active Google Flow tab.';
      throw bridgeError('AUTH_EXPIRED', this.sessionDeadMessage, true);
    }
    this.sessionDeadUntil = 0;
    this.session = {
      accessToken: reply.token as string,
      user: reply.user,
      expiresAt: reply.expiresAt ?? '',
      obtainedAt: Date.now(),
    };
    return this.session;
  }

  bearerHeaders(): HeadersInit {
    return {
      Authorization: `Bearer ${this.session!.accessToken}`,
      'Content-Type': 'application/json',
      Origin: 'https://labs.google',
    };
  }

  async ensureFlowContentScript(tabId: number): Promise<void> {
    this.bindTabListeners();
    if (this.readyTabs.has(tabId)) return;
    const pending = this.ensuringTabs.get(tabId);
    if (pending) return pending;
    const work = this.injectFlowContentScriptIfNeeded(tabId)
      .then(() => { this.readyTabs.add(tabId); })
      .finally(() => { this.ensuringTabs.delete(tabId); });
    this.ensuringTabs.set(tabId, work);
    return work;
  }

  private async injectFlowContentScriptIfNeeded(tabId: number): Promise<void> {
    const bridgeReady = async (): Promise<boolean> => {
      try {
        const ping = await timeoutable(
          chrome.tabs.sendMessage(tabId, { type: 'FLOWGRAPH_PING_FLOW' }),
          BRIDGE_PING_TIMEOUT_MS,
        ) as { ok?: boolean } | undefined;
        return Boolean(ping?.ok);
      } catch {
        return false;
      }
    };

    if (await bridgeReady()) return;

    let injectionError = '';
    for (let injectAttempt = 0; injectAttempt < 3; injectAttempt += 1) {
      try {
        await chrome.scripting.executeScript({
          target: { tabId },
          files: ['content/flow-content-script.js'],
        });
        injectionError = '';
      } catch (error) {
        injectionError = error instanceof Error ? error.message : String(error);
      }

      for (let attempt = 0; attempt < 10; attempt += 1) {
        if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 200));
        if (await bridgeReady()) return;
      }

      // After video/edit navigations the tab can still be committing a new
      // document. Brief pause then re-inject before failing closed.
      await new Promise((resolve) => setTimeout(resolve, 400));
    }

    throw bridgeError(
      'BRIDGE_UNAVAILABLE',
      `Flow content bridge did not become ready after injection${injectionError ? `: ${injectionError}` : '.'}`,
      true,
    );
  }

  async findFlowTab(expectedProjectId?: string): Promise<chrome.tabs.Tab | null> {
    const tabs = await chrome.tabs.query({});
    const candidates = tabs.filter(
      (tab) => tab.id !== undefined && !flowLibraryTabIds.has(tab.id) && isFlowUrl(tab.url ?? ''),
    );
    if (candidates.length === 0) return null;

    const activeProjectId = this.activeProjectId;
    const score = (tab: chrome.tabs.Tab): number => {
      const projectId = projectIdFromUrl(tab.url ?? '');
      if (expectedProjectId && projectId === expectedProjectId) return 2_000;
      // User's active Flow tab outranks the last selected project remembered
      // by the worker (which may belong to an older tab/account).
      if (tab.active) return 1_500;
      if (activeProjectId && projectId === activeProjectId) return 1_000;
      if (projectId) return 250;
      return 0;
    };
    const chosenTab = candidates.sort((a, b) =>
      score(b) - score(a) || (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0),
    )[0] ?? null;

    if (chosenTab && chosenTab.id !== undefined) {
      // A discarded Flow tab comes back with a new tab id and blocks
      // executeScript until focused; the tab FlowGraph drives must stay alive.
      if (chosenTab.autoDiscardable !== false) {
        void Promise.resolve(chrome.tabs.update?.(chosenTab.id, { autoDiscardable: false })).catch(() => undefined);
      }
      await this.ensureFlowContentScript(chosenTab.id).catch(() => undefined);
    }

    return chosenTab;
  }

  async pingFlowTab(): Promise<FlowStatus> {
    const tab = await this.findFlowTab();
    if (!tab || tab.id === undefined) {
      return { state: 'DISCONNECTED', error: 'No Google Flow tab found' };
    }
    try {
      const reply = await timeoutable(chrome.tabs.sendMessage(tab.id, { type: 'FLOWGRAPH_PING_FLOW' }), 8_000);
      const tabProjectId = projectIdFromUrl(tab.url ?? '');
      // The browser's current tab URL is authoritative. A content-script ping
      // can arrive from a pre-navigation document (old project/home state).
      const status: FlowStatus = {
        state: 'CONNECTED',
        url: tab.url,
        title: tab.title ?? reply?.title,
        projectId: tabProjectId,
      };
      return status.projectId ? { ...status, state: 'READY' } : { ...status, state: 'PROJECT_REQUIRED' };
    } catch {
      const projectId = projectIdFromUrl(tab.url ?? '');
      return {
        state: 'ERROR',
        url: tab.url,
        title: tab.title,
        ...(projectId ? { projectId } : {}),
        error: 'Flow content script did not respond to ping. Reload the Google Flow tab and retry.',
      };
    }
  }

  /** Broadcast current Flow gate state to Sidepanel/Studio listeners. */
  async broadcastCurrentFlow(): Promise<void> {
    let flow: FlowStatus;
    try {
      flow = await this.pingFlowTab();
    } catch (error) {
      flow = { state: 'ERROR', error: error instanceof Error ? error.message : String(error) };
    }
    await chrome.runtime.sendMessage({
      type: 'FLOWGRAPH_EVENT',
      requestId: 'sw:flow:changed',
      payload: { flow },
    }).catch(() => {});
  }

  /**
   * Attempt best-effort page-context cancellation on flow.google.com without calling
   * the dead legacy aisandbox-pa `flowMedia:cancelGeneration` endpoint (which poisons
   * session state on flow.google.com). When Flow exposes no live tile cancel button
   * or server-side cancel RPC, returns explicit `providerCancelled: false` warning metadata.
   */
  async cancelFlowGoogleMedia(
    tab: chrome.tabs.Tab,
    projectId: string,
    mediaId: string,
  ): Promise<{
    ok: boolean;
    origin: 'flow.google.com';
    providerCancelled: boolean;
    method?: 'dom-cancel';
    warning?: string;
  }> {
    if (tab.id === undefined || !mediaId) {
      return {
        ok: false,
        origin: 'flow.google.com',
        providerCancelled: false,
        warning: 'No active Google Flow tab was available for cancellation.',
      };
    }
    const tabProjectId = projectIdFromUrl(tab.url ?? '');
    if (projectId && tabProjectId !== projectId) {
      return {
        ok: false,
        origin: 'flow.google.com',
        providerCancelled: false,
        warning: `Flow tab project (${tabProjectId ?? 'none'}) did not match cancellation project (${projectId}).`,
      };
    }
    try {
      const results = await timeoutable(
        chrome.scripting.executeScript({
          target: { tabId: tab.id },
          args: [mediaId, projectId],
          func: (targetMediaId: string, expectedProj: string) => {
            if (expectedProj && !location.pathname.includes('/project/' + expectedProj)) {
              return { clicked: false, reason: 'project-mismatch' };
            }
            const safeAttr = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
              ? CSS.escape(targetMediaId)
              : targetMediaId.replace(/[^0-9a-zA-Z_-]/g, '');
            const node = document.querySelector(`[data-media-id="${safeAttr}"]`);
            const host = node?.closest?.('flow-tile-container, flow-video-tile, flow-image-tile, [data-media-id]') ?? node;
            if (!host) return { clicked: false, reason: 'tile-not-mounted' };
            const cancelRe = /^(?:cancel|stop)(?:\s+generation)?$|(?:hủy|huỷ|dừng)\s*(?:tạo|sinh|video|hình ảnh)?/i;
            const deleteRe = /delete|remove|trash|xóa|xoá|thùng rác/i;
            const btn = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => {
              if (b.disabled) return false;
              const label = `${b.getAttribute('aria-label') || ''} ${b.innerText || ''}`.replace(/\s+/g, ' ').trim();
              return Boolean(label) && cancelRe.test(label) && !deleteRe.test(label);
            });
            if (!btn) return { clicked: false, reason: 'no-cancel-control' };
            btn.click();
            return { clicked: true };
          },
        }),
        4_000,
      );
      if (results?.[0]?.result?.clicked) {
        return {
          ok: true,
          origin: 'flow.google.com',
          providerCancelled: true,
          method: 'dom-cancel',
        };
      }
    } catch {
      // Fall through to explicit non-cancelled provider metadata.
    }
    return {
      ok: true,
      origin: 'flow.google.com',
      providerCancelled: false,
      warning: 'flow.google.com exposes no server-side cancel RPC; local polling and in-flight request were aborted, but an already-submitted provider job may still finish.',
    };
  }
}

/** Singleton used by the service worker facade. */
export const flowSession = new FlowSessionBridge();

/** True for tabs on the current Flow origin (flow.google.com). */
export function isFlowGoogleOrigin(url: string | undefined): boolean {
  try {
    return new URL(url ?? '').hostname === 'flow.google.com';
  } catch {
    return false;
  }
}
