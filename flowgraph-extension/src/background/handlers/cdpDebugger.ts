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
      await new Promise((resolve) => setTimeout(resolve, 120 + attempt * 80));
    }
  }
  throw lastError;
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
