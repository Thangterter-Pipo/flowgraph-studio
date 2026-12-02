// @vitest-environment happy-dom
import React from 'react';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss, { type Declaration, type Rule } from 'postcss';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SidepanelView } from '../../src/ui/sidepanel/Sidepanel';
import { createSidepanelController } from '../../src/ui/sidepanel/controller';
import { THEME_SETTINGS_STORAGE_KEY } from '../../src/ui/themeSystem';

const REPO_ROOT = resolve(__dirname, '..', '..');

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(REPO_ROOT, relPath), 'utf8');
}

function getThemeDecls(cssRelPath: string, selectorMatch: string): Map<string, string> {
  const root = postcss.parse(readRepoFile(cssRelPath), { from: cssRelPath });
  const map = new Map<string, string>();
  root.walkRules((rule: Rule) => {
    const selectors = rule.selectors ?? [rule.selector];
    if (!selectors.some((sel) => sel.trim() === selectorMatch)) return;
    rule.walkDecls((decl: Declaration) => {
      map.set(decl.prop.toLowerCase(), decl.value.trim());
    });
  });
  return map;
}

describe('FlowGraph FG monogram logo & Light/Dark Sidepanel hero artwork', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.setAttribute('data-theme', 'modern-minimal-dark');
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('uses an SVG FG monogram inside .fg-symbol in both Studio and Side Panel', async () => {
    const controller = createSidepanelController(
      {
        healthCheck: async () => ({
          account: { state: 'DISCONNECTED' },
          flow: { state: 'DISCONNECTED' },
        }),
        listProjects: async () => ({ projects: [], source: 'runtime' }),
        selectProject: async (projectId) => ({ projectId, selectedAt: '' }),
      },
      async () => false,
    );
    await controller.refresh();

    const { container } = render(
      <SidepanelView state={controller.getSnapshot()} controller={controller} lastRun={null} />,
    );

    const symbol = container.querySelector('.sp-logo .fg-symbol');
    expect(symbol).not.toBeNull();
    expect(symbol?.querySelector('svg.fg-symbol-svg')).not.toBeNull();
    expect(symbol?.querySelector('path.fg-logo-f')).not.toBeNull();
    expect(symbol?.querySelector('path.fg-logo-g')).not.toBeNull();
    expect(symbol?.querySelector('circle.point')).not.toBeNull();

    const studioMainSrc = readRepoFile('src/ui/studio/main.tsx');
    expect(studioMainSrc).toContain('FlowGraphLogo');
    expect(studioMainSrc).not.toContain('<i className="stem"');
  });

  it('defines distinct Light and Dark FG logo CSS tokens in Studio and Side Panel', () => {
    const studioDark = getThemeDecls('src/ui/styles/01-tokens.css', 'html[data-theme="modern-minimal-dark"]');
    const studioLight = getThemeDecls('src/ui/styles/01-tokens.css', 'html[data-theme="modern-minimal-light"]');
    const panelDark = getThemeDecls('src/ui/sidepanel/workspace-polish.css', 'html[data-theme="modern-minimal-dark"]');
    const panelLight = getThemeDecls('src/ui/sidepanel/workspace-polish.css', 'html[data-theme="modern-minimal-light"]');

    for (const token of ['--fg-logo-bg-top', '--fg-logo-bg-bottom', '--fg-logo-f', '--fg-logo-g', '--fg-logo-node']) {
      expect(studioDark.get(token)).toBeTruthy();
      expect(studioLight.get(token)).toBeTruthy();
      expect(studioDark.get(token)).not.toBe(studioLight.get(token));
      expect(panelDark.get(token)).toBe(studioDark.get(token));
      expect(panelLight.get(token)).toBe(studioLight.get(token));
    }
  });

  it('ships redesigned Light and Dark Side Panel hero images and switches smoothly with theme', async () => {
    for (const rel of ['public/sidepanel-hero.jpg', 'public/sidepanel-hero-light.jpg']) {
      const fullPath = resolve(REPO_ROOT, rel);
      expect(existsSync(fullPath), `missing ${rel}`).toBe(true);
      expect(statSync(fullPath).size).toBeGreaterThan(10_000);
    }

    localStorage.setItem(THEME_SETTINGS_STORAGE_KEY, JSON.stringify({ theme: 'modern-minimal-dark' }));
    const controller = createSidepanelController(
      {
        healthCheck: async () => ({
          account: { state: 'DISCONNECTED' },
          flow: { state: 'DISCONNECTED' },
        }),
        listProjects: async () => ({ projects: [], source: 'runtime' }),
        selectProject: async (projectId) => ({ projectId, selectedAt: '' }),
      },
      async () => false,
    );
    await controller.refresh();

    const { container } = render(
      <SidepanelView state={controller.getSnapshot()} controller={controller} lastRun={null} />,
    );

    const img = container.querySelector<HTMLImageElement>('img.sp-poster-img');
    expect(img?.getAttribute('src')).toBe('./sidepanel-hero.jpg');

    fireEvent.click(screen.getByRole('button', { name: 'Chuyển sang giao diện sáng' }));
    expect(container.querySelector<HTMLImageElement>('img.sp-poster-img')?.getAttribute('src')).toBe('./sidepanel-hero-light.jpg');

    fireEvent.click(screen.getByRole('button', { name: 'Chuyển sang giao diện tối' }));
    expect(container.querySelector<HTMLImageElement>('img.sp-poster-img')?.getAttribute('src')).toBe('./sidepanel-hero.jpg');
  });

  it('ships adaptive Light/Dark FG favicon.svg and Chrome manifest icons (16, 32, 48, 128)', () => {
    const favicon = readRepoFile('public/favicon.svg');
    expect(favicon).not.toContain('#8d4df7');
    expect(favicon).toContain('prefers-color-scheme');
    expect(favicon).toContain('fg-logo-f');
    expect(favicon).toContain('fg-logo-g');

    const manifest = JSON.parse(readRepoFile('public/manifest.json')) as {
      icons?: Record<string, string>;
      action?: { default_icon?: Record<string, string> };
    };
    expect(manifest.icons).toBeDefined();
    expect(manifest.action?.default_icon).toBeDefined();
    for (const sz of ['16', '32', '48', '128']) {
      const iconPath = manifest.icons?.[sz];
      expect(iconPath).toBe(`icons/icon-${sz}.png`);
      const fullPath = resolve(REPO_ROOT, 'public', iconPath!);
      expect(existsSync(fullPath), `missing public/${iconPath}`).toBe(true);
      expect(statSync(fullPath).size).toBeGreaterThan(200);
    }
  });
});
