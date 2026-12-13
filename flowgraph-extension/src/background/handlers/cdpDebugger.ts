// Chrome DevTools Protocol (chrome.debugger) session resilience & pointer helpers.
import { waitWhileNotAborted } from '../../shared/generationAbort';

export function isDebuggerSessionError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /not attached|Detached while handling|another debugger|already attached/i.test(message);
}

/**
 * chrome.debugger under --remote-debugging-port can drop mid-command.
 * Re-attach and retry a few times so Flow UI automation fails closed only after
 * real exhaustion, not a transient session detach.
 */
export async function debuggerSendCommand(
  target: chrome.debugger.Debuggee,
  method: string,
  commandParams?: Record<string, unknown>,
): Promise<unknown> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await chrome.debugger.sendCommand(target, method, commandParams);
    } catch (error) {
      lastError = error;
      if (!isDebuggerSessionError(error) || attempt === 3) throw error;
      try {
        await chrome.debugger.attach(target, '1.3');
      } catch (attachError) {
        const attachMsg = attachError instanceof Error ? attachError.message : String(attachError);
        if (!/already attached/i.test(attachMsg)) {
          // brief pause then retry attach once more next loop
        }
      }
      await chrome.debugger
        .sendCommand(target, 'Emulation.setFocusEmulationEnabled', { enabled: true })
        .catch(() => undefined);
      markFlowFocusEmulationEnabled(target.tabId);
      await new Promise((resolve) => setTimeout(resolve, 120 + attempt * 80));
    }
  }
  throw lastError;
}

const ownedDebuggerSessions = new Map<number, number>();
const focusEmulatedTabs = new Set<number>();

export interface FlowDebuggerSession {
  owned: boolean;
  reused: boolean;
}

export function isFlowDebuggerSessionOwned(tabId?: number): boolean {
  return tabId !== undefined && (ownedDebuggerSessions.get(tabId) ?? 0) > 0;
}

export function markFlowFocusEmulationEnabled(tabId?: number): void {
  if (tabId !== undefined) focusEmulatedTabs.add(tabId);
}

export function resetOwnedDebuggerSessions(): void {
  ownedDebuggerSessions.clear();
  focusEmulatedTabs.clear();
}

/**
 * Ref-counted debugger attach helper so preflight + submit steps inside a single
 * node generation reuse one chrome.debugger session instead of attaching/detaching
 * and re-applying focus/lifecycle emulation 5–7 times per node.
 */
export async function acquireFlowDebuggerSession(
  target: chrome.debugger.Debuggee,
): Promise<FlowDebuggerSession> {
  const tabId = target.tabId;
  if (tabId !== undefined && (ownedDebuggerSessions.get(tabId) ?? 0) > 0) {
    ownedDebuggerSessions.set(tabId, (ownedDebuggerSessions.get(tabId) ?? 0) + 1);
    return { owned: false, reused: true };
  }
  try {
    await chrome.debugger.attach(target, '1.3');
    if (tabId !== undefined) ownedDebuggerSessions.set(tabId, 1);
    return { owned: true, reused: false };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/already attached/i.test(message)) {
      return { owned: false, reused: true };
    }
    throw error;
  }
}

/** Release a session acquired via acquireFlowDebuggerSession; detaches only the outermost owner. */
export async function releaseFlowDebuggerSession(
  target: chrome.debugger.Debuggee,
  owned: boolean,
): Promise<void> {
  const tabId = target.tabId;
  if (tabId !== undefined) {
    const current = ownedDebuggerSessions.get(tabId) ?? 0;
    const next = Math.max(0, current - 1);
    if (next === 0) ownedDebuggerSessions.delete(tabId);
    else ownedDebuggerSessions.set(tabId, next);
    if (!owned || next > 0) return;
  } else if (!owned) {
    return;
  }
  const shouldResetFocus = tabId === undefined || focusEmulatedTabs.delete(tabId);
  if (shouldResetFocus) {
    await chrome.debugger
      .sendCommand?.(target, 'Emulation.setFocusEmulationEnabled', { enabled: false })
      ?.catch(() => undefined);
  }
  await chrome.debugger.detach(target).catch(() => undefined);
}

/** Natural bounded hold duration (ms) for interactive CDP clicks. */
export function randomClickHoldMs(
  minMs = 68,
  maxMs = 132,
  random: () => number = Math.random,
): number {
  const lo = Math.max(40, Math.floor(minMs));
  const hi = Math.max(lo, Math.floor(maxMs));
  const r = random();
  const clamped = Number.isFinite(r) ? Math.min(1, Math.max(0, r)) : 0.5;
  return lo + Math.floor(clamped * (hi - lo + 1));
}

/** Natural bounded pause duration (ms) between workflow UI preparation steps. */
export function randomPauseMs(
  minMs: number,
  maxMs: number,
  random: () => number = Math.random,
): number {
  const lo = Math.max(0, Math.floor(minMs));
  const hi = Math.max(lo, Math.floor(maxMs));
  const r = random();
  const clamped = Number.isFinite(r) ? Math.min(1, Math.max(0, r)) : 0.5;
  return lo + Math.floor(clamped * (hi - lo + 1));
}

export async function ensureDebuggerAttached(target: chrome.debugger.Debuggee): Promise<boolean> {
  try {
    await chrome.debugger.attach(target, '1.3');
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/already attached/i.test(message)) return true;
    return false;
  }
}

/**
 * Single CDP left-click helper for every automation path. The brief hold between
 * press and release is required — Flow's Angular app ignores zero-duration
 * synthesized clicks. Passing a requestId makes the hold abort-aware so a
 * cancelled generation stops mid-gesture instead of finishing the click.
 */
export async function cdpClickAt(
  target: chrome.debugger.Debuggee,
  x: number,
  y: number,
  holdMs = 80,
  requestId?: string,
): Promise<void> {
  await debuggerSendCommand(target, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await debuggerSendCommand(target, 'Input.dispatchMouseEvent', {
    type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1,
  });
  try {
    if (requestId !== undefined) {
      await waitWhileNotAborted(holdMs, requestId);
    } else {
      await new Promise((resolve) => setTimeout(resolve, holdMs));
    }
  } catch (error) {
    // Never finish a cancelled click on its original (possibly Generate) button.
    await debuggerSendCommand(target, 'Input.dispatchMouseEvent', {
      type: 'mouseMoved', x: -1, y: -1, button: 'left', buttons: 1,
    }).catch(() => undefined);
    await debuggerSendCommand(target, 'Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: -1, y: -1, button: 'left', buttons: 0, clickCount: 1,
    }).catch(() => undefined);
    throw error;
  }
  await debuggerSendCommand(target, 'Input.dispatchMouseEvent', {
    type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1,
  });
}
