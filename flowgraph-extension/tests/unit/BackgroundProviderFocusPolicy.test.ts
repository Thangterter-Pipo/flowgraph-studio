import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const workerSource = () => readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
const studioSource = () => readFileSync(resolve(__dirname, '../../src/ui/studio/main.tsx'), 'utf8');
const debugDrawerSource = () => readFileSync(resolve(__dirname, '../../src/ui/studio/DebugLogDrawer.tsx'), 'utf8');

describe('background provider focus policy', () => {
  it('never foregrounds Google Flow from automatic service-worker paths', () => {
    const source = workerSource();

    expect(source).not.toMatch(/sendCommand\([^\n]*['"]Page\.bringToFront['"]/);
    expect(source).not.toMatch(/chrome\.tabs\.update\([^\n]*\{[^\n}]*active\s*:\s*true/);
    expect(source).not.toMatch(/chrome\.windows\.update\([^\n]*\{[^\n}]*focused\s*:\s*true/);
  });

  it('keeps input reachability background-safe', () => {
    const source = workerSource();
    const helper = source
      .split('async function ensureInputReachable(')[1]
      .split('async function ensureFlowProjectComposerReady(')[0];

    expect(helper).toContain('Emulation.setFocusEmulationEnabled');
    expect(helper).not.toContain('Page.bringToFront');
    expect(helper).not.toContain('chrome.tabs.update');
    expect(helper).not.toContain('chrome.windows.update');
  });

  it('keeps project-provider navigation in a background tab', () => {
    const source = workerSource();
    expect(source).toContain('chrome.tabs.create({ url: targetUrl, active: false })');
  });

  it('records suspected focus steals while automatic provider work is active', () => {
    const worker = workerSource();
    const telemetry = readFileSync(resolve(__dirname, '../../src/background/swFocusTelemetry.ts'), 'utf8');
    expect(worker).toContain('installFocusTelemetryListener()');
    expect(worker).toContain('withProviderFocusTelemetry(');
    expect(telemetry).toContain('activeProviderFocusActivities');
    expect(telemetry).toContain('chrome.tabs.onActivated.addListener');
    expect(telemetry).toContain("type: 'FLOWGRAPH_FOCUS_TELEMETRY'");
    expect(telemetry).toContain("code: 'SUSPECTED_FOCUS_STEAL'");
    expect(telemetry).toContain('export async function withProviderFocusTelemetry');
  });

  it('surfaces focus telemetry in Studio realtime debug logs', () => {
    const studio = studioSource();
    const drawer = debugDrawerSource();
    const telemetry = readFileSync(resolve(__dirname, '../../src/background/swFocusTelemetry.ts'), 'utf8');
    expect(studio).toContain("message?.type === 'FLOWGRAPH_FOCUS_TELEMETRY'");
    expect(studio).toContain("kind: 'focus:steal'");
    expect(studio).toContain("status: 'warning'");
    expect(drawer).toContain("evt.kind?.includes('focus:steal')");
    expect(drawer).toContain('realtime-event-detail');
    // Diagnostic telemetry and handled sync desyncs must not use console.warn with raw objects,
    // which Chrome's chrome://extensions Error console surfaces as "[object Object]" errors.
    expect(telemetry).not.toContain("console.warn('[FlowGraph Focus Telemetry]'");
    expect(studio).not.toContain("console.warn('[FlowGraph Focus Telemetry]'");
    expect(studio).not.toContain('console.warn(`[FlowGraph Sync]');
    expect(studio).toContain('JSON.stringify(telemetry');
    expect(studio).toContain('JSON.stringify(failureDetail)');
  });

  it('skips passive outbound sync while a run is active and fails fast on /edit/ or /scene/ sub-views', () => {
    const studio = studioSource();
    const worker = workerSource();
    expect(studio).toContain('(writeError as { retryable?: boolean }).retryable !== false');
    expect(studio).toContain('if (runGenerationRef.current)');
    const forwardStart = worker.indexOf('async function forwardSyncWrite(');
    const forwardEnd = worker.indexOf("if (request.type === 'FLOWGRAPH_SYNC_SET_MODE')", forwardStart);
    const forwardHead = worker.slice(forwardStart, forwardEnd);
    expect(forwardHead).toContain("includes('/edit/')");
    expect(forwardHead).toContain("includes('/scene/')");
  });
});
