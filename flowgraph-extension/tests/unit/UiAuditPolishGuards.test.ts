import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readThemeCss } from '../helpers/readThemeCss';
const read = (file: string) =>
  file === 'theme.css'
    ? readThemeCss(resolve(__dirname, '../../src/ui', file))
    : readFileSync(resolve(__dirname, '../../src/ui', file), 'utf8');

describe('UI audit P0 guard and P1/P2 polish contracts', () => {
  it('guards any nonempty canvas on reset and template replacement via in-app ConfirmDialog', () => {
    const src = read('studio/main.tsx');
    const reset = src.split('const resetWorkflow = useCallback(')[1]?.split('const validate =')[0] ?? '';
    const performApply = src.split('const performApplyTemplate = useCallback(')[1]?.split('const applyTemplate = useCallback(')[0] ?? '';
    const apply = src.split('const applyTemplate = useCallback(')[1]?.split('// Hook listener')[0] ?? '';
    expect(reset).toMatch(/nodes\.length \|\| edges\.length[\s\S]*setConfirmSpec/);
    expect(reset.indexOf('setConfirmSpec')).toBeLessThan(reset.indexOf('performResetWorkflow'));
    expect(apply).toMatch(/(?:liveNodes|nodes)\.length \|\| (?:liveEdges|edges)\.length[\s\S]*setConfirmSpec/);
    expect(apply.indexOf('setConfirmSpec')).toBeLessThan(apply.lastIndexOf("performApplyTemplate(template, 'replace')"));
    expect(apply).toContain('return false');
    expect(apply).toContain("return performApplyTemplate(template, 'replace')");
    expect(performApply).toContain('return true');
    expect(src).toContain('<ConfirmDialog spec={confirmSpec}');
    expect(src).not.toMatch(/if \(confirmed\) resetWorkflow\(\)/);
    expect(src).not.toMatch(/window\.(confirm|alert|prompt)\s*\(/);
  });
  it('does not close template modal if user cancels replacement', () => {
    const modal = read('studio/TemplatesModal.tsx');
    expect(modal).toContain("onApplyTemplate: (template: WorkflowTemplate, options?: { mode?: 'replace' | 'append' }) => boolean");
    expect(modal).toMatch(/if \([^)]*onApplyTemplate\((?:tpl|resolvedForApply)\)\) onClose\(\)/);
    expect(modal).toContain("if (liveTpl && onApplyTemplate(liveTpl, { mode: 'replace' })) onClose()");
    expect(modal).toContain("if (liveTpl && onApplyTemplate(liveTpl, { mode: 'append' })) onClose()");
  });
  it('keeps responsive account/credits and scrollbar space', () => {
    const css = read('sidepanel/workspace-polish.css');
    expect(css).toContain('.sp-account .sp-credits-pill { flex:0 0 auto;');
    expect(css).toContain('text-overflow:ellipsis; white-space:nowrap');
    expect(css).toContain('scrollbar-gutter:stable');
  });
  it('uses light-aware surface tokens for the Copilot dock', () => {
    const css = read('theme.css');
    expect(css).toContain('html[data-theme="modern-minimal-light"] .studio-app .copilot-dock-panel');
    expect(css).toMatch(/background:\s*#f8fafc\b/);
    expect(css).toContain('.studio-app .copilot-empty-hint');
    expect(css).toContain('.studio-app .copilot-textarea-wrapper:focus-within');
  });
  it('offers a nonpersistent API key visibility toggle and auto-save explanation', () => {
    const modal = read('studio/SettingsModalDialog.tsx');
    expect(modal).toContain("const [showApiKey, setShowApiKey] = useState(false)");
    expect(modal).toContain("type={showApiKey ? 'text' : 'password'}");
    expect(modal).toContain('aria-pressed={showApiKey}');
    expect(modal).toContain('Thay đổi được lưu tự động.');
    expect(modal).not.toContain('localStorage.setItem(\'flowgraph.aiApiKey');
  });
  it('guards irreversible local media deletion via in-app ConfirmDialog and keeps palette filters usable', () => {
    const media = read('studio/MediaLibrary.tsx');
    // Current Media Library is project-scoped, read-only for existing media.
    // It exposes no destructive local delete action, so a legacy local-delete
    // confirmation handler is no longer part of this component's contract.
    expect(media).not.toContain('handleDeleteLocal');
    expect(media).not.toContain('removeFileFromLocalLibrary(');
    expect(media).not.toMatch(/window\.(confirm|alert|prompt)\s*\(/);
    const tpl = read('studio/TemplatesModal.tsx');
    expect(tpl).not.toMatch(/window\.(confirm|alert|prompt)\s*\(/);
    const css = read('theme.css');
    expect(css).toContain('.studio-app .node-library:not(.media-library-sidebar) .sidebar-filter-pills');
    expect(css).toContain('.studio-app .media-first-node .node-collapse-btn');
  });
  it('keeps node search clear accessible and Media copy Vietnamese', () => {
    const palette = read('studio/NodeLibrary.tsx');
    expect(palette).toContain('aria-label="Xóa tìm kiếm node"');
    const media = read('studio/MediaLibrary.tsx');
    expect(media).toContain("['all', 'Tất cả']");
    expect(media).toContain("['IMAGE', 'Ảnh']");
    expect(media).toContain('Tìm media dự án Flow...');
  });
  it('protects popover and toolbar from clipping and undersized actions', () => {
    const css = read('theme.css');
    expect(css).toMatch(/\.studio-app \.copilot-canvas-actions details\s*\{\s*overflow:\s*visible;\s*\}/);
    expect(css).toMatch(/min-width:\s*160px/);
    expect(css).toMatch(/\.studio-app \.composer-round-submit\s*\{[^}]*width:\s*36px;[^}]*height:\s*36px;/);
    const directorCss = read('studio/directorChatSurface.css');
    expect(directorCss).toMatch(/\.copilot-docked-sidebar \.copilot-approval-card\s*\{[^}]*flex:\s*0 0 auto;/);
    expect(directorCss).toMatch(/\.director-chat-shell\s*\{[^}]*flex:\s*1 1 0%;/);
  });
});
