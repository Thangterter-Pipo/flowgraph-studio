// @vitest-environment happy-dom
import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss, { type AtRule, type Declaration, type Rule } from 'postcss';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ProjectFolderControl } from '../../src/ui/studio/ProjectFolderControl';
import { applyTheme } from '../../src/ui/themeSystem';

const REPO_ROOT = resolve(__dirname, '..', '..');

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(REPO_ROOT, relPath), 'utf8');
}

function parseCss(relPath: string) {
  return postcss.parse(readRepoFile(relPath), { from: relPath });
}

function getDeclarationsForSelector(
  root: postcss.Root,
  selectorMatch: string | RegExp,
  options?: { mediaIncludes?: string },
): Map<string, string> {
  const result = new Map<string, string>();
  root.walkRules((rule: Rule) => {
    let ancestor = rule.parent;
    const mediaParams: string[] = [];
    while (ancestor && ancestor.type !== 'root') {
      if (ancestor.type === 'atrule' && (ancestor as AtRule).name === 'media') {
        mediaParams.push((ancestor as AtRule).params);
      }
      ancestor = ancestor.parent;
    }
    if (options?.mediaIncludes) {
      if (!mediaParams.some((p) => p.includes(options.mediaIncludes!))) return;
    } else if (mediaParams.length > 0) {
      return;
    }
    const selectors = rule.selectors ?? [rule.selector];
    const matched = selectors.some((sel) =>
      typeof selectorMatch === 'string'
        ? sel.trim() === selectorMatch.trim()
        : selectorMatch.test(sel.trim()),
    );
    if (!matched) return;
    rule.walkDecls((decl: Declaration) => {
      result.set(decl.prop.toLowerCase(), decl.value.trim());
    });
  });
  return result;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Save & Export consolidated into ProjectFolderControl', () => {
  it('renders Lưu dự án and Xuất file .json actions inside the folder popover and invokes callbacks', () => {
    const onSaveWorkflow = vi.fn();
    const onExportJson = vi.fn();

    render(
      <ProjectFolderControl
        projectId="proj-save-export-1"
        projectName="Dự án test"
        workflowId="wf-1"
        workflowName="Kịch bản chính"
        nodes={[]}
        edges={[]}
        isGraphEditable
        runStatus="ready"
        onApplyHandoff={vi.fn()}
        onSaveWorkflow={onSaveWorkflow}
        onExportJson={onExportJson}
      />,
    );

    const trigger = screen.getByRole('button', { name: 'Thư mục dự án' });
    fireEvent.click(trigger);

    const saveBtn = screen.getByRole('button', { name: /Lưu dự án/i });
    expect(saveBtn).toBeInTheDocument();
    fireEvent.click(saveBtn);
    expect(onSaveWorkflow).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: 'Thư mục Dự án' })).not.toBeInTheDocument();

    fireEvent.click(trigger);
    const exportBtn = screen.getByRole('button', { name: /Xuất file \.json/i });
    expect(exportBtn).toBeInTheDocument();
    fireEvent.click(exportBtn);
    expect(onExportJson).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: 'Thư mục Dự án' })).not.toBeInTheDocument();
  });

  it('removes standalone Lưu and Xuất buttons from Studio topbar and wires handlers to ProjectFolderControl', () => {
    const mainSrc = readRepoFile('src/ui/studio/main.tsx');
    expect(mainSrc).not.toMatch(/onClick=\{saveCurrent\}[^>]*aria-label="Lưu"/);
    expect(mainSrc).not.toMatch(/onClick=\{exportCurrent\}[^>]*aria-label="Xuất"/);
    expect(mainSrc).toContain('onSaveWorkflow={saveCurrent}');
    expect(mainSrc).toContain('onExportJson={exportCurrent}');
  });
});

describe('Local offline bypass removal', () => {
  it('removes Làm việc Cục bộ (Offline) controls and offlineDraftMode state from Studio UI', () => {
    const gateSrc = readRepoFile('src/ui/studio/ProjectGate.tsx');
    const mainSrc = readRepoFile('src/ui/studio/main.tsx');
    const dockSrc = readRepoFile('src/ui/studio/FloatingCopilotDock.tsx');

    expect(gateSrc).not.toContain('Làm việc Cục bộ');
    expect(gateSrc).not.toContain('localBypass');
    expect(mainSrc).not.toContain('offlineDraftMode');
    expect(mainSrc).not.toContain('onOfflineBypassChange');
    expect(dockSrc).not.toContain('Làm việc Cục bộ');
  });
});

