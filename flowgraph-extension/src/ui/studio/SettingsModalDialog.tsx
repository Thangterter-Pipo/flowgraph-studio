import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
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
  getLocalizedThemeDefinitions,
  type FlowGraphTheme,
} from '../themeSystem';
import { LanguageToggle, getLanguage, useLanguage } from '../i18n';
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

type CacheState =
  | { kind: 'loading' }
  | { kind: 'count'; count: number }
  | { kind: 'cleared' }
  | { kind: 'unknown' };

type ProfileNoticeState =
  | null
  | { kind: 'saved' }
  | { kind: 'resetDoc'; filename: string }
  | { kind: 'resetAll' };

type CacheMessageState =
  | null
  | { kind: 'cleared' }
  | { kind: 'error'; detail: string };

export function SettingsModalDialog({ open, onClose, settings, onSave }: SettingsModalProps) {
  const { lang, t } = useLanguage();
  const [activeTab, setActiveTab] = useState<TabType>('ai');
  const [activeProfileKey, setActiveProfileKey] = useState<DirectorProfileKey>('soul');
  const [directorProfile, setDirectorProfile] = useState<DirectorProfileDocs>(() => loadDirectorProfile());
  const [profileNoticeState, setProfileNoticeState] = useState<ProfileNoticeState>(null);
  const [form, setForm] = useState<FlowGraphSettings>(() => ({ ...settings, language: lang }));
  const [showApiKey, setShowApiKey] = useState(false);
  const [showMcpToken, setShowMcpToken] = useState(false);
  const [copiedMcpToken, setCopiedMcpToken] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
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
  const [cacheState, setCacheState] = useState<CacheState>({ kind: 'loading' });
  const [clearCacheConfirm, setClearCacheConfirm] = useState(false);
  const [cacheMessageState, setCacheMessageState] = useState<CacheMessageState>(null);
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
    setImageModelStatus({
      loading: true,
      message: t('Đang tải danh sách model ảnh (/models/image)...', 'Loading image models (/models/image)...'),
    });
    const perm = await ensureGatewayHostPermission(form.aiGatewayUrl);
    if (!perm.granted) {
      setImageModelStatus({
        loading: false,
        ok: false,
        message: t('Chưa được cấp quyền truy cập host AI Gateway.', 'Host permission for AI Gateway was not granted.'),
      });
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
          ? t('Tìm thấy {count} model tạo ảnh.', 'Found {count} image models.', { count: list.length })
          : t(
              'Gateway chưa có model ảnh nào ở /models/image hoặc /models. Bạn vẫn có thể nhập tay tên model (VD: gemini/gemini-3-pro-image-preview) hoặc bật provider ảnh trên AI Gateway.',
              'No image models found at /models/image or /models. You can still enter a model name manually (e.g. gemini/gemini-3-pro-image-preview) or enable an image provider on AI Gateway.',
            ),
      });
    } catch (err) {
      setImageModelStatus({
        loading: false,
        ok: false,
        message: err instanceof Error
          ? err.message
          : t('Không tải được danh sách model ảnh.', 'Failed to load image model list.'),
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
          setTestStatus({
            testing: false,
            ok: true,
            message: t(
              'Kết nối thành công! Đã nạp {count} models vào danh sách chọn.',
              'Connected successfully! Loaded {count} models into the selector.',
              { count: list.length },
            ),
          });
        }
        return list;
      } else {
        throw new Error(t('Không tìm thấy model nào trong phản hồi.', 'No models found in the response.'));
      }
    } catch (err) {
      if (!mountedRef.current || seq !== fetchModelsSeqRef.current || controller.signal.aborted) return null;
      if (showToast) {
        setTestStatus({
          testing: false,
          ok: false,
          message: t('Không thể kết nối Gateway: {error}', 'Unable to connect to Gateway: {error}', {
            error: err instanceof Error ? err.message : String(err),
          }),
        });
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
    setForm({ ...current, language: getLanguage() });
    setDirectorProfile(loadDirectorProfile());
    setProfileNoticeState(null);
    setShowApiKey(false);
    setShowMcpToken(false);
    setCopiedMcpToken(false);
    setSaveFailed(false);
    setTestStatus(null);
    setClearCacheConfirm(false);
    setCacheMessageState(null);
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
      setCacheState({ kind: 'count', count: itemsCount });
    } catch {
      setCacheState({ kind: 'unknown' });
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
    const updated = { ...form, language: lang, ...changes };
    setForm(updated);
    const saved = saveSettings(updated);
    setSaveFailed(!saved);
    onSave(updated);
  };

  const update = <K extends keyof FlowGraphSettings>(key: K, value: FlowGraphSettings[K]) => {
    patch({ [key]: value } as Partial<FlowGraphSettings>);
  };

  const updateDirectorProfileDoc = (key: DirectorProfileKey, value: string) => {
    const next = saveDirectorProfile({ ...directorProfile, [key]: value });
    setDirectorProfile(next);
    setProfileNoticeState({ kind: 'saved' });
  };

  const handleResetProfileDoc = (key: DirectorProfileKey) => {
    const next = resetDirectorProfileDoc(key);
    setDirectorProfile(next);
    const filename = DIRECTOR_PROFILE_FILES.find((f) => f.key === key)?.filename || key;
    setProfileNoticeState({ kind: 'resetDoc', filename });
  };

  const handleResetAllProfileDocs = () => {
    const next = resetDirectorProfileAll();
    setDirectorProfile(next);
    setProfileNoticeState({ kind: 'resetAll' });
  };

  const activeProfileMeta = DIRECTOR_PROFILE_FILES.find((f) => f.key === activeProfileKey) || DIRECTOR_PROFILE_FILES[0];
  const anyProfileCustomized = DIRECTOR_PROFILE_FILES.some((f) => isDirectorProfileDocCustomized(directorProfile, f.key));

  const profileShortDesc = activeProfileMeta.key === 'soul'
    ? t('Tư duy đạo diễn, giọng điệu & độ chi tiết', 'Director mindset, tone & detail level')
    : activeProfileMeta.key === 'identity'
      ? t('Danh tính, vai trò & cách xưng hô', 'Identity, role & addressing style')
      : t('Hồ sơ người dùng & gu sản xuất video', 'User profile & video production taste');

  const profileGuidance = activeProfileMeta.key === 'soul'
    ? t(
        'Định hình cách AI Director suy nghĩ, phản hồi (ngắn gọn hay chuyên sâu), cách phản biện kịch bản và nguyên tắc chỉnh sửa workflow trên FlowGraph Studio.',
        'Shapes how AI Director thinks, responds (concise or in-depth), critiques scripts, and edits workflows in FlowGraph Studio.',
      )
    : activeProfileMeta.key === 'identity'
      ? t(
          'Quy định tên gọi, vai trò chuyên môn, ngôn ngữ và cách xưng hô của AI Director trong mọi cuộc trò chuyện của phiên làm việc.',
          'Defines AI Director’s name, role, language, and addressing style across every conversation in this session.',
        )
      : t(
          'Lưu phong cách làm video, tỉ lệ khung hình/thời lượng quen dùng, gu ánh sáng/âm thanh và các lưu ý cá nhân để AI Director áp dụng xuyên suốt.',
          'Stores your video style, preferred aspect ratio/duration, lighting/audio taste, and personal notes for AI Director to follow consistently.',
        );

  const profileNotice = profileNoticeState === null
    ? ''
    : profileNoticeState.kind === 'saved'
      ? t(
          'Đã lưu và áp dụng ngay cho lượt chat tiếp theo trong phiên hiện tại.',
          'Saved and applied immediately for the next chat turn in this session.',
        )
      : profileNoticeState.kind === 'resetDoc'
        ? t(
            'Đã khôi phục {filename} về mặc định và áp dụng ngay.',
            'Restored {filename} to default and applied immediately.',
            { filename: profileNoticeState.filename },
          )
        : t(
            'Đã khôi phục cả 3 file SOUL.md, IDENTITY.md, USER.md về mặc định.',
            'Restored all 3 files (SOUL.md, IDENTITY.md, USER.md) to defaults.',
          );

  const cacheSize = cacheState.kind === 'loading'
    ? t('Đang tính...', 'Calculating...')
    : cacheState.kind === 'count'
      ? t('~{count} khóa cấu hình & phiên', '~{count} config & session keys', { count: cacheState.count })
      : cacheState.kind === 'cleared'
        ? t('Đã dọn lịch sử chạy', 'Run history cleared')
        : t('Không xác định', 'Unknown');

  const cacheMessage = cacheMessageState === null
    ? ''
    : cacheMessageState.kind === 'cleared'
      ? t('Đã xóa lịch sử chạy của Studio.', 'Cleared Studio run history.')
      : t('Không thể xóa lịch sử chạy: {error}', 'Unable to clear run history: {error}', {
          error: cacheMessageState.detail,
        });

  const saveError = saveFailed
    ? t(
        'Không thể lưu cài đặt vào bộ nhớ trình duyệt (bộ nhớ đầy hoặc bị chặn).',
        'Unable to save settings to browser storage (storage full or blocked).',
      )
    : '';

  const themeOptions = getLocalizedThemeDefinitions(lang);

  // Realtime instant save via update()

  const handleTestConnection = async () => {
    setTestStatus({
      testing: true,
      message: t('Đang kiểm tra quyền & kết nối Gateway...', 'Checking host permission & Gateway connection...'),
    });
    const perm = await ensureGatewayHostPermission(form.aiGatewayUrl);
    if (!perm.granted) {
      setTestStatus({
        testing: false,
        ok: false,
        message: perm.reason === 'INVALID_URL'
          ? t(
              'URL Gateway không hợp lệ. Hãy nhập đúng dạng https://.../v1',
              'Invalid Gateway URL. Enter a valid format such as https://.../v1',
            )
          : t(
              'Chưa được cấp quyền truy cập {origin}. Hãy chấp nhận hộp thoại cấp quyền của Chrome để kết nối custom gateway.',
              'Access permission for {origin} was not granted. Accept Chrome’s permission prompt to connect to your custom gateway.',
              { origin: perm.originPattern || t('Gateway HTTPS', 'HTTPS Gateway') },
            ),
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
      setCacheMessageState({ kind: 'cleared' });
      setCacheState({ kind: 'cleared' });
    } catch (err) {
      setCacheMessageState({
        kind: 'error',
        detail: err instanceof Error ? err.message : String(err),
      });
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
              <h2 id="flowgraph-settings-title" className="settings-title">
                {t('Cài đặt FlowGraph Studio', 'FlowGraph Studio Settings')}
              </h2>
              <p className="settings-subtitle">
                {t(
                  'Tùy chỉnh AI Gateway, Hồ sơ AI, Canvas và hệ thống',
                  'Customize AI Gateway, AI Profile, Canvas, and system',
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="settings-close-btn"
            style={{ flexShrink: 0 }}
            onClick={closeWithoutSaving}
            aria-label={t('Đóng cài đặt', 'Close settings')}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Body Layout: Sidebar Tabs + Content */}
        <div className="settings-modal-body" style={{ minHeight: 0 }}>
          {/* Tabs Navigation */}
          <div
            className="settings-tabs-sidebar"
            style={{ flexShrink: 0 }}
            role="tablist"
            aria-label={t('Nhóm cài đặt', 'Settings categories')}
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
                <span className="tab-name">AI &amp; Gateway</span>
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
                <span className="tab-name">{t('Hồ sơ AI', 'AI Profile')}</span>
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
                <span className="tab-name">{t('Canvas & Theme', 'Canvas & Appearance')}</span>
                <span className="tab-desc">{t('Giao diện, Lưới, Dây nối', 'Theme, Language, Grid, Edges')}</span>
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
                <span className="tab-name">{t('Hệ thống & Log', 'System & Logs')}</span>
                <span className="tab-desc">{t('Debug, Bộ nhớ đệm, Cache', 'Debug, Storage, Cache')}</span>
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
                <h3 className="section-heading">Google Flow &amp; AI Gateway</h3>
                <p className="section-tip">
                  {t(
                    'Cấu hình entitlement của Google Flow và AI Prompt Enhancer dùng trong workflow.',
                    'Configure your Google Flow entitlement and AI Prompt Enhancer used in workflows.',
                  )}
                </p>

                <div className="form-group" style={{ minWidth: 0 }}>
                  <label className="form-label" htmlFor="settings-flow-entitlement">
                    {t('Google Flow plan / entitlement', 'Google Flow plan / entitlement')}
                  </label>
                  <select
                    id="settings-flow-entitlement"
                    className="form-select"
                    style={{ minWidth: 0, maxWidth: '100%' }}
                    value={form.flowEntitlement}
                    onChange={(e) => update('flowEntitlement', e.target.value as FlowGraphSettings['flowEntitlement'])}
                  >
                    <option value="auto">{t('Auto detect từ Google Flow', 'Auto-detect from Google Flow')}</option>
                    <option value="pro">Google AI Pro</option>
                    <option value="ultra">Google AI Ultra</option>
                  </select>
                  <span className="input-hint" style={{ lineHeight: 1.45 }}>
                    {t(
                      'Ultra bật SERVICE_TIER_ADVANCED: các variant 4s/6s theo registry, Veo Lite Lower Priority, pricing Ultra và 4K upscale. Auto vẫn được ưu tiên khi entitlement API hoạt động.',
                      'Ultra enables SERVICE_TIER_ADVANCED: registry 4s/6s variants, Veo Lite Lower Priority, Ultra pricing, and 4K upscale. Auto still takes priority whenever the entitlement API is available.',
                    )}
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
                  <span className="input-hint" style={{ lineHeight: 1.45 }}>
                    {t(
                      'Hỗ trợ 9router local, PipoGateway, Antigravityx hoặc OpenAI chính thức.',
                      'Supports local 9router, PipoGateway, Antigravityx, or official OpenAI endpoints.',
                    )}
                  </span>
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
                      placeholder={t('Access Token (để trống nếu không cần)', 'Access Token (leave blank if not required)')}
                      aria-label="API Key / Access Token"
                      autoComplete="off"
                    />
                    <button
                      type="button"
                      className="settings-secret-toggle"
                      aria-label={showApiKey ? t('Ẩn API key', 'Hide API key') : t('Hiện API key', 'Show API key')}
                      aria-pressed={showApiKey}
                      onClick={() => setShowApiKey(v => !v)}
                    >
                      {showApiKey ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                    </button>
                  </div>
                </div>

                <div className="form-group" style={{ minWidth: 0 }}>
                  <label className="form-label" htmlFor="settings-ai-model">
                    {t('Model AI Enhance mặc định', 'Default AI Enhance model')}
                    {availableModels.length > 0 && (
                      <span className="input-hint" style={{ display: 'inline', marginLeft: 8, fontVariantNumeric: 'tabular-nums' }}>
                        {t('({count} models sẵn sàng)', '({count} models available)', { count: availableModels.length })}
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
                        <option value={form.aiModel}>
                          {t('{model} (Hiện tại)', '{model} (Current)', { model: form.aiModel })}
                        </option>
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
                      placeholder={t(
                        'cx/gpt-5.6-luna hoặc ag/gemini-3.8-flash-high',
                        'cx/gpt-5.6-luna or ag/gemini-3.8-flash-high',
                      )}
                    />
                  )}
                </div>

                <div className="form-group" style={{ minWidth: 0 }}>
                  <label htmlFor="settings-ref-image-source">
                    {t('Nguồn sinh ảnh tham chiếu khi viết kịch bản', 'Reference image source during scripting')}
                  </label>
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
                    <option value="google_flow">
                      {t('Google Flow (Nano Banana t2i — khuyên dùng)', 'Google Flow (Nano Banana t2i — recommended)')}
                    </option>
                    <option value="ai_gateway">AI Gateway (9Router /v1/images/generations)</option>
                  </select>
                </div>

                {(form.aiRefImageSource ?? 'google_flow') === 'ai_gateway' && (
                  <>
                    <div className="form-group" style={{ minWidth: 0 }}>
                      <label htmlFor="settings-ai-image-model" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span>{t('Model sinh ảnh (AI Gateway)', 'Image generation model (AI Gateway)')}</span>
                        <button
                          type="button"
                          className="fg-btn fg-btn-secondary"
                          style={{ padding: '3px 8px', fontSize: 11 }}
                          disabled={imageModelStatus?.loading}
                          onClick={() => void handleFetchImageModels()}
                        >
                          {imageModelStatus?.loading
                            ? t('Đang tải...', 'Loading...')
                            : t('Tải model ảnh (/models/image)', 'Load image models (/models/image)')}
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
                        placeholder={t(
                          'VD: cx/gpt-image-2.5 hoặc gemini/gemini-3-pro-image-preview',
                          'e.g. cx/gpt-image-2.5 or gemini/gemini-3-pro-image-preview',
                        )}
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
                      <span>
                        {lang === 'en' ? (
                          <>Automatically import AI-generated reference images as <code>uploadImage</code> nodes on Canvas</>
                        ) : (
                          <>Tự động nhập ảnh tham chiếu AI sinh ra thành node <code>uploadImage</code> trên Canvas</>
                        )}
                      </span>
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
                    {t('Kiểm tra kết nối AI Gateway', 'Test AI Gateway connection')}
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
                      {t(
                        'Cho phép agent ngoài điều khiển trực tiếp FlowGraph Studio qua giao thức MCP (44 công cụ Studio + trạng thái Bridge). Khi bật chế độ MCP trên thanh AI Director, Chat AI sẽ tự khóa để tránh xung đột.',
                        'Allows external agents to control FlowGraph Studio directly over MCP (44 Studio tools + Bridge status). When MCP mode is enabled on the AI Director bar, built-in AI Chat locks automatically to prevent conflicts.',
                      )}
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
                      {lang === 'en' ? (
                        <>Default local URL is <code>ws://127.0.0.1:3846/fge-mcp</code>. For a TLS-enabled VPS/domain, use <code>wss://...</code>.</>
                      ) : (
                        <>Mặc định local là <code>ws://127.0.0.1:3846/fge-mcp</code>. Nếu nối qua VPS/domain có TLS, dùng <code>wss://...</code>.</>
                      )}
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
                          <strong>
                            {t(
                              'Bật xác thực Bearer Token cho MCP Server / Studio Bridge',
                              'Enable Bearer Token authentication for MCP Server / Studio Bridge',
                            )}
                          </strong>
                          <span className="input-hint" style={{ display: 'block', lineHeight: 1.45 }}>
                            {lang === 'en' ? (
                              <>When enabled, the WebSocket Studio Bridge and HTTP <code>/mcp</code> endpoint require the matching token below (matches <code>MCP_AUTH_ENABLED=true</code>).</>
                            ) : (
                              <>Khi bật, WebSocket Studio Bridge và endpoint HTTP <code>/mcp</code> yêu cầu trùng Token bên dưới (khớp <code>MCP_AUTH_ENABLED=true</code>).</>
                            )}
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
                            language: lang,
                            mcpAuthToken: nextToken,
                            ...(shouldAutoEnable ? { mcpAuthEnabled: true } : {}),
                          };
                          setForm(updated);
                          saveSettings(updated);
                          onSave(updated);
                        }}
                        placeholder={
                          form.mcpAuthEnabled
                            ? t('Nhập hoặc tạo ngẫu nhiên Token bảo mật…', 'Enter or generate a secure Token…')
                            : t('Tùy chọn khi tắt xác thực local', 'Optional when local auth is off')
                        }
                        aria-label="MCP Auth Token"
                        autoComplete="off"
                      />
                      <button
                        type="button"
                        className="settings-secret-toggle"
                        aria-label={showMcpToken ? t('Ẩn MCP Token', 'Hide MCP Token') : t('Hiện MCP Token', 'Show MCP Token')}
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
                            language: lang,
                            mcpAuthToken: generated,
                            mcpAuthEnabled: true,
                          };
                          setForm(updated);
                          saveSettings(updated);
                          onSave(updated);
                        }}
                      >
                        <KeyRound size={14} aria-hidden="true" />
                        {t('Tạo Token ngẫu nhiên', 'Generate random Token')}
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
                        {copiedMcpToken ? t('Đã sao chép Token', 'Token copied') : t('Sao chép Token', 'Copy Token')}
                      </button>
                    </div>
                    <span className="input-hint" style={{ lineHeight: 1.45, marginTop: 2 }}>
                      {lang === 'en' ? (
                        <>Tokens are stored separately in <code>chrome.storage.local</code> and are never written to <code>localStorage</code> or chat logs.</>
                      ) : (
                        <>Token được lưu riêng trong <code>chrome.storage.local</code> và không bao giờ ghi ra <code>localStorage</code> hoặc log khung chat.</>
                      )}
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
                    <h3 className="section-heading">
                      {t('Hồ sơ AI Director (SOUL · IDENTITY · USER)', 'AI Director Profile (SOUL · IDENTITY · USER)')}
                    </h3>
                    <p className="section-tip" style={{ marginTop: 4 }}>
                      {t(
                        'Tùy chỉnh tính cách, cách xưng hô, độ chi tiết phản hồi và gu sáng tạo video cho riêng dự án. Mọi thay đổi được áp dụng ngay trong phiên hiện tại mà không cần tải lại trang.',
                        'Customize personality, addressing style, response depth, and creative taste for your projects. All changes apply immediately in the current session without reloading.',
                      )}
                    </p>
                  </div>
                  {anyProfileCustomized && (
                    <button
                      type="button"
                      className="fg-btn director-profile-reset-all-btn"
                      onClick={handleResetAllProfileDocs}
                      title={t(
                        'Khôi phục cả 3 file về mặc định của FlowGraph Studio',
                        'Restore all 3 files to FlowGraph Studio defaults',
                      )}
                    >
                      <RotateCcw size={13} aria-hidden="true" />
                      <span>{t('Khôi phục cả 3', 'Reset all 3')}</span>
                    </button>
                  )}
                </div>

                <div
                  className="director-profile-tabs"
                  role="tablist"
                  aria-label={t('Tệp cấu hình AI Director', 'AI Director profile files')}
                >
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
                          {customized ? t('Tùy chỉnh', 'Custom') : t('Mặc định', 'Default')}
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
                      <span className="director-profile-file-desc"> — {profileShortDesc}</span>
                    </div>
                    <button
                      type="button"
                      className="fg-btn director-profile-reset-btn"
                      disabled={!isDirectorProfileDocCustomized(directorProfile, activeProfileMeta.key)}
                      onClick={() => handleResetProfileDoc(activeProfileMeta.key)}
                    >
                      <RotateCcw size={12} aria-hidden="true" />
                      <span>{t('Khôi phục mặc định', 'Reset to default')}</span>
                    </button>
                  </div>

                  <p className="input-hint" style={{ margin: 0, lineHeight: 1.45 }}>
                    {profileGuidance}
                  </p>

                  <textarea
                    id={`settings-director-${activeProfileMeta.key}`}
                    className="form-input director-profile-editor"
                    aria-label={t('Nội dung {filename}', '{filename} content', { filename: activeProfileMeta.filename })}
                    value={directorProfile[activeProfileMeta.key]}
                    maxLength={MAX_DIRECTOR_PROFILE_DOC_CHARS}
                    rows={12}
                    spellCheck={false}
                    onChange={(e) => updateDirectorProfileDoc(activeProfileMeta.key, e.target.value)}
                  />

                  <div className="director-profile-meta-row">
                    <span className="input-hint">
                      {t(
                        'Áp dụng trực tiếp ở lượt nhắn kế tiếp · Các quy tắc an toàn & cổng duyệt render luôn được bảo vệ.',
                        'Applies immediately on the next message · Safety rules and render approval gates always remain protected.',
                      )}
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
                <h3 className="section-heading">
                  {t('Tùy chỉnh Giao diện Canvas & Chủ đề (Theme)', 'Canvas Appearance, Language & Theme')}
                </h3>
                <p className="section-tip">
                  {t(
                    'Chọn FlowGraph Dark hoặc FlowGraph Light. Bố cục và thao tác giữ nguyên ở cả hai chế độ.',
                    'Choose FlowGraph Dark or FlowGraph Light, or switch interface language. Layout and controls stay consistent across modes.',
                  )}
                </p>

                <div className="form-group" style={{ minWidth: 0 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                      <span className="form-label" style={{ display: 'block', marginBottom: 2 }}>
                        {t('Ngôn ngữ giao diện', 'Interface Language')}
                      </span>
                      <span className="input-hint" style={{ lineHeight: 1.45 }}>
                        {t(
                          'Chuyển đổi trực tiếp giữa Tiếng Việt và Tiếng Anh cho toàn bộ Studio và Sidepanel.',
                          'Switch instantly between Vietnamese and English across Studio and Sidepanel.',
                        )}
                      </span>
                    </div>
                    <LanguageToggle
                      value={lang}
                      onChange={(nextLang) => update('language', nextLang)}
                      ariaLabel={t('Ngôn ngữ giao diện', 'Interface language')}
                    />
                  </div>
                </div>

                <div className="form-group" style={{ minWidth: 0 }}>
                  <label className="form-label">{t('Chủ đề giao diện (Theme)', 'Appearance Theme')}</label>
                  <div className="theme-selector-grid theme-selector-grid-2">
                    {themeOptions.map((th) => (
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
                    <label className="form-label" htmlFor="settings-edge-type">
                      {t('Kiểu đường nối dây (Edge Style)', 'Edge Style')}
                    </label>
                    <select
                      id="settings-edge-type"
                      className="form-select"
                      style={{ minWidth: 0, maxWidth: '100%' }}
                      value={form.edgeType}
                      onChange={(e) => update('edgeType', e.target.value as FlowGraphSettings['edgeType'])}
                    >
                      <option value="bezier">{t('Cubic Bezier (Đường cong mềm mại)', 'Cubic Bezier (Smooth curve)')}</option>
                      <option value="step">{t('Step Curve (Đường vuông góc né node)', 'Step Curve (Right-angle routing)')}</option>
                      <option value="straight">{t('Straight Line (Đường thẳng trực tiếp)', 'Straight Line (Direct path)')}</option>
                    </select>
                  </div>

                  <div className="form-group flex-1" style={{ minWidth: 180 }}>
                    <label className="form-label" htmlFor="settings-grid-size">
                      {t('Kích thước bước lưới (Grid Size)', 'Grid Size')}
                    </label>
                    <select
                      id="settings-grid-size"
                      className="form-select"
                      style={{ minWidth: 0, maxWidth: '100%', fontVariantNumeric: 'tabular-nums' }}
                      value={form.gridSize}
                      onChange={(e) => update('gridSize', Number(e.target.value))}
                    >
                      <option value={15}>{t('15px (Mịn)', '15px (Fine)')}</option>
                      <option value={20}>{t('20px (Tiêu chuẩn)', '20px (Standard)')}</option>
                      <option value={30}>{t('30px (Rộng)', '30px (Wide)')}</option>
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
                    <span>
                      {t(
                        'Hít theo lưới (Snap to Grid) khi kéo thả node trên Canvas',
                        'Snap to Grid when dragging nodes on Canvas',
                      )}
                    </span>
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
                    <span>
                      {t(
                        'Tự động lưu trạng thái Canvas vào bộ nhớ trình duyệt',
                        'Automatically save Canvas state to browser storage',
                      )}
                    </span>
                  </label>
                </div>
              </div>
            )}

            {/* 4. TAB RUNTIME & DEBUG */}
            {activeTab === 'runtime' && (
              <div className="settings-section" style={{ minWidth: 0 }}>
                <h3 className="section-heading">
                  {t('Quản trị Hệ thống, Bộ nhớ đệm & Bắt lỗi', 'System, Storage & Diagnostics')}
                </h3>
                <label className="checkbox-label" style={{ alignItems: 'flex-start', lineHeight: 1.45 }}>
                  <input type="checkbox" style={{ flexShrink: 0, marginTop: 2 }} checked={form.pauseAfterImageStage === true}
                    onChange={(e) => update('pauseAfterImageStage', e.target.checked)} />
                  <span>
                    {t(
                      'Dừng sau bước tạo ảnh (Stage 1) để duyệt tạo hình Anchor trước khi tạo video',
                      'Pause after image generation (Stage 1) to review Anchor visuals before generating video',
                    )}
                  </span>
                </label>
                <label className="checkbox-label" style={{ alignItems: 'flex-start', lineHeight: 1.45 }}>
                  <input type="checkbox" style={{ flexShrink: 0, marginTop: 2 }} checked={form.directorFullAutopilot === true}
                    onChange={(e) => update('directorFullAutopilot', e.target.checked)} />
                  <span>
                    {t(
                      'AI Director Full Autopilot (mở toàn bộ {count} công cụ, tự duyệt thay thế canvas và tự chạy render tạo video)',
                      'AI Director Full Autopilot (unlocks all {count} tools, auto-approves canvas replacements, and runs video rendering automatically)',
                      { count: DIRECTOR_TOOL_COUNT },
                    )}
                  </span>
                </label>
                <p className="section-tip">
                  {t(
                    'Theo dõi dung lượng, xóa cache và bật nhật ký chi tiết chuỗi workflow.',
                    'Monitor storage usage, clear cache, and enable detailed workflow run logs.',
                  )}
                </p>

                <div className="system-status-box">
                  <div className="status-row" style={{ minWidth: 0, flexWrap: 'wrap' }}>
                    <span>{t('Trạng thái bộ nhớ tạm:', 'Local storage status:')}</span>
                    <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{cacheSize}</strong>
                  </div>
                  {!clearCacheConfirm ? (
                    <button
                      type="button"
                      className="fg-btn fg-btn-danger-outline"
                      onClick={() => { setClearCacheConfirm(true); setCacheMessageState(null); }}
                    >
                      <Trash2 size={14} aria-hidden="true" /> {t('Xóa lịch sử chạy', 'Clear run history')}
                    </button>
                  ) : (
                    <div className="settings-confirm-row" role="alert" style={{ flexWrap: 'wrap' }}>
                      <span>{t('Xóa toàn bộ lịch sử chạy đã lưu trên máy?', 'Delete all locally saved run history?')}</span>
                      <button type="button" className="fg-btn" onClick={() => setClearCacheConfirm(false)}>
                        {t('Hủy', 'Cancel')}
                      </button>
                      <button type="button" className="fg-btn fg-btn-danger" onClick={handleClearCache}>
                        {t('Xóa', 'Delete')}
                      </button>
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
                    <span>
                      {t(
                        'Lưu lịch sử chạy workflow trên thiết bị (không lưu URL xác thực hoặc khóa API)',
                        'Save workflow run history on this device (never stores auth URLs or API keys)',
                      )}
                    </span>
                  </label>
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="settings-save-footer" role="status">
          {saveError
            ? <span style={{ color: 'var(--danger, #ef4444)' }}>{saveError}</span>
            : <><Check size={14} aria-hidden="true" /> {t('Thay đổi được lưu tự động.', 'Changes are saved automatically.')}</>}
        </div>
      </div>
    </div>
  );
}
