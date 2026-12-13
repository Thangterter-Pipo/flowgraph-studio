import { describe, expect, it, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  BATCH_ROUTE_COOLDOWN_MS,
  MODEL_PROOF_TTL_MS,
  batchRouteAllowed,
  noteBatchRouteUnavailable,
  resetBatchRouteCircuit,
  rememberModelProof,
  hasFreshModelProof,
  clearModelProof,
} from '../../src/background/swPreflightCache';

// Redundancy audit 2026-10-30 (changes 4-8): every generation re-probed the dead
// batch route, wrote mode twice, re-ran the whole settings pass (incl. a ~1-8s
// model switch) before every submit attempt, and Extend navigated to /edit and
// slept a fixed 3s.
const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
function slice(startMarker: string, endMarker: string): string {
  const start = sw.indexOf(startMarker);
  expect(start).toBeGreaterThan(-1);
  return sw.slice(start, sw.indexOf(endMarker, start + startMarker.length));
}

describe('batch route circuit breaker', () => {
  beforeEach(() => resetBatchRouteCircuit());
  it('allows the batch route until one fallback-eligible failure, then cools down', () => {
    expect(batchRouteAllowed(1_000)).toBe(true);
    noteBatchRouteUnavailable(1_000);
    expect(batchRouteAllowed(1_001)).toBe(false);
    expect(batchRouteAllowed(1_000 + BATCH_ROUTE_COOLDOWN_MS)).toBe(true);
  });
  it('gates every batch branch in the generate handler and trips on fallback', () => {
    const body = slice('async function handleGenerateWithLease(', '// UI-driven generation requires the actual project composer.');
    expect(body.match(/capabilityRoute\.primary === 'BATCH_RPC' && batchRouteAllowed\(\)/g)?.length).toBe(5);
    expect(body.match(/noteBatchRouteUnavailable\(\);/g)?.length).toBe(5);
  });
});

describe('preflight settings pass', () => {
  const preflight = () => slice('const applyWrites = async (writes: PreflightWrite[])', 'async function generateImageUpscaleViaFlowUi(');
  it('bounds content-script setting writes by the sync-write budget, not the 60s request budget', () => {
    const body = preflight();
    expect(body).toContain('SYNC_WRITE_TIMEOUT_MS');
    expect(body).not.toContain('REQUEST_TIMEOUT_MS');
  });
  it('sets mode one way only (physical binder)', () => {
    const body = preflight();
    expect(body).not.toContain('applyWrites([modeWrite])');
    expect(body).toContain('await bindRealtimeMode(tab, modeWrite.value)');
  });
  it('pre-submit check re-reads scalar settings but leaves the model to its own verifier', () => {
    const body = slice('const assertScalarReadyToSubmit = async () => {', 'return { limitations, assertScalarReadyToSubmit };');
    expect(body).toMatch(/settingWrites\.filter\(\(write\) => write\.type !== 'FLOWGRAPH_SYNC_SET_MODEL'\)/);
  });
});

describe('model proof cache (skip a model switch that already matches)', () => {
  beforeEach(() => clearModelProof());
  it('is fresh only for the same tab, model and url within the TTL', () => {
    rememberModelProof({ tabId: 7, model: 'Veo 3.1 - Fast', url: 'u1', at: 1_000 });
    expect(hasFreshModelProof(7, 'Veo 3.1 - Fast', 'u1', 1_500)).toBe(true);
    expect(hasFreshModelProof(7, 'Veo 3.1 - Quality', 'u1', 1_500)).toBe(false);
    expect(hasFreshModelProof(8, 'Veo 3.1 - Fast', 'u1', 1_500)).toBe(false);
    expect(hasFreshModelProof(7, 'Veo 3.1 - Fast', 'u2', 1_500)).toBe(false);
    expect(hasFreshModelProof(7, 'Veo 3.1 - Fast', 'u1', 1_000 + MODEL_PROOF_TTL_MS)).toBe(false);
    clearModelProof();
    expect(hasFreshModelProof(7, 'Veo 3.1 - Fast', 'u1', 1_500)).toBe(false);
  });
  it('bindRealtimeModel consults the proof and only actual mode switches clear it', () => {
    const model = slice('async function bindRealtimeModelCached(', 'async function bindRealtimeModel(');
    expect(model).toContain('hasFreshModelProof(');
    expect(model).toContain('rememberModelProof(');
    const mode = slice('async function bindRealtimeMode(', 'async function bindRealtimeDuration(');
    const earlyReturnIdx = mode.indexOf('if (modeMatches(chip)) return');
    const clearIdx = mode.indexOf('clearModelProof()');
    expect(earlyReturnIdx).toBeGreaterThan(-1);
    expect(clearIdx).toBeGreaterThan(earlyReturnIdx);
  });
});

describe('Extend video input binding (change 8)', () => {
  it('navigates to /edit only when not already there and waits for the editor instead of a fixed 3s sleep', () => {
    const body = slice('async function bindRealtimeVideoInput(', 'async function bindRealtimeReferenceMedia(');
    expect(body).not.toContain('setTimeout(resolve, 3000)');
    expect(body).toMatch(/if \(!alreadyThere\)[\s\S]{0,200}Page\.navigate/);
    expect(body).toMatch(/document\.readyState === 'complete'/);
  });
});