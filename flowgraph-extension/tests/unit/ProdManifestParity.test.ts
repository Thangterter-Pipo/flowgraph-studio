import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface ExtensionManifest {
  version: string;
  icons?: Record<string, string>;
  action?: {
    default_title?: string;
    default_icon?: Record<string, string>;
  };
  host_permissions?: string[];
}

describe('production manifest parity & ZIP packaging exclusions', () => {
  it('matches icon, action.default_icon, version, and gstatic CDN permissions with dev manifest while excluding dev hosts', () => {
    const devManifest = JSON.parse(readFileSync(resolve(__dirname, '../../public/manifest.json'), 'utf8')) as ExtensionManifest;
    const prodManifest = JSON.parse(readFileSync(resolve(__dirname, '../../public/manifest.prod.json'), 'utf8')) as ExtensionManifest;

    expect(prodManifest.version).toBe(devManifest.version);
    expect(prodManifest.icons).toEqual({
      '16': 'icons/icon-16.png',
      '32': 'icons/icon-32.png',
      '48': 'icons/icon-48.png',
      '128': 'icons/icon-128.png',
    });
    expect(prodManifest.action?.default_icon).toEqual({
      '16': 'icons/icon-16.png',
      '32': 'icons/icon-32.png',
    });
    expect(prodManifest.host_permissions).toContain('https://www.gstatic.com/*');

    const prodHosts = prodManifest.host_permissions ?? [];
    expect(prodHosts.some((h) => /localhost|127\.0\.0\.1|gateway\.thangterter\.online/i.test(h))).toBe(false);
  });

  it('excludes manifest.prod.json from packaged ZIP archives in package-extension.mjs', () => {
    const script = readFileSync(resolve(__dirname, '../../scripts/package-extension.mjs'), 'utf8');
    expect(script).toContain('manifest.prod.json');
    expect(script).not.toContain('archive.directory(distDir, false)');
  });
});
