import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { DeveloperModeToggle } from '../components/DeveloperModeToggle';
import {
  X,
  Settings as SettingsIcon,
  Bot,
  Palette,
  Cpu,
  Check,
  RefreshCw,
  Trash2,
  Sparkles,
  Eye,
  EyeOff,
  FileText,
  RotateCcw,
  Copy,
  KeyRound,
} from 'lucide-react';
import {
  THEME_DEFINITIONS,
  type FlowGraphTheme,
} from '../themeSystem';
import { isImeComposing } from './canvasKeyboard';
import { RUN_HISTORY_CHANGED } from './workflowLog';
import { CODEX_IMAGE_MODEL_PRESETS, fetchGatewayImageModels } from '../../agent/gatewayImageClient';
import {
  ensureGatewayHostPermission,
  saveSettings,
  type FlowGraphSettings,
} from './SettingsModal';
import { McpAiPromptGuide } from './mcp/McpAiPromptGuide';
import {
  DIRECTOR_PROFILE_FILES,
  MAX_DIRECTOR_PROFILE_DOC_CHARS,
  isDirectorProfileDocCustomized,
  loadDirectorProfile,
  resetDirectorProfileAll,
  resetDirectorProfileDoc,
  saveDirectorProfile,
  type DirectorProfileDocs,
  type DirectorProfileKey,
} from '../../agent/context/DirectorProfileStore';
import { MASTER_TOOL_DEFS } from '../../agent/tools/masterTools';
import { QC_REPAIR_TOOL_DEFS } from '../../agent/tools/qcRepairTools';
import { BIBLE_TOOL_DEFS } from '../../agent/tools/bibleTools';
import { GRAPH_TOOL_DEFS } from '../../agent/tools/graphTools';
import { RENDER_TOOL_DEFS } from '../../agent/tools/renderTools';

const DIRECTOR_TOOL_COUNT =
  MASTER_TOOL_DEFS.length +
  QC_REPAIR_TOOL_DEFS.length +
  BIBLE_TOOL_DEFS.length +
  GRAPH_TOOL_DEFS.length +
  RENDER_TOOL_DEFS.length;

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: FlowGraphSettings;
  onSave: (newSettings: FlowGraphSettings) => void;
}

type TabType = 'ai' | 'profile' | 'canvas' | 'runtime';

interface GatewayModelListPayload {
  data?: Array<{ id?: string; name?: string }>;
}

