// @vitest-environment happy-dom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  DEFAULT_SETTINGS,
  THEME_SETTINGS_STORAGE_KEY,
  loadSettings,
  saveSettings,
} from '../../src/ui/studio/SettingsModal';
import { SettingsModalDialog } from '../../src/ui/studio/SettingsModalDialog';
import {
  MCP_SECRET_STORAGE_KEY,
  SECRET_STORAGE_KEY,
  getMcpAuthToken,
  hydrateSecrets,
  resetSecretsForTest,
} from '../../src/shared/secretStore';
import { CONTROL_MODE_STORAGE_KEY } from '../../src/ui/studio/mcp/mcpBridgeProtocol';
import { FloatingCopilotDock } from '../../src/ui/studio/FloatingCopilotDock';
import { node as createFlowNode, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';
import * as mediaStorage from '../../src/ui/studio/mediaStorage';

class MockWebSocket {
  public static instances: MockWebSocket[] = [];
  public static readonly CONNECTING = 0;
  public static readonly OPEN = 1;
  public static readonly CLOSING = 2;
  public static readonly CLOSED = 3;

  public readonly url: string;
  public readyState = MockWebSocket.CONNECTING;
  public sentMessages: Array<Record<string, unknown>> = [];
  public closeCalls: Array<{ code?: number; reason?: string }> = [];
  public onopen: ((ev: Event) => void) | null = null;
  public onmessage: ((ev: MessageEvent) => void) | null = null;
  public onerror: ((ev: Event) => void) | null = null;
  public onclose: ((ev: CloseEvent) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  public send(data: string): void {
    this.sentMessages.push(JSON.parse(data) as Record<string, unknown>);
  }

  public close(code?: number, reason?: string): void {
    this.readyState = MockWebSocket.CLOSED;
    this.closeCalls.push({ code, reason });
    this.onclose?.({ code: code ?? 1000, reason: reason ?? '' } as CloseEvent);
  }

  public triggerOpen(): void {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.(new Event('open'));
  }

  public triggerServerMessage(payload: Record<string, unknown>): void {
    this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent);
  }
}

function createChromeStorageStub() {
  const store: Record<string, unknown> = {};
  return {
    store,
    api: {
      local: {
        get: vi.fn(async (key: string) => (key in store ? { [key]: store[key] } : {})),
        set: vi.fn(async (patch: Record<string, unknown>) => {
          Object.assign(store, patch);
        }),
        remove: vi.fn(async (key: string) => {
          delete store[key];
        }),
      },
    },
  };
}

describe('FlowGraph Studio MCP Settings, Secret Isolation, and ChatAI/MCP Mutual Exclusion UI', () => {
  const originalWebSocket = globalThis.WebSocket;
  const originalChrome = (globalThis as { chrome?: unknown }).chrome;

  beforeEach(() => {
    MockWebSocket.instances = [];
    localStorage.clear();
    resetSecretsForTest();
    const chromeStub = createChromeStorageStub();
    (globalThis as unknown as { chrome: unknown }).chrome = {
      storage: chromeStub.api,
    };
    (globalThis as unknown as { __chromeStore?: Record<string, unknown> }).__chromeStore = chromeStub.store;
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;
  });

  afterEach(() => {
    cleanup();
    resetSecretsForTest();
    localStorage.clear();
    globalThis.WebSocket = originalWebSocket;
    (globalThis as { chrome?: unknown }).chrome = originalChrome;
    vi.restoreAllMocks();
  });

  it('stores mcpAuthToken exclusively in chrome.storage.local and strips it from localStorage', async () => {
    saveSettings({
      ...DEFAULT_SETTINGS,
      aiApiKey: 'sk-director-key',
      mcpBridgeUrl: 'ws://127.0.0.1:3846/fge-mcp',
      mcpAuthEnabled: true,
      mcpAuthToken: 'fgmcp_super_secret_token',
    });

    const rawLocal = localStorage.getItem(THEME_SETTINGS_STORAGE_KEY) ?? '';
    expect(rawLocal).not.toContain('fgmcp_super_secret_token');
    expect(rawLocal).not.toContain('mcpAuthToken');
    expect(rawLocal).not.toContain('sk-director-key');
    expect(JSON.parse(rawLocal)).toMatchObject({
      mcpAuthEnabled: true,
      mcpBridgeUrl: 'ws://127.0.0.1:3846/fge-mcp',
    });

    const chromeStore = (globalThis as unknown as { __chromeStore: Record<string, unknown> }).__chromeStore;
    expect(chromeStore[SECRET_STORAGE_KEY]).toEqual({ aiApiKey: 'sk-director-key' });
    expect(chromeStore[MCP_SECRET_STORAGE_KEY]).toEqual({ mcpAuthToken: 'fgmcp_super_secret_token' });

    resetSecretsForTest();
    expect(getMcpAuthToken()).toBe('');
    await hydrateSecrets();
    expect(getMcpAuthToken()).toBe('fgmcp_super_secret_token');
    expect(loadSettings().mcpAuthToken).toBe('fgmcp_super_secret_token');
  });

  it('migrates legacy /studio-bridge URL to /fge-mcp while preserving custom URLs', () => {
    localStorage.setItem(
      THEME_SETTINGS_STORAGE_KEY,
      JSON.stringify({ mcpBridgeUrl: 'ws://127.0.0.1:3846/studio-bridge' }),
    );
    expect(loadSettings().mcpBridgeUrl).toBe('ws://127.0.0.1:3846/fge-mcp');

    localStorage.setItem(
      THEME_SETTINGS_STORAGE_KEY,
      JSON.stringify({ mcpBridgeUrl: 'wss://mcp.example.com/custom-path' }),
    );
    expect(loadSettings().mcpBridgeUrl).toBe('wss://mcp.example.com/custom-path');
  });

  it('renders MCP configuration controls inside SettingsModalDialog and switches AI connection prompts for unauth/auth safely', () => {
    const onSave = vi.fn();
    render(
      <SettingsModalDialog
        open={true}
        settings={loadSettings()}
        onClose={vi.fn()}
        onSave={onSave}
      />,
    );

    const urlInput = screen.getByLabelText('MCP Bridge WebSocket URL') as HTMLInputElement;
    const authToggle = screen.getByLabelText(/Bật xác thực Bearer Token cho MCP Server/i) as HTMLInputElement;
    const tokenInput = screen.getByLabelText('MCP Auth Token') as HTMLInputElement;
    expect(urlInput.value).toBe('ws://127.0.0.1:3846/fge-mcp');
    expect(authToggle.checked).toBe(false);
    expect(tokenInput.type).toBe('password');

    const unauthTab = screen.getByRole('tab', { name: 'Không bật xác thực' });
    const authTab = screen.getByRole('tab', { name: 'Khi bật xác thực' });
    const guidePre = screen.getByLabelText('Nội dung prompt hướng dẫn AI kết nối MCP');
    expect(unauthTab.getAttribute('aria-selected')).toBe('true');
    expect(guidePre.textContent).toContain('KHÔNG BẬT XÁC THỰC');
    expect(guidePre.textContent).toContain('MCP_AUTH_ENABLED=false');

    expect(screen.queryByRole('button', { name: /Tạo Token ngẫu nhiên|Generate random Token/i })).toBeNull();

    const manualEnvToken = 'fgmcp_manual_env_token_1234567890abcdef';
    fireEvent.change(tokenInput, { target: { value: manualEnvToken } });
    expect(tokenInput.value).toBe(manualEnvToken);
    expect(authToggle.checked).toBe(true);
    expect(authTab.getAttribute('aria-selected')).toBe('true');
    expect(guidePre.textContent).toContain('CÓ XÁC THỰC BEARER TOKEN');
    expect(guidePre.textContent).toContain('<MCP_AUTH_TOKEN_ĐÃ_ẨN>');
    expect(guidePre.textContent).not.toContain(manualEnvToken);
    expect(localStorage.getItem(THEME_SETTINGS_STORAGE_KEY) ?? '').not.toContain(manualEnvToken);
    expect(onSave).toHaveBeenCalled();

    fireEvent.click(unauthTab);
    expect(unauthTab.getAttribute('aria-selected')).toBe('true');
    expect(guidePre.textContent).toContain('KHÔNG BẬT XÁC THỰC');
  });

  it('enforces mutual exclusion between Chat AI and MCP modes and streams sanitized MCP logs into chat frame', async () => {
    let currentNodes: FlowNode[] = [];
    const setNodes = vi.fn((updater: React.SetStateAction<FlowNode[]>) => {
      currentNodes = typeof updater === 'function' ? updater(currentNodes) : updater;
    });
    const setEdges = vi.fn();

    render(
      <FloatingCopilotDock
        nodes={currentNodes}
        edges={[]}
        setNodes={setNodes}
        setEdges={setEdges}
        activeProject={{ projectId: 'proj-mcp-ui', projectName: 'Studio MCP Demo' }}
      />,
    );

    const chatTab = screen.getByRole('tab', { name: 'Chat AI' });
    const mcpTab = screen.getByRole('tab', { name: 'MCP' });
    const textarea = screen.getByLabelText('Nhập yêu cầu cho AI Director') as HTMLTextAreaElement;
    const submitBtn = screen.getByRole('button', { name: 'Gửi yêu cầu' }) as HTMLButtonElement;

    // 1. Default Chat AI mode keeps Chat enabled and does NOT open MCP WebSocket
    expect(chatTab.getAttribute('aria-selected')).toBe('true');
    expect(textarea.disabled).toBe(false);
    expect(MockWebSocket.instances).toHaveLength(0);

    // 2. Switch to MCP mode -> locks Chat AI controls and opens WebSocket bridge
    fireEvent.click(mcpTab);
    expect(localStorage.getItem(CONTROL_MODE_STORAGE_KEY)).toBe('mcp');
    expect(mcpTab.getAttribute('aria-selected')).toBe('true');
    expect(textarea.disabled).toBe(true);
    expect(submitBtn.disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Đính kèm tệp' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Mở danh sách kỹ năng AI' })).toHaveProperty('disabled', true);

    expect(MockWebSocket.instances).toHaveLength(1);
    const socket = MockWebSocket.instances[0]!;
    await act(async () => {
      socket.triggerOpen();
    });
    expect(socket.sentMessages[0]).toMatchObject({
      type: 'bridge:hello',
      projectId: 'proj-mcp-ui',
      capabilities: { controlMode: 'mcp' },
    });

    await act(async () => {
      socket.triggerServerMessage({
        type: 'bridge:welcome',
        ok: true,
        serverVersion: '1.0.0',
        authRequired: false,
      });
    });
    expect(screen.getByText('MCP đã nối')).toBeTruthy();

    // 3. Invoke real tool through Studio runner & inspect live log inside chat stream (redacting tokens)
    await act(async () => {
      socket.triggerServerMessage({
        type: 'bridge:invoke_tool',
        requestId: 'req-ui-1',
        toolName: 'add_node',
        clientName: 'claude-desktop',
        args: {
          kind: 'prompt',
          title: 'Director MCP Note',
          config: {
            prompt: 'Created from MCP',
            authorization: 'Bearer SUPER_SECRET_SHOULD_REDACT',
          },
        },
      });
    });

    await waitFor(() => {
      const resultMsg = socket.sentMessages.find(
        (m) => m.type === 'bridge:result' && m.requestId === 'req-ui-1',
      );
      expect(resultMsg).toBeDefined();
      expect(resultMsg?.ok).toBe(true);
    });

    expect(setNodes).toHaveBeenCalled();
    expect(screen.getByText(/MCP hoàn tất: add_node/i)).toBeTruthy();
    expect(screen.getByText('claude-desktop')).toBeTruthy();
    expect(document.body.textContent).not.toContain('SUPER_SECRET_SHOULD_REDACT');

    // 4. Switch back to Chat AI -> cleanly disconnects MCP WebSocket and re-enables Chat AI
    fireEvent.click(chatTab);
    expect(localStorage.getItem(CONTROL_MODE_STORAGE_KEY)).toBe('chat');
    expect(socket.closeCalls.length).toBeGreaterThanOrEqual(1);
    expect((screen.getByLabelText('Nhập yêu cầu cho AI Director') as HTMLTextAreaElement).disabled).toBe(false);
  });

  it('keeps MCP WebSocket connected without churn when parent props/callbacks re-render and dispatches via latest callbacks', async () => {
    const initialSetNodes = vi.fn();
    const initialSetEdges = vi.fn();
    const initialBeforeMutation = vi.fn();
    const initialRunWorkflow = vi.fn();
    const initialCancelRun = vi.fn();
    const initialFitView = vi.fn();

    const { rerender } = render(
      <FloatingCopilotDock
        nodes={[]}
        edges={[]}
        setNodes={initialSetNodes}
        setEdges={initialSetEdges}
        onBeforeGraphMutation={initialBeforeMutation}
        onRunWorkflow={initialRunWorkflow}
        onCancelRun={initialCancelRun}
        onFitView={initialFitView}
        runStatus="ready"
        activeProject={{ projectId: 'proj-stable-ws', projectName: 'WS Stability' }}
      />,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'MCP' }));
    expect(MockWebSocket.instances).toHaveLength(1);
    const socket = MockWebSocket.instances[0]!;
    await act(async () => {
      socket.triggerOpen();
      socket.triggerServerMessage({
        type: 'bridge:welcome',
        ok: true,
        serverVersion: '1.0.0',
        authRequired: false,
      });
    });

    // Simulate periodic 120s poll & canvas state updates passing brand-new callback references
    let latestNodes: FlowNode[] = [];
    const latestSetNodes = vi.fn((updater: React.SetStateAction<FlowNode[]>) => {
      latestNodes = typeof updater === 'function' ? updater(latestNodes) : updater;
    });
    const latestSetEdges = vi.fn();
    const latestBeforeMutation = vi.fn();
    const latestRunWorkflow = vi.fn();
    const latestCancelRun = vi.fn();
    const latestFitView = vi.fn();

    rerender(
      <FloatingCopilotDock
        nodes={[...latestNodes]}
        edges={[]}
        setNodes={latestSetNodes}
        setEdges={latestSetEdges}
        onBeforeGraphMutation={latestBeforeMutation}
        onRunWorkflow={latestRunWorkflow}
        onCancelRun={latestCancelRun}
        onFitView={latestFitView}
        runStatus="running"
        activeProject={{ projectId: 'proj-stable-ws', projectName: 'WS Stability' }}
      />,
    );

    rerender(
      <FloatingCopilotDock
        nodes={[...latestNodes]}
        edges={[]}
        setNodes={latestSetNodes}
        setEdges={latestSetEdges}
        onBeforeGraphMutation={latestBeforeMutation}
        onRunWorkflow={latestRunWorkflow}
        onCancelRun={latestCancelRun}
        onFitView={latestFitView}
        runStatus="ready"
        activeProject={{ projectId: 'proj-stable-ws', projectName: 'WS Stability' }}
      />,
    );

    // WebSocket must remain intact (zero disconnects, zero reconnects)
    expect(MockWebSocket.instances).toHaveLength(1);
    expect(socket.closeCalls).toHaveLength(0);

    // Subsequent MCP tool calls must use latest callbacks rather than stale initial ones
    await act(async () => {
      socket.triggerServerMessage({
        type: 'bridge:invoke_tool',
        requestId: 'req-stable-1',
        toolName: 'add_node',
        args: { kind: 'prompt', title: 'Fresh Callback Node', config: { prompt: 'No reconnect' } },
      });
    });

    await waitFor(() => {
      const resultMsg = socket.sentMessages.find(
        (m) => m.type === 'bridge:result' && m.requestId === 'req-stable-1',
      );
      expect(resultMsg?.ok).toBe(true);
    });

    expect(initialSetNodes).not.toHaveBeenCalled();
    expect(initialBeforeMutation).not.toHaveBeenCalled();
    expect(latestSetNodes).toHaveBeenCalled();
    expect(latestBeforeMutation).toHaveBeenCalled();
    expect(MockWebSocket.instances).toHaveLength(1);
    expect(socket.closeCalls).toHaveLength(0);
  });

  it('ingests image and audio media via upload_media_to_canvas in MCP mode, auto-wires canvas, and redacts base64 logs', async () => {
    vi.spyOn(mediaStorage, 'setMediaBlob').mockResolvedValue();

    let currentNodes: FlowNode[] = [
      {
        id: '2',
        type: 'flowNode',
        position: { x: 420, y: 120 },
        data: {
          kind: 'i2v',
          title: 'Scene I2V',
          subtitle: 'Generate video from image',
          tone: 'green',
          status: 'idle',
          maturity: 'RUNTIME_VERIFIED',
          capabilityLabel: 'LIVE',
          capabilitySummary: 'Verified image-to-video node',
          config: { prompt: 'Animate scene' },
        },
      },
    ];
    let currentEdges: FlowEdge[] = [];
    const setNodes = vi.fn((updater: React.SetStateAction<FlowNode[]>) => {
      currentNodes = typeof updater === 'function' ? updater(currentNodes) : updater;
    });
    const setEdges = vi.fn((updater: React.SetStateAction<FlowEdge[]>) => {
      currentEdges = typeof updater === 'function' ? updater(currentEdges) : updater;
    });

    render(
      <FloatingCopilotDock
        nodes={currentNodes}
        edges={currentEdges}
        setNodes={setNodes}
        setEdges={setEdges}
        activeProject={{ projectId: 'proj-media-mcp', projectName: 'Media Bridge Test' }}
      />,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'MCP' }));
    const socket = MockWebSocket.instances[0]!;
    await act(async () => {
      socket.triggerOpen();
      socket.triggerServerMessage({
        type: 'bridge:welcome',
        ok: true,
        serverVersion: '1.0.0',
        authRequired: false,
      });
    });

    const tinyPngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    await act(async () => {
      socket.triggerServerMessage({
        type: 'bridge:invoke_tool',
        requestId: 'req-media-img',
        toolName: 'upload_media_to_canvas',
        args: {
          dataUrl: `data:image/png;base64,${tinyPngBase64}`,
          fileName: 'hero-anchor.png',
          mimeType: 'image/png',
          title: 'Hero Anchor',
          targetNodeId: '2',
        },
      });
    });

    await waitFor(() => {
      const resMsg = socket.sentMessages.find(
        (m) => m.type === 'bridge:result' && m.requestId === 'req-media-img',
      );
      expect(resMsg?.ok).toBe(true);
      expect(resMsg?.result).toMatchObject({
        success: true,
        mediaKind: 'image',
        kind: 'uploadImage',
        fileName: 'hero-anchor.png',
        connectedTo: { nodeId: '2', handle: 'image' },
      });
    });

    expect(mediaStorage.setMediaBlob).toHaveBeenCalledTimes(1);
    expect(currentNodes.some((n) => n.data.kind === 'uploadImage' && n.data.title === 'Hero Anchor')).toBe(true);
    expect(currentEdges.some((e) => e.target === '2' && e.targetHandle === 'image')).toBe(true);
    expect(document.body.textContent).not.toContain(tinyPngBase64);

    // Stage an audio stem via MCP and verify get_master_sources exposes it immediately
    const wavHeaderBase64 = btoa('RIFF\x24\x00\x00\x00WAVEfmt ');
    await act(async () => {
      socket.triggerServerMessage({
        type: 'bridge:invoke_tool',
        requestId: 'req-media-aud',
        toolName: 'upload_media_to_canvas',
        args: {
          dataUrl: `data:audio/wav;base64,${wavHeaderBase64}`,
          fileName: 'bgm-stem.wav',
          mimeType: 'audio/wav',
          attachmentId: 'bgm_main',
        },
      });
    });

    await waitFor(() => {
      const audMsg = socket.sentMessages.find(
        (m) => m.type === 'bridge:result' && m.requestId === 'req-media-aud',
      );
      expect(audMsg?.ok).toBe(true);
      expect(audMsg?.result).toMatchObject({
        success: true,
        mediaKind: 'audio',
        attachmentId: 'bgm_main',
        fileName: 'bgm-stem.wav',
      });
    });

    await act(async () => {
      socket.triggerServerMessage({
        type: 'bridge:invoke_tool',
        requestId: 'req-master-src',
        toolName: 'get_master_sources',
        args: {},
      });
    });

    await waitFor(() => {
      const srcMsg = socket.sentMessages.find(
        (m) => m.type === 'bridge:result' && m.requestId === 'req-master-src',
      );
      expect(srcMsg?.ok).toBe(true);
      expect(JSON.stringify(srcMsg?.result)).toContain('bgm_main');
    });
  });

  it('grants full access in MCP mode: auto-approves destructive clear_canvas without blocking on UI approval modal', async () => {
    let currentNodes: FlowNode[] = [createFlowNode('1', 'prompt', 80, 120)];
    let currentEdges: FlowEdge[] = [];
    const setNodes = vi.fn((updater: React.SetStateAction<FlowNode[]>) => {
      currentNodes = typeof updater === 'function' ? updater(currentNodes) : updater;
    });
    const setEdges = vi.fn((updater: React.SetStateAction<FlowEdge[]>) => {
      currentEdges = typeof updater === 'function' ? updater(currentEdges) : updater;
    });

    render(
      <FloatingCopilotDock
        nodes={currentNodes}
        edges={currentEdges}
        setNodes={setNodes}
        setEdges={setEdges}
        activeProject={{ projectId: 'proj-mcp-full-access', projectName: 'Full Access MCP' }}
      />,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'MCP' }));
    const socket = MockWebSocket.instances[0]!;
    await act(async () => {
      socket.triggerOpen();
      socket.triggerServerMessage({
        type: 'bridge:welcome',
        ok: true,
        serverVersion: '1.0.0',
        authRequired: false,
      });
    });

    await act(async () => {
      socket.triggerServerMessage({
        type: 'bridge:invoke_tool',
        requestId: 'req-mcp-clear-1',
        toolName: 'clear_canvas',
        clientName: 'muse-bridge',
        args: {},
      });
    });

    await waitFor(() => {
      const clearMsg = socket.sentMessages.find(
        (m) => m.type === 'bridge:result' && m.requestId === 'req-mcp-clear-1',
      );
      expect(clearMsg).toBeDefined();
      expect(clearMsg?.ok).toBe(true);
      expect(clearMsg?.result).toMatchObject({
        success: true,
        changed: true,
        removedNodeCount: 1,
      });
    });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText(/MCP Full Access tự động duyệt/i)).toBeTruthy();
  });

  it('prevents stale intermediate React renders from rewinding nodesRef during rapid MCP bursts and propagates structured connect_nodes error codes', async () => {
    const firstOnlyNodes = [createFlowNode('1', 't2i', 80, 120)];
    let currentNodes: FlowNode[] = [];
    const setNodes = vi.fn((updater: React.SetStateAction<FlowNode[]>) => {
      currentNodes = typeof updater === 'function' ? updater(currentNodes) : updater;
    });
    const setEdges = vi.fn();

    const { rerender } = render(
      <FloatingCopilotDock
        nodes={currentNodes}
        edges={[]}
        setNodes={setNodes}
        setEdges={setEdges}
        activeProject={{ projectId: 'proj-burst-sync', projectName: 'Burst Sync' }}
      />,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'MCP' }));
    const socket = MockWebSocket.instances[0]!;
    await act(async () => {
      socket.triggerOpen();
      socket.triggerServerMessage({
        type: 'bridge:welcome',
        ok: true,
        serverVersion: '1.0.0',
        authRequired: false,
      });
    });

    // Rapid add_node #1 (t2i) and add_node #2 (storyboardSplit)
    await act(async () => {
      socket.triggerServerMessage({
        type: 'bridge:invoke_tool',
        requestId: 'req-burst-1',
        toolName: 'add_node',
        args: { kind: 't2i', title: 'T2I Grid' },
      });
      socket.triggerServerMessage({
        type: 'bridge:invoke_tool',
        requestId: 'req-burst-2',
        toolName: 'add_node',
        args: { kind: 'storyboardSplit', title: 'Split 9' },
      });
    });

    await waitFor(() => {
      expect(socket.sentMessages.some((m) => m.type === 'bridge:result' && m.requestId === 'req-burst-2' && m.ok === true)).toBe(true);
    });

    // Simulate stale intermediate React render #1 committing AFTER burst #2 already wrote nodesRef!
    rerender(
      <FloatingCopilotDock
        nodes={firstOnlyNodes}
        edges={[]}
        setNodes={setNodes}
        setEdges={setEdges}
        activeProject={{ projectId: 'proj-burst-sync', projectName: 'Burst Sync' }}
      />,
    );

    // get_current_graph MUST still see 2 nodes (not rewound to 1!), and connect_nodes must return STORYBOARD_REQUIRES_UPSCALE
    await act(async () => {
      socket.triggerServerMessage({
        type: 'bridge:invoke_tool',
        requestId: 'req-burst-graph',
        toolName: 'get_current_graph',
        args: {},
      });
      socket.triggerServerMessage({
        type: 'bridge:invoke_tool',
        requestId: 'req-burst-connect',
        toolName: 'connect_nodes',
        args: {
          sourceNodeId: '1',
          sourceHandle: 'image',
          targetNodeId: '2',
          targetHandle: 'image',
        },
      });
    });

    await waitFor(() => {
      const graphRes = socket.sentMessages.find(
        (m) => m.type === 'bridge:result' && m.requestId === 'req-burst-graph',
      );
      expect(graphRes?.ok).toBe(true);
      expect(graphRes?.result).toMatchObject({ nodeCount: 2 });

      const connectRes = socket.sentMessages.find(
        (m) => m.type === 'bridge:result' && m.requestId === 'req-burst-connect',
      );
      expect(connectRes?.ok).toBe(false);
      expect(connectRes?.errorCode).toBe('STORYBOARD_REQUIRES_UPSCALE');
    });
  });

  it('auto-enables mcpAuthEnabled when pasting a non-empty MCP token, preserves toggle when cleared, and always sends non-empty stored authToken in bridge:hello', async () => {
    const onSave = vi.fn();
    render(
      <SettingsModalDialog
        open={true}
        settings={loadSettings()}
        onClose={vi.fn()}
        onSave={onSave}
      />,
    );

    const authToggle = screen.getByLabelText(/Bật xác thực Bearer Token cho MCP Server/i) as HTMLInputElement;
    const tokenInput = screen.getByLabelText('MCP Auth Token') as HTMLInputElement;
    expect(authToggle.checked).toBe(false);

    // Pasting a non-empty token auto-enables mcpAuthEnabled: true
    fireEvent.change(tokenInput, { target: { value: 'fgmcp_pasted_live_token_123' } });
    expect(tokenInput.value).toBe('fgmcp_pasted_live_token_123');
    expect(authToggle.checked).toBe(true);
    expect(loadSettings().mcpAuthEnabled).toBe(true);
    expect(loadSettings().mcpAuthToken).toBe('fgmcp_pasted_live_token_123');

    // Clearing the token leaves mcpAuthEnabled untouched so the explicit toggle controls it
    fireEvent.change(tokenInput, { target: { value: '' } });
    expect(tokenInput.value).toBe('');
    expect(authToggle.checked).toBe(true);

    cleanup();

    // If mcpAuthEnabled is true with an empty token, bridge blocks before opening WebSocket
    render(
      <FloatingCopilotDock
        nodes={[]}
        edges={[]}
        setNodes={vi.fn()}
        setEdges={vi.fn()}
        activeProject={{ projectId: 'proj-auth-empty-block', projectName: 'Auth Block' }}
      />,
    );
    fireEvent.click(screen.getByRole('tab', { name: 'MCP' }));
    expect(MockWebSocket.instances).toHaveLength(0);
    cleanup();

    // Even if mcpAuthEnabled was stored as false while a valid token exists in chrome.storage.local,
    // bridge:hello MUST still send authToken so auth-enabled MCP servers never reject silently!
    localStorage.removeItem(CONTROL_MODE_STORAGE_KEY);
    saveSettings({
      ...DEFAULT_SETTINGS,
      mcpBridgeUrl: 'ws://127.0.0.1:3846/fge-mcp',
      mcpAuthEnabled: false,
      mcpAuthToken: '  fgmcp_stored_token_always_sent  ',
    });

    render(
      <FloatingCopilotDock
        nodes={[]}
        edges={[]}
        setNodes={vi.fn()}
        setEdges={vi.fn()}
        activeProject={{ projectId: 'proj-auth-always-send', projectName: 'Auth Token Send' }}
      />,
    );
    fireEvent.click(screen.getByRole('tab', { name: 'MCP' }));
    expect(MockWebSocket.instances).toHaveLength(1);
    const socket = MockWebSocket.instances[0]!;
    await act(async () => {
      socket.triggerOpen();
    });
    expect(socket.sentMessages[0]).toMatchObject({
      type: 'bridge:hello',
      projectId: 'proj-auth-always-send',
      authToken: 'fgmcp_stored_token_always_sent',
    });
  });
});
