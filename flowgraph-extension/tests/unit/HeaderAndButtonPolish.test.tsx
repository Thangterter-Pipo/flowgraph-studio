// @vitest-environment happy-dom
import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss, { type AtRule, type Declaration, type Rule } from 'postcss';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NodeLibrary } from '../../src/ui/studio/NodeLibrary';
import { FloatingCopilotDock } from '../../src/ui/studio/FloatingCopilotDock';
import { ConnectionPill, CreditsPill } from '../../src/ui/studio/ProjectGate';
import { RunModeControl } from '../../src/ui/studio/RunModeControl';
import { ProjectFolderControl } from '../../src/ui/studio/ProjectFolderControl';

const REPO_ROOT = resolve(__dirname, '..', '..');

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(REPO_ROOT, relPath), 'utf8');
}

function parseCss(relPath: string): postcss.Root {
  return postcss.parse(readRepoFile(relPath), { from: relPath });
}

function getRuleDeclarations(
  root: postcss.Root,
  selectorTest: (selector: string) => boolean,
  options?: { allowMedia?: boolean },
): Map<string, string> {
  const decls = new Map<string, string>();
  root.walkRules((rule: Rule) => {
    if (!options?.allowMedia) {
      let ancestor = rule.parent;
      while (ancestor && ancestor.type !== 'root') {
        if (ancestor.type === 'atrule' && (ancestor as AtRule).name === 'media') {
          return;
        }
        ancestor = ancestor.parent;
      }
    }
    const normalized = rule.selector.replace(/\s+/g, ' ').trim();
    if (!selectorTest(normalized)) return;
    rule.walkDecls((decl: Declaration) => {
      decls.set(decl.prop.toLowerCase(), decl.value.replace(/\s+/g, ' ').trim());
    });
  });
  return decls;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function parseColorOverBg(color: string, bgRgb: [number, number, number]): [number, number, number] {
  const trimmed = color.trim();
  if (trimmed.startsWith('#')) {
    return parseHexRgb(trimmed);
  }
  const rgba = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(trimmed);
  if (!rgba) {
    throw new Error(`Unsupported color format in contrast check: ${color}`);
  }
  const r = Number(rgba[1]);
  const g = Number(rgba[2]);
  const b = Number(rgba[3]);
  const a = rgba[4] !== undefined ? Number(rgba[4]) : 1;
  return [
    Math.round(bgRgb[0] * (1 - a) + r * a),
    Math.round(bgRgb[1] * (1 - a) + g * a),
    Math.round(bgRgb[2] * (1 - a) + b * a),
  ];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const [sr, sg, sb] = [r, g, b].map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return sr * 0.2126 + sg * 0.7152 + sb * 0.0722;
}

function contrastRatio(fg: string, bg: string, surfaceHex: string): number {
  const surface = parseHexRgb(surfaceHex);
  const bgRgb = parseColorOverBg(bg, surface);
  const fgRgb = parseColorOverBg(fg, bgRgb);
  const l1 = relativeLuminance(fgRgb);
  const l2 = relativeLuminance(bgRgb);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Header AI toggle removal & Ctrl+J preservation', () => {
  it('removes .topbar-ai-toggle, unused Sparkles import, and dead directorDockOpen wiring from Studio main.tsx', () => {
    const mainSrc = readRepoFile('src/ui/studio/main.tsx');
    expect(mainSrc).not.toContain('topbar-ai-toggle');
    expect(mainSrc).not.toContain('aria-label="Bật/Tắt khung AI Director"');
    expect(mainSrc).not.toContain('directorDockOpen');
    expect(mainSrc).not.toContain('flowgraph:director-dock-changed');
    expect(mainSrc).not.toMatch(/\bSparkles\b/);
  });

  it('keeps Ctrl+J shortcut and flowgraph:toggle-director-dock working inside FloatingCopilotDock', () => {
    render(
      <div className="copilot-workspace" data-testid="workspace">
        <FloatingCopilotDock nodes={[]} edges={[]} activeProject={{ projectId: 'hdr-ctrl-j-proj' }} />
      </div>,
    );
    const workspace = screen.getByTestId('workspace');
    expect(workspace.dataset.copilotChatVisible).toBe('true');

    fireEvent.keyDown(window, { key: 'j', ctrlKey: true });
    expect(workspace.dataset.copilotChatVisible).toBe('false');

    act(() => {
      window.dispatchEvent(new CustomEvent('flowgraph:toggle-director-dock'));
    });
    expect(workspace.dataset.copilotChatVisible).toBe('true');
  });
});

