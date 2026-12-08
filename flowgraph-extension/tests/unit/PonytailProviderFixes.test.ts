import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { redactSensitiveText } from '../../src/shared/security';
import { resetSecretsForTest, setAiApiKey, setMcpAuthToken } from '../../src/shared/secretStore';
import { FlowSessionBridge } from '../../src/background/swSession';
import { GenerationAdmissionGate } from '../../src/background/FlowUiLease';
import {
  configureAccountAndProjectDeps,
  handleProjectCreate,
} from '../../src/background/handlers/accountAndProjects';
import {
  claimGenerationMediaCancellation,
  endGeneration,
  getGenerationFlight,
  getGenerationMediaIds,
  isGenerationAborted,
  markGenerationAborted,
  markGenerationTabLost,
  resetGenerationAbortState,
  throwIfGenerationAborted,
  trackGenerationMedia,
  trackGenerationStart,
} from '../../src/shared/generationAbort';
import {
  canSubmitGenerateWithScalarSettings,
  expectedSubmittedPrompt,
  isCostScalarField,
  preflightFailureCode,
  shouldFailClosedOnMediaBindFailure,
  shouldToleratePreflightFailure,
} from '../../src/shared/generationPreflight';

const workerSource = () => readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetGenerationAbortState();
  resetSecretsForTest();
});

