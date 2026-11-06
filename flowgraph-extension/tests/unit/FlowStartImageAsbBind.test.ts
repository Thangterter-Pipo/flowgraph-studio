// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FLOW_MEDIA_REF_MATCHES_SRC } from '../../src/background/flowMediaRefMatch';

// Live e2e 2026-10-31 01:34 (UTC+7): Flow build 20261030.00 renders the I2V
// composer start chip as <flow-image-ingredient-chip><img src="/asb/<token>">
// with no media id in src and no data-media-id. "Tạo ảnh động" DID bind the
// upstream image, but every bind check only looked for the id in src /
// data-media-id, so I2V failed closed with bound-thumbnail-not-found.
const ID = '650ca687-841b-4480-b20c-dbb1617c2c91';
const ASB = 'https://flow.google.com/asb/ANqvLOajXAkew8pMxKfYdSmHj9RfLc8YidFDPenWzx9dV2S83cJh';
const matches = new Function(`return (${FLOW_MEDIA_REF_MATCHES_SRC});`)() as (el: Element, id: string) => boolean;

describe('flow media ref matching (asb proxy URLs)', () => {
  beforeEach(() => { document.body.innerHTML = ''; });
  it('matches the composer chip via the grid tile with the same /asb/ token', () => {
    document.body.innerHTML = `<img class="image" data-media-id="${ID}" src="${ASB}">
      <flow-image-ingredient-chip><img class="chip-image" id="chip" src="${ASB}"></flow-image-ingredient-chip>`;
    expect(matches(document.getElementById('chip')!, ID)).toBe(true);
  });
  it('does not match a chip showing a different image', () => {
    document.body.innerHTML = `<img data-media-id="${ID}" src="${ASB}">
      <img id="chip" src="https://flow.google.com/asb/OTHERtoken123">`;
    expect(matches(document.getElementById('chip')!, ID)).toBe(false);
  });
  it('fails closed when the source tile is not on the page', () => {
    document.body.innerHTML = `<img id="chip" src="${ASB}">`;
    expect(matches(document.getElementById('chip')!, ID)).toBe(false);
  });
  it('still matches direct ids in src or data-media-id', () => {
    document.body.innerHTML = `<img id="a" src="https://x/image/${ID}?s=1"><div id="b" data-media-id="${ID}"></div>`;
    expect(matches(document.getElementById('a')!, ID)).toBe(true);
    expect(matches(document.getElementById('b')!, ID)).toBe(true);
  });
  it('every I2V start-image bind check in the service worker uses the shared matcher', () => {
    const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
    expect(sw).toContain("import { FLOW_FRAME_BINDING_SRC } from './flowFrameBinding'");
    expect(sw.match(/\$\{FLOW_FRAME_BINDING_SRC\}/g)?.length ?? 0).toBeGreaterThanOrEqual(4);
    expect(sw).not.toContain("reason: imgs.length > 0 ? undefined : 'bound-thumbnail-not-found'");
  });
});
