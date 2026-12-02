// AI gateway API key storage.
//
// The key lives in chrome.storage.local (extension-private, not readable by
// page scripts sharing the origin's localStorage and not exported with the
// settings JSON). An in-memory cache keeps reads synchronous for callers like
// loadSettings(); hydrateSecrets() must run once before the UI renders.
//
// Outside the extension runtime (unit tests, plain pages) chrome.storage is
// absent, so the cache is the only store.

import { redactSensitiveText } from './security';

export const SECRET_STORAGE_KEY = 'flowgraph.secrets.v1';

interface StoredSecrets {
  aiApiKey?: string;
}

let cachedAiApiKey = '';
let hydrated = false;
let secretEpoch = 0;

function normalizeSecretInput(value: unknown): string {
  if (typeof value !== 'string') return '';
  let out = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code === 0x0a || code === 0x0d || code === 0x00) continue;
    out += value[i];
  }
  return out.trim();
}

function extensionStorage(): chrome.storage.LocalStorageArea | undefined {
  try {
    return typeof chrome !== 'undefined' && chrome.storage?.local ? chrome.storage.local : undefined;
  } catch {
    return undefined;
  }
}

/** Load the key from chrome.storage.local into memory. Safe to call repeatedly. */
export async function hydrateSecrets(): Promise<void> {
  const startEpoch = secretEpoch;
  const storage = extensionStorage();
  if (!storage) {
    hydrated = true;
    return;
  }
  try {
    const data = (await storage.get(SECRET_STORAGE_KEY)) as Record<string, StoredSecrets | undefined>;
    const value = normalizeSecretInput(data?.[SECRET_STORAGE_KEY]?.aiApiKey);
    if (value && secretEpoch === startEpoch) {
      cachedAiApiKey = value;
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.warn('Could not read FlowGraph secrets:', redactSensitiveText(msg));
  }
  hydrated = true;
}

export function secretsHydrated(): boolean {
  return hydrated;
}

export function getAiApiKey(): string {
  return cachedAiApiKey;
}

/** Update the cache immediately and persist in the background. */
export function setAiApiKey(value: string): void {
  const next = normalizeSecretInput(value);
  if (next === cachedAiApiKey) return;
  secretEpoch += 1;
  cachedAiApiKey = next;
  const storage = extensionStorage();
  if (!storage) return;
  const write = next ? storage.set({ [SECRET_STORAGE_KEY]: { aiApiKey: next } }) : storage.remove(SECRET_STORAGE_KEY);
  void Promise.resolve(write).catch((error: unknown) => {
    const msg = error instanceof Error ? error.message : String(error);
    console.warn('Could not persist FlowGraph secrets:', redactSensitiveText(msg));
  });
}

/** Test-only: reset module state between cases. */
export function resetSecretsForTest(): void {
  cachedAiApiKey = '';
  hydrated = false;
  secretEpoch += 1;
}
