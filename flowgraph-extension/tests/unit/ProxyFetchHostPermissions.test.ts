import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PROXY_FETCH_ALLOWED_HOSTS } from '../../src/background/swConstants';

// FLOWGRAPH_PROXY_FETCH runs fetch() inside the service worker. An MV3 worker
// only bypasses CORS for origins listed in host_permissions; an allowlisted
// host without a matching permission fails with a CORS preflight error
// ("AI Gateway error HTTP undefined: Fetch failed" on the Gemini node).
describe('proxy fetch host permissions', () => {
  it('grants a host permission for every allowlisted remote proxy host', () => {
    const manifest = JSON.parse(readFileSync('public/manifest.json', 'utf8')) as { host_permissions: string[] };
    for (const host of PROXY_FETCH_ALLOWED_HOSTS) {
      expect(manifest.host_permissions).toContain(`https://${host}/*`);
    }
  });
});