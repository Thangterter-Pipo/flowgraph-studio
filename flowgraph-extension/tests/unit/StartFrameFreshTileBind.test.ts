// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FLOW_EXACT_TILE_READY_SRC,
  START_FRAME_BIND_VERIFY_TIMEOUT_MS,
  START_FRAME_TILE_READY_TIMEOUT_MS,
  pollUntil,
} from '../../src/background/flowStartFrameBind';

// Live failure 2026-10-31 10:01 UTC+7: I2V bound a Text-to-Image output that
// Flow had returned 0.7s earlier. The tile was not ready, the binder fell back
// to an arbitrary tile and verified for <1s -> FlowGraph-side MEDIA_FAILED
// ("bound-thumbnail-not-found chips=0") while Flow bound the image moments later.

const ID = '2abfee03-0d80-4037-a0c0-599127f43fe0';
// eslint-disable-next-line no-new-func
const tileReady = new Function('mediaId', `return (${FLOW_EXACT_TILE_READY_SRC})(mediaId);`) as (id: string) => { ready: boolean; reason?: string };

function mountTile(opts: { loaded: boolean; size: number }) {
  document.body.innerHTML = `<div class="grid"><flow-grid-tile-container><flow-tile-container>
    <img data-media-id="${ID}" src="https://flow.google.com/asb/KEY"></flow-tile-container></flow-grid-tile-container></div>`;
  const img = document.querySelector('img')!;
  Object.defineProperty(img, 'complete', { value: opts.loaded });
  Object.defineProperty(img, 'naturalWidth', { value: opts.loaded ? 1024 : 0 });
  img.getBoundingClientRect = () => ({ width: opts.size, height: opts.size, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON() {} }) as DOMRect;
}

describe('fresh Start Frame tile readiness', () => {
  it('reports an absent tile instead of choosing another image', () => {
    document.body.innerHTML = '<flow-grid-tile-container><img data-media-id="other" src="x"></flow-grid-tile-container>';
    expect(tileReady(ID)).toEqual({ ready: false, reason: 'exact-tile-absent' });
  });
  it('waits while the exact tile image is still loading', () => {
    mountTile({ loaded: false, size: 300 });
    expect(tileReady(ID)).toEqual({ ready: false, reason: 'exact-tile-not-loaded' });
  });
  it('is ready once the exact tile is rendered and decoded', () => {
    mountTile({ loaded: true, size: 300 });
    expect(tileReady(ID)).toEqual({ ready: true });
  });
});

describe('pollUntil (bounded)', () => {
  it('returns true as soon as the probe passes', async () => {
    let t = 0; let calls = 0;
    const ok = await pollUntil(async () => ++calls >= 4, { timeoutMs: 9000, intervalMs: 300, now: () => t, sleep: async (ms) => { t += ms; } });
    expect(ok).toBe(true);
    expect(calls).toBe(4);
  });
  it('gives up at the deadline', async () => {
    let t = 0;
    const ok = await pollUntil(async () => false, { timeoutMs: 1000, intervalMs: 300, now: () => t, sleep: async (ms) => { t += ms; } });
    expect(ok).toBe(false);
    expect(t).toBeGreaterThanOrEqual(1000);
    expect(t).toBeLessThan(1400);
  });
  it('uses budgets long enough for a fresh output', () => {
    expect(START_FRAME_TILE_READY_TIMEOUT_MS).toBeGreaterThanOrEqual(15_000);
    expect(START_FRAME_BIND_VERIFY_TIMEOUT_MS).toBeGreaterThanOrEqual(8_000);
  });
});

describe('service worker wiring', () => {
  const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
  const start = sw.indexOf('async function bindRealtimeStartImage(');
  const binder = sw.slice(start, sw.indexOf('\nasync function ', start + 10));
  it('never falls back to an arbitrary grid tile', () => {
    expect(binder).not.toContain('first available media item');
    expect(binder).toContain('FLOW_EXACT_TILE_READY_SRC');
  });
  it('verifies with a bounded poll, also after the start-slot fallback', () => {
    expect(binder).not.toContain('for (let check = 0; check < 10');
    expect(binder.match(/pollUntil\(\(\) => evaluate<boolean>\(boundExpression\)/g)?.length).toBe(3);
  });
  it('retries the preflight bind and polls the submit-path chip check', () => {
    expect(sw).toContain('[FlowGraph Sync] startImage bind retry');
    expect(sw).toContain('bindCheck = await evalOnPage<{ ok?: boolean; reason?: string }>(bindCheckExpression)');
  });
});

describe('studio live-sync self-heal', () => {
  const main = readFileSync(resolve(__dirname, '../../src/ui/studio/main.tsx'), 'utf8');
  it('retries transient sync write failures (bounded) before marking desynced', () => {
    expect(main).toMatch(/const SYNC_WRITE_ATTEMPTS = 3;/);
    expect(main).toContain("SYNC_TRANSIENT_CODES = new Set(['UI_NOT_READY', 'NO_FLOW_TAB'");
    expect(main).toContain('attempt >= SYNC_WRITE_ATTEMPTS');
  });
});

describe('legacy labs.google session probe noise', () => {
  it('does not probe labs.google from a flow.google.com tab', async () => {
    const { isFlowGoogleOrigin } = await import('../../src/background/swSession');
    expect(isFlowGoogleOrigin('https://flow.google.com/project/x')).toBe(true);
    expect(isFlowGoogleOrigin('https://labs.google/fx/tools/flow')).toBe(false);
    expect(isFlowGoogleOrigin(undefined)).toBe(false);
    const session = readFileSync(resolve(__dirname, '../../src/background/swSession.ts'), 'utf8');
    expect(session).toContain('!isFlowGoogleOrigin(tab.url)');
  });
  it('reports the designed Batch->Flow UI fallback as info, not a warning', () => {
    const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
    expect(sw).not.toMatch(/console\.warn\(\s*`\[FlowGraph\] Batch [\w +]+ unavailable/);
  });
});
