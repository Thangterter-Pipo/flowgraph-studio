import React from 'react';
import {
  Plug,
  Bot,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Terminal,
  ShieldAlert,
} from 'lucide-react';
import type {
  DirectorControlMode,
  McpChatLogEntry,
  McpConnectionState,
} from './mcpBridgeProtocol';

interface McpModeHeaderControlsProps {
  controlMode: DirectorControlMode;
  mcpConnectionState: McpConnectionState;
  mcpConnectionDetail?: string | null;
  onModeChange: (mode: DirectorControlMode) => void;
  onReconnect: () => void;
}

function connectionBadgeLabel(state: McpConnectionState): string {
  switch (state) {
    case 'connected':
      return 'MCP đã nối';
    case 'connecting':
      return 'Đang nối…';
    case 'auth_failed':
      return 'Sai Token';
    case 'error':
      return 'Mất kết nối';
    default:
      return 'Chờ MCP';
  }
}

export const McpModeHeaderControls: React.FC<McpModeHeaderControlsProps> = ({
  controlMode,
  mcpConnectionState,
  mcpConnectionDetail,
  onModeChange,
  onReconnect,
}) => {
  return (
    <div className="director-mode-controls">
      <div
        className="director-mode-segmented"
        role="tablist"
        aria-label="Chế độ điều khiển AI Director"
      >
        <button
          type="button"
          role="tab"
          aria-selected={controlMode === 'chat'}
          className={`director-mode-tab ${controlMode === 'chat' ? 'is-active' : ''}`}
          onClick={() => onModeChange('chat')}
          title="Sử dụng khung Chat AI trực tiếp (tự ngắt kết nối MCP để tránh xung đột)"
        >
          <Bot size={12} aria-hidden="true" />
          <span>Chat AI</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={controlMode === 'mcp'}
          className={`director-mode-tab ${controlMode === 'mcp' ? 'is-active' : ''}`}
          onClick={() => onModeChange('mcp')}
          title="Nhận lệnh qua MCP Server (tạm khóa Chat AI để tránh xung đột)"
        >
          <Plug size={12} aria-hidden="true" />
          <span>MCP</span>
        </button>
      </div>

      {controlMode === 'mcp' && (
        <div
          className={`director-mcp-conn-pill is-${mcpConnectionState}`}
          title={mcpConnectionDetail || connectionBadgeLabel(mcpConnectionState)}
          role="status"
          aria-live="polite"
        >
          <span className="director-mcp-conn-dot" aria-hidden="true" />
          <span>{connectionBadgeLabel(mcpConnectionState)}</span>
          {mcpConnectionState !== 'connected' && (
            <button
              type="button"
              className="director-mcp-reconnect-btn"
              onClick={onReconnect}
              title="Kết nối lại MCP Bridge"
              aria-label="Kết nối lại MCP Bridge"
            >
              <RefreshCw size={11} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );
};

interface McpChatLogStreamProps {
  logs: readonly McpChatLogEntry[];
  connectionState: McpConnectionState;
  connectionDetail?: string | null;
  bridgeUrl: string;
  onReconnect: () => void;
}

function formatLogTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString('vi-VN', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '--:--:--';
  }
}

function LogStatusIcon({ status }: { status: McpChatLogEntry['status'] }) {
  switch (status) {
    case 'running':
      return <Loader2 size={13} className="spin" aria-hidden="true" />;
    case 'success':
      return <CheckCircle2 size={13} aria-hidden="true" />;
    case 'error':
      return <AlertCircle size={13} aria-hidden="true" />;
    case 'approval':
      return <ShieldAlert size={13} aria-hidden="true" />;
    default:
      return <Terminal size={13} aria-hidden="true" />;
  }
}

export const McpChatLogStream: React.FC<McpChatLogStreamProps> = ({
  logs,
  connectionState,
  connectionDetail,
  bridgeUrl,
  onReconnect,
}) => {
  return (
    <div className="director-mcp-stream" aria-label="Nhật ký thực thi MCP">
      <div className={`director-mcp-mode-banner is-${connectionState}`} role="status">
        <div className="director-mcp-mode-banner-row">
          <Plug size={14} aria-hidden="true" />
          <strong>Chế độ MCP đang bật — Chat AI tạm khóa để tránh xung đột.</strong>
        </div>
        <p className="director-mcp-mode-banner-sub">
          {connectionState === 'connected'
            ? `Đang lắng nghe lệnh từ Claude Desktop / Cursor / Antigravity qua ${bridgeUrl}. Mọi bước thực thi sẽ hiển thị trực tiếp tại đây.`
            : connectionDetail || `Đang kết nối tới MCP Bridge (${bridgeUrl})…`}
        </p>
        {connectionState !== 'connected' && (
          <div className="director-mcp-mode-banner-actions">
            <button
              type="button"
              className="fg-btn fg-btn-secondary"
              onClick={onReconnect}
            >
              <RefreshCw size={12} aria-hidden="true" />
              <span>Thử kết nối lại Bridge</span>
            </button>
          </div>
        )}
      </div>

      {logs.length === 0 ? (
        <div className="director-chat-empty director-mcp-empty">
          <Terminal size={20} aria-hidden="true" />
          <strong>Chờ lệnh từ MCP Client</strong>
          <p>
            Hãy gửi yêu cầu từ Claude Desktop, Cursor hoặc Antigravity; log gọi 44 công cụ FlowGraph Studio sẽ cập nhật theo thời gian thực ở đây.
          </p>
        </div>
      ) : (
        <div className="director-mcp-log-list">
          {logs.map((entry) => (
            <article
              key={entry.id}
              className={`director-mcp-log-card is-${entry.status}`}
            >
              <div className="director-mcp-log-head">
                <span className="director-mcp-log-badge">[MCP]</span>
                <LogStatusIcon status={entry.status} />
                <code className="director-mcp-log-name">{entry.name}</code>
                {entry.clientName && (
                  <span className="director-mcp-log-client">{entry.clientName}</span>
                )}
                <span className="director-mcp-log-meta">
                  {typeof entry.durationMs === 'number' ? `${entry.durationMs}ms · ` : ''}
                  {formatLogTime(entry.timestamp)}
                </span>
              </div>
              <p className="director-mcp-log-summary">{entry.summary}</p>
              {entry.details && (
                <p className="director-mcp-log-details">{entry.details}</p>
              )}
              {(entry.toolArgsSummary || entry.toolResultSummary) && (
                <details className="director-mcp-log-io">
                  <summary>Tham số &amp; kết quả (đã ẩn dữ liệu nhạy cảm)</summary>
                  {entry.toolArgsSummary && (
                    <div className="director-mcp-log-io-row">
                      <span>Input:</span>
                      <code>{entry.toolArgsSummary}</code>
                    </div>
                  )}
                  {entry.toolResultSummary && (
                    <div className="director-mcp-log-io-row">
                      <span>Output:</span>
                      <code>{entry.toolResultSummary}</code>
                    </div>
                  )}
                </details>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
