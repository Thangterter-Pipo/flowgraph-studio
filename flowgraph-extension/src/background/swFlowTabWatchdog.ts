// swFlowTabWatchdog.ts — fail a running generation when its Flow tab dies.
//
// Live e2e 2026-10-31 02:07 (UTC+7): the Flow tab renderer died right after the
// Extend submit (chrome.tabs status "unloaded", CDP Runtime.evaluate hung). The
// node stayed "Đang tạo video…" for ~18 minutes until the bridge ceiling fired
// "Provider request timed out". Watch the tab instead: removal/replacement is
// immediate; discard is immediate; an unloaded renderer or failed pings must
// persist for several samples so ordinary navigation (/edit/<id>, composer
// reload) never fails a healthy node.

export type FlowTabHealth = 'OK' | 'SUSPECT' | 'REMOVED' | 'DISCARDED' | 'CRASHED' | 'UNRESPONSIVE';
export type FlowTabLostKind = Exclude<FlowTabHealth, 'OK' | 'SUSPECT'>;

export const FLOW_TAB_WATCH_INTERVAL_MS = 5_000;
export const FLOW_TAB_PING_TIMEOUT_MS = 20_000;
/** Consecutive bad samples (unloaded / failed ping) before the tab counts as lost. */
export const FLOW_TAB_MAX_BAD_SAMPLES = 5;

type TabLike = { status?: string; discarded?: boolean } | undefined;

export function classifyFlowTabHealth(tab: TabLike, badSamples: number): FlowTabHealth {
  if (!tab) return 'REMOVED';
  if (tab.discarded) return 'DISCARDED';
  if (tab.status === 'unloaded') return badSamples >= FLOW_TAB_MAX_BAD_SAMPLES ? 'CRASHED' : 'SUSPECT';
  if (badSamples >= FLOW_TAB_MAX_BAD_SAMPLES) return 'UNRESPONSIVE';
  return badSamples > 0 ? 'SUSPECT' : 'OK';
}

const LOST_COPY: Record<FlowTabLostKind, string> = {
  REMOVED: 'Tab Google Flow đã bị đóng trong lúc đang tạo media.',
  DISCARDED: 'Chrome đã tạm ngưng (discard) tab Google Flow trong lúc đang tạo media.',
  CRASHED: 'Tab Google Flow bị treo hoặc đã dừng tải (trang trắng) trong lúc đang tạo media.',
  UNRESPONSIVE: 'Tab Google Flow không còn phản hồi trong lúc đang tạo media.',
};

export function flowTabLostMessage(kind: FlowTabLostKind): string {
  return `FLOW_TAB_LOST[${kind}]: ${LOST_COPY[kind]} Media có thể vẫn đang được tạo trong Flow — hãy tải lại tab Flow, `
    + 'kiểm tra kết quả rồi bấm Thử lại.';
}

export function flowTabLostError(kind: FlowTabLostKind): Error & { code: string; retryable: boolean } {
  const error = new Error(flowTabLostMessage(kind)) as Error & { code: string; retryable: boolean };
  error.code = 'FLOW_TAB_LOST';
  error.retryable = true;
  return error;
}

export interface FlowTabWatchDeps {
  getTab: (tabId: number) => Promise<TabLike>;
  /** Resolve true when the page answered; false/throw/timeout counts as a failed ping. */
  ping: (tabId: number) => Promise<boolean>;
  addRemovedListener?: (fn: (tabId: number) => void) => void;
  removeRemovedListener?: (fn: (tabId: number) => void) => void;
  /** Optional non-intrusive wake hook invoked on transient failed pings before giving up. */
  onSuspect?: (tabId: number, badSamples: number) => void;
  intervalMs?: number;
  pingTimeoutMs?: number;
}

export interface FlowTabWatch {
  /** Never resolves; rejects with FLOW_TAB_LOST once the tab is lost. */
  lost: Promise<never>;
  stop(): void;
}

export function watchFlowTab(tabId: number, deps: FlowTabWatchDeps): FlowTabWatch {
  let stopped = false;
  let bad = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let reject!: (error: unknown) => void;
  const lost = new Promise<never>((_resolve, rej) => { reject = rej; });
  // Avoid unhandled-rejection noise when nobody races on it any more.
  lost.catch(() => undefined);
  const intervalMs = deps.intervalMs ?? FLOW_TAB_WATCH_INTERVAL_MS;
  const pingTimeoutMs = deps.pingTimeoutMs ?? FLOW_TAB_PING_TIMEOUT_MS;

  const fail = (kind: FlowTabLostKind) => {
    if (stopped) return;
    stop();
    reject(flowTabLostError(kind));
  };
  const onRemoved = (removedId: number) => { if (removedId === tabId) fail('REMOVED'); };

  const timedPing = async (): Promise<boolean> => {
    let t: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        deps.ping(tabId).then(Boolean).catch(() => false),
        new Promise<boolean>((resolve) => { t = setTimeout(() => resolve(false), pingTimeoutMs); }),
      ]);
    } finally {
      if (t) clearTimeout(t);
    }
  };

  const tick = async () => {
    if (stopped) return;
    const tab = await deps.getTab(tabId).catch(() => undefined);
    let sampleBad = !tab || tab.discarded || tab.status === 'unloaded';
    // A loading tab is navigating; do not ping it and do not count it against the tab.
    if (!sampleBad && tab?.status !== 'loading') sampleBad = !(await timedPing());
    if (stopped) return;
    bad = sampleBad ? bad + 1 : 0;
    const health = classifyFlowTabHealth(tab, bad);
    if (health !== 'OK' && health !== 'SUSPECT') {
      fail(health);
      return;
    }
    if (health === 'SUSPECT') {
      try { deps.onSuspect?.(tabId, bad); } catch { /* ignore wake hook errors */ }
    }
    timer = setTimeout(() => { void tick(); }, intervalMs);
  };

  function stop() {
    if (stopped) return;
    stopped = true;
    if (timer) clearTimeout(timer);
    deps.removeRemovedListener?.(onRemoved);
  }

  deps.addRemovedListener?.(onRemoved);
  timer = setTimeout(() => { void tick(); }, intervalMs);
  return { lost, stop };
}