describe('Ponytail Slice B provider fixes', () => {
  describe('Finding #8: public/manifest.prod.json loopback CSP connect-src', () => {
    it('allows local MCP WebSocket and local HTTP AI gateway in CSP connect-src while keeping loopback out of host_permissions', () => {
      const prodManifest = JSON.parse(
        readFileSync(resolve(__dirname, '../../public/manifest.prod.json'), 'utf8'),
      ) as {
        host_permissions?: string[];
        content_security_policy?: { extension_pages?: string };
      };

      const csp = prodManifest.content_security_policy?.extension_pages ?? '';
      const connectDirective = csp
        .split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith('connect-src '));
      expect(connectDirective).toBeDefined();
      expect(connectDirective).toContain('http://127.0.0.1:*');
      expect(connectDirective).toContain('http://localhost:*');
      expect(connectDirective).toContain('ws://127.0.0.1:*');
      expect(connectDirective).toContain('ws://localhost:*');

      const hosts = prodManifest.host_permissions ?? [];
      expect(hosts.some((pattern) => /localhost|127\.0\.0\.1|\[::1\]/i.test(pattern))).toBe(false);
    });
  });

  describe('Finding #12: KV_SECRET_RE mcpAuthToken & secretStore log redaction', () => {
    it('redacts mcpAuthToken and mcp_auth_token values from diagnostic text', () => {
      const raw = 'Storage write failed: {"mcpAuthToken":"fge_secret_tok_998877","mcp_auth_token":"tok_second_1122"}';
      const cleaned = redactSensitiveText(raw);
      expect(cleaned).not.toContain('fge_secret_tok_998877');
      expect(cleaned).not.toContain('tok_second_1122');
      expect(cleaned).toContain('[REDACTED]');
    });

    it('redacts sensitive tokens before console.warn in setMcpAuthToken and setAiApiKey', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.stubGlobal('chrome', {
        storage: {
          local: {
            set: vi.fn(() => Promise.reject(new Error('Quota error writing mcpAuthToken=super_secret_mcp_12345'))),
            remove: vi.fn(() => Promise.reject(new Error('Failed Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature12345'))),
          },
        },
      });

      setMcpAuthToken('super_secret_mcp_12345');
      setAiApiKey('sk-proj-1234567890abcdefghijklmnop');
      await new Promise((r) => setTimeout(r, 10));

      expect(warnSpy).toHaveBeenCalledTimes(2);
      const logged = warnSpy.mock.calls.map((args) => args.join(' ')).join('\n');
      expect(logged).not.toContain('super_secret_mcp_12345');
      expect(logged).not.toContain('sk-proj-1234567890abcdefghijklmnop');
      expect(logged).toContain('[REDACTED');
    });
  });

  describe('Finding #2: flow.google.com cancellation vs legacy labs.google', () => {
    const PROJECT = '11111111-2222-3333-4444-555555555555';
    const MEDIA = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

    it('FlowSessionBridge.cancelFlowGoogleMedia returns explicit providerCancelled: false warning when no tile cancel control exists', async () => {
      const executeScript = vi.fn(async () => [{ result: { clicked: false, reason: 'no-cancel-control' } }]);
      vi.stubGlobal('chrome', { scripting: { executeScript } });

      const bridge = new FlowSessionBridge();
      const res = await bridge.cancelFlowGoogleMedia(
        { id: 7, url: `https://flow.google.com/project/${PROJECT}` } as chrome.tabs.Tab,
        PROJECT,
        MEDIA,
      );

      expect(res).toMatchObject({
        ok: true,
        origin: 'flow.google.com',
        providerCancelled: false,
      });
      expect(res.warning).toMatch(/no server-side cancel RPC/i);
      expect(executeScript).toHaveBeenCalledTimes(1);
    });

    it('FlowSessionBridge.cancelFlowGoogleMedia clicks an explicit tile cancel button without clicking delete/trash', async () => {
      const executeScript = vi.fn(async () => [{ result: { clicked: true } }]);
      vi.stubGlobal('chrome', { scripting: { executeScript } });

      const bridge = new FlowSessionBridge();
      const res = await bridge.cancelFlowGoogleMedia(
        { id: 7, url: `https://flow.google.com/project/${PROJECT}` } as chrome.tabs.Tab,
        PROJECT,
        MEDIA,
      );

      expect(res).toEqual({
        ok: true,
        origin: 'flow.google.com',
        providerCancelled: true,
        method: 'dom-cancel',
      });
    });

    it('handleCancel stops batch pollers, aborts matching in-flight requestId, and avoids dead aisandboxFetch on flow.google.com', async () => {
      const sw = workerSource();
      const start = sw.indexOf('async function handleCancel(');
      const end = sw.indexOf('// Share one in-flight library scan', start);
      const body = ts.transpile(sw.slice(start, end), { target: ts.ScriptTarget.ES2022 });

      const activeGenerationRequestIds = new Set<string>(['gen-1']);
      trackGenerationStart('gen-1', PROJECT);
      trackGenerationMedia('gen-1', MEDIA);

      const stopBatchPolling = vi.fn(() => 1);
      const aisandboxFetch = vi.fn(async () => ({ legacyCancelled: true }));
      const cancelFlowGoogleMedia = vi.fn(async () => ({
        ok: true,
        origin: 'flow.google.com' as const,
        providerCancelled: false,
        warning: 'no server-side cancel RPC',
      }));
      let currentTabUrl = `https://flow.google.com/project/${PROJECT}`;

      const runCancel = new Function(
        'flowBatch',
        'markGenerationAborted',
        'activeGenerationRequestIds',
        'getGenerationMediaIds',
        'findFlowTab',
        'isFlowGoogleOrigin',
        'flowSession',
        'aisandboxFetch',
        'buildCancelRequest',
        `${body}; return handleCancel;`,
      )(
        { stopBatchPolling },
        markGenerationAborted,
        activeGenerationRequestIds,
        getGenerationMediaIds,
        async () => ({ id: 7, url: currentTabUrl }),
        (u?: string) => Boolean(u && new URL(u).hostname === 'flow.google.com'),
        { cancelFlowGoogleMedia },
        aisandboxFetch,
        (mId: string) => ({ mediaId: mId }),
      ) as (p: { projectId: string; mediaId: string; requestId?: string }) => Promise<Record<string, unknown>>;

      const flowRes = await runCancel({ projectId: PROJECT, mediaId: MEDIA });
      expect(flowRes).toMatchObject({
        ok: true,
        origin: 'flow.google.com',
        providerCancelled: false,
        localAborted: true,
        stoppedPollers: 1,
        abortedRequestIds: ['gen-1'],
      });
      expect(isGenerationAborted('gen-1')).toBe(true);
      expect(stopBatchPolling).toHaveBeenCalled();
      expect(aisandboxFetch).not.toHaveBeenCalled();

      // Legacy labs.google branch remains intact
      currentTabUrl = `https://labs.google/fx/tools/flow/project/${PROJECT}`;
      const legacyRes = await runCancel({ projectId: PROJECT, mediaId: MEDIA });
      expect(legacyRes).toMatchObject({
        ok: true,
        origin: 'labs.google',
        providerCancelled: true,
        legacyCancelled: true,
      });
      expect(aisandboxFetch).toHaveBeenCalledWith('flowMedia:cancelGeneration', { mediaId: MEDIA });
    });
  });

  describe('Finding #9: GENERATION_IN_PROGRESS project lock, preflight abort, and FLOW_TAB_LOST preservation', () => {
    const PROJECT = '11111111-2222-3333-4444-555555555555';

    it('rejects handleProjectCreate with GENERATION_IN_PROGRESS while active generation flights are running', async () => {
      const gate = new GenerationAdmissionGate();
      const release = await gate.acquireExclusive();
      const findFlowTab = vi.fn(async () => null);
      configureAccountAndProjectDeps({
        findFlowTab,
        ensureSession: vi.fn(),
        bearerHeaders: () => ({}),
        clearSession: vi.fn(),
        setActiveProjectId: vi.fn(),
        flowLibraryTabIds: new Set(),
        fxApiGet: vi.fn(),
        fxApiPost: vi.fn(),
        bridgeError: (code, message, retryable) => Object.assign(new Error(message), { code, retryable }),
        providerError: (status) => new Error(String(status)),
        hasActiveGenerations: () => gate.isBusy(),
      });

      await expect(handleProjectCreate('New Project')).rejects.toMatchObject({
        code: 'GENERATION_IN_PROGRESS',
      });
      expect(findFlowTab).not.toHaveBeenCalled();

      release();
      expect(gate.isBusy()).toBe(false);
    });

    it('rejects FLOWGRAPH_PROJECT_SELECT with GENERATION_IN_PROGRESS before touching the Flow tab', () => {
      const sw = workerSource();
      const selectStart = sw.indexOf("case 'FLOWGRAPH_PROJECT_SELECT':");
      const selectEnd = sw.indexOf("case 'FLOWGRAPH_MEDIA_UPLOAD':", selectStart);
      const selectBranch = sw.slice(selectStart, selectEnd);
      const guardIdx = selectBranch.indexOf('hasActiveGenerationFlights()');
      const findTabIdx = selectBranch.indexOf('findFlowTab()');
      expect(guardIdx).toBeGreaterThan(-1);
      expect(findTabIdx).toBeGreaterThan(guardIdx);
      expect(selectBranch).toContain("'GENERATION_IN_PROGRESS'");
    });

    it('aborts syncAndVerifyBeforeGenerate immediately between preflight CDP bind steps when Stop is clicked', async () => {
      const sw = workerSource();
      const start = sw.indexOf('async function syncAndVerifyBeforeGenerate(');
      const end = sw.indexOf('async function generateImageUpscaleViaFlowUi(', start);
      const code = ts.transpile(sw.slice(start, end), { target: ts.ScriptTarget.ES2022 });

      const reqId = 'preflight-stop-1';
      const bindRealtimeMode = vi.fn(async () => {
        // User clicks Stop while bindRealtimeMode is finishing!
        markGenerationAborted(reqId);
      });
      const bindRealtimeStartImage = vi.fn(async () => undefined);
      const bindRealtimeEndImage = vi.fn(async () => undefined);
      const bindRealtimeReferenceMedia = vi.fn(async () => ({ ok: true, mediaIds: [] }));

      const syncFn = new Function(
        'throwIfGenerationAborted',
        'bridgeError',
        'projectIdFromUrl',
        'isVideoKind',
        'isExtendForwardPayload',
        'extendModeAllowsWrite',
        'expectedSubmittedPrompt',
        'bindRealtimeModelCached',
        'bindRealtimeDuration',
        'normalizeError',
        'timeoutable',
        'chrome',
        'SYNC_WRITE_TIMEOUT_MS',
        'isCostScalarField',
        'shouldToleratePreflightFailure',
        'preflightFailureCode',
        'bindRealtimeMode',
        'ensureT2VComposerClean',
        'clearRealtimeFrameBindings',
        'START_FRAME_BIND_ATTEMPTS',
        'bindRealtimeStartImage',
        'shouldFailClosedOnMediaBindFailure',
        'bindRealtimeEndImage',
        'bindRealtimeReferenceMedia',
        'bindRealtimeVideoInput',
        'canSubmitGenerateWithScalarSettings',
        `${code}; return syncAndVerifyBeforeGenerate;`,
      )(
        throwIfGenerationAborted,
        (c: string, m: string, r: boolean) => Object.assign(new Error(m), { code: c, retryable: r }),
        () => PROJECT,
        () => true,
        () => false,
        () => true,
        expectedSubmittedPrompt,
        vi.fn(),
        vi.fn(),
        (e: Error) => ({ code: 'ERR', message: e.message }),
        (p: Promise<unknown>) => p,
        { tabs: { sendMessage: vi.fn() } },
        8_000,
        isCostScalarField,
        shouldToleratePreflightFailure,
        preflightFailureCode,
        bindRealtimeMode,
        vi.fn(),
        vi.fn(),
        2,
        bindRealtimeStartImage,
        shouldFailClosedOnMediaBindFailure,
        bindRealtimeEndImage,
        bindRealtimeReferenceMedia,
        vi.fn(),
        canSubmitGenerateWithScalarSettings,
      ) as (
        tab: chrome.tabs.Tab,
        payload: Record<string, unknown>,
        requestId?: string,
      ) => Promise<unknown>;

      await expect(
        syncFn(
          { id: 7, url: `https://flow.google.com/project/${PROJECT}` } as chrome.tabs.Tab,
          {
            kind: 'interpolation',
            projectId: PROJECT,
            prompt: 'test',
            startImage: { mediaId: '22222222-3333-4444-8555-666666666666' },
            endImage: { mediaId: '33333333-4444-4555-8666-777777777777' },
          },
          reqId,
        ),
      ).rejects.toMatchObject({ code: 'CANCELLED' });

      expect(bindRealtimeMode).toHaveBeenCalledTimes(1);
      expect(bindRealtimeStartImage).not.toHaveBeenCalled();
      expect(bindRealtimeEndImage).not.toHaveBeenCalled();
      expect(bindRealtimeReferenceMedia).not.toHaveBeenCalled();
    });

    it('preserves FLOW_TAB_LOST instead of marking user CANCELLED when watch.lost fires', () => {
      const sw = workerSource();
      const handleGenStart = sw.indexOf('async function handleGenerate(');
      const handleGenEnd = sw.indexOf('async function generateT2iCollectionViaFlowUi(', handleGenStart);
      const handleGenBody = sw.slice(handleGenStart, handleGenEnd);

      expect(handleGenBody).toContain('markGenerationTabLost(requestId, error);');
      expect(handleGenBody).not.toContain('markGenerationAborted(requestId)');

      const reqId = 'tab-crash-req';
      const tabLostErr = Object.assign(new Error('Tab Google Flow đã đóng'), { code: 'FLOW_TAB_LOST' });
      markGenerationTabLost(reqId, tabLostErr);
      expect(isGenerationAborted(reqId)).toBe(false);
      expect(() => throwIfGenerationAborted(reqId)).toThrowError(
        expect.objectContaining({ code: 'FLOW_TAB_LOST' }),
      );
      endGeneration(reqId);
      expect(getGenerationFlight(reqId)).toBeUndefined();
      expect(claimGenerationMediaCancellation(reqId, 'm1')).toBe(true);
    });
  });
});
