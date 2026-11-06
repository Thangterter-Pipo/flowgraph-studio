import { describe, expect, it, vi } from 'vitest';
import { verifyT2iProviderMembership } from '../../src/background/t2iProviderMembership';

const project = '11111111-2222-3333-4444-555555555555';
const first = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const second = 'bbbbbbbb-cccc-dddd-eeee-ffffffffffff';
const envelope = (record: unknown) => JSON.stringify([['wrb.fr', 'as29s', JSON.stringify(record)]]);
const image = (id: string, owner = project) => [id, owner, id, null, null,
  [[null, `https://flow-content.google/image/${id}?Signature=private`]]];

describe('provider image membership', () => {
  it('requires an exact provider image record for every ordered batch ID', async () => {
    const run = vi.fn(async (_rpc: string, _request: string, id: string) => envelope(image(id)));
    await expect(verifyT2iProviderMembership(project, [first, second], run)).resolves.toBe(true);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('rejects wrong project, wrong ID, video-only and incomplete records', async () => {
    for (const record of [image(first, 'other-project'), image(second),
      [first, project, first, null, null, [['https://flow-content.google/video/clip']]],
      [first, project, first]]) {
      const run = vi.fn(async () => envelope(record));
      await expect(verifyT2iProviderMembership(project, [first], run)).resolves.toBe(false);
    }
  });

  it('rejects a video record even when its poster uses the exact image URL', async () => {
    const record = [first, project, 'video-workflow', null, null, [[
      `https://flow-content.google/image/${first}`,
      `https://flow-content.google/video/${first}`,
    ]]];
    await expect(verifyT2iProviderMembership(project, [first], async () => envelope(record))).resolves.toBe(false);
  });

  it('rejects a video record whose poster image ID differs from its video asset ID', async () => {
    const record = [first, project, 'video-workflow', null, null, [[
      `https://flow-content.google/image/${first}`,
      `https://flow-content.google/video/${second}`,
    ]]];
    await expect(verifyT2iProviderMembership(project, [first], async () => envelope(record))).resolves.toBe(false);
  });

  it('fails closed on duplicate, missing and RPC errors without echoing provider detail', async () => {
    const run = vi.fn(async () => envelope(image(first)));
    await expect(verifyT2iProviderMembership(project, [first, first], run)).resolves.toBe(false);
    expect(run).not.toHaveBeenCalled();
    await expect(verifyT2iProviderMembership(project, [first, second], run)).resolves.toBe(false);
    await expect(verifyT2iProviderMembership(project, [first], async () => { throw new Error('private provider body'); })).resolves.toBe(false);
  });
});
