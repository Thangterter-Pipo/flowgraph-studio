// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  SECRET_STORAGE_KEY,
  getAiApiKey,
  hydrateSecrets,
  resetSecretsForTest,
  setAiApiKey,
} from '../../src/shared/secretStore';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from '../../src/ui/studio/SettingsModal';
import { GatewayGeminiAdapter } from '../../src/adapters/gemini/GatewayGeminiAdapter';
import { AgentClient } from '../../src/agent/AgentClient';

const SETTINGS_KEY = 'flowgraph.settings.v1';

function fakeChromeStorage(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = { ...initial };
  const local = {
    get: vi.fn(async (key: string) => (key in data ? { [key]: data[key] } : {})),
    set: vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(data, items);
    }),
    remove: vi.fn(async (key: string) => {
      delete data[key];
    }),
  };
  vi.stubGlobal('chrome', { storage: { local } });
  return { data, local };
}

describe('AI gateway key storage', () => {
  beforeEach(() => {
    resetSecretsForTest();
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    resetSecretsForTest();
    localStorage.clear();
  });

  it('ships no baked-in API key', () => {
    expect(DEFAULT_SETTINGS.aiApiKey).toBe('');
    expect(loadSettings().aiApiKey).toBe('');
    const source = readFileSync(resolve(__dirname, '../../src/ui/studio/SettingsModal.tsx'), 'utf8');
    expect(source).toMatch(/aiApiKey:\s*''/);
  });

  it('keeps the key out of localStorage and in chrome.storage.local', async () => {
    const { data } = fakeChromeStorage();
    saveSettings({ ...DEFAULT_SETTINGS, aiApiKey: 'user-key-123' });
    await Promise.resolve();

    const persisted = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}');
    expect(persisted).not.toHaveProperty('aiApiKey');
    expect(localStorage.getItem(SETTINGS_KEY)).not.toContain('user-key-123');
    expect(data[SECRET_STORAGE_KEY]).toEqual({ aiApiKey: 'user-key-123' });
    expect(loadSettings().aiApiKey).toBe('user-key-123');
  });

  it('hydrates the key from chrome.storage.local', async () => {
    fakeChromeStorage({ [SECRET_STORAGE_KEY]: { aiApiKey: 'stored-key' } });
    expect(getAiApiKey()).toBe('');
    await hydrateSecrets();
    expect(getAiApiKey()).toBe('stored-key');
    expect(loadSettings().aiApiKey).toBe('stored-key');
  });

  it('migrates a legacy localStorage key once and strips it', async () => {
    const { data } = fakeChromeStorage();
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiModel: 'm', aiApiKey: 'legacy-key' }));

    const loaded = loadSettings();
    await Promise.resolve();

    expect(loaded.aiApiKey).toBe('legacy-key');
    expect(loaded.aiModel).toBe('m');
    expect(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}')).toEqual({ aiModel: 'm' });
    expect(data[SECRET_STORAGE_KEY]).toEqual({ aiApiKey: 'legacy-key' });
  });

  it('does not let a stale legacy value override a newer stored key', async () => {
    fakeChromeStorage({ [SECRET_STORAGE_KEY]: { aiApiKey: 'new-key' } });
    await hydrateSecrets();
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiApiKey: 'old-key' }));
    expect(loadSettings().aiApiKey).toBe('new-key');
  });

  it('clearing the key removes it from chrome.storage.local', async () => {
    const { data, local } = fakeChromeStorage();
    setAiApiKey('temp');
    setAiApiKey('');
    await Promise.resolve();
    expect(local.remove).toHaveBeenCalledWith(SECRET_STORAGE_KEY);
    expect(data).not.toHaveProperty(SECRET_STORAGE_KEY);
  });

  it('feeds the stored key to gateway clients and fails closed without one', () => {
    expect(new AgentClient().getConfig().hasToken).toBe(false);
    setAiApiKey('client-key');
    expect(new AgentClient().getConfig().hasToken).toBe(true);
    const adapter = new GatewayGeminiAdapter() as unknown as { apiKey: string };
    expect(adapter.apiKey).toBe('client-key');
  });
});
