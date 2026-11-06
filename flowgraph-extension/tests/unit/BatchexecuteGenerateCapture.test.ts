import { describe, expect, it } from 'vitest';
import { extractBatchexecuteUuids, isPromptCarryingBatchexecute } from '../../src/background/swGenerateResponseCapture';

// Live e2e 2026-10-30 23:30: every Flow call during T2I/I2V/Extend was a
// batchexecute RPC (rpcids as29s, nzlxg, ...); no aisandbox-pa generate URL was
// seen, so the URL matcher never fired. The Generate call is the batchexecute
// POST whose f.req carries our prompt.
const PROMPT = 'Waves roll gently against the rocks below the lighthouse, its beam slowly sweeping across the sky';
const URL_BE = 'https://flow.google.com/_/AiSandboxAngularFrontend/data/batchexecute?rpcids=nzlxg&source-path=%2Fproject';

describe('prompt-carrying batchexecute generate detection', () => {
  it('matches the batchexecute POST whose form body carries the prompt', () => {
    const body = 'f.req=' + encodeURIComponent(JSON.stringify([[['nzlxg', JSON.stringify([null, PROMPT])]]])) + '&at=x';
    expect(isPromptCarryingBatchexecute(URL_BE, 'POST', body, PROMPT)).toBe(true);
    const plusForm = body.replace(/%20/g, '+');
    expect(isPromptCarryingBatchexecute(URL_BE, 'POST', plusForm, PROMPT)).toBe(true);
  });
  it('ignores polls, GETs and other endpoints', () => {
    expect(isPromptCarryingBatchexecute(URL_BE, 'POST', 'f.req=%5B%5D', PROMPT)).toBe(false);
    expect(isPromptCarryingBatchexecute(URL_BE, 'GET', `f.req=${encodeURIComponent(PROMPT)}`, PROMPT)).toBe(false);
    expect(isPromptCarryingBatchexecute('https://flow.google.com/_/AiSandboxAngularFrontend/jserror', 'POST', PROMPT, PROMPT)).toBe(false);
    expect(isPromptCarryingBatchexecute(URL_BE, 'POST', undefined, PROMPT)).toBe(false);
    expect(isPromptCarryingBatchexecute(URL_BE, 'POST', PROMPT, '')).toBe(false);
  });
});

describe('extractBatchexecuteUuids', () => {
  it('lists new uuids from the escaped inner payload, minus inputs', () => {
    const NEW = '5fb7e812-faf3-45c6-8a6c-65ff27ec2b95';
    const INPUT = '1af0753d-f117-458b-9f09-a3d52db56936';
    const body = `)]}'\n\n123\n[["wrb.fr","nzlxg","[[\\"${NEW}\\",\\"${INPUT}\\"],\\"${NEW}\\"]",null]]`;
    expect(extractBatchexecuteUuids(body, [INPUT])).toEqual([NEW]);
    expect(extractBatchexecuteUuids('', [])).toEqual([]);
  });
});