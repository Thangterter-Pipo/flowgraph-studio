// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  findEditorDownloadControl,
  findEditorResolutionMenuItem,
} from '../../src/background/flowVideoDownloadUi';

function createControlButton(
  iconOrText: string,
  visible: boolean,
  options: { role?: string; inHeader?: boolean; label?: string } = {},
): HTMLButtonElement {
  const b = document.createElement('button');
  b.innerHTML = `<mat-icon>${iconOrText}</mat-icon>${options.label ? `<span>${options.label}</span>` : ''}`;
  if (options.role) b.setAttribute('role', options.role);
  b.getBoundingClientRect = () => ({
    x: 10,
    y: 10,
    left: 10,
    top: 10,
    right: visible ? 50 : 10,
    bottom: visible ? 50 : 10,
    width: visible ? 40 : 0,
    height: visible ? 40 : 0,
    toJSON() {},
  });
  if (options.inHeader) {
    const header = document.querySelector('flow-editor-header') ?? document.createElement('flow-editor-header');
    if (!header.parentNode) document.body.append(header);
    header.append(b);
  } else {
    document.body.append(b);
  }
  return b;
}

function createMenuItem(text: string, visible: boolean, disabled = false): HTMLElement {
  const item = document.createElement('button');
  item.setAttribute('role', 'menuitem');
  item.textContent = text;
  if (disabled) item.setAttribute('aria-disabled', 'true');
  item.getBoundingClientRect = () => ({
    x: 10,
    y: 10,
    left: 10,
    top: 10,
    right: visible ? 50 : 10,
    bottom: visible ? 50 : 10,
    width: visible ? 40 : 0,
    height: visible ? 40 : 0,
    toJSON() {},
  });
  document.body.append(item);
  return item;
}

beforeEach(() => {
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/edit/test-video');
});

describe('Flow original-video download controls', () => {
  it('ignores hidden player download before a visible menu download', () => {
    createControlButton('download', false);
    createControlButton('download', true);
    expect(findEditorDownloadControl('test-video', false)).toEqual({ x: 30, y: 30, mode: 'direct' });
  });

  it('opens More when the player download is hidden', () => {
    createControlButton('download', false, { inHeader: true });
    createControlButton('more_vert', true, { inHeader: true });
    expect(findEditorDownloadControl('test-video', true)).toEqual({ x: 30, y: 30, mode: 'overflow' });
  });

  it('chooses original 720p even when destructive and upgrade items precede it', () => {
    createMenuItem('delete', true);
    createMenuItem('1080p Upscaled', true);
    createMenuItem('720p Original size', true);
    expect(findEditorResolutionMenuItem('test-video', '720p', false)).toEqual({ x: 30, y: 30 });
  });

  it('supports Vietnamese Original size menu label and fails closed when disabled', () => {
    createMenuItem('720p Kích thước gốc', true, true);
    expect(findEditorResolutionMenuItem('test-video', '720p', false)).toEqual({ disabled: true });
  });

  it('does not fall back to delete/share/upscale if original is unavailable', () => {
    createMenuItem('delete', true);
    createMenuItem('share', true);
    createMenuItem('1080p Upscaled', true);
    expect(findEditorResolutionMenuItem('test-video', '720p', false)).toBeNull();
  });

  it('fails closed when no visible download/More control exists', () => {
    createControlButton('download', false);
    createControlButton('delete', true);
    expect(findEditorDownloadControl('test-video', false)).toBeNull();
  });
});
