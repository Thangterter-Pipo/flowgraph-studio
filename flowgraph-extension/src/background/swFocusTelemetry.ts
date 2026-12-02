// swFocusTelemetry.ts — Detect Flow tab stealing focus during automated provider work.
// Extracted from service-worker.ts. DO NOT import service-worker.ts from here.

export type ProviderFocusActivity = {
  id: string;
  action: string;
  requestId?: string;
  startedAt: number;
  sourceTabId?: number;
  sourceWindowId?: number;
  sourceUrl?: string;
  providerTabId?: number;
  providerWindowId?: number;
  reported: boolean;
};

export const FOCUS_TELEMETRY_REQUEST_TYPES = new Set<string>([
  'FLOWGRAPH_PROJECT_SELECT',
  'FLOWGRAPH_MEDIA_UPLOAD',
  'FLOWGRAPH_MEDIA_STATUS',
  'FLOWGRAPH_MEDIA_DOWNLOAD',
  'FLOWGRAPH_GENERATE',
]);

const activeProviderFocusActivities = new Map<string, ProviderFocusActivity>();

export type FindFlowTabFn = (expectedProjectId?: string) => Promise<chrome.tabs.Tab | null>;

export async function withProviderFocusTelemetry<T>(
  findFlowTab: FindFlowTabFn,
  action: string,
  requestId: string | undefined,
  sender: chrome.runtime.MessageSender,
  task: () => Promise<T>,
): Promise<T> {
  const provider = await findFlowTab().catch(() => undefined);
  const sourceTab = sender.tab;
  const activity: ProviderFocusActivity = {
    id: crypto.randomUUID(),
    action,
    requestId,
    startedAt: Date.now(),
    sourceTabId: sourceTab?.id,
    sourceWindowId: sourceTab?.windowId,
    sourceUrl: sourceTab?.url,
    providerTabId: provider?.id,
    providerWindowId: provider?.windowId,
    reported: false,
  };
  activeProviderFocusActivities.set(activity.id, activity);
  try {
    return await task();
  } finally {
    activeProviderFocusActivities.delete(activity.id);
  }
}

async function emitFocusTelemetry(activity: ProviderFocusActivity, activatedTabId: number): Promise<void> {
  const durationMs = Math.max(0, Date.now() - activity.startedAt);
  const payload = {
    timestamp: new Date().toISOString(),
    code: 'SUSPECTED_FOCUS_STEAL',
    action: activity.action,
    requestId: activity.requestId,
    durationMs,
    fromTabId: activity.sourceTabId,
    toTabId: activatedTabId,
    providerTabId: activity.providerTabId,
    windowId: activity.providerWindowId ?? activity.sourceWindowId,
    message: `Google Flow became the active tab while automatic provider action "${activity.action}" was running.`,
  };
  console.info(`[FlowGraph Focus Telemetry] ${payload.message} ${JSON.stringify(payload)}`);
  await chrome.runtime.sendMessage({
    type: 'FLOWGRAPH_FOCUS_TELEMETRY',
    requestId: `sw:focus:${activity.id}`,
    payload,
  }).catch(() => {
    // Studio may be closed; console telemetry still preserves the diagnostic.
  });
}

/** Install chrome.tabs.onActivated watcher once per worker lifetime. */
export function installFocusTelemetryListener(): void {
  chrome.tabs.onActivated.addListener((activeInfo) => {
    for (const activity of activeProviderFocusActivities.values()) {
      if (activity.reported) continue;
      if (activity.providerTabId === undefined || activeInfo.tabId !== activity.providerTabId) continue;
      if (activity.sourceTabId === undefined || activity.sourceTabId === activeInfo.tabId) continue;
      if (activity.sourceWindowId !== undefined && activity.providerWindowId !== undefined
        && activity.sourceWindowId !== activity.providerWindowId) continue;
      activity.reported = true;
      void emitFocusTelemetry(activity, activeInfo.tabId);
    }
  });
}