export function SettingsModalDialog({ open, onClose, settings, onSave }: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<TabType>('ai');
  const [activeProfileKey, setActiveProfileKey] = useState<DirectorProfileKey>('soul');
  const [directorProfile, setDirectorProfile] = useState<DirectorProfileDocs>(() => loadDirectorProfile());
  const [profileNotice, setProfileNotice] = useState<string>('');
  const [form, setForm] = useState<FlowGraphSettings>(settings);
  const [showApiKey, setShowApiKey] = useState(false);
  const [showMcpToken, setShowMcpToken] = useState(false);
  const [copiedMcpToken, setCopiedMcpToken] = useState(false);
  const [saveError, setSaveError] = useState<string>('');
  const mountedRef = useRef(true);
  const fetchModelsSeqRef = useRef(0);
  const fetchModelsAbortRef = useRef<AbortController | null>(null);
  const settingsRef = useRef(settings);
  useLayoutEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  const mcpCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      fetchModelsAbortRef.current?.abort();
      if (mcpCopyTimerRef.current) clearTimeout(mcpCopyTimerRef.current);
    };
  }, []);
  const [testStatus, setTestStatus] = useState<{ testing: boolean; message: string; ok?: boolean } | null>(null);
  const [cacheSize, setCacheSize] = useState<string>('Đang tính...');
  const [clearCacheConfirm, setClearCacheConfirm] = useState(false);
  const [cacheMessage, setCacheMessage] = useState<string>('');
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [availableModels, setAvailableModels] = useState<string[]>(() => {
    try {
      const cached = localStorage.getItem('flowgraph.aiModels.v1');
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });
  const [availableImageModels, setAvailableImageModels] = useState<string[]>(() => {
    try {
      const cached = localStorage.getItem('flowgraph.aiImageModels.v1');
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });
  const [imageModelStatus, setImageModelStatus] = useState<{ loading: boolean; message: string; ok?: boolean } | null>(null);

  const handleFetchImageModels = async () => {
    setImageModelStatus({ loading: true, message: 'Đang tải danh sách model ảnh (/models/image)...' });
    const perm = await ensureGatewayHostPermission(form.aiGatewayUrl);
    if (!perm.granted) {
      setImageModelStatus({ loading: false, ok: false, message: 'Chưa được cấp quyền truy cập host AI Gateway.' });
      return;
    }
    try {
      const list = await fetchGatewayImageModels(form.aiGatewayUrl, form.aiApiKey);
      setAvailableImageModels(list);
      try {
        localStorage.setItem('flowgraph.aiImageModels.v1', JSON.stringify(list));
      } catch { /* ignore */ }
      if (list.length > 0 && !form.aiImageModel) {
        update('aiImageModel', list[0]);
      }
      setImageModelStatus({
        loading: false,
        ok: list.length > 0,
        message: list.length > 0
          ? `Tìm thấy ${list.length} model tạo ảnh.`
          : 'Gateway chưa có model ảnh nào ở /models/image hoặc /models. Bạn vẫn có thể nhập tay tên model (VD: gemini/gemini-3-pro-image-preview) hoặc bật provider ảnh trên AI Gateway.',
      });
    } catch (err) {
      setImageModelStatus({
        loading: false,
        ok: false,
        message: err instanceof Error ? err.message : 'Không tải được danh sách model ảnh.',
      });
    }
  };

  const fetchModels = async (baseUrl: string, apiKey: string, showToast = false) => {
    const trimmedBase = (baseUrl || '').trim();
    if (!trimmedBase) return null;
    fetchModelsAbortRef.current?.abort();
    const controller = new AbortController();
    fetchModelsAbortRef.current = controller;
    const seq = ++fetchModelsSeqRef.current;
    const url = `${trimmedBase.replace(/\/$/, '')}/models`;
    const headers: Record<string, string> = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
    try {
      let data: GatewayModelListPayload | null = null;
      if (typeof chrome !== 'undefined' && chrome?.runtime?.sendMessage) {
        const bridgeRes = await new Promise<{
          data?: { ok?: boolean; status?: number; text?: string; statusText?: string };
          payload?: { ok?: boolean; status?: number; text?: string; statusText?: string };
        } | undefined>((resolve) => {
          chrome.runtime.sendMessage(
            {
              type: 'FLOWGRAPH_PROXY_FETCH',
              payload: { url, method: 'GET', headers },
            },
            (reply) => {
              const lastError = chrome.runtime.lastError;
              resolve(lastError ? undefined : reply);
            }
          );
        });
        if (!mountedRef.current || seq !== fetchModelsSeqRef.current || controller.signal.aborted) return null;
        const resp = bridgeRes?.data || bridgeRes?.payload;
        if (resp?.ok) {
          data = JSON.parse(resp.text || '{}') as GatewayModelListPayload;
        } else {
          throw new Error(`HTTP ${resp?.status}: ${resp?.text || resp?.statusText || 'Fetch failed'}`);
        }
      } else {
        const res = await fetch(url, { headers, signal: controller.signal });
        if (!mountedRef.current || seq !== fetchModelsSeqRef.current) return null;
        if (res.ok) {
          data = (await res.json()) as GatewayModelListPayload;
        } else {
          throw new Error(`HTTP ${res.status}: ${res.statusText}`);
        }
      }

      const list: string[] = (data?.data || [])
        .map((m) => m.id || m.name || '')
        .filter(Boolean)
        .sort();

      if (list.length > 0) {
        if (!mountedRef.current || seq !== fetchModelsSeqRef.current) return null;
        setAvailableModels(list);
        try {
          localStorage.setItem('flowgraph.aiModels.v1', JSON.stringify(list));
          if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('flowgraph:models-updated', { detail: list }));
        } catch {
          /* localStorage may be unavailable */
        }
        if (showToast) {
          setTestStatus({ testing: false, ok: true, message: `Kết nối thành công! Đã nạp ${list.length} models vào danh sách chọn.` });
        }
        return list;
      } else {
        throw new Error('Không tìm thấy model nào trong phản hồi.');
      }
    } catch (err) {
      if (!mountedRef.current || seq !== fetchModelsSeqRef.current || controller.signal.aborted) return null;
      if (showToast) {
        setTestStatus({ testing: false, ok: false, message: `Không thể kết nối Gateway: ${err instanceof Error ? err.message : String(err)}` });
      }
      return null;
    }
  };

  useEffect(() => {
    if (!open) {
      fetchModelsAbortRef.current?.abort();
      return;
    }
    const current = settingsRef.current;
    setForm(current);
    setDirectorProfile(loadDirectorProfile());
    setProfileNotice('');
    setShowApiKey(false);
    setShowMcpToken(false);
    setCopiedMcpToken(false);
    setSaveError('');
    setTestStatus(null);
    setClearCacheConfirm(false);
    setCacheMessage('');
    // Auto fetch models once when modal opens if gateway url exists
    if (current.aiGatewayUrl) {
      void fetchModels(current.aiGatewayUrl, current.aiApiKey, false);
    }
    // Calculate local media cache
    try {
      let itemsCount = 0;
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        if (k.startsWith('flowgraph.')) itemsCount++;
      }
      setCacheSize(`~${itemsCount} khóa cấu hình & phiên`);
    } catch {
      setCacheSize('Không xác định');
    }
  }, [open]);
  const onCloseRef = useRef(onClose);
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const clearCacheConfirmRef = useRef(clearCacheConfirm);
  useEffect(() => {
    clearCacheConfirmRef.current = clearCacheConfirm;
  }, [clearCacheConfirm]);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTimer = window.setTimeout(() => {
      dialogRef.current?.querySelector<HTMLElement>('.settings-tab-btn.active, button, input, select, textarea')?.focus();
    }, 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event)) return;
      if (event.key === 'Escape') {
        if (event.defaultPrevented) return;
        event.preventDefault();
        if (clearCacheConfirmRef.current) {
          setClearCacheConfirm(false);
          return;
        }
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )].filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    };
  }, [open]);

  if (!open) return null;

  const closeWithoutSaving = () => {
    onClose();
  };

  const patch = (changes: Partial<FlowGraphSettings>) => {
    const updated = { ...form, ...changes };
    setForm(updated);
    const saved = saveSettings(updated);
    setSaveError(saved ? '' : 'Không thể lưu cài đặt vào bộ nhớ trình duyệt (bộ nhớ đầy hoặc bị chặn).');
    onSave(updated);
  };

  const update = <K extends keyof FlowGraphSettings>(key: K, value: FlowGraphSettings[K]) => {
    patch({ [key]: value } as Partial<FlowGraphSettings>);
  };

  const updateDirectorProfileDoc = (key: DirectorProfileKey, value: string) => {
    const next = saveDirectorProfile({ ...directorProfile, [key]: value });
    setDirectorProfile(next);
    setProfileNotice('Đã lưu và áp dụng ngay cho lượt chat tiếp theo trong phiên hiện tại.');
  };

  const handleResetProfileDoc = (key: DirectorProfileKey) => {
    const next = resetDirectorProfileDoc(key);
    setDirectorProfile(next);
    const filename = DIRECTOR_PROFILE_FILES.find((f) => f.key === key)?.filename || key;
    setProfileNotice(`Đã khôi phục ${filename} về mặc định và áp dụng ngay.`);
  };

  const handleResetAllProfileDocs = () => {
    const next = resetDirectorProfileAll();
    setDirectorProfile(next);
    setProfileNotice('Đã khôi phục cả 3 file SOUL.md, IDENTITY.md, USER.md về mặc định.');
  };

  const activeProfileMeta = DIRECTOR_PROFILE_FILES.find((f) => f.key === activeProfileKey) || DIRECTOR_PROFILE_FILES[0];
  const anyProfileCustomized = DIRECTOR_PROFILE_FILES.some((f) => isDirectorProfileDocCustomized(directorProfile, f.key));

  // Realtime instant save via update()

  const handleTestConnection = async () => {
    setTestStatus({ testing: true, message: 'Đang kiểm tra quyền & kết nối Gateway...' });
    const perm = await ensureGatewayHostPermission(form.aiGatewayUrl);
    if (!perm.granted) {
      setTestStatus({
        testing: false,
        ok: false,
        message: perm.reason === 'INVALID_URL'
          ? 'URL Gateway không hợp lệ. Hãy nhập đúng dạng https://.../v1'
          : 'Chưa được cấp quyền truy cập ' + (perm.originPattern || 'Gateway HTTPS') + '. Hãy chấp nhận hộp thoại cấp quyền của Chrome để kết nối custom gateway.',
      });
      return;
    }
    await fetchModels(form.aiGatewayUrl, form.aiApiKey, true);
  };

  const handleClearCache = () => {
    try {
      localStorage.removeItem('flowgraph.runHistory.v1');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event(RUN_HISTORY_CHANGED));
      }
      setClearCacheConfirm(false);
      setCacheMessage('Đã xóa lịch sử chạy của Studio.');
      setCacheSize('Đã dọn lịch sử chạy');
    } catch (err) {
      setCacheMessage(`Không thể xóa lịch sử chạy: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="fg-modal-backdrop" onClick={closeWithoutSaving} role="presentation">
      <div
        ref={dialogRef}
        className="fg-modal settings-modal-content"
        role="dialog"
        aria-modal="true"
        aria-labelledby="flowgraph-settings-title"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="settings-modal-header" style={{ gap: 12 }}>
          <div className="settings-title-wrap" style={{ minWidth: 0, flex: '1 1 auto' }}>
            <div className="settings-icon-badge" aria-hidden="true" style={{ flexShrink: 0 }}><SettingsIcon size={18} aria-hidden="true" /></div>
            <div style={{ minWidth: 0 }}>
              <h2 id="flowgraph-settings-title" className="settings-title">Cài đặt FlowGraph Studio</h2>
              <p className="settings-subtitle">Tùy chỉnh AI Gateway, Hồ sơ AI, Canvas và hệ thống</p>
            </div>
          </div>
          <button type="button" className="settings-close-btn" style={{ flexShrink: 0 }} onClick={closeWithoutSaving} aria-label="Đóng cài đặt"><X size={18} aria-hidden="true" /></button>
        </div>

        {/* Body Layout: Sidebar Tabs + Content */}
        <div className="settings-modal-body" style={{ minHeight: 0 }}>
          {/* Tabs Navigation */}
          <div
            className="settings-tabs-sidebar"
            style={{ flexShrink: 0 }}
            role="tablist"
            aria-label="Nhóm cài đặt"
            aria-orientation="vertical"
            onKeyDown={(e) => {
              const order: TabType[] = ['ai', 'profile', 'canvas', 'runtime'];
              const idx = order.indexOf(activeTab);
              let nextIdx = idx;
              if (e.key === 'ArrowDown' || e.key === 'ArrowRight') nextIdx = (idx + 1) % order.length;
              else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') nextIdx = (idx - 1 + order.length) % order.length;
              else if (e.key === 'Home') nextIdx = 0;
              else if (e.key === 'End') nextIdx = order.length - 1;
              else return;
              e.preventDefault();
              const nextTab = order[nextIdx];
              setActiveTab(nextTab);
              document.getElementById(`settings-tab-${nextTab}`)?.focus();
            }}
          >
            <button
              type="button"
              id="settings-tab-ai"
              role="tab"
              aria-selected={activeTab === 'ai'}
              aria-controls="settings-panel-ai"
              tabIndex={activeTab === 'ai' ? 0 : -1}
              className={`settings-tab-btn ${activeTab === 'ai' ? 'active' : ''}`}
              onClick={() => setActiveTab('ai')}
            >
              <Bot size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
              <div className="tab-text" style={{ minWidth: 0 }}>
                <span className="tab-name">AI & Gateway</span>
                <span className="tab-desc">Gemini, OpenAI, 9router</span>
              </div>
            </button>

            <button
              type="button"
              id="settings-tab-profile"
              role="tab"
              aria-selected={activeTab === 'profile'}
              aria-controls="settings-panel-profile"
              tabIndex={activeTab === 'profile' ? 0 : -1}
              className={`settings-tab-btn ${activeTab === 'profile' ? 'active' : ''}`}
              onClick={() => setActiveTab('profile')}
            >
              <FileText size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
              <div className="tab-text" style={{ minWidth: 0 }}>
                <span className="tab-name">Hồ sơ AI</span>
                <span className="tab-desc">SOUL · IDENTITY · USER</span>
              </div>
            </button>

            <button
              type="button"
              id="settings-tab-canvas"
              role="tab"
              aria-selected={activeTab === 'canvas'}
              aria-controls="settings-panel-canvas"
              tabIndex={activeTab === 'canvas' ? 0 : -1}
              className={`settings-tab-btn ${activeTab === 'canvas' ? 'active' : ''}`}
              onClick={() => setActiveTab('canvas')}
            >
              <Palette size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
              <div className="tab-text" style={{ minWidth: 0 }}>
                <span className="tab-name">Canvas & Theme</span>
                <span className="tab-desc">Giao diện, Lưới, Dây nối</span>
              </div>
            </button>

            <button
              type="button"
              id="settings-tab-runtime"
              role="tab"
              aria-selected={activeTab === 'runtime'}
              aria-controls="settings-panel-runtime"
              tabIndex={activeTab === 'runtime' ? 0 : -1}
              className={`settings-tab-btn ${activeTab === 'runtime' ? 'active' : ''}`}
              onClick={() => setActiveTab('runtime')}
            >
              <Cpu size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
              <div className="tab-text" style={{ minWidth: 0 }}>
                <span className="tab-name">Hệ thống & Log</span>
                <span className="tab-desc">Debug, Bộ nhớ đệm, Cache</span>
              </div>
            </button>
          </div>

          {/* Tab Content Panel */}
          <div
            id={`settings-panel-${activeTab}`}
            className="settings-tab-panel"
            style={{ minWidth: 0 }}
            role="tabpanel"
            aria-labelledby={`settings-tab-${activeTab}`}
            tabIndex={0}
          >
            {/* 1. TAB AI & GATEWAY */}
            {activeTab === 'ai' && (
              <div className="settings-section" style={{ minWidth: 0 }}>
                <h3 className="section-heading">Google Flow & AI Gateway</h3>
                <p className="section-tip">Cấu hình entitlement của Google Flow và AI Prompt Enhancer dùng trong workflow.</p>

                <div className="form-group" style={{ minWidth: 0 }}>
                  <label className="form-label" htmlFor="settings-flow-entitlement">Google Flow plan / entitlement</label>
                  <select
                    id="settings-flow-entitlement"
                    className="form-select"
                    style={{ minWidth: 0, maxWidth: '100%' }}
                    value={form.flowEntitlement}
                    onChange={(e) => update('flowEntitlement', e.target.value as FlowGraphSettings['flowEntitlement'])}
                  >
                    <option value="auto">Auto detect từ Google Flow</option>
                    <option value="pro">Google AI Pro</option>
                    <option value="ultra">Google AI Ultra</option>
                  </select>
                  <span className="input-hint" style={{ lineHeight: 1.45 }}>
                    Ultra bật SERVICE_TIER_ADVANCED: các variant 4s/6s theo registry, Veo Lite Lower Priority, pricing Ultra và 4K upscale. Auto vẫn được ưu tiên khi entitlement API hoạt động.
                  </span>
                </div>

                <div className="form-group" style={{ minWidth: 0 }}>
                  <label className="form-label" htmlFor="settings-ai-gateway-url">Gateway Base URL (OpenAI-compatible)</label>
                  <input
                    id="settings-ai-gateway-url"
                    type="text"
                    className="form-input"
                    style={{ minWidth: 0, maxWidth: '100%' }}
                    value={form.aiGatewayUrl}
                    onChange={(e) => update('aiGatewayUrl', e.target.value)}
                    placeholder="http://127.0.0.1:20128/v1"
                  />
                  <span className="input-hint" style={{ lineHeight: 1.45 }}>Hỗ trợ 9router local, PipoGateway, Antigravityx hoặc OpenAI chính thức.</span>
                </div>

                <div className="form-group" style={{ minWidth: 0 }}>
                  <label className="form-label" htmlFor="settings-ai-api-key">API Key / Access Token</label>
                  <div className="settings-secret-field">
                    <input
                      id="settings-ai-api-key"
                      type={showApiKey ? 'text' : 'password'}
                      className="form-input"
                      value={form.aiApiKey}
                      onChange={(e) => update('aiApiKey', e.target.value)}
                      placeholder="Access Token (để trống nếu không cần)"
                      aria-label="API Key / Access Token"
                      autoComplete="off"
                    />
                    <button type="button" className="settings-secret-toggle" aria-label={showApiKey ? 'Ẩn API key' : 'Hiện API key'} aria-pressed={showApiKey} onClick={() => setShowApiKey(v => !v)}>
                      {showApiKey ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                    </button>
                  </div>
                </div>

                <div className="form-group" style={{ minWidth: 0 }}>
                  <label className="form-label" htmlFor="settings-ai-model">
                    Model AI Enhance mặc định
                    {availableModels.length > 0 && (
                      <span className="input-hint" style={{ display: 'inline', marginLeft: 8, fontVariantNumeric: 'tabular-nums' }}>
                        ({availableModels.length} models sẵn sàng)
                      </span>
                    )}
                  </label>
                  {availableModels.length > 0 ? (
                    <select
                      id="settings-ai-model"
                      className="form-select"
                      style={{ minWidth: 0, maxWidth: '100%', textOverflow: 'ellipsis' }}
                      value={form.aiModel}
                      onChange={(e) => update('aiModel', e.target.value)}
                    >
                      {!availableModels.includes(form.aiModel) && form.aiModel && (
                        <option value={form.aiModel}>{form.aiModel} (Hiện tại)</option>
                      )}
                      {availableModels.map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="settings-ai-model"
                      type="text"
                      className="form-input"
                      style={{ minWidth: 0, maxWidth: '100%' }}
                      value={form.aiModel}
                      onChange={(e) => update('aiModel', e.target.value)}
                      placeholder="cx/gpt-5.6-luna hoặc ag/gemini-3.8-flash-high"
                    />
                  )}
                </div>

                <div className="form-group" style={{ minWidth: 0 }}>
                  <label htmlFor="settings-ref-image-source">Nguồn sinh ảnh tham chiếu khi viết kịch bản</label>
                  <select
                    id="settings-ref-image-source"
                    className="form-select"
                    value={form.aiRefImageSource ?? 'google_flow'}
                    onChange={(e) => {
                      const next = e.target.value as 'google_flow' | 'ai_gateway';
                      patch({
                        aiRefImageSource: next,
                        ...(next === 'ai_gateway' && !(form.aiImageModel || '').trim()
                          ? { aiImageModel: CODEX_IMAGE_MODEL_PRESETS[0] }
                          : {}),
                      });
                    }}
                  >
                    <option value="google_flow">Google Flow (Nano Banana t2i — khuyên dùng)</option>
                    <option value="ai_gateway">AI Gateway (9Router /v1/images/generations)</option>
                  </select>
                </div>

                {(form.aiRefImageSource ?? 'google_flow') === 'ai_gateway' && (
                  <>
                    <div className="form-group" style={{ minWidth: 0 }}>
                      <label htmlFor="settings-ai-image-model" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span>Model sinh ảnh (AI Gateway)</span>
                        <button
                          type="button"
                          className="fg-btn fg-btn-secondary"
                          style={{ padding: '3px 8px', fontSize: 11 }}
                          disabled={imageModelStatus?.loading}
                          onClick={() => void handleFetchImageModels()}
                        >
                          {imageModelStatus?.loading ? 'Đang tải...' : 'Tải model ảnh (/models/image)'}
                        </button>
                      </label>
                      <input
                        id="settings-ai-image-model"
                        type="text"
                        list="settings-ai-image-model-list"
                        className="form-input"
                        style={{ minWidth: 0, maxWidth: '100%' }}
                        value={form.aiImageModel ?? ''}
                        onChange={(e) => update('aiImageModel', e.target.value)}
                        placeholder="VD: cx/gpt-image-2.5 hoặc gemini/gemini-3-pro-image-preview"
                      />
                      <datalist id="settings-ai-image-model-list">
                        {Array.from(new Set([...availableImageModels, ...CODEX_IMAGE_MODEL_PRESETS])).map((m) => (
                          <option key={m} value={m} />
                        ))}
                      </datalist>
                      {imageModelStatus && (
                        <span
                          className={`test-result-badge ${imageModelStatus.ok ? 'success' : 'error'}`}
                          role="status"
                          style={{ marginTop: 6, display: 'inline-block' }}
                        >
                          {imageModelStatus.message}
                        </span>
                      )}
                    </div>

                    <label className="form-checkbox-row" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, cursor: 'pointer', marginBottom: 10 }}>
                      <input
                        type="checkbox"
                        checked={form.autoImportRefImages !== false}
                        onChange={(e) => update('autoImportRefImages', e.target.checked)}
                      />
                      <span>Tự động nhập ảnh tham chiếu AI sinh ra thành node <code>uploadImage</code> trên Canvas</span>
                    </label>
                  </>
                )}

                <div className="connection-test-box" style={{ flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="fg-btn fg-btn-secondary"
                    style={{ flexShrink: 0 }}
                    onClick={handleTestConnection}
                    disabled={testStatus?.testing}
                  >
                    {testStatus?.testing ? <RefreshCw size={14} className="spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
                    Kiểm tra kết nối AI Gateway
                  </button>
                  {testStatus && (
                    <span
                      className={`test-result-badge ${testStatus.ok ? 'success' : 'error'}`}
                      role="status"
                      aria-live="polite"
                      style={{ minWidth: 0, flex: '1 1 240px', overflowWrap: 'anywhere', fontVariantNumeric: 'tabular-nums' }}
                    >
                      {testStatus.message}
                    </span>
                  )}
                </div>

                <div className="mcp-settings-subsection">
                  <div className="mcp-settings-header">
                    <h3 className="section-heading">MCP Server &amp; Studio Bridge (Claude Desktop · Cursor · Antigravity)</h3>
                    <p className="section-tip">
                      Cho phép agent ngoài điều khiển trực tiếp FlowGraph Studio qua giao thức MCP (44 công cụ Studio + trạng thái Bridge). Khi bật chế độ MCP trên thanh AI Director, Chat AI sẽ tự khóa để tránh xung đột.
                    </p>
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="settings-mcp-bridge-url">MCP Bridge WebSocket URL</label>
                    <input
                      id="settings-mcp-bridge-url"
                      type="text"
                      className="form-input"
                      style={{ minWidth: 0, maxWidth: '100%' }}
                      value={form.mcpBridgeUrl}
                      onChange={(e) => update('mcpBridgeUrl', e.target.value)}
                      placeholder="ws://127.0.0.1:3846/fge-mcp"
                    />
                    <span className="input-hint" style={{ lineHeight: 1.45 }}>
                      Mặc định local là <code>ws://127.0.0.1:3846/fge-mcp</code>. Nếu nối qua VPS/domain có TLS, dùng <code>wss://...</code>.
                    </span>
                  </div>

                  <div className={`mcp-auth-toggle-card ${form.mcpAuthEnabled === true ? 'is-enabled' : ''}`}>
                    <div className="checkbox-row">
                      <label className="checkbox-label" style={{ alignItems: 'flex-start', lineHeight: 1.45 }}>
                        <input
                          id="settings-mcp-auth-enabled"
                          type="checkbox"
                          style={{ flexShrink: 0, marginTop: 2 }}
                          checked={form.mcpAuthEnabled === true}
                          onChange={(e) => update('mcpAuthEnabled', e.target.checked)}
                        />
                        <span className="mcp-auth-toggle-copy">
                          <strong>Bật xác thực Bearer Token cho MCP Server / Studio Bridge</strong>
                          <span className="input-hint" style={{ display: 'block', lineHeight: 1.45 }}>
                            Khi bật, WebSocket Studio Bridge và endpoint HTTP <code>/mcp</code> yêu cầu trùng Token bên dưới (khớp <code>MCP_AUTH_ENABLED=true</code>).
                          </span>
                        </span>
                      </label>
                    </div>
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="settings-mcp-auth-token">MCP Auth Token</label>
                    <div className="settings-secret-field">
                      <input
                        id="settings-mcp-auth-token"
                        type={showMcpToken ? 'text' : 'password'}
                        className="form-input"
                        value={form.mcpAuthToken}
                        onChange={(e) => {
                          const nextToken = e.target.value;
                          const shouldAutoEnable =
                            nextToken.trim().length > 0 &&
                            (!form.mcpAuthToken.trim() || form.mcpAuthEnabled !== true);
                          const updated: FlowGraphSettings = {
                            ...form,
                            mcpAuthToken: nextToken,
                            ...(shouldAutoEnable ? { mcpAuthEnabled: true } : {}),
                          };
                          setForm(updated);
                          saveSettings(updated);
                          onSave(updated);
                        }}
                        placeholder={form.mcpAuthEnabled ? 'Nhập hoặc tạo ngẫu nhiên Token bảo mật…' : 'Tùy chọn khi tắt xác thực local'}
                        aria-label="MCP Auth Token"
                        autoComplete="off"
                      />
                      <button
                        type="button"
                        className="settings-secret-toggle"
                        aria-label={showMcpToken ? 'Ẩn MCP Token' : 'Hiện MCP Token'}
                        aria-pressed={showMcpToken}
                        onClick={() => setShowMcpToken((v) => !v)}
                      >
                        {showMcpToken ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                      </button>
                    </div>
                    <div className="mcp-token-actions">
                      <button
                        type="button"
                        className="fg-btn fg-btn-secondary"
                        onClick={() => {
                          const bytes = new Uint8Array(32);
                          crypto.getRandomValues(bytes);
                          const generated = `fgmcp_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
                          const updated: FlowGraphSettings = {
                            ...form,
                            mcpAuthToken: generated,
                            mcpAuthEnabled: true,
                          };
                          setForm(updated);
                          saveSettings(updated);
                          onSave(updated);
                        }}
                      >
                        <KeyRound size={14} aria-hidden="true" />
                        Tạo Token ngẫu nhiên
                      </button>
                      <button
                        type="button"
                        className="fg-btn fg-btn-secondary"
                        disabled={!form.mcpAuthToken.trim()}
                        onClick={async () => {
                          const token = form.mcpAuthToken.trim();
                          if (!token) return;
                          try {
                            await navigator.clipboard.writeText(token);
                            if (!mountedRef.current) return;
                            setCopiedMcpToken(true);
                            if (mcpCopyTimerRef.current) clearTimeout(mcpCopyTimerRef.current);
                            mcpCopyTimerRef.current = setTimeout(() => {
                              if (mountedRef.current) setCopiedMcpToken(false);
                            }, 2000);
                          } catch {
                            if (mountedRef.current) setCopiedMcpToken(false);
                          }
                        }}
                      >
                        {copiedMcpToken ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                        {copiedMcpToken ? 'Đã sao chép Token' : 'Sao chép Token'}
                      </button>
                    </div>
                    <span className="input-hint" style={{ lineHeight: 1.45, marginTop: 2 }}>
                      Token được lưu riêng trong <code>chrome.storage.local</code> và không bao giờ ghi ra <code>localStorage</code> hoặc log khung chat.
                    </span>
                  </div>

                  <McpAiPromptGuide
                    bridgeUrl={form.mcpBridgeUrl}
                    authEnabled={form.mcpAuthEnabled === true}
                    authToken={form.mcpAuthToken}
                    showToken={showMcpToken}
                  />
                </div>
              </div>
            )}

            {/* 2. TAB HỒ SƠ AI (SOUL.md / IDENTITY.md / USER.md) */}
            {activeTab === 'profile' && (
              <div className="settings-section" style={{ minWidth: 0 }}>
                <div className="director-profile-header-row">
                  <div style={{ minWidth: 0 }}>
                    <h3 className="section-heading">Hồ sơ AI Director (SOUL · IDENTITY · USER)</h3>
                    <p className="section-tip" style={{ marginTop: 4 }}>
                      Tùy chỉnh tính cách, cách xưng hô, độ chi tiết phản hồi và gu sáng tạo video cho riêng dự án. Mọi thay đổi được áp dụng ngay trong phiên hiện tại mà không cần tải lại trang.
                    </p>
                  </div>
                  {anyProfileCustomized && (
                    <button
                      type="button"
                      className="fg-btn director-profile-reset-all-btn"
                      onClick={handleResetAllProfileDocs}
                      title="Khôi phục cả 3 file về mặc định của FlowGraph Studio"
                    >
                      <RotateCcw size={13} aria-hidden="true" />
                      <span>Khôi phục cả 3</span>
                    </button>
                  )}
                </div>

                <div className="director-profile-tabs" role="tablist" aria-label="Tệp cấu hình AI Director">
                  {DIRECTOR_PROFILE_FILES.map((file) => {
                    const selected = activeProfileKey === file.key;
                    const customized = isDirectorProfileDocCustomized(directorProfile, file.key);
                    return (
                      <button
                        key={file.key}
                        type="button"
                        role="tab"
                        id={`director-profile-tab-${file.key}`}
                        aria-selected={selected}
                        aria-controls={`director-profile-editor-${file.key}`}
                        className={`director-profile-tab ${selected ? 'active' : ''}`}
                        onClick={() => setActiveProfileKey(file.key)}
                      >
                        <span className="director-profile-tab-name">{file.filename}</span>
                        <span className={`director-profile-badge ${customized ? 'is-custom' : ''}`}>
                          {customized ? 'Tùy chỉnh' : 'Mặc định'}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div
                  id={`director-profile-editor-${activeProfileMeta.key}`}
                  role="tabpanel"
                  aria-labelledby={`director-profile-tab-${activeProfileMeta.key}`}
                  className="director-profile-card"
                >
                  <div className="director-profile-toolbar">
                    <div style={{ minWidth: 0 }}>
                      <strong className="director-profile-file-title">{activeProfileMeta.filename}</strong>
                      <span className="director-profile-file-desc"> — {activeProfileMeta.shortDesc}</span>
                    </div>
                    <button
                      type="button"
                      className="fg-btn director-profile-reset-btn"
                      disabled={!isDirectorProfileDocCustomized(directorProfile, activeProfileMeta.key)}
                      onClick={() => handleResetProfileDoc(activeProfileMeta.key)}
                    >
                      <RotateCcw size={12} aria-hidden="true" />
                      <span>Khôi phục mặc định</span>
                    </button>
                  </div>

                  <p className="input-hint" style={{ margin: 0, lineHeight: 1.45 }}>
                    {activeProfileMeta.guidance}
                  </p>

                  <textarea
                    id={`settings-director-${activeProfileMeta.key}`}
                    className="form-input director-profile-editor"
                    aria-label={`Nội dung ${activeProfileMeta.filename}`}
                    value={directorProfile[activeProfileMeta.key]}
                    maxLength={MAX_DIRECTOR_PROFILE_DOC_CHARS}
                    rows={12}
                    spellCheck={false}
                    onChange={(e) => updateDirectorProfileDoc(activeProfileMeta.key, e.target.value)}
                  />

                  <div className="director-profile-meta-row">
                    <span className="input-hint">
                      Áp dụng trực tiếp ở lượt nhắn kế tiếp · Các quy tắc an toàn & cổng duyệt render luôn được bảo vệ.
                    </span>
                    <span className="director-profile-char-count">
                      {directorProfile[activeProfileMeta.key].length} / {MAX_DIRECTOR_PROFILE_DOC_CHARS}
                    </span>
                  </div>
                </div>

                {profileNotice && (
                  <div className="settings-inline-status" role="status">
                    {profileNotice}
                  </div>
                )}
              </div>
            )}

            {/* 3. TAB CANVAS & THEME */}
            {activeTab === 'canvas' && (
              <div className="settings-section" style={{ minWidth: 0 }}>
                <h3 className="section-heading">Tùy chỉnh Giao diện Canvas & Chủ đề (Theme)</h3>
                <p className="section-tip">Chọn FlowGraph Dark hoặc FlowGraph Light. Bố cục và thao tác giữ nguyên ở cả hai chế độ.</p>

                <div className="form-group" style={{ minWidth: 0 }}>
                  <label className="form-label">Chủ đề giao diện (Theme)</label>
                  <div className="theme-selector-grid theme-selector-grid-2">
                    {THEME_DEFINITIONS.map((th) => (
                      <button
                        type="button"
                        key={th.id}
                        className={`theme-card ${form.theme === th.id ? 'active' : ''}`}
                        aria-pressed={form.theme === th.id}
                        data-theme-option={th.id}
                        onClick={() => update('theme', th.id as FlowGraphTheme)}
                      >
                        <span className="theme-color-dot" aria-hidden="true" style={{ backgroundColor: th.swatch }} />
                        <span className="theme-info" style={{ minWidth: 0, textAlign: 'left' }}>
                          <span className="theme-name">{th.label}</span>
                          <span className="theme-desc">{th.description}</span>
                        </span>
                        {form.theme === th.id && <Check size={16} className="theme-check-icon" aria-hidden="true" style={{ flexShrink: 0 }} />}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="form-row" style={{ flexWrap: 'wrap' }}>
                  <div className="form-group flex-1" style={{ minWidth: 180 }}>
                    <label className="form-label" htmlFor="settings-edge-type">Kiểu đường nối dây (Edge Style)</label>
                    <select
                      id="settings-edge-type"
                      className="form-select"
                      style={{ minWidth: 0, maxWidth: '100%' }}
                      value={form.edgeType}
                      onChange={(e) => update('edgeType', e.target.value as FlowGraphSettings['edgeType'])}
                    >
                      <option value="bezier">Cubic Bezier (Đường cong mềm mại)</option>
                      <option value="step">Step Curve (Đường vuông góc né node)</option>
                      <option value="straight">Straight Line (Đường thẳng trực tiếp)</option>
                    </select>
                  </div>

                  <div className="form-group flex-1" style={{ minWidth: 180 }}>
                    <label className="form-label" htmlFor="settings-grid-size">Kích thước bước lưới (Grid Size)</label>
                    <select
                      id="settings-grid-size"
                      className="form-select"
                      style={{ minWidth: 0, maxWidth: '100%', fontVariantNumeric: 'tabular-nums' }}
                      value={form.gridSize}
                      onChange={(e) => update('gridSize', Number(e.target.value))}
                    >
                      <option value={15}>15px (Mịn)</option>
                      <option value={20}>20px (Tiêu chuẩn)</option>
                      <option value={30}>30px (Rộng)</option>
                    </select>
                  </div>
                </div>

                <div className="checkbox-row">
                  <label className="checkbox-label" style={{ alignItems: 'flex-start', lineHeight: 1.45 }}>
                    <input
                      type="checkbox"
                      style={{ flexShrink: 0, marginTop: 2 }}
                      checked={form.gridSnap}
                      onChange={(e) => update('gridSnap', e.target.checked)}
                    />
                    <span>Hít theo lưới (Snap to Grid) khi kéo thả node trên Canvas</span>
                  </label>
                </div>

                <div className="checkbox-row">
                  <label className="checkbox-label" style={{ alignItems: 'flex-start', lineHeight: 1.45 }}>
                    <input
                      type="checkbox"
                      style={{ flexShrink: 0, marginTop: 2 }}
                      checked={form.autoSave}
                      onChange={(e) => update('autoSave', e.target.checked)}
                    />
                    <span>Tự động lưu trạng thái Canvas vào bộ nhớ trình duyệt</span>
                  </label>
                </div>
              </div>
            )}

            {/* 4. TAB RUNTIME & DEBUG */}
            {activeTab === 'runtime' && (
              <div className="settings-section" style={{ minWidth: 0 }}>
                <h3 className="section-heading">Quản trị Hệ thống, Bộ nhớ đệm & Bắt lỗi</h3>
                <label className="checkbox-label" style={{ alignItems: 'flex-start', lineHeight: 1.45 }}>
                  <input type="checkbox" style={{ flexShrink: 0, marginTop: 2 }} checked={form.flowUiPipeline === true}
                    onChange={(e) => update('flowUiPipeline', e.target.checked)} />
                  <span>Gửi nối tiếp cảnh video độc lập (T2V, Reference, I2V — tối đa 2 cảnh đang render; ô nhập vẫn dùng tuần tự)</span>
                </label>
                <label className="checkbox-label" style={{ alignItems: 'flex-start', lineHeight: 1.45 }}>
                  <input type="checkbox" style={{ flexShrink: 0, marginTop: 2 }} checked={form.pauseAfterImageStage === true}
                    onChange={(e) => update('pauseAfterImageStage', e.target.checked)} />
                  <span>Dừng sau bước tạo ảnh (Stage 1) để duyệt tạo hình Anchor trước khi tạo video</span>
                </label>
                <label className="checkbox-label" style={{ alignItems: 'flex-start', lineHeight: 1.45 }}>
                  <input type="checkbox" style={{ flexShrink: 0, marginTop: 2 }} checked={form.directorFullAutopilot === true}
                    onChange={(e) => update('directorFullAutopilot', e.target.checked)} />
                  <span>{`AI Director Full Autopilot (mở toàn bộ ${DIRECTOR_TOOL_COUNT} công cụ, tự duyệt thay thế canvas và tự chạy render tạo video)`}</span>
                </label>
                <p className="section-tip">Theo dõi dung lượng, xóa cache và bật nhật ký chi tiết chuỗi workflow.</p>

                <div className="system-status-box">
                  <div className="status-row" style={{ minWidth: 0, flexWrap: 'wrap' }}>
                    <span>Trạng thái bộ nhớ tạm:</span>
                    <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{cacheSize}</strong>
                  </div>
                  {!clearCacheConfirm ? (
                    <button
                      type="button"
                      className="fg-btn fg-btn-danger-outline"
                      onClick={() => { setClearCacheConfirm(true); setCacheMessage(''); }}
                    >
                      <Trash2 size={14} aria-hidden="true" /> Xóa lịch sử chạy
                    </button>
                  ) : (
                    <div className="settings-confirm-row" role="alert" style={{ flexWrap: 'wrap' }}>
                      <span>Xóa toàn bộ lịch sử chạy đã lưu trên máy?</span>
                      <button type="button" className="fg-btn" onClick={() => setClearCacheConfirm(false)}>Hủy</button>
                      <button type="button" className="fg-btn fg-btn-danger" onClick={handleClearCache}>Xóa</button>
                    </div>
                  )}
                  {cacheMessage ? <div className="settings-inline-status" role="status" style={{ overflowWrap: 'anywhere' }}>{cacheMessage}</div> : null}
                </div>

                <div className="checkbox-row">
                  <label className="checkbox-label" style={{ alignItems: 'flex-start', lineHeight: 1.45 }}>
                    <input
                      type="checkbox"
                      style={{ flexShrink: 0, marginTop: 2 }}
                      checked={form.enableDebugLogs}
                      onChange={(e) => update('enableDebugLogs', e.target.checked)}
                    />
                    <span>Lưu lịch sử chạy workflow trên thiết bị (không lưu URL xác thực hoặc khóa API)</span>
                  </label>
                </div>
                <DeveloperModeToggle />

                <div className="checkbox-row">
                  <label className="checkbox-label" style={{ alignItems: 'flex-start', lineHeight: 1.45 }}>
                    <input
                      type="checkbox"
                      style={{ flexShrink: 0, marginTop: 2 }}
                      checked={form.skipExperimentalPrompt}
                      onChange={(e) => update('skipExperimentalPrompt', e.target.checked)}
                    />
                    <span>Tự động chấp nhận modal cảnh báo tính năng thử nghiệm (Run anyway)</span>
                  </label>
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="settings-save-footer" role="status">
          {saveError
            ? <span style={{ color: 'var(--danger, #ef4444)' }}>{saveError}</span>
            : <><Check size={14} aria-hidden="true" /> Thay đổi được lưu tự động.</>}
        </div>
      </div>
    </div>
  );
}
