// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FLOW_FRAME_BINDING_SRC } from '../../src/background/flowFrameBinding';

const ID = 'b2652e3d-3981-4218-913c-1ad44f7b801c';
const OTHER = '650ca687-841b-4480-b20c-dbb1617c2c91';
const PROJECT = 'ffd4405f-07f8-4dd2-9d13-4a81464e81ea';
const URL = `https://flow-content.google/image/${ID}`;
const ASB = 'https://flow.google.com/asb/EXACT_token';
const verify = new Function(`return (${FLOW_FRAME_BINDING_SRC});`)() as
  (id: string, project: string, slot?: 'start' | 'end') => { ok: boolean; reason?: string };

function composer(start: string, end = '') {
  return `<flow-prompt-box><div class="frames"><div class="start">${start}</div>
    <button><mat-icon class="google-symbols">swap_horiz</mat-icon></button>
    <div class="end">${end}</div></div><div contenteditable="true"></div></flow-prompt-box>`;
}

beforeEach(() => {
  (window as unknown as { happyDOM: { setURL: (u: string) => void } }).happyDOM.setURL(`https://flow.google.com/project/${PROJECT}`);
  document.body.innerHTML = '';
});

describe('semantic exact frame binding', () => {
  it('recognizes the exact Start frame regardless of viewport position', () => {
    document.body.innerHTML = composer(`<flow-image-ingredient-chip><img src="${URL}"></flow-image-ingredient-chip>`);
    expect(verify(ID, PROJECT)).toEqual({ ok: true });
  });
  it('recognizes an exact proxy only with unambiguous source identity', () => {
    document.body.innerHTML = `<img data-media-id="${ID}" src="${ASB}">` + composer(`<img src="${ASB}?crop=1">`);
    expect(verify(ID, PROJECT).ok).toBe(true);
    document.body.insertAdjacentHTML('beforeend', `<img data-media-id="${OTHER}" src="${ASB}">`);
    expect(verify(ID, PROJECT).ok).toBe(false);
  });
  it('rejects a proxy without its source identity', () => {
    document.body.innerHTML = composer(`<img src="${ASB}">`);
    expect(verify(ID, PROJECT).ok).toBe(false);
  });
  it('never accepts gallery or unrelated prompt images as Start', () => {
    document.body.innerHTML = `<img src="${URL}" style="width:50px;height:50px;top:700px">` + composer('');
    document.querySelector('[contenteditable]')!.innerHTML = `<img src="${URL}">`;
    expect(verify(ID, PROJECT).ok).toBe(false);
  });
  it('does not mistake End for Start or accept a wrong Start', () => {
    document.body.innerHTML = composer(`<img src="https://flow-content.google/image/${OTHER}">`, `<img src="${URL}">`);
    expect(verify(ID, PROJECT).ok).toBe(false);
    expect(verify(ID, PROJECT, 'end').ok).toBe(true);
  });
  it('rejects substring ids and query-only identity', () => {
    for (const src of [`${URL}-other`, `https://flow-content.google/image/${OTHER}?hint=${ID}`]) {
      document.body.innerHTML = composer(`<img src="${src}">`);
      expect(verify(ID, PROJECT).ok).toBe(false);
    }
  });
  it('rejects project drift and ambiguous composers', () => {
    document.body.innerHTML = composer(`<img src="${URL}">`);
    expect(verify(ID, OTHER).ok).toBe(false);
    document.body.insertAdjacentHTML('beforeend', composer(`<img src="${URL}">`));
    expect(verify(ID, PROJECT).ok).toBe(false);
  });
  it('rechecks current DOM after media/mode changes, never a cached proof', () => {
    document.body.innerHTML = composer(`<img src="${URL}">`);
    expect(verify(ID, PROJECT).ok).toBe(true);
    document.querySelector('.start')!.innerHTML = '';
    expect(verify(ID, PROJECT).ok).toBe(false);
  });
  it('rejects multiple images in one semantic slot', () => {
    document.body.innerHTML = composer(`<img src="${URL}"><img src="https://flow-content.google/image/${OTHER}">`);
    expect(verify(ID, PROJECT).ok).toBe(false);
  });
  it('rejects absent project, project-prefix collisions and proxy-token prefixes', () => {
    document.body.innerHTML = composer(`<img src="${URL}">`);
    expect(verify(ID, '').ok).toBe(false);
    (window as unknown as { happyDOM: { setURL: (u: string) => void } }).happyDOM.setURL(`https://flow.google.com/project/${PROJECT}extra`);
    expect(verify(ID, PROJECT).ok).toBe(false);
    (window as unknown as { happyDOM: { setURL: (u: string) => void } }).happyDOM.setURL(`https://flow.google.com/project/${PROJECT}`);
    document.body.innerHTML = `<img data-media-id="${ID}" src="${ASB}_different">` + composer(`<img src="${ASB}">`);
    expect(verify(ID, PROJECT).ok).toBe(false);
  });
  it('does not accept URLs naming the ID in their query or foreign hosts', () => {
    for (const src of [`https://flow-content.google/image/${OTHER}?hint=/image/${ID}`, `https://invalid.example/image/${ID}`]) {
      document.body.innerHTML = composer(`<img src="${src}">`);
      expect(verify(ID, PROJECT).ok).toBe(false);
    }
  });
  it('rechecks I2V in the actual pre-submit assertion, not only recovery', () => {
    const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
    const start = sw.indexOf('const assertMediaReadyToSubmit = async () => {');
    const body = sw.slice(start, sw.indexOf('if (!promptCommitted)', start));
    expect(body).toContain("payload.kind === 'i2v'");
    expect(body).toContain('FLOW_FRAME_BINDING_SRC');
  });
  it('uses one verifier at preflight, recovery and immediately before submit', () => {
    const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
    expect(sw.match(/\$\{FLOW_FRAME_BINDING_SRC\}/g)?.length).toBeGreaterThanOrEqual(4);
    expect(sw).not.toContain('r.top >= 600 && r.width <= 140');
  });
});
