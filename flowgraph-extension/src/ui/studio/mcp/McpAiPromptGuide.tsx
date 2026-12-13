import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Sparkles, Lock, ShieldOff } from 'lucide-react';
import { DEFAULT_MCP_BRIDGE_URL } from './mcpBridgeProtocol';
import { t as translate, useLanguage } from '../../i18n';

export interface DerivedMcpEndpoints {
  wsUrl: string;
  httpMcpUrl: string;
  host: string;
  port: string;
}

export function deriveMcpEndpoints(rawBridgeUrl?: string): DerivedMcpEndpoints {
  const clean = (rawBridgeUrl || '').trim() || DEFAULT_MCP_BRIDGE_URL;
  try {
    const parsed = new URL(clean);
    const isSecure = parsed.protocol === 'wss:';
    const httpProtocol = isSecure ? 'https:' : 'http:';
    const defaultPort = parsed.port || (isSecure ? '443' : '3846');
    const hostHeader = parsed.host || `${parsed.hostname || '127.0.0.1'}:${defaultPort}`;
    return {
      wsUrl: clean,
      httpMcpUrl: `${httpProtocol}//${hostHeader}/mcp`,
      host: parsed.hostname || '127.0.0.1',
      port: defaultPort,
    };
  } catch {
    return {
      wsUrl: DEFAULT_MCP_BRIDGE_URL,
      httpMcpUrl: 'http://127.0.0.1:3846/mcp',
      host: '127.0.0.1',
      port: '3846',
    };
  }
}

export function buildMcpJsonSnippet(opts: {
  authEnabled: boolean;
  tokenValue: string;
  bridgeUrl?: string;
}): string {
  const { httpMcpUrl, host, port } = deriveMcpEndpoints(opts.bridgeUrl);

  if (!opts.authEnabled) {
    return JSON.stringify(
      {
        'stdio (Claude Desktop / Cursor / Antigravity local)': {
          mcpServers: {
            'flowgraph-studio': {
              command: 'node',
              args: [
                'e:/Flow_veo/flowgraph-extension/mcp-server/dist/index.js',
                '--transport',
                'stdio',
              ],
              env: {
                MCP_HTTP_HOST: host,
                MCP_HTTP_PORT: port,
                MCP_AUTH_ENABLED: 'false',
                MCP_AUTH_TOKEN: '',
              },
            },
          },
        },
        [translate('streamable-http (không xác thực)', 'streamable-http (no auth)')]: {
          mcpServers: {
            'flowgraph-studio-http': {
              url: httpMcpUrl,
            },
          },
        },
      },
      null,
      2,
    );
  }

  return JSON.stringify(
    {
      [translate(
        'stdio (Claude Desktop / Cursor / Antigravity có Token)',
        'stdio (Claude Desktop / Cursor / Antigravity with Token)',
      )]: {
        mcpServers: {
          'flowgraph-studio': {
            command: 'node',
            args: [
              'e:/Flow_veo/flowgraph-extension/mcp-server/dist/index.js',
              '--transport',
              'stdio',
            ],
            env: {
              MCP_HTTP_HOST: host,
              MCP_HTTP_PORT: port,
              MCP_AUTH_ENABLED: 'true',
              MCP_AUTH_TOKEN: opts.tokenValue,
            },
          },
        },
      },
      [translate('streamable-http (có Bearer Token)', 'streamable-http (with Bearer Token)')]: {
        mcpServers: {
          'flowgraph-studio-remote': {
            url: httpMcpUrl,
            headers: {
              Authorization: `Bearer ${opts.tokenValue}`,
            },
          },
        },
      },
    },
    null,
    2,
  );
}

