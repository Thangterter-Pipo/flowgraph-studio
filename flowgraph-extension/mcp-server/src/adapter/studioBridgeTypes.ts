export type BridgeControlMode = 'chat' | 'mcp';

export interface BridgeStatusSnapshot {
  bridgeConnected: boolean;
  serverMode: 'standalone' | 'shared-http' | 'relay';
  bridgeUrl: string;
  authEnabled: boolean;
  controlMode: BridgeControlMode | 'unknown';
  projectId: string | null;
  projectName?: string;
  nodeCount: number;
  edgeCount: number;
  runStatus: string;
  toolCount: number;
  connectedAt?: number;
  lastActivityAt?: number;
}

export interface BridgeLogRecord {
  id: string;
  timestamp: number;
  kind: 'tool_call' | 'tool_result' | 'resource_read' | 'connection' | 'error';
  name: string;
  clientName?: string;
  status: 'running' | 'success' | 'error' | 'info';
  durationMs?: number;
  summary: string;
}

export class BridgeInvocationError extends Error {
  public readonly errorCode: string;
  public readonly hint?: string;

  constructor(errorCode: string, message: string, hint?: string) {
    super(message);
    this.name = 'BridgeInvocationError';
    this.errorCode = errorCode;
    this.hint = hint;
  }
}

export interface StudioBridgeBackend {
  getStatus(): Promise<BridgeStatusSnapshot>;
  getRecentLogs(): Promise<BridgeLogRecord[]>;
  invokeTool(
    toolName: string,
    args: Record<string, unknown>,
    clientName?: string,
  ): Promise<unknown>;
  readResource(
    uri: string,
    clientName?: string,
  ): Promise<{ mimeType: string; text: string }>;
  close(): Promise<void>;
}
