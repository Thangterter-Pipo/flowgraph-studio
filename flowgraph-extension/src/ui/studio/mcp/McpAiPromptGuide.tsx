import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Sparkles, Lock, ShieldOff } from 'lucide-react';
import { DEFAULT_MCP_BRIDGE_URL } from './mcpBridgeProtocol';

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
        'streamable-http (không xác thực)': {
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
      'stdio (Claude Desktop / Cursor / Antigravity có Token)': {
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
      'streamable-http (có Bearer Token)': {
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
      'Hãy kết nối và điều khiển FlowGraph Studio qua MCP Server ở chế độ KHÔNG BẬT XÁC THỰC (local):',
      '',
      '1. Trên FlowGraph Studio (Chrome):',
      `   - URL Studio Bridge: ${wsUrl}`,
      '   - Đã TẮT checkbox xác thực Bearer Token (`MCP_AUTH_ENABLED=false`).',
      '   - Trên thanh AI Director, chuyển nút gạt sang tab [MCP] để mở cầu nối WebSocket (Chat AI tự khóa).',
      '',
      '2. Cấu hình MCP client (chọn 1 trong 2 transport):',
      `   - Local stdio: chạy \`node e:/Flow_veo/flowgraph-extension/mcp-server/dist/index.js --transport stdio\` với \`MCP_AUTH_ENABLED=false\`.`,
      `   - Streamable HTTP: chạy \`npm --prefix e:/Flow_veo/flowgraph-extension/mcp-server run start:http\` rồi kết nối URL \`${httpMcpUrl}\` (Host: ${host}, Port: ${port}, không cần header Authorization).`,
      '',
      jsonConfig,
      '',
      '3. Sau khi kết nối, gọi tool `get_studio_connection_status` trước để xác nhận `bridgeConnected: true` và `controlMode: "mcp"`, sau đó mới gọi các công cụ tạo/sửa workflow hoặc QC trên FlowGraph.',
    ].join('\n');
  }

  return [
    'Hãy kết nối và điều khiển FlowGraph Studio qua MCP Server ở chế độ CÓ XÁC THỰC BEARER TOKEN:',
    '',
    '1. Trên FlowGraph Studio (Chrome):',
    `   - URL Studio Bridge: ${wsUrl}`,
    '   - Đã BẬT xác thực Bearer Token (`MCP_AUTH_ENABLED=true`).',
    `   - Token dùng cho cả Studio Bridge và MCP Server: ${opts.tokenValue}`,
    '   - Trên thanh AI Director, chuyển nút gạt sang tab [MCP] để xác thực và kết nối WebSocket.',
    '',
    '2. Cấu hình MCP client (bắt buộc truyền đúng Token):',
    `   - Local stdio: chạy \`node e:/Flow_veo/flowgraph-extension/mcp-server/dist/index.js --transport stdio\` với \`MCP_AUTH_ENABLED=true\` và \`MCP_AUTH_TOKEN=${opts.tokenValue}\`.`,
    `   - Streamable HTTP / Remote VPS: kết nối \`${httpMcpUrl}\` (Host: ${host}, Port: ${port}) kèm header HTTP \`Authorization: Bearer ${opts.tokenValue}\`.`,
    '',
    jsonConfig,
    '',
    '3. Lưu ý bảo mật: không in lại Token ra phản hồi hoặc log. Gọi `get_studio_connection_status` đầu tiên để kiểm tra `bridgeConnected: true` và `controlMode: "mcp"` trước khi thao tác canvas.',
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
      : '<MCP_AUTH_TOKEN_ĐÃ_ẨN>'
    : '<CHƯA_TẠO_MCP_AUTH_TOKEN>';
  const clipboardTokenValue = trimmedToken || '<DÁN_MCP_AUTH_TOKEN_VÀO_ĐÂY>';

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
          <strong>Prompt hướng dẫn AI kết nối MCP</strong>
        </div>
        <div
          className="mcp-ai-guide-tabs"
          role="tablist"
          aria-label="Chọn kịch bản prompt hướng dẫn AI kết nối MCP"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!isAuthTab}
            className={`mcp-ai-guide-tab ${!isAuthTab ? 'is-active' : ''}`}
            onClick={() => setTabState({ authSync: authEnabled, tab: 'unauth' })}
          >
            <ShieldOff size={12} aria-hidden="true" />
            <span>Không bật xác thực</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isAuthTab}
            className={`mcp-ai-guide-tab ${isAuthTab ? 'is-active' : ''}`}
            onClick={() => setTabState({ authSync: authEnabled, tab: 'auth' })}
          >
            <Lock size={12} aria-hidden="true" />
            <span>Khi bật xác thực</span>
          </button>
        </div>
      </div>

      <p className="input-hint mcp-ai-guide-desc">
        {isAuthTab
          ? 'Dán prompt dưới cho AI (Antigravity / Claude / Cursor) khi bật MCP_AUTH_ENABLED=true. Token thực được giữ ẩn trên màn hình khi nút mắt đang tắt, và tự điền khi bấm Sao chép.'
          : 'Dán prompt dưới cho AI (Antigravity / Claude / Cursor) để kết nối nhanh ở chế độ local không yêu cầu Bearer Token.'}
      </p>

      <pre className="mcp-ai-guide-pre" aria-label="Nội dung prompt hướng dẫn AI kết nối MCP">
        {previewText}
      </pre>

      <div className="mcp-ai-guide-actions">
        <button
          type="button"
          className="fg-btn fg-btn-secondary"
          onClick={() => void handleCopy('prompt')}
        >
          {copiedKind === 'prompt' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          <span>{copiedKind === 'prompt' ? 'Đã sao chép Prompt' : 'Sao chép Prompt cho AI'}</span>
        </button>
        <button
          type="button"
          className="fg-btn fg-btn-secondary"
          onClick={() => void handleCopy('json')}
        >
          {copiedKind === 'json' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          <span>{copiedKind === 'json' ? 'Đã sao chép JSON' : 'Sao chép JSON mcpServers'}</span>
        </button>
      </div>
    </div>
  );
};
