// @vitest-environment happy-dom
import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse as parseCss, type AtRule, type Declaration, type Root, type Rule } from 'postcss';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { FloatingCopilotDock } from '../../src/ui/studio/FloatingCopilotDock';
import { MediaLibrary } from '../../src/ui/studio/MediaLibrary';
import { NodeLibrary } from '../../src/ui/studio/NodeLibrary';

const EXTENSION_ROOT = resolve(__dirname, '../..');
const UI_ROOT = resolve(EXTENSION_ROOT, 'src/ui');

function readUiCss(relPath: string): string {
  return readFileSync(resolve(UI_ROOT, relPath), 'utf8');
}

function parseUiCss(relPath: string): Root {
  return parseCss(readUiCss(relPath), { from: relPath });
}

function isInsideConditionalAtRule(rule: Rule): boolean {
  let ancestor = rule.parent;
  while (ancestor && ancestor.type !== 'root') {
    if (ancestor.type === 'atrule' && ['media', 'container'].includes((ancestor as AtRule).name)) {
      return true;
    }
    ancestor = ancestor.parent;
  }
  return false;
}

function normalizeSelector(sel: string): string {
  return sel.replace(/\s+/g, ' ').trim();
}

function getLastDeclarations(
  root: Root,
  selectorMatch: string | RegExp,
  options?: { includeConditional?: boolean },
): Record<string, string> {
  const decls: Record<string, string> = {};
  root.walkRules((rule) => {
    if (!options?.includeConditional && isInsideConditionalAtRule(rule)) return;
    const selectors = (rule.selectors ?? [rule.selector]).map(normalizeSelector);
    const matched = selectors.some((sel) =>
      typeof selectorMatch === 'string' ? sel === normalizeSelector(selectorMatch) : selectorMatch.test(sel),
    );
    if (!matched) return;
    rule.walkDecls((decl: Declaration) => {
      decls[decl.prop.toLowerCase()] = decl.value.replace(/\s+/g, ' ').trim();
    });
  });
  return decls;
}

function hasRuleMatching(
  root: Root,
  selectorMatch: RegExp,
  predicate: (decls: Record<string, string>, selector: string) => boolean,
): boolean {
  let found = false;
  root.walkRules((rule) => {
    if (found || isInsideConditionalAtRule(rule)) return;
    const selectors = (rule.selectors ?? [rule.selector]).map(normalizeSelector);
    const matchingSelector = selectors.find((sel) => selectorMatch.test(sel));
    if (!matchingSelector) return;
    const decls: Record<string, string> = {};
    rule.walkDecls((decl: Declaration) => {
      decls[decl.prop.toLowerCase()] = decl.value.replace(/\s+/g, ' ').trim();
    });
    if (predicate(decls, matchingSelector)) {
      found = true;
    }
  });
  return found;
}

function isBorderless(decls: Record<string, string>): boolean {
  const border = decls['border'] ?? '';
  const borderColor = decls['border-color'] ?? '';
  return (
    border === '0' ||
    border === 'none' ||
    border.startsWith('0 ') ||
    border.includes('transparent') ||
    borderColor === 'transparent'
  );
}