describe('Studio header uniform 34px sizing & restrained border system', () => {
  it('unifies all Studio topbar controls to exact 34px height, 8px radius, and border-box without stair-stepped overrides', () => {
    const workspaceCss = parseCss('src/ui/studio/professional-workspace.css');

    const unifiedHeader = getRuleDeclarations(
      workspaceCss,
      (sel) =>
        sel.includes('.studio-topbar') &&
        sel.includes('.topbar-actions') &&
        sel.includes('.connection-pill') &&
        sel.includes('.project-folder-trigger'),
    );
    expect(unifiedHeader.get('height')).toBe('34px');
    expect(unifiedHeader.get('min-height')).toBe('34px');
    expect(unifiedHeader.get('min-block-size')).toBe('34px');
    expect(unifiedHeader.get('box-sizing')).toBe('border-box');
    expect(unifiedHeader.get('border-radius')).toBe('8px');

    const creditsPill = getRuleDeclarations(
      workspaceCss,
      (sel) => sel === '.studio-app .studio-topbar .credits-pill',
    );
    expect(creditsPill.get('height')).toBe('34px');
    expect(creditsPill.get('min-height')).toBe('34px');
    expect(creditsPill.get('min-block-size')).toBe('34px');
    expect(creditsPill.get('border-radius')).toBe('8px');
    expect(creditsPill.get('border')).toMatch(/transparent/i);

    const folderTrigger = getRuleDeclarations(
      workspaceCss,
      (sel) =>
        sel.includes('.project-folder-trigger') &&
        !sel.includes(':hover') &&
        !sel.includes(':focus') &&
        !sel.includes('.is-bound') &&
        !sel.includes('.fg-btn-label') &&
        !sel.includes('.topbar-actions'),
    );
    expect(folderTrigger.get('height')).toBe('34px');
    expect(folderTrigger.get('min-height')).toBe('34px');
    expect(folderTrigger.get('min-block-size')).toBe('34px');
    expect(folderTrigger.get('border')).toMatch(/transparent/i);

    const headerIconBtn = getRuleDeclarations(
      workspaceCss,
      (sel) =>
        sel.includes('.studio-topbar') &&
        sel.includes('.fg-icon-btn') &&
        !sel.includes(':hover') &&
        !sel.includes(':focus'),
    );
    expect(headerIconBtn.get('width')).toBe('34px');
    expect(headerIconBtn.get('min-width')).toBe('34px');
    expect(headerIconBtn.get('background')).toBe('transparent');
    expect(headerIconBtn.get('border-color')).toBe('transparent');
  });

  it('uses restrained borderless tonal surfaces for Light/Dark header pills and reserves solid blue strictly for primary CTA', () => {
    const colorSysCss = parseCss('src/ui/styles/06-color-system.css');
    const lightCss = parseCss('src/ui/studio/flowgraph-light.css');
    const workspaceCss = parseCss('src/ui/studio/professional-workspace.css');

    const lightSecondaryHeader = getRuleDeclarations(
      lightCss,
      (sel) =>
        sel.includes('modern-minimal-light') &&
        sel.includes('.studio-topbar') &&
        sel.includes('.connection-pill') &&
        !sel.includes(':hover'),
    );
    expect(lightSecondaryHeader.get('border-color')).toBe('transparent');
    expect(lightSecondaryHeader.get('background')).toMatch(/var\(--panel-2\)|#edf1f6/i);

    const lightPrimary = getRuleDeclarations(
      lightCss,
      (sel) => sel.includes('modern-minimal-light') && sel.includes('.fg-btn-primary:not(:disabled)'),
    );
    expect(lightPrimary.get('background')).toBe('#356be6');
    expect(lightPrimary.get('color')).toBe('#ffffff');
    expect(contrastRatio('#ffffff', '#356be6', '#ffffff')).toBeGreaterThanOrEqual(4.5);

    const darkPrimary = getRuleDeclarations(
      workspaceCss,
      (sel) => sel.includes('body .studio-app .fg-btn-primary:not(:disabled)') && !sel.includes(':hover'),
    );
    expect(darkPrimary.get('background')).toBe('#315fc3');
    expect(darkPrimary.get('color')).toBe('#ffffff');
    expect(contrastRatio('#ffffff', '#315fc3', '#181e27')).toBeGreaterThanOrEqual(4.5);

    // Secondary buttons in 06-color-system must not use harsh full-strength borders at rest
    const lightBtnRest = getRuleDeclarations(
      colorSysCss,
      (sel) => sel === '[data-theme="modern-minimal-light"] .fg-btn:not(.fg-btn-primary):not(.fg-btn-danger)',
    );
    expect(lightBtnRest.get('border-color')).not.toBe('#d7dee8');
  });

  it('renders Studio header controls cleanly with accessible roles and labels', () => {
    render(
      <header className="studio-topbar">
        <div className="topbar-actions">
          <ConnectionPill state="online" label="user@example.com" onRefresh={vi.fn()} icon={<span />} className="account-pill" />
          <CreditsPill accountState="CONNECTED" credits={{ credits: 1050 }} onRefresh={vi.fn()} />
          <ProjectFolderControl
            projectId="p1"
            projectName="Demo"
            workflowId="main"
            workflowName="Main"
            nodes={[]}
            edges={[]}
            isGraphEditable
            runStatus="ready"
            onApplyHandoff={vi.fn()}
          />
          <RunModeControl
            running={false}
            disabled={false}
            menuOpen={false}
            onMenuChange={vi.fn()}
            onContinue={vi.fn()}
            onRestart={vi.fn()}
            onStop={vi.fn()}
          />
        </div>
      </header>,
    );

    expect(screen.getByRole('button', { name: /user@example\.com/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /1\.050 tín dụng/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thư mục dự án' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Chạy' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tùy chọn chạy' })).toBeInTheDocument();
  });
});

describe('Sidebar filter pills unified FlowGraph Blue & WCAG AA contrast (Light & Dark)', () => {
  it('eliminates hardcoded dark-black (#141d2c) and neon-purple (#a855f7) active pill rules across owned CSS files', () => {
    const layoutSrc = readRepoFile('src/ui/styles/02-studio-layout.css');
    const colorSrc = readRepoFile('src/ui/styles/06-color-system.css');
    const workspaceSrc = readRepoFile('src/ui/studio/professional-workspace.css');
    const lightSrc = readRepoFile('src/ui/studio/flowgraph-light.css');

    const layoutCss = parseCss('src/ui/styles/02-studio-layout.css');
    const baseFilterActive = getRuleDeclarations(layoutCss, (sel) => sel === '.filter-pill-btn.active');
    expect(baseFilterActive.get('background')).not.toBe('#141d2c');
    expect(baseFilterActive.get('border-color')).not.toBe('#a855f7');
    expect(baseFilterActive.get('background')).toContain('--accent-soft');

    for (const [name, text] of [
      ['02-studio-layout.css', layoutSrc],
      ['06-color-system.css', colorSrc],
      ['professional-workspace.css', workspaceSrc],
      ['flowgraph-light.css', lightSrc],
    ] as const) {
      expect(text, `${name} must not retain neon purple #a855f7`).not.toMatch(/#a855f7/i);
    }

    const sidepanelNavActive = getRuleDeclarations(layoutCss, (sel) => sel === '.sidepanel-nav-tab.active');
    expect(sidepanelNavActive.get('color') ?? '').not.toContain('purple');

    const sidebarPillActive = getRuleDeclarations(layoutCss, (sel) => sel === '.sidebar-pill-btn.active');
    expect(sidebarPillActive.get('color')).not.toMatch(/#a78bfa/i);

    const demoChipActive = getRuleDeclarations(layoutCss, (sel) => sel === '.demo-chip.active');
    expect(demoChipActive.get('color')).not.toMatch(/#d7c3ff/i);
  });

  it('enforces uniform 28px height, transparent rest border, and WCAG AA (>= 4.5:1) FlowGraph Blue active pill in BOTH Light and Dark', () => {
    const workspaceCss = parseCss('src/ui/studio/professional-workspace.css');
    const lightCss = parseCss('src/ui/studio/flowgraph-light.css');

    const basePill = getRuleDeclarations(
      workspaceCss,
      (sel) =>
        sel.includes('.filter-pill-btn') &&
        !sel.includes(':hover') &&
        !sel.includes('.active') &&
        !sel.includes('aria-pressed'),
    );
    expect(basePill.get('height')).toBe('28px');
    expect(basePill.get('min-height')).toBe('28px');
    expect(basePill.get('border-color')).toBe('transparent');

    const darkActive = getRuleDeclarations(
      workspaceCss,
      (sel) =>
        sel.includes('not([data-theme*="light"])') &&
        sel.includes('.filter-pill-btn') &&
        sel.includes('.active'),
    );
    expect(darkActive.get('background')).toBeTruthy();
    expect(darkActive.get('color')).toBeTruthy();
    expect(
      contrastRatio(darkActive.get('color')!, darkActive.get('background')!, '#1b222e'),
    ).toBeGreaterThanOrEqual(4.5);

    const lightActive = getRuleDeclarations(
      lightCss,
      (sel) =>
        sel.includes('modern-minimal-light') &&
        sel.includes('.filter-pill-btn') &&
        sel.includes('.active'),
    );
    expect(lightActive.get('background')).toBeTruthy();
    expect(lightActive.get('color')).toBeTruthy();
    expect(
      contrastRatio(lightActive.get('color')!, lightActive.get('background')!, '#ffffff'),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('toggles active filter pill state cleanly in NodeLibrary', () => {
    render(<NodeLibrary search="" setSearch={vi.fn()} locked={false} />);

    const allBtn = screen.getByRole('button', { name: 'Tất cả' });
    const imgBtn = screen.getByRole('button', { name: 'Ảnh' });
    const vidBtn = screen.getByRole('button', { name: 'Video' });
    const utilBtn = screen.getByRole('button', { name: 'Tiện ích' });

    expect(allBtn).toHaveAttribute('aria-pressed', 'true');
    expect(allBtn.classList.contains('active')).toBe(true);
    expect(imgBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(vidBtn);
    expect(vidBtn).toHaveAttribute('aria-pressed', 'true');
    expect(vidBtn.classList.contains('active')).toBe(true);
    expect(allBtn).toHaveAttribute('aria-pressed', 'false');
    expect(allBtn.classList.contains('active')).toBe(false);

    expect(utilBtn).toBeDisabled();
    fireEvent.click(utilBtn);
    expect(utilBtn).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByText('Storyboard 9-Grid')).toBeNull();
    expect(screen.queryByText('Xóa watermark video')).not.toBeNull();
    expect(screen.queryByText('Xóa watermark ảnh')).toBeNull();
  });
});

describe('Cascade alignment for search containers & inputs in owned CSS files', () => {
  it('keeps 38px .sidebar-modern-search geometry with transparent rest border and borderless inner input across Dark and Light', () => {
    const workspaceCss = parseCss('src/ui/studio/professional-workspace.css');
    const lightCss = parseCss('src/ui/studio/flowgraph-light.css');
    const colorSysCss = parseCss('src/ui/styles/06-color-system.css');

    const darkSearch = getRuleDeclarations(
      workspaceCss,
      (sel) => sel === 'html:not([data-theme*="light"]) body .sidebar-modern-search',
    );
    expect(darkSearch.get('border')).toMatch(/transparent/i);

    const lightSearch = getRuleDeclarations(
      lightCss,
      (sel) => sel === 'html[data-theme="modern-minimal-light"] body .sidebar-modern-search',
    );
    expect(lightSearch.get('height')).toBe('38px');
    expect(lightSearch.get('min-height')).toBe('38px');
    expect(lightSearch.get('margin-bottom')).toBe('14px');
    expect(lightSearch.get('border')).toMatch(/transparent/i);

    const lightInnerInput = getRuleDeclarations(
      lightCss,
      (sel) => sel === 'html[data-theme="modern-minimal-light"] body .sidebar-modern-search input',
    );
    expect(lightInnerInput.get('border')).toBe('0');
    expect(lightInnerInput.get('background')).toBe('transparent');

    const colorSysInnerInput = getRuleDeclarations(
      colorSysCss,
      (sel) => sel.includes('.sidebar-modern-search input') && sel.includes('.tpl-search-input-wrap input') && !sel.includes('::placeholder'),
    );
    expect(colorSysInnerInput.get('border')).toBe('0');
    expect(colorSysInnerInput.get('box-shadow')).toBe('none');
  });
});

describe('Studio Light Mode 3-tier surface hierarchy & WCAG edge/node contrast', () => {
  it('enforces Light canvas (#e8edf4), WCAG >= 3:1 edge tokens, visible selected node border, and Info Blue MCP unlock banner', () => {
    const tokensCss = parseCss('src/ui/styles/01-tokens.css');
    const lightCss = parseCss('src/ui/studio/flowgraph-light.css');
    const copilotSrc = readRepoFile('src/ui/studio/FloatingCopilotDock.tsx');

    const lightTokens = getRuleDeclarations(
      tokensCss,
      (sel) => sel === 'html[data-theme="modern-minimal-light"]',
    );
    const canvasBg = lightTokens.get('--bg');
    expect(canvasBg).toBe('#e8edf4');
    expect(lightTokens.get('--panel')).toBe('#ffffff');

    for (const token of ['--edge-purple', '--edge-blue', '--edge-green', '--edge-orange']) {
      const color = lightTokens.get(token);
      expect(color, `${token} must be defined in Light theme`).toBeTruthy();
      expect(
        contrastRatio(color!, canvasBg!, '#ffffff'),
        `${token} (${color}) must meet WCAG >= 3:1 non-text contrast on ${canvasBg}`,
      ).toBeGreaterThanOrEqual(3.0);
    }

    const selectedNode = getRuleDeclarations(
      lightCss,
      (sel) =>
        sel.includes('modern-minimal-light') &&
        sel.includes('.flow-card-stitch.media-first-node.selected'),
    );
    expect(selectedNode.get('border-color')).toBe('#356be6');

    expect(copilotSrc).toContain('copilot-mcp-locked-banner');
    expect(copilotSrc).toContain('Về Chat AI');
  });
});
