// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import React from 'react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { parse as parseCss, type Root } from 'postcss';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DeveloperModeToggle } from '../../src/ui/components/DeveloperModeToggle';
import { CopyButton, SidepanelView } from '../../src/ui/sidepanel/Sidepanel';
import { createSidepanelController } from '../../src/ui/sidepanel/controller';
import { DirectorChatContent } from '../../src/ui/studio/DirectorChatContent';
import { DirectorExecutionTrace } from '../../src/ui/studio/DirectorExecutionTrace';
import { FloatingCopilotDock } from '../../src/ui/studio/FloatingCopilotDock';
import { MediaLibrary } from '../../src/ui/studio/MediaLibrary';
import { NodeLibrary } from '../../src/ui/studio/NodeLibrary';
import { ProjectFolderControl } from '../../src/ui/studio/ProjectFolderControl';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
} from '../../src/ui/studio/SettingsModal';
import { node } from '../../src/ui/studio/model';
import { CustomCombobox } from '../../src/ui/studio/nodes/base/CustomCombobox';
import {
  saveProjectDirectoryHandle,
  type FileSystemDirectoryHandleLike,
  type FileSystemFileHandleLike,
} from '../../src/ui/studio/projectFolderSync';
import { applyTheme } from '../../src/ui/themeSystem';
import { readThemeCss } from '../helpers/readThemeCss';

vi.mock('@xyflow/react', async () => {
  const ReactMod = await import('react');
  return {
    BaseEdge: () => null,
    getBezierPath: () => ['M0 0'],
    Handle: ({ id, type }: { id?: string; type: string }) =>
      ReactMod.createElement('div', { 'data-testid': `handle-${type}-${id}` }),
    Position: { Left: 'left', Right: 'right' },
    useUpdateNodeInternals: () => () => {},
    useReactFlow: () => ({ getNodes: () => [], getEdges: () => [] }),
  };
});

import WorkflowNode from '../../src/ui/studio/WorkflowNode';

const EXTENSION_ROOT = resolve(__dirname, '../..');
const UI_ROOT = resolve(EXTENSION_ROOT, 'src/ui');

function readUiFile(relPath: string): string {
  return readFileSync(resolve(UI_ROOT, relPath), 'utf8');
}

function collectUiFiles(dir: string): string[] {
  const allowedExts = new Set(['.ts', '.tsx', '.css', '.html', '.json']);
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...collectUiFiles(full));
    } else if (allowedExts.has(extname(entry).toLowerCase())) {
      results.push(full);
    }
  }
  return results;
}

function isInsideConditionalAtRule(node: { parent?: unknown }): boolean {
  let cur: { type?: string; name?: string; parent?: unknown } | undefined =
    node.parent as { type?: string; name?: string; parent?: unknown } | undefined;
  while (cur) {
    if (cur.type === 'atrule' && (cur.name === 'media' || cur.name === 'container')) return true;
    cur = cur.parent as { type?: string; name?: string; parent?: unknown } | undefined;
  }
  return false;
}

function getDeclarationsForSelector(
  root: Root,
  selectorPattern: RegExp,
  skipConditionalAtRules = false,
): Record<string, string> {
  const decls: Record<string, string> = {};
  root.walkRules((rule) => {
    if (skipConditionalAtRules && isInsideConditionalAtRule(rule)) return;
    if (selectorPattern.test(rule.selector)) {
      rule.walkDecls((decl) => {
        decls[decl.prop] = decl.value;
      });
    }
  });
  return decls;
}

function collectReducedMotionDeclarations(cssText: string): Array<{ selector: string; prop: string; value: string }> {
  const root = parseCss(cssText);
  const found: Array<{ selector: string; prop: string; value: string }> = [];
  root.walkAtRules('media', (atRule) => {
    const normalized = atRule.params.replace(/\s+/g, ' ').toLowerCase();
    if (!normalized.includes('prefers-reduced-motion: reduce') && !normalized.includes('prefers-reduced-motion:reduce')) {
      return;
    }
    atRule.walkRules((rule) => {
      rule.walkDecls((decl) => {
        found.push({
          selector: rule.selector.replace(/\s+/g, ' ').trim(),
          prop: decl.prop.toLowerCase(),
          value: decl.value.replace(/\s+/g, ' ').trim(),
        });
      });
    });
  });
  return found;
}

function createMemoryDirectoryHandle(name: string): FileSystemDirectoryHandleLike {
  const files = new Map<string, Blob>();
  const dirs = new Map<string, FileSystemDirectoryHandleLike>();
  const handle: FileSystemDirectoryHandleLike = {
    kind: 'directory',
    name,
    async queryPermission() {
      return 'granted';
    },
    async requestPermission() {
      return 'granted';
    },
    async getDirectoryHandle(subName: string, options?: { create?: boolean }) {
      const existing = dirs.get(subName);
      if (existing) return existing;
      if (!options?.create) throw new Error(`Missing dir: ${subName}`);
      const created = createMemoryDirectoryHandle(subName);
      dirs.set(subName, created);
      return created;
    },
    async getFileHandle(fileName: string, options?: { create?: boolean }): Promise<FileSystemFileHandleLike> {
      if (!files.has(fileName) && !options?.create) {
        throw new Error(`Missing file: ${fileName}`);
      }
      return {
        kind: 'file',
        name: fileName,
        async getFile() {
          const blob = files.get(fileName);
          if (!blob) throw new Error(`Missing file: ${fileName}`);
          return blob;
        },
        async createWritable() {
          const chunks: BlobPart[] = [];
          return {
            async write(data: string | Blob | Uint8Array) {
              chunks.push(data instanceof Uint8Array ? new Uint8Array(data) : data);
            },
            async close() {
              files.set(fileName, new Blob(chunks));
            },
          };
        },
      };
    },
  };
  return handle;
}