describe('Textbox & AI Director Composer Craft Polish', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  describe('1) Double-border search input bug fix & hover/focus-only border (Screenshot 4)', () => {
    it('strips inner border/background/shadow/outline from .sidebar-modern-search input and .media-library-search input at high specificity', () => {
      const extRoot = parseUiCss('styles/07-director-extensions.css');

      expect(
        hasRuleMatching(
          extRoot,
          /sidebar-modern-search input/,
          (d) =>
            (d['border'] === '0' || d['border'] === 'none') &&
            d['background'] === 'transparent' &&
            d['box-shadow'] === 'none' &&
            (d['outline'] === 'none' || d['outline'] === '0'),
        ),
        'Expected .sidebar-modern-search input to enforce border: 0; background: transparent; box-shadow: none; outline: none;',
      ).toBe(true);

      // Must override [data-theme="modern-minimal-light"] input:not([type="search"]) (0,2,1) and :focus (0,3,1) in 04-film-and-modals.css
      expect(
        hasRuleMatching(
          extRoot,
          /html\[data-theme\] body \.studio-app .*sidebar-modern-search.*input/,
          (d) =>
            (d['border'] === '0' || d['border'] === 'none') &&
            d['background'] === 'transparent' &&
            d['box-shadow'] === 'none',
        ),
        'Expected high-specificity rule beating Light theme input:not([type="search"]) border leak',
      ).toBe(true);

      expect(
        hasRuleMatching(
          extRoot,
          /html\[data-theme\] body \.studio-app .*media-library-search.*input/,
          (d) =>
            (d['border'] === '0' || d['border'] === 'none') &&
            d['background'] === 'transparent' &&
            d['box-shadow'] === 'none',
        ),
        'Expected high-specificity borderless inner input rule for .media-library-search input',
      ).toBe(true);
    });

    it('keeps .sidebar-modern-search and .media-library-search borderless on a tonal fill at rest, revealing subtle border on :hover and soft accent on :focus-within', () => {
      const extRoot = parseUiCss('styles/07-director-extensions.css');

      // High-specificity rest state beating flowgraph-light.css (0,2,2) and professional-workspace.css (0,2,2)
      const restSearch = getLastDeclarations(
        extRoot,
        /^html\[data-theme\] body \.studio-app \.sidebar-modern-search$/,
      );
      expect(restSearch['border']).toBe('1px solid transparent');
      expect(restSearch['background']).toMatch(/var\(--(?:panel-2|surface-input)\)/);

      const hoverSearch = getLastDeclarations(
        extRoot,
        /^html\[data-theme\] body \.studio-app \.sidebar-modern-search:hover$/,
      );
      expect(hoverSearch['border-color']).toMatch(/var\(--line/);

      const focusSearch = getLastDeclarations(
        extRoot,
        /^html\[data-theme\] body \.studio-app \.sidebar-modern-search:focus-within$/,
      );
      expect(focusSearch['border-color']).toMatch(/var\(--accent/);
      expect(focusSearch['box-shadow']).toMatch(/var\(--accent-soft/);

      const v2Root = parseUiCss('styles/05-themes-and-media-v2.css');
      const mediaRest = getLastDeclarations(v2Root, /^\.media-library-search$/);
      expect(isBorderless(mediaRest)).toBe(true);
      const mediaHover = getLastDeclarations(v2Root, /^\.media-library-search:hover$/);
      expect(mediaHover['border-color']).toMatch(/var\(--line/);
    });

    it('renders NodeLibrary and MediaLibrary search inputs inside composite search wrappers', () => {
      const { container } = render(
        React.createElement(NodeLibrary, {
          search: '',
          setSearch: vi.fn(),
          locked: false,
        }),
      );
      const wrapper = container.querySelector('.sidebar-modern-search');
      const input = container.querySelector('#sidebar-node-search');
      expect(wrapper).toBeTruthy();
      expect(input).toBeTruthy();
      expect(wrapper!.contains(input)).toBe(true);

      cleanup();

      const media = render(
        React.createElement(MediaLibrary, {
          enabled: true,
          state: 'idle',
          recent: [],
          projectId: 'proj-search-polish',
          onSelect: vi.fn(),
          onPickImageFile: vi.fn(),
          onDropFiles: vi.fn(),
        }),
      );
      const mediaWrap = media.container.querySelector('.media-library-search');
      const mediaInput = mediaWrap?.querySelector('input');
      expect(mediaWrap).toBeTruthy();
      expect(mediaInput).toBeTruthy();
    });
  });

  describe('2) System-wide textbox hover/focus-only subtle border rule', () => {
    it('enforces transparent rest border -> subtle hover border -> soft accent focus on Settings, Node, and Inspector textboxes', () => {
      const v2Root = parseUiCss('styles/05-themes-and-media-v2.css');
      const nodesRoot = parseUiCss('styles/03-canvas-nodes.css');
      const extRoot = parseUiCss('styles/07-director-extensions.css');

      for (const sel of [
        /^\.form-input$/,
        /^\.form-select$/,
        /^\.character-name-input$/,
        /^\.delay-input-box$/,
        /^\.provider-media-field$/,
      ]) {
        const rest = getLastDeclarations(v2Root, sel);
        expect(isBorderless(rest), `Expected ${sel} in 05-themes-and-media-v2.css to have transparent/0 border at rest`).toBe(true);
      }

      expect(
        hasRuleMatching(v2Root, /^\.form-input:hover/, (d) => /var\(--line/.test(d['border-color'] ?? '')),
        'Expected .form-input:hover subtle border in 05-themes-and-media-v2.css',
      ).toBe(true);
      expect(
        hasRuleMatching(v2Root, /^\.character-name-input:hover$/, (d) => /var\(--line/.test(d['border-color'] ?? '')),
        'Expected .character-name-input:hover subtle border',
      ).toBe(true);
      expect(
        hasRuleMatching(v2Root, /^\.delay-input-box:hover$/, (d) => /var\(--line/.test(d['border-color'] ?? '')),
        'Expected .delay-input-box:hover subtle border',
      ).toBe(true);

      for (const sel of [/^\.prompt-textarea$/, /^\.form-control$/, /^\.flow-node-textarea$/]) {
        const rest = getLastDeclarations(nodesRoot, sel);
        expect(isBorderless(rest), `Expected ${sel} in 03-canvas-nodes.css to have transparent/0 border at rest`).toBe(true);
      }

      // High-specificity system-wide cascade winner in 07-director-extensions.css beating 04 & 06
      const extRest = getLastDeclarations(
        extRoot,
        /^html\[data-theme\] body \.studio-app \.form-input$/,
      );
      expect(isBorderless(extRest), 'Expected high-specificity borderless rest rule for .form-input in 07-director-extensions.css').toBe(true);

      const extHover = getLastDeclarations(
        extRoot,
        /^html\[data-theme\] body \.studio-app \.form-input:hover:not\(:disabled\)$/,
      );
      expect(extHover['border-color']).toMatch(/var\(--line/);

      const extFocus = getLastDeclarations(
        extRoot,
        /^html\[data-theme\] body \.studio-app \.form-input:focus:not\(:disabled\)$/,
      );
      expect(extFocus['border-color']).toMatch(/var\(--accent/);
      expect(extFocus['box-shadow']).toMatch(/var\(--accent-soft/);

      // Ensure textboxes no longer get the heavy 4px rgba(80, 139, 255, 0.35) halo on click/focus
      expect(
        hasRuleMatching(
          extRoot,
          /^input:focus-visible$/,
          (d) => (d['box-shadow'] ?? '').includes('0 0 0 4px'),
        ),
        'Expected text inputs to drop the heavy 4px focus-visible halo',
      ).toBe(false);
    });

    it('keeps AI Director composer shell clean at rest -> subtle hover -> soft focus-within, with borderless inner textarea', () => {
      const directorRoot = parseUiCss('studio/directorChatSurface.css');

      const composer = getLastDeclarations(
        directorRoot,
        /^\.studio-app \.copilot-dock-panel\.copilot-director-compact\.copilot-docked-sidebar \.copilot-panel-composer$/,
      );
      expect(isBorderless(composer)).toBe(true);

      const composerHover = getLastDeclarations(
        directorRoot,
        /^\.studio-app \.copilot-dock-panel\.copilot-director-compact\.copilot-docked-sidebar \.copilot-panel-composer:hover$/,
      );
      expect(composerHover['border-color']).toMatch(/var\(--line/);

      const composerFocus = getLastDeclarations(
        directorRoot,
        /^\.studio-app \.copilot-dock-panel\.copilot-director-compact\.copilot-docked-sidebar \.copilot-panel-composer:focus-within$/,
      );
      expect(composerFocus['border-color']).toMatch(/var\(--accent/);
      expect(composerFocus['box-shadow']).toMatch(/var\(--accent-soft/);

      const textarea = getLastDeclarations(
        directorRoot,
        /^\.studio-app \.copilot-dock-panel\.copilot-director-compact\.copilot-docked-sidebar \.copilot-pure-textarea$/,
      );
      expect(textarea['border']).toBe('0');
      expect(textarea['background']).toBe('transparent');

      const modelSearch = getLastDeclarations(directorRoot, /^\.copilot-docked-sidebar \.model-popup-search$/);
      expect(isBorderless(modelSearch)).toBe(true);
      const modelSearchHover = getLastDeclarations(directorRoot, /^\.copilot-docked-sidebar \.model-popup-search:hover$/);
      expect(modelSearchHover['border-color']).toMatch(/var\(--line/);
    });
  });

  describe('3) AI Director Composer footer uniform 30px height, descender-safe text & borderless tonal pills (Screenshot 3)', () => {
    it('equalizes ALL 6 composer footer controls to 30px height with borderless/ghost styling and descender-safe line-height', () => {
      const directorRoot = parseUiCss('studio/directorChatSurface.css');

      const ghostBtn = getLastDeclarations(
        directorRoot,
        /^\.studio-app \.copilot-dock-panel\.copilot-director-compact\.copilot-docked-sidebar \.composer-ghost-btn$/,
      );
      expect(ghostBtn['height']).toBe('30px');
      expect(ghostBtn['width']).toBe('30px');
      expect(ghostBtn['box-sizing']).toBe('border-box');
      expect(ghostBtn['display']).toBe('inline-flex');
      expect(ghostBtn['align-items']).toBe('center');
      expect(isBorderless(ghostBtn)).toBe(true);

      const modelWrap = getLastDeclarations(
        directorRoot,
        /^\.copilot-docked-sidebar \.composer-model-selector$/,
      );
      expect(modelWrap['display']).toBe('inline-flex');
      expect(modelWrap['align-items']).toBe('center');
      expect(modelWrap['height']).toBe('30px');

      const modelTrigger = getLastDeclarations(
        directorRoot,
        /^\.studio-app \.copilot-dock-panel\.copilot-director-compact\.copilot-docked-sidebar \.composer-model-trigger$/,
      );
      expect(modelTrigger['height']).toBe('30px');
      expect(modelTrigger['box-sizing']).toBe('border-box');
      expect(modelTrigger['display']).toBe('inline-flex');
      expect(modelTrigger['align-items']).toBe('center');
      expect(Number(modelTrigger['line-height'])).toBeGreaterThanOrEqual(1.2);
      expect(isBorderless(modelTrigger)).toBe(true);

      const modelText = getLastDeclarations(
        directorRoot,
        /^\.copilot-docked-sidebar \.model-trigger-text$/,
      );
      expect(Number(modelText['line-height'])).toBeGreaterThanOrEqual(1.25);

      const autopilot = getLastDeclarations(
        directorRoot,
        /^\.studio-app \.copilot-dock-panel\.copilot-director-compact\.copilot-docked-sidebar \.composer-autopilot-toggle$/,
      );
      expect(autopilot['height']).toBe('30px');
      expect(autopilot['box-sizing']).toBe('border-box');
      expect(Number(autopilot['line-height'])).toBeGreaterThanOrEqual(1.2);
      expect(isBorderless(autopilot)).toBe(true);

      const autopilotActive = getLastDeclarations(
        directorRoot,
        /^\.studio-app \.copilot-dock-panel\.copilot-director-compact\.copilot-docked-sidebar \.composer-autopilot-toggle\.is-active$/,
      );
      expect(autopilotActive['background']).toMatch(/var\(--accent-soft/);
      expect(autopilotActive['color']).toMatch(/var\(--accent/);
      expect(isBorderless(autopilotActive)).toBe(true);

      const autopilotActiveLight = getLastDeclarations(
        directorRoot,
        /^html\[data-theme\*="light"\] \.studio-app \.copilot-dock-panel\.copilot-director-compact\.copilot-docked-sidebar \.composer-autopilot-toggle\.is-active$/,
      );
      expect(autopilotActiveLight['background']).toMatch(/var\(--accent-soft/);
      expect(autopilotActiveLight['color']).toMatch(/var\(--accent/);
      expect(isBorderless(autopilotActiveLight)).toBe(true);

      const submitBtn = getLastDeclarations(
        directorRoot,
        /^\.studio-app \.copilot-dock-panel\.copilot-director-compact\.copilot-docked-sidebar \.composer-round-submit$/,
      );
      expect(submitBtn['height']).toBe('30px');
      expect(submitBtn['width']).toBe('30px');
      expect(submitBtn['box-sizing']).toBe('border-box');
      expect(isBorderless(submitBtn)).toBe(true);
    });

    it('renders all 7 AI Director composer footer controls in one row', () => {
      const { container } = render(
        React.createElement(
          'div',
          { className: 'studio-app' },
          React.createElement(
            'div',
            { className: 'copilot-workspace' },
            React.createElement(FloatingCopilotDock, {
              activeProject: { projectId: 'proj-composer-polish' },
            }),
          ),
        ),
      );

      expect(screen.getByRole('button', { name: 'Đính kèm tệp' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Mở danh sách kỹ năng AI' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Mở danh sách mẫu quy trình' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Chọn mô hình AI' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Full Autopilot' })).toBeTruthy();
      expect(screen.getByRole('button', { name: /hội thoại AI Director/i })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Gửi yêu cầu' })).toBeTruthy();

      const controls = container.querySelector('.copilot-composer-controls');
      expect(controls?.querySelectorAll('button').length).toBe(7);
    });

    it('never leaks margin-top onto .composer-model-selector inside docked sidebar or director-fixed footer row', () => {
      const museRoot = parseUiCss('studio/museComposerSkin.css');
      const directorRoot = parseUiCss('studio/directorChatSurface.css');

      // No rule in museComposerSkin.css may set a non-zero margin-top on .composer-model-selector
      // without excluding both .copilot-docked-sidebar and .director-fixed.
      const leakySelectors: string[] = [];
      museRoot.walkRules((rule) => {
        const selectors = rule.selectors ?? [rule.selector];
        for (const rawSel of selectors) {
          const sel = rawSel.trim();
          if (!sel.includes('.composer-model-selector')) continue;
          let hasNonZeroMarginTop = false;
          rule.walkDecls((decl) => {
            if (decl.prop.toLowerCase() === 'margin-top' && decl.value.trim() !== '0' && decl.value.trim() !== '0px') {
              hasNonZeroMarginTop = true;
            }
          });
          if (
            hasNonZeroMarginTop
            && (!sel.includes(':not(.copilot-docked-sidebar)') || !sel.includes(':not(.director-fixed)'))
          ) {
            leakySelectors.push(sel);
          }
        }
      });
      expect(leakySelectors).toEqual([]);

      // Docked sidebar footer children must explicitly zero margin so +, /, model pill, and Autopilot stay centerline-aligned.
      const leftChildren = getLastDeclarations(
        directorRoot,
        /^\.copilot-dock-panel\.copilot-director-compact\.copilot-docked-sidebar \.composer-left-tools > \*$/,
      );
      expect(leftChildren['margin']).toBe('0');

      const modelWrap = getLastDeclarations(
        directorRoot,
        /^\.copilot-docked-sidebar \.composer-model-selector$/,
      );
      expect(modelWrap['margin']).toBe('0');
    });
  });

  describe('4) Restrained badge & label borders across canvas nodes, settings & debug drawer', () => {
    it('replaces boxy borders on status badges, experimental badges, and filter pills with clean tonal fills', () => {
      const nodesRoot = parseUiCss('styles/03-canvas-nodes.css');
      const v2Root = parseUiCss('styles/05-themes-and-media-v2.css');
      const extRoot = parseUiCss('styles/07-director-extensions.css');
      const directorRoot = parseUiCss('studio/directorChatSurface.css');

      expect(isBorderless(getLastDeclarations(nodesRoot, /^\.badge-stitch\.ready$/))).toBe(true);
      expect(isBorderless(getLastDeclarations(nodesRoot, /^\.capability-badge\.verified$/))).toBe(true);
      expect(isBorderless(getLastDeclarations(v2Root, /^\.debug-run-outcome\.success$/))).toBe(true);
      expect(isBorderless(getLastDeclarations(v2Root, /^\.chip-true$/))).toBe(true);
      expect(isBorderless(getLastDeclarations(v2Root, /^\.media-library-filters \.filter-pill-btn$/))).toBe(true);
      expect(isBorderless(getLastDeclarations(extRoot, /^\.palette-experimental-badge$/))).toBe(true);
      expect(isBorderless(getLastDeclarations(extRoot, /^\.approval-credits-tag$/))).toBe(true);
      expect(isBorderless(getLastDeclarations(directorRoot, /^\.copilot-docked-sidebar \.approval-scope-chip$/))).toBe(true);
      expect(isBorderless(getLastDeclarations(directorRoot, /^\.copilot-docked-sidebar \.scene-meta-tag$/))).toBe(true);
    });
  });
});
