// swProviderClient.ts — aisandbox / fx API fetch + reCAPTCHA (session-backed).
// Extracted from service-worker.ts. DO NOT import service-worker.ts from here.
import { timeoutable } from '../shared/bridge';
import {
  AISANDBOX_BASE,
  FLOW_SITEKEY,
  FX_API_BASE,
  REQUEST_TIMEOUT_MS,
} from './swConstants';
import { bridgeError, projectIdFromUrl } from './swHelpers';
import { flowSession } from './swSession';

export interface AiSandboxMediaItem {
  name: string;
  projectId?: string;
  workflowId?: string;
  workflowStepId?: string;
  mediaMetadata?: {
    mediaStatus?: { mediaGenerationStatus?: string };
    mediaBlobSize?: string;
    mediaTitle?: string;
    createTime?: string;
  };
  image?: {
    generatedImage?: { fifeUrl?: string; mediaId?: string; seed?: number };
    userUploadedImage?: Record<string, unknown>;
  };
  video?: Record<string, unknown>;
}

export interface AiSandboxResponse {
  media?: AiSandboxMediaItem[];
  workflows?: Array<{ name: string; projectId?: string }>;
  remainingCredits?: number;
  error?: { code?: string; message?: string; status?: string };
}

export function providerError(
  status: number,
  body: unknown,
): Error & { code: string; retryable: boolean; reason?: string } {
  const code = String((body as AiSandboxResponse | null)?.error?.code ?? '');
  const message = String((body as AiSandboxResponse | null)?.error?.message ?? `${status}`);
  const combined = `${code} ${message}`;
  if (combined.includes('PUBLIC_ERROR_UNUSUAL_ACTIVITY')) {
    const err = bridgeError('PROVIDER_ERROR', message || code, false) as Error & {
      code: string;
      retryable: boolean;
      reason?: string;
    };
    err.reason = 'PUBLIC_ERROR_UNUSUAL_ACTIVITY';
    return err;
  }
  if (combined.includes('reCAPTCHA')) {
    return bridgeError('CAPTCHA_REQUIRED', message || 'reCAPTCHA evaluation failed', true);
  }
  if (status === 401) {
    flowSession.clearSession();
    return bridgeError('AUTH_EXPIRED', 'Google Flow session expired. Refresh the Flow tab and retry.', true);
  }
  if (status === 403) {
    if (combined.includes('CREDIT') || combined.includes('QUOTA')) {
      return bridgeError('CREDIT_EXHAUSTED', message || code, false);
    }
    if (combined.startsWith('PUBLIC_ERROR_') || combined.includes('PERMISSION_DENIED')) {
      return bridgeError('PROVIDER_ERROR', message || code, false);
    }
  }
  if (
    combined.includes('INVALID_ARGUMENT')
    || combined.includes('Unknown name')
    || combined.includes('Unknown field')
  ) {
    return bridgeError('INVALID_INPUT', message || code, false);
  }
  return bridgeError('PROVIDER_ERROR', message || `HTTP ${status}`, status >= 500);
}

export async function aisandboxFetch(
  path: string,
  body: unknown,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<unknown> {
  await flowSession.ensureSession();
  const response = await timeoutable(
    fetch(`${AISANDBOX_BASE}/${path}`, {
      method: 'POST',
      headers: flowSession.bearerHeaders(),
      body: JSON.stringify(body),
    }),
    timeoutMs,
  );
  const text = await response.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* non-JSON */
  }
  if (!response.ok) throw providerError(response.status, json);
  return json;
}

export async function fxApiGet(path: string): Promise<unknown> {
  const response = await timeoutable(
    fetch(`${FX_API_BASE}/${path}`, { method: 'GET', credentials: 'include' }),
    REQUEST_TIMEOUT_MS,
  );
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) throw providerError(response.status, null);
  return json;
}

export async function fxApiPost(path: string, body: unknown): Promise<unknown> {
  await flowSession.ensureSession();
  const response = await timeoutable(
    fetch(`${FX_API_BASE}/${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    REQUEST_TIMEOUT_MS,
  );
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok && !json) throw providerError(response.status, json);
  return json;
}

/**
 * Invoke Flow page grecaptcha.enterprise.execute in MAIN world.
 * Does not forge captcha — uses the widget already loaded by signed-in Flow.
 */
export async function recaptchaToken(projectId: string, action = 'FLOW_GENERATE'): Promise<string> {
  const expectedProjectId = projectId.trim();
  const tab = await flowSession.findFlowTab(expectedProjectId || undefined);
  if (!tab || tab.id === undefined) throw bridgeError('NO_FLOW_TAB', 'No Google Flow tab is open.', false);
  if (expectedProjectId && tab.url) {
    const tabProjectId = projectIdFromUrl(tab.url);
    if (tabProjectId && tabProjectId.toLowerCase() !== expectedProjectId.toLowerCase()) {
      throw bridgeError(
        'PROJECT_MISMATCH',
        `Flow tab is open on project ${tabProjectId}, expected ${expectedProjectId}.`,
        false,
      );
    }
  }

  const results = await timeoutable(
    chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      args: [FLOW_SITEKEY, action],
      func: async (sitekey: string, actionName: string) => {
        const pageWindow = window as typeof window & {
          grecaptcha?: {
            enterprise?: {
              execute?: (key: string, options: { action: string }) => Promise<string>;
            };
          };
        };
        const execute = pageWindow.grecaptcha?.enterprise?.execute;
        if (!execute) {
          return { ok: false, message: 'reCAPTCHA Enterprise widget is not ready on the Google Flow page.' };
        }
        try {
          const token = await execute(sitekey, { action: actionName });
          return token ? { ok: true, token } : { ok: false, message: 'reCAPTCHA returned an empty token.' };
        } catch (error) {
          return { ok: false, message: error instanceof Error ? error.message : 'reCAPTCHA execution failed' };
        }
      },
    }),
    20_000,
  );
  const reply = results?.[0]?.result as { ok?: boolean; token?: string; message?: string } | undefined;
  if (!reply?.ok || !reply.token) {
    throw bridgeError('CAPTCHA_REQUIRED', reply?.message ?? 'reCAPTCHA token unavailable', true);
  }
  return reply.token;
}
