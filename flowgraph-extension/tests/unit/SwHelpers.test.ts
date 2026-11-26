import { describe, expect, it } from 'vitest';
import {
  bridgeError,
  focusTelemetryAction,
  flowProjectUrlForTab,
  isFlowUrl,
  isTargetProjectUrl,
  isUntrustedTabSender,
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

describe('flowProjectUrlForTab', () => {
  const uuid = '12345678-1234-4123-8123-1234567890ab';

  it('preserves /u/1/ and /u/0/ account slots across project and editor routes', () => {
    expect(flowProjectUrlForTab('https://flow.google.com/u/1/?pli=1', uuid))
      .toBe(`https://flow.google.com/u/1/project/${uuid}`);
    expect(flowProjectUrlForTab('https://flow.google.com/u/0/project/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/edit/xyz', uuid))
      .toBe(`https://flow.google.com/u/0/project/${uuid}`);
  });

  it('does not add account slots to an explicitly default-account URL', () => {
    expect(flowProjectUrlForTab('https://flow.google.com/', uuid))
      .toBe(`https://flow.google.com/project/${uuid}`);
  });

  it('blocks 404 pages, untrusted origins and invalid project IDs', () => {
    expect(() => flowProjectUrlForTab('https://flow.google.com/404?reason=project', uuid)).toThrow();
    expect(() => flowProjectUrlForTab('https://flow.google.com.evil.test/u/1/', uuid)).toThrow();
    expect(() => flowProjectUrlForTab('https://flow.google.com/u/1/', 'bad-id')).toThrow();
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

describe('isTargetProjectUrl', () => {
  const uuid = '12345678-1234-4123-8123-1234567890ab';

  it('matches exact project URLs, trailing slashes, sub-routes, and query parameters', () => {
    expect(isTargetProjectUrl(`https://flow.google.com/project/${uuid}`, uuid)).toBe(true);
    expect(isTargetProjectUrl(`https://flow.google.com/project/${uuid}/`, uuid)).toBe(true);
    expect(isTargetProjectUrl(`https://flow.google.com/project/${uuid}/scenes?hl=vi#editor`, uuid)).toBe(true);
    expect(isTargetProjectUrl(`https://flow.google.com/?projectId=${uuid}`, uuid)).toBe(true);
  });

  it('enforces explicit /u/<slot>/ account isolation when provided', () => {
    expect(isTargetProjectUrl(`https://flow.google.com/u/1/project/${uuid}?hl=vi`, uuid, '1')).toBe(true);
    expect(isTargetProjectUrl(`https://flow.google.com/u/0/project/${uuid}`, uuid, '1')).toBe(false);
    expect(isTargetProjectUrl(`https://flow.google.com/project/${uuid}`, uuid, '1')).toBe(false);
  });

  it('rejects 404 routes, other projects, partial prefix matches, and untrusted origins', () => {
    const otherUuid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    expect(isTargetProjectUrl(`https://flow.google.com/404?projectId=${uuid}`, uuid)).toBe(false);
    expect(isTargetProjectUrl(`https://flow.google.com/project/${otherUuid}?projectId=${uuid}`, uuid)).toBe(false);
    expect(isTargetProjectUrl(`https://flow.google.com/library?projectId=${uuid}`, uuid)).toBe(false);
    expect(isTargetProjectUrl('https://flow.google.com/', uuid)).toBe(false);
    expect(isTargetProjectUrl(`https://flow.google.com/project/${uuid}-extra`, uuid)).toBe(false);
    expect(isTargetProjectUrl(`https://flow.google.com.evil.test/project/${uuid}`, uuid)).toBe(false);
    expect(isTargetProjectUrl(undefined, uuid)).toBe(false);
  });
});

describe('isUntrustedTabSender', () => {
  const runtimeId = 'abcdefghijklmnopabcdefghijklmnop';

  it('trusts non-tab extension contexts (sidepanel/popup) and own studio.html tabs', () => {
    expect(isUntrustedTabSender(undefined, runtimeId)).toBe(false);
    expect(isUntrustedTabSender({ id: runtimeId, url: `chrome-extension://${runtimeId}/sidepanel.html` }, runtimeId)).toBe(false);
    expect(isUntrustedTabSender({
      id: runtimeId,
      url: `chrome-extension://${runtimeId}/studio.html`,
      tab: { id: 11, url: `chrome-extension://${runtimeId}/studio.html` },
    }, runtimeId)).toBe(false);
  });

  it('flags content-script web tabs, foreign extension tabs, and bare tabs without extension URLs as untrusted', () => {
    expect(isUntrustedTabSender({
      id: runtimeId,
      url: 'https://flow.google.com/project/12345678-1234-4123-8123-1234567890ab',
      tab: { id: 5, url: 'https://flow.google.com/project/12345678-1234-4123-8123-1234567890ab' },
    }, runtimeId)).toBe(true);
    expect(isUntrustedTabSender({
      url: 'chrome-extension://zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz/studio.html',
      tab: { id: 6, url: 'chrome-extension://zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz/studio.html' },
    }, runtimeId)).toBe(true);
    expect(isUntrustedTabSender({ tab: { id: 7 } }, runtimeId)).toBe(true);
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
