import type { McpServerConfig } from '../config.js';
import {
  BridgeInvocationError,
  type BridgeLogRecord,
  type BridgeStatusSnapshot,
  type StudioBridgeBackend,
} from './studioBridgeTypes.js';

interface RelayErrorPayload {
  ok?: boolean;
  errorCode?: string;
  message?: string;
  hint?: string;
}

export class StudioBridgeRelayClient implements StudioBridgeBackend {
  private readonly baseUrl: string;
  private readonly authEnabled: boolean;
  private readonly authToken: string;
  private readonly timeoutMs: number;

  constructor(config: McpServerConfig) {
    const configured = config.bridgeUrl.trim();
    if (configured) {
      this.baseUrl = configured
        .replace(/^ws:/i, 'http:')
        .replace(/^wss:/i, 'https:')
        .replace(/\/(?:fge-mcp|studio-bridge)\/?$/i, '')
        .replace(/\/$/, '');
    } else {
      this.baseUrl = `http://${config.httpHost}:${config.httpPort}`;
    }
    this.authEnabled = config.authEnabled;
    this.authToken = config.authToken;
    this.timeoutMs = config.requestTimeoutMs;
  }

  public async getStatus(): Promise<BridgeStatusSnapshot> {
    try {
      const data = await this.requestJson<BridgeStatusSnapshot>('/internal/status', { method: 'GET' });
      return {
        ...data,
        serverMode: 'relay',
      };
    } catch (error) {
      if (error instanceof BridgeInvocationError) {
        return {
          bridgeConnected: false,
          serverMode: 'relay',
          bridgeUrl: this.baseUrl,
          authEnabled: this.authEnabled,
          controlMode: 'unknown',
          projectId: null,
          nodeCount: 0,
          edgeCount: 0,
          runStatus: 'unreachable',
          toolCount: 44,
        };
      }
      throw error;
    }
  }

  public async getRecentLogs(): Promise<BridgeLogRecord[]> {
    const data = await this.requestJson<{ logs?: BridgeLogRecord[] }>('/internal/logs', { method: 'GET' });
    return Array.isArray(data.logs) ? data.logs : [];
  }

  public async invokeTool(
    toolName: string,
    args: Record<string, unknown>,
    clientName = 'mcp-stdio-relay',
  ): Promise<unknown> {
    const data = await this.requestJson<{ ok: boolean; result: unknown }>('/internal/invoke', {
      method: 'POST',
      body: JSON.stringify({ toolName, args, clientName }),
    });
    return data.result;
  }

  public async readResource(
    uri: string,
    clientName = 'mcp-stdio-relay',
  ): Promise<{ mimeType: string; text: string }> {
    const data = await this.requestJson<{ ok: boolean; mimeType: string; text: string }>('/internal/resource', {
      method: 'POST',
      body: JSON.stringify({ uri, clientName }),
    });
    return {
      mimeType: data.mimeType || 'application/json',
      text: data.text ?? '',
    };
  }

  public async close(): Promise<void> {
    // Stateless HTTP relay requires no persistent socket teardown.
  }

  private async requestJson<T>(path: string, init: RequestInit): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.authEnabled && this.authToken.trim()) {
      headers.Authorization = `Bearer ${this.authToken.trim()}`;
    }

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
      });
      const text = await response.text();
      let parsed: unknown = {};
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          throw new BridgeInvocationError('RELAY_INVALID_RESPONSE', `Bridge relay returned non-JSON status ${response.status}.`);
        }
      }

      if (!response.ok) {
        const err = (parsed && typeof parsed === 'object' ? parsed : {}) as RelayErrorPayload;
        throw new BridgeInvocationError(
          err.errorCode || `RELAY_HTTP_${response.status}`,
          err.message || `Bridge relay failed with HTTP ${response.status}.`,
          err.hint,
        );
      }

      return parsed as T;
    } catch (error) {
      if (error instanceof BridgeInvocationError) throw error;
      if (error instanceof Error && error.name === 'AbortError') {
        throw new BridgeInvocationError(
          'RELAY_TIMEOUT',
          `Bridge relay request timed out after ${this.timeoutMs}ms.`,
        );
      }
      throw new BridgeInvocationError(
        'RELAY_UNREACHABLE',
        error instanceof Error ? error.message : 'Unable to reach primary FlowGraph MCP Studio Bridge.',
        `Ensure a FlowGraph MCP HTTP bridge is running at ${this.baseUrl} or free port ${this.baseUrl} so stdio can host the bridge directly.`,
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