describe('Cross-page Light/Dark theme synchronization', () => {
  it('applyTheme keeps data-theme, root colorScheme, and <meta name="color-scheme"> synchronized', () => {
    let meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'color-scheme');
      meta.setAttribute('content', 'light dark');
      document.head.appendChild(meta);
    }

    applyTheme('modern-minimal-light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('modern-minimal-light');
    expect(document.documentElement.style.colorScheme).toBe('light');
    expect(meta.getAttribute('content')).toBe('light');

    applyTheme('modern-minimal-dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('modern-minimal-dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(meta.getAttribute('content')).toBe('dark');
  });

  it('Studio and Watermark synchronize theme on boot and on cross-tab storage events', () => {
    const studioMainSrc = readRepoFile('src/ui/studio/main.tsx');
    const watermarkHtml = readRepoFile('watermark.html');
    const watermarkMainSrc = readRepoFile('src/ui/watermark/main.ts');
    const watermarkCss = parseCss('src/ui/watermark/watermark.css');

    expect(studioMainSrc).toContain('applyStoredTheme');
    expect(studioMainSrc).toContain('THEME_SETTINGS_STORAGE_KEY');
    expect(studioMainSrc).toMatch(/addEventListener\(['"]storage['"]/);

    expect(watermarkHtml).toMatch(/<meta\s+name="color-scheme"\s+content="light dark"/i);
    expect(watermarkMainSrc).toContain('applyStoredTheme');
    expect(watermarkMainSrc).toContain('THEME_SETTINGS_STORAGE_KEY');
    expect(watermarkMainSrc).toMatch(/addEventListener\(['"]storage['"]/);

    const wmDark = getDeclarationsForSelector(watermarkCss, 'html[data-theme="modern-minimal-dark"]');
    const wmLight = getDeclarationsForSelector(watermarkCss, 'html[data-theme="modern-minimal-light"]');
    expect(wmDark.get('color-scheme')).toBe('dark');
    expect(wmDark.get('--wm-bg')).toBe('#11151c');
    expect(wmLight.get('color-scheme')).toBe('light');
    expect(wmLight.get('--wm-bg')).toBe('#f5f7fb');
  });
});

describe('System-wide CSS layout and Light/Dark theme parity', () => {
  it('defines --text-dim in both Dark and Light tokens in 01-tokens.css', () => {
    const tokensCss = parseCss('src/ui/styles/01-tokens.css');
    const darkTokens = getDeclarationsForSelector(tokensCss, 'html[data-theme="modern-minimal-dark"]');
    const lightTokens = getDeclarationsForSelector(tokensCss, 'html[data-theme="modern-minimal-light"]');

    expect(darkTokens.get('--text-dim')).toBeTruthy();
    expect(lightTokens.get('--text-dim')).toBeTruthy();
    expect(darkTokens.get('--text-dim')).not.toBe(lightTokens.get('--text-dim'));
  });

  it('eliminates dark-only hardcoded colors in SettingsModal, DebugLogDrawer, ExperimentalModal, TemplatesModal, and mobile sidebar', () => {
    const v2Css = parseCss('src/ui/styles/05-themes-and-media-v2.css');
    const nodesCss = parseCss('src/ui/styles/03-canvas-nodes.css');
    const modalsCss = parseCss('src/ui/styles/04-film-and-modals.css');
    const colorSysCss = parseCss('src/ui/styles/06-color-system.css');
    const directorCss = parseCss('src/ui/styles/07-director-extensions.css');

    // SettingsModal readable in Light & Dark
    expect(getDeclarationsForSelector(v2Css, '.form-label').get('color')).toMatch(/^var\(--/);
    expect(getDeclarationsForSelector(v2Css, '.checkbox-label').get('color')).toMatch(/^var\(--/);
    expect(getDeclarationsForSelector(v2Css, '.settings-icon-badge').get('color')).toBe('var(--accent)');

    // DebugLogDrawer aligned to 72px nav dock & themed without dark rgba leaks
    const debugDrawer = getDeclarationsForSelector(v2Css, '.debug-log-drawer');
    expect(debugDrawer.get('left')).toBe('72px');
    expect(debugDrawer.get('max-height')).toContain('dvh');
    expect(getDeclarationsForSelector(v2Css, '.debug-log-header').get('background')).toMatch(/^var\(--/);
    expect(getDeclarationsForSelector(v2Css, '.debug-runs-sidebar').get('background')).toMatch(/^var\(--/);
    expect(getDeclarationsForSelector(v2Css, '.debug-error-box').get('background')).toMatch(/^var\(--/);
    expect(getDeclarationsForSelector(v2Css, '.debug-details-view').get('overscroll-behavior')).toBe('contain');
    expect(getDeclarationsForSelector(v2Css, '.settings-tab-panel').get('overscroll-behavior')).toBe('contain');

    // Experimental modal uses semantic tokens
    expect(getDeclarationsForSelector(nodesCss, '.experimental-modal').get('background')).toMatch(/^var\(--/);
    expect(getDeclarationsForSelector(nodesCss, '.experimental-modal-copy h3').get('color')).toMatch(/^var\(--/);
    expect(getDeclarationsForSelector(nodesCss, '.experimental-node-list > div').get('background')).toMatch(/^var\(--/);

    // Gate & Templates modal layout + color sync
    expect(getDeclarationsForSelector(modalsCss, '.canvas-gate-actions').get('flex-wrap')).toBe('wrap');
    expect(getDeclarationsForSelector(modalsCss, '.run-node-card.failed').get('background')).toMatch(/^var\(--/);
    expect(getDeclarationsForSelector(modalsCss, '.validation-report').get('background')).toMatch(/^var\(--/);
    expect(getDeclarationsForSelector(modalsCss, '.tpl-flow-index').get('background')).toMatch(/^var\(--/);
    expect(getDeclarationsForSelector(modalsCss, '.tpl-primary-apply-btn').get('background')).toMatch(/^var\(--/);

    // Templates inline confirm & active tab follow FlowGraph Blue system
    expect(getDeclarationsForSelector(colorSysCss, '.tpl-inline-confirm').get('background')).toMatch(/^var\(--/);
    expect(getDeclarationsForSelector(colorSysCss, 'html[data-theme] .dock-tab-btn.open-templates-btn.active').get('background')).toBe('var(--cta-bg)');

    // Mobile sidebar aligned to 72px dock and legible in Light mode
    const mobileSidebar = getDeclarationsForSelector(
      directorCss,
      '.studio-main.has-sidebar .node-library.modern-sidebar',
      { mediaIncludes: 'max-width: 768px' },
    );
    expect(mobileSidebar.get('left')).toBe('72px');
    expect(
      getDeclarationsForSelector(directorCss, '.sidebar-modern-title', { mediaIncludes: 'max-width: 768px' }).get('color'),
    ).toBe('var(--text)');
    expect(
      getDeclarationsForSelector(directorCss, '.sidebar-close-btn', { mediaIncludes: 'max-width: 768px' }).get('color'),
    ).toBe('var(--text)');
  });

  it('keeps Light mode workspace layout geometry in sync with Dark mode in flowgraph-light.css', () => {
    const lightCss = parseCss('src/ui/studio/flowgraph-light.css');

    const lightSearch = getDeclarationsForSelector(lightCss, /sidebar-modern-search$/);
    expect(lightSearch.get('height')).toBe('38px');
    expect(lightSearch.get('min-height')).toBe('38px');
    expect(lightSearch.get('margin-bottom')).toBe('14px');

    const lightCatTitle = getDeclarationsForSelector(lightCss, /sidebar-category-title$/);
    expect(lightCatTitle.get('padding')).toBe('7px 8px 4px');

    const lightRunning = getDeclarationsForSelector(lightCss, /flow-card-stitch\.media-first-node\.running$/);
    expect(lightRunning.get('border-color')).toBeTruthy();

    const lightError = getDeclarationsForSelector(lightCss, /flow-card-stitch\.media-first-node\.error$/);
    expect(lightError.get('border-color')).toBeTruthy();

    const lightToolbar = getDeclarationsForSelector(lightCss, /canvas-toolbar$/);
    expect(lightToolbar.get('background')).toBeTruthy();

    const lightNarrowSidebar = getDeclarationsForSelector(
      lightCss,
      /node-library\.modern-sidebar$/,
      { mediaIncludes: 'max-width: 900px' },
    );
    expect(lightNarrowSidebar.get('width')).toBeTruthy();
  });
});
