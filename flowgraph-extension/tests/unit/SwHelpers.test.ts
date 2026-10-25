import { describe, expect, it } from 'vitest';
import {
  bridgeError,
  focusTelemetryAction,
  isFlowUrl,
  mapMediaStatus,
  projectIdFromUrl,
} from '../../src/background/swHelpers';

describe('bridgeError', () => {
  it('attaches a stable code and retryable flag', () => {
    const err = bridgeError('AUTH_EXPIRED', 'session gone', true);
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe('session gone');
    expect(err.code).toBe('AUTH_EXPIRED');
    expect(err.retryable).toBe(true);
  });
});

describe('projectIdFromUrl', () => {
  const uuid = '12345678-1234-4123-8123-1234567890ab';

  it('extracts the project UUID from a flow.google.com project URL', () => {
    expect(projectIdFromUrl(`https://flow.google.com/project/${uuid}`)).toBe(uuid);
  });

  it('returns undefined for a non-project URL', () => {
    expect(projectIdFromUrl('https://flow.google.com/')).toBeUndefined();
    expect(projectIdFromUrl('')).toBeUndefined();
  });
});

describe('isFlowUrl', () => {
  it('accepts both the legacy labs.google/fx and the new flow.google.com surfaces', () => {
    expect(isFlowUrl('https://labs.google/fx/tools/flow')).toBe(true);
    expect(isFlowUrl('https://flow.google.com/project/x')).toBe(true);
    expect(isFlowUrl('https://www.flow.google.com/')).toBe(true);
  });

  it('rejects unrelated and look-alike hosts', () => {
    expect(isFlowUrl('https://example.com/')).toBe(false);
    expect(isFlowUrl('https://flow.google.com.evil.test/project/x')).toBe(false);
  });
});

describe('focusTelemetryAction', () => {
  it('maps sync types to a sync:action label', () => {
    expect(focusTelemetryAction('FLOWGRAPH_SYNC_SET_MODE')).toBe('sync:set_mode');
  });

  it('maps non-sync types to a colon-separated label', () => {
    expect(focusTelemetryAction('FLOWGRAPH_MEDIA_DOWNLOAD')).toBe('media:download');
    expect(focusTelemetryAction('FLOWGRAPH_GENERATE')).toBe('generate');
  });
});

describe('mapMediaStatus', () => {
  it('maps active/processing to ACTIVE', () => {
    expect(mapMediaStatus('MEDIA_GENERATION_STATUS_ACTIVE')).toBe('ACTIVE');
    expect(mapMediaStatus('MEDIA_GENERATION_STATUS_PROCESSING')).toBe('ACTIVE');
  });

  it('maps successful/complete to SUCCESSFUL', () => {
    expect(mapMediaStatus('MEDIA_GENERATION_STATUS_SUCCESSFUL')).toBe('SUCCESSFUL');
    expect(mapMediaStatus('MEDIA_GENERATION_STATUS_COMPLETE')).toBe('SUCCESSFUL');
  });

  it('maps failed and canceled explicitly', () => {
    expect(mapMediaStatus('MEDIA_GENERATION_STATUS_FAILED')).toBe('FAILED');
    expect(mapMediaStatus('MEDIA_GENERATION_STATUS_CANCELED')).toBe('CANCELED');
  });

  it('collapses unknown/empty values to UNKNOWN', () => {
    expect(mapMediaStatus('')).toBe('UNKNOWN');
    expect(mapMediaStatus('SOMETHING_ELSE')).toBe('UNKNOWN');
  });
});
