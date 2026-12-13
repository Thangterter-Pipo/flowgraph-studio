import {
  applyTheme,
  DEFAULT_THEME,
  normalizeTheme,
  THEME_SETTINGS_STORAGE_KEY,
  type FlowGraphTheme,
} from '../themeSystem';
import {
  DEFAULT_LANGUAGE,
  getLanguage,
  normalizeLanguage,
  readStoredLanguageRaw,
  setLanguage,
  type AppLanguage,
} from '../i18n/i18n';
import {
  getAiApiKey,
  getMcpAuthToken,
  setAiApiKey,
  setMcpAuthToken,
} from '../../shared/secretStore';
export { THEME_SETTINGS_STORAGE_KEY };

export interface FlowGraphSettings {
  // 1. AI & Gateway
  aiGatewayUrl: string;
  aiApiKey: string;
  aiModel: string;
  aiEnhanceStyle: string;
  aiRefImageSource?: 'google_flow' | 'ai_gateway';
  aiImageModel?: string;
  autoImportRefImages?: boolean;
  // 2. Google Flow Defaults
  defaultAspectRatio: string;
  defaultImageModel: string;
  defaultVideoModel: string;
  defaultVideoDuration: number;
  autoRandomizeSeed: boolean;
  flowEntitlement: 'auto' | 'pro' | 'ultra';
  // 3. Canvas & Theme
  theme: FlowGraphTheme;
  language: AppLanguage;
  gridSnap: boolean;
  gridSize: number;
  edgeType: 'bezier' | 'straight' | 'step';
  autoSave: boolean;
  // 4. Runtime & Debug
  enableDebugLogs: boolean;
  pauseAfterImageStage?: boolean;
  directorFullAutopilot?: boolean;

  // 5. MCP Bridge (IDE & Remote Client Integration)
  mcpBridgeUrl: string;
  mcpAuthEnabled: boolean;
  mcpAuthToken: string;
}

export type StudioSettings = FlowGraphSettings;

export const DEFAULT_SETTINGS: FlowGraphSettings = {
  aiGatewayUrl: 'http://localhost:20128/v1',
  aiApiKey: '',
  aiModel: 'cx/gpt-5.6-luna',
  aiEnhanceStyle: 'AUTO',
  aiRefImageSource: 'google_flow',
  aiImageModel: '',
  autoImportRefImages: true,
  defaultAspectRatio: '16:9',
  defaultImageModel: 'IMAGE_MODEL_NANO_BANANA_2',
  defaultVideoModel: 'VIDEO_MODEL_VEO_2',
  defaultVideoDuration: 5,
  autoRandomizeSeed: true,
  flowEntitlement: 'auto',
  theme: DEFAULT_THEME,
  language: DEFAULT_LANGUAGE,
  gridSnap: true,
  gridSize: 20,
  edgeType: 'bezier',
  autoSave: true,
  enableDebugLogs: true,
  pauseAfterImageStage: true,
  directorFullAutopilot: false,
  mcpBridgeUrl: 'ws://127.0.0.1:3846/fge-mcp',
  mcpAuthEnabled: false,
  mcpAuthToken: '',
};

// The AI gateway key never lives in localStorage: it is kept in
// chrome.storage.local via secretStore. A key left in localStorage by an older
// build is moved there once and then stripped.
function migrateLegacySecrets(parsed: Record<string, unknown>): void {
  let dirty = false;
  if ('aiApiKey' in parsed) {
    const legacy = typeof parsed.aiApiKey === 'string' ? parsed.aiApiKey.trim() : '';
    if (legacy && !getAiApiKey()) setAiApiKey(legacy);
    delete parsed.aiApiKey;
    dirty = true;
  }
  if ('mcpAuthToken' in parsed) {
    const legacyToken = typeof parsed.mcpAuthToken === 'string' ? parsed.mcpAuthToken.trim() : '';
    if (legacyToken && !getMcpAuthToken()) setMcpAuthToken(legacyToken);
    delete parsed.mcpAuthToken;
    dirty = true;
  }
  if (!dirty) return;
  try {
    localStorage.setItem(THEME_SETTINGS_STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    /* storage unavailable; secrets are still dropped from the returned object */
  }
}

export function normalizeMcpBridgeUrl(value?: string): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed || trimmed === 'ws://127.0.0.1:3846/studio-bridge') {
    return DEFAULT_SETTINGS.mcpBridgeUrl;
  }
  return trimmed;
}

export function loadSettings(): FlowGraphSettings {
  const storedLangRaw = readStoredLanguageRaw();
  try {
    const raw = localStorage.getItem(THEME_SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      delete parsed.flowUiPipeline;
      migrateLegacySecrets(parsed);
      const loaded = {
        ...DEFAULT_SETTINGS,
        ...parsed,
        aiApiKey: getAiApiKey(),
        mcpAuthToken: getMcpAuthToken(),
      } as FlowGraphSettings;
      loaded.theme = normalizeTheme(loaded.theme);
      loaded.language = storedLangRaw !== null
        ? getLanguage()
        : (parsed.language !== undefined ? normalizeLanguage(parsed.language) : getLanguage());
      loaded.mcpBridgeUrl = normalizeMcpBridgeUrl(loaded.mcpBridgeUrl);
      loaded.mcpAuthEnabled = Boolean(loaded.mcpAuthEnabled);
      return loaded;
    }
  } catch (e) {
    console.warn('Could not load settings from storage:', e);
  }
  return {
    ...DEFAULT_SETTINGS,
    language: getLanguage(),
    aiApiKey: getAiApiKey(),
    mcpAuthToken: getMcpAuthToken(),
  };
}

export function saveSettings(settings: FlowGraphSettings): boolean {
  try {
    setAiApiKey(settings.aiApiKey);
    setMcpAuthToken(settings.mcpAuthToken);
    const normalizedLanguage = normalizeLanguage(settings.language ?? getLanguage());
    const {
      aiApiKey: _secret,
      mcpAuthToken: _mcpSecret,
      ...rest
    } = {
      ...settings,
      theme: normalizeTheme(settings.theme),
      language: normalizedLanguage,
      mcpBridgeUrl: normalizeMcpBridgeUrl(settings.mcpBridgeUrl),
      mcpAuthEnabled: Boolean(settings.mcpAuthEnabled),
    };
    localStorage.setItem(THEME_SETTINGS_STORAGE_KEY, JSON.stringify(rest));
    applyTheme(rest.theme);
    setLanguage(normalizedLanguage);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('flowgraph:settings-updated', { detail: rest }));
    }
    return true;
  } catch (e) {
    console.warn('Could not save settings to storage:', e);
    return false;
  }
}

export async function ensureGatewayHostPermission(baseUrl: string): Promise<{ granted: boolean; originPattern?: string; reason?: string }> {
  const trimmed = (baseUrl || '').trim(); if (!trimmed) return { granted: true };
  let parsed: URL; try { parsed = new URL(trimmed); } catch { return { granted: false, reason: 'INVALID_URL' }; }
  if (parsed.protocol !== 'https:') return { granted: true };
  const originPattern = parsed.origin + '/*';
  if (typeof chrome === 'undefined' || !chrome?.permissions?.contains || !chrome?.permissions?.request) return { granted: true, originPattern };
  try { if (await chrome.permissions.contains({ origins: [originPattern] })) return { granted: true, originPattern }; const ok = await chrome.permissions.request({ origins: [originPattern] }); return { granted: Boolean(ok), originPattern, reason: ok ? undefined : 'PERMISSION_DENIED' }; }
  catch (err) { return { granted: false, originPattern, reason: err instanceof Error ? err.message : String(err) }; }
}