describe('Impeccable UI craft & anti-regression guards', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.style.colorScheme = '';
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  describe('1) Bottom-docked AI Director height unlock contract', () => {
    it('opens at max height on show, resets to max when reopened, and allows pointer and keyboard resize up to host.clientHeight - 28', () => {
      localStorage.setItem('flowgraph.copilotDockPosition.v1', 'right');
      localStorage.setItem('flowgraph.copilotDockHeight.v1', '320');
      localStorage.setItem('flowgraph.copilotDockHeight.v2', '320');

      const { container } = render(
        React.createElement(
          'div',
          { className: 'copilot-workspace' },
          React.createElement(FloatingCopilotDock, {
            activeProject: { projectId: 'proj-bottom-resize-1' },
          }),
        ),
      );

      const host = container.querySelector('.copilot-workspace') as HTMLElement;
      const panel = container.querySelector('.copilot-dock-panel') as HTMLElement;
      expect(host).toBeTruthy();
      expect(panel).toBeTruthy();
      expect(host.dataset.copilotDock).toBe('bottom');

      const separator = screen.getByRole('separator', {
        name: 'Thay đổi kích thước khung AI Director',
      });
      expect(separator.classList.contains('divider-top')).toBe(true);
      expect(separator.getAttribute('aria-orientation')).toBe('horizontal');

      const maxDockHeight = Number(separator.getAttribute('aria-valuemax'));
      expect(maxDockHeight).toBeGreaterThanOrEqual(900);
      expect(separator.getAttribute('aria-valuenow')).toBe(String(maxDockHeight));
      expect(host.style.getPropertyValue('--copilot-height')).toBe(`${maxDockHeight}px`);

      // Drag downward from clamped 952px host height -> shrinks to 320px, then drag upward back to host.clientHeight - 28 (952px).
      Object.defineProperty(host, 'clientHeight', { configurable: true, value: 980 });
      const rectSpy = vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue({
        width: 680,
        height: 952,
        top: 16,
        left: 100,
        right: 780,
        bottom: 968,
        x: 100,
        y: 16,
        toJSON: () => ({}),
      });

      fireEvent.pointerDown(separator, { button: 0, clientY: 200 });
      fireEvent.pointerMove(window, { clientY: 832 });
      fireEvent.pointerUp(window, { clientY: 832 });

      expect(separator.getAttribute('aria-valuenow')).toBe('320');
      expect(host.style.getPropertyValue('--copilot-height')).toBe('320px');

      rectSpy.mockReturnValue({
        width: 680,
        height: 320,
        top: 640,
        left: 100,
        right: 780,
        bottom: 960,
        x: 100,
        y: 640,
        toJSON: () => ({}),
      });

      fireEvent.pointerDown(separator, { button: 0, clientY: 700 });
      fireEvent.pointerMove(window, { clientY: 0 });
      fireEvent.pointerUp(window, { clientY: 0 });

      expect(separator.getAttribute('aria-valuenow')).toBe('952');
      expect(host.style.getPropertyValue('--copilot-height')).toBe('952px');
      expect(localStorage.getItem('flowgraph.copilotDockHeight.v2')).toBe('952');

      // Hiding & reopening chat restores --copilot-height back to maxDockHeight.
      fireEvent.click(screen.getByRole('button', { name: 'Thu gọn lịch sử hội thoại' }));
      fireEvent.click(screen.getByRole('button', { name: 'Hiện hội thoại AI Director' }));
      expect(host.style.getPropertyValue('--copilot-height')).toBe(`${maxDockHeight}px`);

      // On a tall 1200px host, keyboard ArrowUp clamps at host.clientHeight - 28 (1172px) without dipping under legacy caps.
      cleanup();
      const tallRender = render(
        React.createElement(
          'div',
          { className: 'copilot-workspace' },
          React.createElement(FloatingCopilotDock, {
            activeProject: { projectId: 'proj-bottom-resize-2' },
          }),
        ),
      );
      const tallHost = tallRender.container.querySelector('.copilot-workspace') as HTMLElement;
      const tallPanel = tallRender.container.querySelector('.copilot-dock-panel') as HTMLElement;
      Object.defineProperty(tallHost, 'clientHeight', { configurable: true, value: 1200 });
      vi.spyOn(tallPanel, 'getBoundingClientRect').mockReturnValue({
        width: 680,
        height: 320,
        top: 860,
        left: 100,
        right: 780,
        bottom: 1180,
        x: 100,
        y: 860,
        toJSON: () => ({}),
      });

      const tallSep = screen.getByRole('separator', {
        name: 'Thay đổi kích thước khung AI Director',
      });
      fireEvent.pointerDown(tallSep, { button: 0, clientY: 1100 });
      fireEvent.pointerMove(window, { clientY: 0 });
      fireEvent.pointerUp(window, { clientY: 0 });

      expect(tallSep.getAttribute('aria-valuenow')).toBe('1172');
      expect(tallHost.style.getPropertyValue('--copilot-height')).toBe('1172px');

      // Keyboard ArrowUp also respects host.clientHeight - 28 ceiling.
      Object.defineProperty(tallHost, 'clientHeight', { configurable: true, value: 760 });
      vi.spyOn(tallPanel, 'getBoundingClientRect').mockReturnValue({
        width: 680,
        height: 725,
        top: 20,
        left: 100,
        right: 780,
        bottom: 745,
        x: 100,
        y: 20,
        toJSON: () => ({}),
      });
      fireEvent.keyDown(tallSep, { key: 'ArrowUp' });
      expect(tallSep.getAttribute('aria-valuenow')).toBe('732');
    });

    it('keeps directorChatSurface.css bottom-dock calc(100% - 28px), width min(680px, calc(100% - 120px)), and 8px .divider-top without 44vh', () => {
      const cssText = readUiFile('studio/directorChatSurface.css');
      const root = parseCss(cssText);

      let bottomDockDecls: Record<string, string> | null = null;
      let dividerTopDecls: Record<string, string> | null = null;
      const legacyBottomClampMatches: string[] = [];

      root.walkRules((rule) => {
        const normalizedSelector = rule.selector.replace(/\s+/g, ' ').trim();
        if (
          !isInsideConditionalAtRule(rule) &&
          normalizedSelector ===
          '.studio-app .copilot-workspace[data-copilot-dock="bottom"] > .copilot-dock-panel.copilot-docked-sidebar'
        ) {
          bottomDockDecls = {};
          rule.walkDecls((decl) => {
            bottomDockDecls![decl.prop] = decl.value.replace(/\s+/g, ' ').trim();
          });
        }
        if (
          !isInsideConditionalAtRule(rule) &&
          normalizedSelector ===
          '.studio-app .copilot-workspace[data-copilot-dock="bottom"] > .copilot-dock-panel.copilot-docked-sidebar > .copilot-resize-divider.divider-top'
        ) {
          dividerTopDecls = {};
          rule.walkDecls((decl) => {
            dividerTopDecls![decl.prop] = decl.value.replace(/\s+/g, ' ').trim();
          });
        }
        if (normalizedSelector.includes('data-copilot-dock="bottom"')) {
          rule.walkDecls((decl) => {
            if (/44vh/i.test(decl.value)) {
              legacyBottomClampMatches.push(`${normalizedSelector} { ${decl.prop}: ${decl.value} }`);
            }
          });
        }
      });

      expect(legacyBottomClampMatches).toEqual([]);
      expect(bottomDockDecls).not.toBeNull();
      expect(bottomDockDecls!['width']).toBe('min(680px, calc(100% - 120px))');
      expect(bottomDockDecls!['height']).toBe('min(var(--copilot-height, calc(100% - 28px)), calc(100% - 28px))');
      expect(bottomDockDecls!['max-height']).toBe('calc(100% - 28px)');

      expect(dividerTopDecls).not.toBeNull();
      expect(dividerTopDecls!['height']).toBe('8px');
    });

    it('keeps 07-director-extensions.css free of 38vh or 40vh clamps on bottom-dock rules', () => {
      const cssText = readUiFile('styles/07-director-extensions.css');
      const root = parseCss(cssText);
      const bottomPanelRules: Array<{ selector: string; height?: string; maxHeight?: string }> = [];

      root.walkRules((rule) => {
        const normalizedSelector = rule.selector.replace(/\s+/g, ' ').trim();
        if (
          normalizedSelector.includes('data-copilot-dock="bottom"') &&
          normalizedSelector.includes('.copilot-dock-panel:not(.copilot-dock-collapsed)')
        ) {
          const entry: { selector: string; height?: string; maxHeight?: string } = {
            selector: normalizedSelector,
          };
          rule.walkDecls((decl) => {
            if (decl.prop === 'height') entry.height = decl.value;
            if (decl.prop === 'max-height') entry.maxHeight = decl.value;
          });
          bottomPanelRules.push(entry);
        }
      });

      expect(bottomPanelRules.length).toBeGreaterThanOrEqual(2);
      for (const entry of bottomPanelRules) {
        const combined = `${entry.height ?? ''} ${entry.maxHeight ?? ''}`;
        expect(combined).not.toMatch(/\b(?:38|40|44)vh\b/i);
      }
    });
  });

  describe('2) Anti-regression guards for prior UI removals & code-splitting', () => {
    it('contains zero occurrences of the removed "ĐƯỜNG ỐNG LÀM PHIM AI" string across src/ui', () => {
      const files = collectUiFiles(UI_ROOT);
      expect(files.length).toBeGreaterThan(20);

      const matches: string[] = [];
      for (const file of files) {
        const text = readFileSync(file, 'utf8');
        const normalized = text.replace(/\s+/g, ' ');
        if (/đường ống làm phim ai/iu.test(normalized)) {
          matches.push(file);
        }
      }
      expect(matches).toEqual([]);
    });

    it('preserves exact boundFolder.name as accessible label in ProjectFolderControl and falls back when unbound', async () => {
      const origWarn = console.warn;
      vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
        if (String(args[0] ?? '').includes('Could not persist directory handle to IndexedDB')) return;
        origWarn(...args);
      });
      const boundProjectId = 'proj-folder-guard-1';
      const memDir = createMemoryDirectoryHandle('Phim_Craft_Guard');
      await saveProjectDirectoryHandle(boundProjectId, memDir);

      render(
        React.createElement(ProjectFolderControl, {
          projectId: boundProjectId,
          projectName: 'Phim Craft',
          workflowId: 'main',
          workflowName: 'Main',
          nodes: [],
          edges: [],
          isGraphEditable: true,
          runStatus: 'ready',
          onApplyHandoff: vi.fn(),
        }),
      );

      const boundBtn = await screen.findByRole('button', { name: 'Phim_Craft_Guard' });
      expect(boundBtn.getAttribute('aria-label')).toBe('Phim_Craft_Guard');
      expect(boundBtn.getAttribute('aria-label')).not.toContain('Thư mục dự án:');

      cleanup();

      render(
        React.createElement(ProjectFolderControl, {
          projectId: 'proj-folder-unbound-2',
          projectName: 'Phim Trống',
          workflowId: 'main',
          workflowName: 'Main',
          nodes: [],
          edges: [],
          isGraphEditable: true,
          runStatus: 'ready',
          onApplyHandoff: vi.fn(),
        }),
      );

      const unboundBtn = screen.getByRole('button', { name: 'Thư mục dự án' });
      expect(unboundBtn.getAttribute('aria-label')).toBe('Thư mục dự án');
    });

    it('keeps SettingsModalDialog.tsx lazy-loaded in main.tsx while SettingsModal.tsx has zero React or lucide imports', () => {
      const settingsSrc = readUiFile('studio/SettingsModal.tsx');
      const settingsAst = ts.createSourceFile(
        'SettingsModal.tsx',
        settingsSrc,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
      );

      const forbiddenModules: string[] = [];
      let hasJsxNode = false;

      const visitSettings = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
          const mod = node.moduleSpecifier.text;
          if (/^(?:react|react-dom|lucide-react)(?:\/|$)/.test(mod) || mod.includes('SettingsModalDialog')) {
            forbiddenModules.push(mod);
          }
        }
        if (
          ts.isCallExpression(node) &&
          node.expression.kind === ts.SyntaxKind.ImportKeyword &&
          node.arguments[0] &&
          ts.isStringLiteral(node.arguments[0])
        ) {
          const mod = node.arguments[0].text;
          if (/^(?:react|react-dom|lucide-react)(?:\/|$)/.test(mod) || mod.includes('SettingsModalDialog')) {
            forbiddenModules.push(mod);
          }
        }
        if (
          ts.isJsxElement(node) ||
          ts.isJsxSelfClosingElement(node) ||
          ts.isJsxFragment(node)
        ) {
          hasJsxNode = true;
        }
        ts.forEachChild(node, visitSettings);
      };
      visitSettings(settingsAst);

      expect(forbiddenModules).toEqual([]);
      expect(hasJsxNode).toBe(false);

      // Runtime check: SettingsModal helpers load and persist settings without any UI component mount.
      saveSettings({ ...DEFAULT_SETTINGS, aiModel: 'cx/gpt-5.6-luna' });
      expect(loadSettings().aiModel).toBe('cx/gpt-5.6-luna');

      const mainSrc = readUiFile('studio/main.tsx');
      const mainAst = ts.createSourceFile(
        'main.tsx',
        mainSrc,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
      );

      const staticDialogImports: string[] = [];
      const staticSettingsImports: string[] = [];
      let hasLazyDialogImport = false;

      const visitMain = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
          const mod = node.moduleSpecifier.text;
          if (mod === './SettingsModalDialog') {
            staticDialogImports.push(mod);
          }
          if (mod === './SettingsModal' && node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings)) {
            for (const el of node.importClause.namedBindings.elements) {
              staticSettingsImports.push(el.name.text);
            }
          }
        }
        if (
          ts.isCallExpression(node) &&
          node.getText(mainAst).includes('lazy') &&
          node.getText(mainAst).includes("import('./SettingsModalDialog')")
        ) {
          hasLazyDialogImport = true;
        }
        ts.forEachChild(node, visitMain);
      };
      visitMain(mainAst);

      expect(staticDialogImports).toEqual([]);
      expect(hasLazyDialogImport).toBe(true);
      expect(staticSettingsImports).not.toContain('SettingsModal');
      expect(staticSettingsImports).not.toContain('SettingsModalDialog');
    });
  });

  describe('3) Motion & light/dark theme safety contracts', () => {
    it('enforces prefers-reduced-motion: reduce in both Sidepanel and Studio stylesheets', () => {
      const sidepanelPolishDecls = collectReducedMotionDeclarations(readUiFile('sidepanel/workspace-polish.css'));
      expect(sidepanelPolishDecls.length).toBeGreaterThan(0);
      expect(sidepanelPolishDecls.some((d) => d.prop === 'animation' && d.value.startsWith('none'))).toBe(true);
      expect(sidepanelPolishDecls.some((d) => d.prop === 'transition' && d.value.startsWith('none'))).toBe(true);

      const studioMotionDecls = collectReducedMotionDeclarations(readUiFile('studio/studio-motion.css'));
      expect(studioMotionDecls.length).toBeGreaterThan(0);
      expect(
        studioMotionDecls.some(
          (d) =>
            d.selector.includes('.studio-app *') &&
            d.prop === 'animation-duration' &&
            d.value.includes('.01ms'),
        ),
      ).toBe(true);
      expect(
        studioMotionDecls.some(
          (d) =>
            d.selector.includes('.studio-app *') &&
            d.prop === 'transition-duration' &&
            d.value.includes('.01ms'),
        ),
      ).toBe(true);

      const directorSurfaceDecls = collectReducedMotionDeclarations(readUiFile('studio/directorChatSurface.css'));
      const directorExtDecls = collectReducedMotionDeclarations(readUiFile('styles/07-director-extensions.css'));
      expect(directorSurfaceDecls.length).toBeGreaterThan(0);
      expect(directorExtDecls.length).toBeGreaterThan(0);
    });

    it('preserves Studio and Sidepanel light/dark theme tokens and switches document theme atomically', () => {
      const tokensRoot = parseCss(readUiFile('styles/01-tokens.css'));
      const studioDark = getDeclarationsForSelector(tokensRoot, /html\[data-theme="modern-minimal-dark"\]/);
      const studioLight = getDeclarationsForSelector(tokensRoot, /html\[data-theme="modern-minimal-light"\]/);

      for (const token of ['--bg', '--panel', '--panel-2', '--line', '--text', '--text-muted', '--accent', '--cta-bg', '--danger-text']) {
        expect(studioDark[token], `Studio dark missing ${token}`).toBeTruthy();
        expect(studioLight[token], `Studio light missing ${token}`).toBeTruthy();
      }
      expect(studioDark['--bg']).not.toBe(studioLight['--bg']);
      expect(studioDark['--panel']).not.toBe(studioLight['--panel']);
      expect(studioDark['--text']).not.toBe(studioLight['--text']);

      const sidepanelRoot = parseCss(readUiFile('sidepanel/workspace-polish.css'));
      const sideDark = getDeclarationsForSelector(sidepanelRoot, /html\[data-theme="modern-minimal-dark"\]/);
      const sideLight = getDeclarationsForSelector(sidepanelRoot, /html\[data-theme="modern-minimal-light"\]/);

      for (const token of ['--sp-bg', '--sp-card-bg', '--sp-border', '--sp-text', '--sp-text-muted', '--sp-primary']) {
        expect(sideDark[token], `Sidepanel dark missing ${token}`).toBeTruthy();
        expect(sideLight[token], `Sidepanel light missing ${token}`).toBeTruthy();
      }
      expect(sideDark['--sp-bg']).not.toBe(sideLight['--sp-bg']);
      expect(sideDark['--sp-text']).not.toBe(sideLight['--sp-text']);

      const fullThemeRoot = parseCss(readThemeCss(resolve(UI_ROOT, 'theme.css')));
      const lightDock = getDeclarationsForSelector(
        fullThemeRoot,
        /html\[data-theme="modern-minimal-light"\]\s+\.studio-app\s+\.copilot-dock-panel$/,
      );
      const lightCollapsedDock = getDeclarationsForSelector(
        fullThemeRoot,
        /html\[data-theme="modern-minimal-light"\]\s+\.studio-app\s+\.copilot-dock-panel\.copilot-dock-collapsed/,
      );
      expect(lightDock['background']).toBeTruthy();
      expect(lightCollapsedDock['background']).toBe('#f8fafc');

      expect(applyTheme('modern-minimal-light')).toBe('modern-minimal-light');
      expect(document.documentElement.getAttribute('data-theme')).toBe('modern-minimal-light');
      expect(document.documentElement.style.colorScheme).toBe('light');

      expect(applyTheme('modern-minimal-dark')).toBe('modern-minimal-dark');
      expect(document.documentElement.getAttribute('data-theme')).toBe('modern-minimal-dark');
      expect(document.documentElement.style.colorScheme).toBe('dark');
    });
  });

  describe('4) Wave 1 Impeccable craft, typography, token & overflow guards', () => {
    it('replaces the delay clock emoji with an aria-hidden SVG icon, enforces tabular-nums, and clears image-branch manual errors on edit', () => {
      const delayNode = node('delay-guard-1', 'delay', 0, 0, { config: { delaySeconds: '2.5' } });
      const { container } = render(
        React.createElement(WorkflowNode, {
          id: delayNode.id,
          data: delayNode.data,
          selected: false,
        } as React.ComponentProps<typeof WorkflowNode>),
      );

      expect(container.textContent).not.toContain('⏱');
      const iconHost = container.querySelector('.delay-timer-icon') as HTMLElement;
      expect(iconHost).toBeTruthy();
      expect(iconHost.getAttribute('aria-hidden')).toBe('true');
      expect(iconHost.querySelector('svg')).toBeTruthy();

      const delayBody = container.querySelector('.compact-delay-body') as HTMLElement;
      const delayInput = screen.getByLabelText('Thời gian chờ (giây)') as HTMLInputElement;
      const delayUnit = container.querySelector('.delay-unit') as HTMLElement;
      expect(delayBody.style.fontVariantNumeric).toBe('tabular-nums');
      expect(delayInput.style.fontVariantNumeric).toBe('tabular-nums');
      expect(delayUnit.style.fontVariantNumeric).toBe('tabular-nums');

      const wfNodeSrc = readUiFile('studio/WorkflowNode.tsx');
      expect(wfNodeSrc).not.toContain('⏱');

      cleanup();

      const imgInputNode = node('img-in-guard-1', 'imageInput', 0, 0);
      render(
        React.createElement(WorkflowNode, {
          id: imgInputNode.id,
          data: imgInputNode.data,
          selected: false,
        } as React.ComponentProps<typeof WorkflowNode>),
      );

      fireEvent.click(screen.getByRole('button', { name: 'Chọn media Flow có sẵn' }));
      fireEvent.click(screen.getByRole('button', { name: 'Liên kết media' }));
      expect(screen.getByRole('alert')).toBeTruthy();

      fireEvent.change(screen.getByLabelText('Mã media'), { target: { value: 'm-123' } });
      expect(screen.queryByRole('alert')).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'Liên kết media' }));
      expect(screen.getByRole('alert')).toBeTruthy();

      fireEvent.change(screen.getByLabelText('Mã dự án Google Flow'), { target: { value: 'p-456' } });
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('exposes accessible code copy states, trace counters, and semantic CSS tokens in AI Director', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText },
      });

      render(
        React.createElement(DirectorChatContent, {
          text: '```ts\nconst shot = 1;\n```',
        }),
      );

      const copyBtn = screen.getByRole('button', { name: 'Sao chép mã' });
      expect(copyBtn.getAttribute('data-copy-state')).toBe('idle');
      expect(copyBtn.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');

      fireEvent.click(copyBtn);
      await waitFor(() => {
        expect(writeText).toHaveBeenCalledWith('const shot = 1;');
        expect(copyBtn.getAttribute('data-copy-state')).toBe('copied');
      });

      cleanup();

      const traceRender = render(
        React.createElement(DirectorExecutionTrace, {
          status: 'success',
          active: false,
          steps: [
            { id: 's1', type: 'tool_call', timestamp: 1000, title: 'Call', details: '', toolName: 'validate_graph', toolArgs: {} },
            { id: 's2', type: 'tool_result', timestamp: 3000, title: 'Result', details: '', toolName: 'validate_graph', toolResult: { valid: true } },
          ],
        }),
      );
      expect(screen.getByText('1/1 tool đã phản hồi')).toBeTruthy();
      for (const svg of traceRender.container.querySelectorAll('svg')) {
        expect(svg.getAttribute('aria-hidden')).toBe('true');
      }

      const directorCss = readUiFile('studio/directorChatSurface.css');
      const directorRoot = parseCss(directorCss);
      const tabularSelectors = [
        '.director-execution-count',
        '.director-tool-time',
        '.director-tool-detail time',
        '.director-chat-shell .director-chat-table',
        '.director-chat-shell .director-chat-ordered>li::marker',
        '.director-table-toolbar-meta',
      ];
      for (const sel of tabularSelectors) {
        const decls = getDeclarationsForSelector(directorRoot, new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
        expect(decls['font-variant-numeric'], `Missing tabular-nums on ${sel}`).toBe('tabular-nums');
      }

      const badTokens: string[] = [];
      directorRoot.walkDecls((decl) => {
        if (/var\(--(?:success|danger|warning)(?=[,\s)])/.test(decl.value)) {
          badTokens.push(`${decl.prop}: ${decl.value}`);
        }
      });
      expect(badTokens).toEqual([]);

      const awaitingDot = getDeclarationsForSelector(
        directorRoot,
        /^\.copilot-docked-sidebar \.director-collapsed-dot\.is-awaiting_approval$/,
      );
      expect(awaitingDot['background']).toContain('--color-warning');

      expect(getDeclarationsForSelector(directorRoot, /^\.director-chat-status\.is-awaiting_approval$/)['color']).toContain('--color-warning');
      expect(getDeclarationsForSelector(directorRoot, /^\.director-tool-row\.tone-review .director-tool-state$/)['color']).toContain('--color-warning');

      const extRoot = parseCss(readUiFile('styles/07-director-extensions.css'));
      const stepDecls = getDeclarationsForSelector(extRoot, /^\.agent-step-item$/);
      expect(stepDecls['border-left']).toBeUndefined();
      expect(stepDecls['border']).toBeTruthy();
      const popoverDecls = getDeclarationsForSelector(extRoot, /^\.compatible-nodes-popover-menu$/);
      expect(popoverDecls['font-family']).toBeUndefined();
    });

    it('separates DeveloperModeToggle hint from .checkbox-row and keeps Sidepanel typography, tabular-nums & overflow guards intact', async () => {
      vi.stubGlobal('chrome', {
        storage: {
          local: {
            get: vi.fn().mockResolvedValue({}),
            set: vi.fn().mockResolvedValue(undefined),
          },
          onChanged: {
            addListener: vi.fn(),
            removeListener: vi.fn(),
          },
        },
      });

      const { container } = render(React.createElement(DeveloperModeToggle));
      const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
      const checkboxRow = container.querySelector('.checkbox-row') as HTMLElement;
      const hint = container.querySelector('small.input-hint') as HTMLElement;
      expect(checkboxRow).toBeTruthy();
      expect(hint).toBeTruthy();
      expect(checkboxRow.contains(hint)).toBe(false);
      expect(checkbox.getAttribute('aria-describedby')).toBe(hint.id);
      expect(hint.style.overflowWrap).toBe('anywhere');
      expect(hint.style.fontVariantNumeric).toBe('tabular-nums');

      cleanup();

      const controller = createSidepanelController(
        {
          healthCheck: async () => ({ account: { state: 'CONNECTED' }, flow: { state: 'READY' } }),
          listProjects: async () => ({ projects: [], source: 'runtime' }),
          selectProject: async (projectId) => ({ projectId, selectedAt: '' }),
        },
        async () => false,
      );
      const sideRender = render(
        React.createElement(SidepanelView, {
          state: controller.getSnapshot(),
          controller,
          lastRun: null,
        }),
      );
      expect(screen.getByText('Đang kết nối Google Flow...')).toBeTruthy();
      expect(sideRender.container.textContent).not.toContain('KẾT NỐI KHÔNG GIAN SÁNG TẠO');
      expect(sideRender.container.querySelector('.sp-eyebrow')).toBeNull();
      expect(sideRender.container.querySelector('.sp-connection-line')).toBeNull();

      const sideBaseRoot = parseCss(readUiFile('sidepanel/sidepanel.css'));
      const sidePolishRoot = parseCss(readUiFile('sidepanel/workspace-polish.css'));
      expect(Object.keys(getDeclarationsForSelector(sideBaseRoot, /^\.sp-eyebrow$/))).toEqual([]);
      expect(Object.keys(getDeclarationsForSelector(sideBaseRoot, /^\.sp-connection-line$/))).toEqual([]);

      expect(getDeclarationsForSelector(sideBaseRoot, /^\.sp-meta$/)['font-variant-numeric']).toBe('tabular-nums');
      expect(getDeclarationsForSelector(sideBaseRoot, /^\.sp-card-footer code$/)['font-variant-numeric']).toBe('tabular-nums');
      expect(getDeclarationsForSelector(sideBaseRoot, /^\.sp-card-footer code$/)['min-width']).toBe('0');
      expect(getDeclarationsForSelector(sideBaseRoot, /^\.sp-project-info strong$/)['overflow-wrap']).toBe('anywhere');
      expect(getDeclarationsForSelector(sideBaseRoot, /^\.sp-project-info strong$/)['font-variant-numeric']).toBe('tabular-nums');
      expect(getDeclarationsForSelector(sideBaseRoot, /^\.sp-label-row span$/)['font-variant-numeric']).toBe('tabular-nums');

      const coverDecls = getDeclarationsForSelector(sidePolishRoot, /^\.sp-project-cover$/, true);
      expect(coverDecls['height']).toBeUndefined();
      expect(coverDecls['min-height']).toBe('118px');

      const posterAlertDecls = getDeclarationsForSelector(sidePolishRoot, /^\.sp-app \.sp-poster-alerts \.sp-error$/);
      expect(posterAlertDecls['border-radius']).toBe('10px');
      expect(posterAlertDecls['overflow-wrap']).toBe('anywhere');
      expect(getDeclarationsForSelector(sidePolishRoot, /^\.sp-header-project-name$/)['font-variant-numeric']).toBe('tabular-nums');
      expect(getDeclarationsForSelector(sidePolishRoot, /\.sp-project-logo-mark$/)['font-variant-numeric']).toBe('tabular-nums');
    });

    it('enforces native NodeLibrary buttons, unstretched MediaLibrary load-more, CustomCombobox ellipsis, and librarySkills.css grid/tabular guards', () => {
      const setSearch = vi.fn();
      const emptyLib = render(
        React.createElement(NodeLibrary, {
          search: 'zzz-nonexistent-filter',
          setSearch,
          locked: false,
        }),
      );
      const resetFilterBtn = screen.getByRole('button', { name: 'Xóa bộ lọc' });
      fireEvent.click(resetFilterBtn);
      expect(setSearch).toHaveBeenCalledWith('');
      expect(emptyLib.container.querySelector('.sidebar-empty-state')).toBeTruthy();

      cleanup();

      const populatedLib = render(
        React.createElement(NodeLibrary, {
          search: '',
          setSearch: vi.fn(),
          locked: false,
        }),
      );
      const paletteButtons = [...populatedLib.container.querySelectorAll('.palette-node')];
      expect(paletteButtons.length).toBeGreaterThan(5);
      for (const el of paletteButtons) {
        expect(el.tagName).toBe('BUTTON');
        expect(el.getAttribute('type')).toBe('button');
      }

      cleanup();

      const recentItems = Array.from({ length: 40 }, (_, idx) => ({
        id: `rec-${idx}`,
        mediaId: `media-uuid-${idx}`,
        mediaType: 'IMAGE' as const,
        projectId: 'proj-media-guard',
        fileName: `shot-${idx}.png`,
        createdAt: idx + 1,
      }));
      render(
        React.createElement(MediaLibrary, {
          enabled: true,
          state: 'idle',
          recent: recentItems,
          projectId: 'not-a-uuid',
          onSelect: vi.fn(),
          onPickImageFile: vi.fn(),
          onDropFiles: vi.fn(),
        }),
      );
      const showMoreBtn = screen.getByRole('button', { name: 'Hiển thị thêm (36/40)' }) as HTMLButtonElement;
      expect(showMoreBtn.style.flex).toBe('0 0 auto');
      expect(showMoreBtn.style.fontVariantNumeric).toBe('tabular-nums');
      fireEvent.click(showMoreBtn);
      expect(screen.queryByRole('button', { name: /Hiển thị thêm/ })).toBeNull();

      cleanup();

      const combo = render(
        React.createElement(CustomCombobox, {
          id: 'combo-guard',
          activeId: null,
          onToggle: vi.fn(),
          value: 'long-model-id',
          options: [{ value: 'long-model-id', label: 'Very Long Model Name 2026' }],
          onChange: vi.fn(),
        }),
      );
      const comboValue = combo.container.querySelector('.custom-combobox-value') as HTMLElement;
      expect(comboValue.style.minWidth).toBe('0');
      expect(comboValue.style.textOverflow).toBe('ellipsis');
      expect(comboValue.style.fontVariantNumeric).toBe('tabular-nums');

      const libCssRoot = parseCss(readUiFile('studio/librarySkills.css'));
      expect(getDeclarationsForSelector(libCssRoot, /^\.tpl-modal-body$/, true)['grid-template-columns']).toContain('minmax(0,');
      expect(getDeclarationsForSelector(libCssRoot, /^\.sk-body$/, true)['grid-template-columns']).toContain('minmax(0,');
      expect(getDeclarationsForSelector(libCssRoot, /^\.sk-form-grid$/, true)['grid-template-columns']).toContain('minmax(0,');

      for (const minWSelector of ['.tpl-cards-grid', '.tpl-inspector-panel', '.tpl-var-field', '.sk-list', '.sk-detail', '.sk-field']) {
        const decls = getDeclarationsForSelector(libCssRoot, new RegExp(minWSelector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
        expect(decls['min-width'], `Missing min-width: 0 on ${minWSelector}`).toBe('0');
      }

      for (const tabSelector of ['.tpl-cat-btn', '.tpl-node-count', '.tpl-flow-index', '.sk-row-cmd', '.sk-cmd-pill', '.sk-char-count']) {
        const decls = getDeclarationsForSelector(libCssRoot, new RegExp(tabSelector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
        expect(decls['font-variant-numeric'], `Missing tabular-nums on ${tabSelector}`).toBe('tabular-nums');
      }
    });

    it('pins Wave 1 audit-fix guards (search clear icon override, attribute selector safety, CopyButton timer cleanup)', async () => {
      const libCssRoot = parseCss(readUiFile('studio/librarySkills.css'));
      const searchBtnSvgDecls = getDeclarationsForSelector(
        libCssRoot,
        /^\.tpl-search-input-wrap button svg$/,
      );
      expect(searchBtnSvgDecls['position']).toBe('static');
      expect(searchBtnSvgDecls['left']).toBe('auto');
      expect(searchBtnSvgDecls['color']).toBe('currentColor');

      const clearBtnDecls = getDeclarationsForSelector(libCssRoot, /^\.tpl-search-clear-btn$/);
      expect(clearBtnDecls['min-inline-size']).toBe('28px');
      expect(clearBtnDecls['min-block-size']).toBe('28px');

      const templatesModalSrc = readUiFile('studio/TemplatesModal.tsx');
      expect(templatesModalSrc).toContain('className="tpl-search-clear-btn"');

      const compatMenuSrc = readUiFile('studio/nodes/base/CompatibleNodesMenu.tsx');
      expect(compatMenuSrc).not.toContain('data-node-id="${');
      expect(compatMenuSrc).toContain("target.closest?.('.single-port-anchor')");
      expect(compatMenuSrc).toContain("getAttribute('data-node-id') === nodeId");
      expect(compatMenuSrc).toContain("getAttribute('data-port-side') === side");

      const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
      const writeText = vi.fn().mockResolvedValue(undefined);
      vi.useFakeTimers();
      const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      try {
        Object.defineProperty(navigator, 'clipboard', {
          value: { writeText },
          configurable: true,
        });

        const { unmount } = render(
          React.createElement(CopyButton, { text: 'sample-prompt', label: 'Sao chép mẫu' }),
        );
        const btn = screen.getByRole('button', { name: /Sao chép/i });

        fireEvent.click(btn);
        await act(async () => {
          await Promise.resolve();
          await Promise.resolve();
        });
        expect(writeText).toHaveBeenCalledTimes(1);
        expect(btn.textContent).toContain('Đã sao chép');
        const clearsAfterFirstClick = clearTimeoutSpy.mock.calls.length;

        act(() => {
          vi.advanceTimersByTime(1000);
        });
        fireEvent.click(btn);
        await act(async () => {
          await Promise.resolve();
          await Promise.resolve();
        });
        expect(writeText).toHaveBeenCalledTimes(2);
        expect(clearTimeoutSpy.mock.calls.length).toBeGreaterThan(clearsAfterFirstClick);

        act(() => {
          vi.advanceTimersByTime(1000);
        });
        expect(btn.textContent).toContain('Đã sao chép');

        act(() => {
          vi.advanceTimersByTime(1000);
        });
        expect(btn.textContent).toContain('Sao chép');
        expect(btn.textContent).not.toContain('Đã sao chép');

        fireEvent.click(btn);
        await act(async () => {
          await Promise.resolve();
          await Promise.resolve();
        });
        const clearsBeforeUnmount = clearTimeoutSpy.mock.calls.length;

        unmount();
        expect(clearTimeoutSpy.mock.calls.length).toBeGreaterThan(clearsBeforeUnmount);
        act(() => {
          vi.advanceTimersByTime(2500);
        });
        expect(errorSpy).not.toHaveBeenCalled();
      } finally {
        vi.restoreAllMocks();
        vi.useRealTimers();
        if (originalClipboardDescriptor) {
          Object.defineProperty(navigator, 'clipboard', originalClipboardDescriptor);
        } else {
          delete (navigator as unknown as { clipboard?: unknown }).clipboard;
        }
      }
    });
  });
});