export function buildMcpAiConnectionPrompt(opts: {
  authEnabled: boolean;
  tokenValue: string;
  bridgeUrl?: string;
}): string {
  const { wsUrl, httpMcpUrl, host, port } = deriveMcpEndpoints(opts.bridgeUrl);
  const jsonConfig = buildMcpJsonSnippet(opts);

  if (!opts.authEnabled) {
    return [
      translate(
        'Hãy kết nối và điều khiển FlowGraph Studio qua MCP Server ở chế độ KHÔNG BẬT XÁC THỰC (local):',
        'Connect and control FlowGraph Studio via the MCP Server in UNAUTHENTICATED (local) mode:',
      ),
      '',
      translate('1. Trên FlowGraph Studio (Chrome):', '1. In FlowGraph Studio (Chrome):'),
      translate('   - URL Studio Bridge: {wsUrl}', '   - Studio Bridge URL: {wsUrl}', { wsUrl }),
      translate(
        '   - Đã TẮT checkbox xác thực Bearer Token (`MCP_AUTH_ENABLED=false`).',
        '   - Bearer Token authentication checkbox is OFF (`MCP_AUTH_ENABLED=false`).',
      ),
      translate(
        '   - Trên thanh AI Director, chuyển nút gạt sang tab [MCP] để mở cầu nối WebSocket (Chat AI tự khóa).',
        '   - In the AI Director bar, switch the toggle to the [MCP] tab to open the WebSocket bridge (AI Chat pauses automatically).',
      ),
      '',
      translate(
        '2. Cấu hình MCP client (chọn 1 trong 2 transport):',
        '2. Configure your MCP client (choose 1 of 2 transports):',
      ),
      translate(
        '   - Local stdio: chạy `node e:/Flow_veo/flowgraph-extension/mcp-server/dist/index.js --transport stdio` với `MCP_AUTH_ENABLED=false`.',
        '   - Local stdio: run `node e:/Flow_veo/flowgraph-extension/mcp-server/dist/index.js --transport stdio` with `MCP_AUTH_ENABLED=false`.',
      ),
      translate(
        '   - Streamable HTTP: chạy `npm --prefix e:/Flow_veo/flowgraph-extension/mcp-server run start:http` rồi kết nối URL `{httpMcpUrl}` (Host: {host}, Port: {port}, không cần header Authorization).',
        '   - Streamable HTTP: run `npm --prefix e:/Flow_veo/flowgraph-extension/mcp-server run start:http` and connect to `{httpMcpUrl}` (Host: {host}, Port: {port}, no Authorization header required).',
        { httpMcpUrl, host, port },
      ),
      '',
      jsonConfig,
      '',
      translate(
        '3. Sau khi kết nối, gọi tool `get_studio_connection_status` trước để xác nhận `bridgeConnected: true` và `controlMode: "mcp"`, sau đó mới gọi các công cụ tạo/sửa workflow hoặc QC trên FlowGraph.',
        '3. Once connected, call `get_studio_connection_status` first to verify `bridgeConnected: true` and `controlMode: "mcp"`, then invoke workflow editing or QC tools on FlowGraph.',
      ),
    ].join('\n');
  }

  return [
    translate(
      'Hãy kết nối và điều khiển FlowGraph Studio qua MCP Server ở chế độ CÓ XÁC THỰC BEARER TOKEN:',
      'Connect and control FlowGraph Studio via the MCP Server in BEARER TOKEN AUTHENTICATED mode:',
    ),
    '',
    translate('1. Trên FlowGraph Studio (Chrome):', '1. In FlowGraph Studio (Chrome):'),
    translate('   - URL Studio Bridge: {wsUrl}', '   - Studio Bridge URL: {wsUrl}', { wsUrl }),
    translate(
      '   - Đã BẬT xác thực Bearer Token (`MCP_AUTH_ENABLED=true`).',
      '   - Bearer Token authentication is ON (`MCP_AUTH_ENABLED=true`).',
    ),
    translate(
      '   - Token dùng cho cả Studio Bridge và MCP Server: {tokenValue}',
      '   - Token shared by Studio Bridge and MCP Server: {tokenValue}',
      { tokenValue: opts.tokenValue },
    ),
    translate(
      '   - Trên thanh AI Director, chuyển nút gạt sang tab [MCP] để xác thực và kết nối WebSocket.',
      '   - In the AI Director bar, switch the toggle to the [MCP] tab to authenticate and connect WebSocket.',
    ),
    '',
    translate(
      '2. Cấu hình MCP client (bắt buộc truyền đúng Token):',
      '2. Configure your MCP client (must pass the matching Token):',
    ),
    translate(
      '   - Local stdio: chạy `node e:/Flow_veo/flowgraph-extension/mcp-server/dist/index.js --transport stdio` với `MCP_AUTH_ENABLED=true` và `MCP_AUTH_TOKEN={tokenValue}`.',
      '   - Local stdio: run `node e:/Flow_veo/flowgraph-extension/mcp-server/dist/index.js --transport stdio` with `MCP_AUTH_ENABLED=true` and `MCP_AUTH_TOKEN={tokenValue}`.',
      { tokenValue: opts.tokenValue },
    ),
    translate(
      '   - Streamable HTTP / Remote VPS: kết nối `{httpMcpUrl}` (Host: {host}, Port: {port}) kèm header HTTP `Authorization: Bearer {tokenValue}`.',
      '   - Streamable HTTP / Remote VPS: connect to `{httpMcpUrl}` (Host: {host}, Port: {port}) with HTTP header `Authorization: Bearer {tokenValue}`.',
      { httpMcpUrl, host, port, tokenValue: opts.tokenValue },
    ),
    '',
    jsonConfig,
    '',
    translate(
      '3. Lưu ý bảo mật: không in lại Token ra phản hồi hoặc log. Gọi `get_studio_connection_status` đầu tiên để kiểm tra `bridgeConnected: true` và `controlMode: "mcp"` trước khi thao tác canvas.',
      '3. Security note: never echo the Token in replies or logs. Call `get_studio_connection_status` first to confirm `bridgeConnected: true` and `controlMode: "mcp"` before mutating the canvas.',
    ),
  ].join('\n');
}

interface McpAiPromptGuideProps {
  bridgeUrl: string;
  authEnabled: boolean;
  authToken: string;
  showToken: boolean;
}

export const McpAiPromptGuide: React.FC<McpAiPromptGuideProps> = ({
  bridgeUrl,
  authEnabled,
  authToken,
  showToken,
}) => {
  const { t } = useLanguage();
  const [tabState, setTabState] = useState<{ authSync: boolean; tab: 'unauth' | 'auth' }>({
    authSync: authEnabled,
    tab: authEnabled ? 'auth' : 'unauth',
  });
  const activeTab: 'unauth' | 'auth' =
    tabState.authSync === authEnabled ? tabState.tab : authEnabled ? 'auth' : 'unauth';

  const [copiedKind, setCopiedKind] = useState<'prompt' | 'json' | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const trimmedToken = authToken.trim();
  const maskedTokenForPreview = trimmedToken
    ? showToken
      ? trimmedToken
      : t('<MCP_AUTH_TOKEN_ĐÃ_ẨN>', '<MCP_AUTH_TOKEN_HIDDEN>')
    : t('<CHƯA_TẠO_MCP_AUTH_TOKEN>', '<MCP_AUTH_TOKEN_NOT_SET>');
  const clipboardTokenValue = trimmedToken || t('<DÁN_MCP_AUTH_TOKEN_VÀO_ĐÂY>', '<PASTE_MCP_AUTH_TOKEN_HERE>');

  const isAuthTab = activeTab === 'auth';
  const previewText = buildMcpAiConnectionPrompt({
    authEnabled: isAuthTab,
    tokenValue: maskedTokenForPreview,
    bridgeUrl,
  });

  const handleCopy = async (kind: 'prompt' | 'json') => {
    const text =
      kind === 'prompt'
        ? buildMcpAiConnectionPrompt({
            authEnabled: isAuthTab,
            tokenValue: clipboardTokenValue,
            bridgeUrl,
          })
        : buildMcpJsonSnippet({
            authEnabled: isAuthTab,
            tokenValue: clipboardTokenValue,
            bridgeUrl,
          });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKind(kind);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedKind(null), 2000);
    } catch {
      setCopiedKind(null);
    }
  };

  return (
    <div className="mcp-ai-guide-card">
      <div className="mcp-ai-guide-top">
        <div className="mcp-ai-guide-title-row">
          <Sparkles size={14} aria-hidden="true" />
          <strong>{t('Prompt hướng dẫn AI kết nối MCP', 'AI Prompt Guide for MCP Connection')}</strong>
        </div>
        <div
          className="mcp-ai-guide-tabs"
          role="tablist"
          aria-label={t('Chọn kịch bản prompt hướng dẫn AI kết nối MCP', 'Select MCP AI connection prompt scenario')}
        >
          <button
            type="button"
            role="tab"
            aria-selected={!isAuthTab}
            className={`mcp-ai-guide-tab ${!isAuthTab ? 'is-active' : ''}`}
            onClick={() => setTabState({ authSync: authEnabled, tab: 'unauth' })}
          >
            <ShieldOff size={12} aria-hidden="true" />
            <span>{t('Không bật xác thực', 'Without auth')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isAuthTab}
            className={`mcp-ai-guide-tab ${isAuthTab ? 'is-active' : ''}`}
            onClick={() => setTabState({ authSync: authEnabled, tab: 'auth' })}
          >
            <Lock size={12} aria-hidden="true" />
            <span>{t('Khi bật xác thực', 'With auth')}</span>
          </button>
        </div>
      </div>

      <p className="input-hint mcp-ai-guide-desc">
        {isAuthTab
          ? t(
            'Dán prompt dưới cho AI (Antigravity / Claude / Cursor) khi bật MCP_AUTH_ENABLED=true. Token thực được giữ ẩn trên màn hình khi nút mắt đang tắt, và tự điền khi bấm Sao chép.',
            'Paste the prompt below into your AI client (Antigravity / Claude / Cursor) when MCP_AUTH_ENABLED=true. The real token stays hidden on screen while the eye toggle is off and is filled automatically on Copy.',
          )
          : t(
            'Dán prompt dưới cho AI (Antigravity / Claude / Cursor) để kết nối nhanh ở chế độ local không yêu cầu Bearer Token.',
            'Paste the prompt below into your AI client (Antigravity / Claude / Cursor) for quick local connection without a Bearer Token.',
          )}
      </p>

      <pre className="mcp-ai-guide-pre" aria-label={t('Nội dung prompt hướng dẫn AI kết nối MCP', 'MCP AI connection prompt content')}>
        {previewText}
      </pre>

      <div className="mcp-ai-guide-actions">
        <button
          type="button"
          className="fg-btn fg-btn-secondary"
          onClick={() => void handleCopy('prompt')}
        >
          {copiedKind === 'prompt' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          <span>{copiedKind === 'prompt' ? t('Đã sao chép Prompt', 'Copied Prompt') : t('Sao chép Prompt cho AI', 'Copy AI Prompt')}</span>
        </button>
        <button
          type="button"
          className="fg-btn fg-btn-secondary"
          onClick={() => void handleCopy('json')}
        >
          {copiedKind === 'json' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          <span>{copiedKind === 'json' ? t('Đã sao chép JSON', 'Copied JSON') : t('Sao chép JSON mcpServers', 'Copy mcpServers JSON')}</span>
        </button>
      </div>
    </div>
  );
};
